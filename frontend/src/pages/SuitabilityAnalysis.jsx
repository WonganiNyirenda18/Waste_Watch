
import AppSidebar from '../components/AppSidebar'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

const PROFILES = {
  balanced: { water: 30, residential: 25, roads: 15, population: 15, landuse: 15 },
  environmental: { water: 35, residential: 30, roads: 10, population: 10, landuse: 15 },
  accessibility: { water: 20, residential: 20, roads: 30, population: 15, landuse: 15 },
}

const PROFILE_CARDS = [
  {
    id: 'balanced',
    title: 'Balanced',
    description: 'Balances environmental separation, access, population and land-use criteria.',
    summary: '30 · 25 · 15 · 15 · 15%',
    isSummaryMuted: false,
  },
  {
    id: 'environmental',
    title: 'Environmental',
    description: 'Gives greater weight to distance from water bodies (35%) and residential areas (30%).',
    summary: '35 · 30 · 10 · 10 · 15%',
    isSummaryMuted: false,
  },
  {
    id: 'accessibility',
    title: 'Accessibility',
    description: 'Prioritizes road network proximity (30%) for waste collection transport.',
    summary: '20 · 20 · 30 · 15 · 15%',
    isSummaryMuted: false,
  },
  {
    id: 'custom',
    title: 'Custom Weights',
    description: 'Adjust all five criteria manually. Weights must total exactly 100%.',
    summary: 'User-defined · 100%',
    isSummaryMuted: true,
  },
]

const CRITERIA = [
  {
    key: 'water',
    label: 'Distance from water bodies',
    description: 'Separation from rivers and streams.',
    dataset: 'Lilongwe_Water_Suitability.tif',
  },
  {
    key: 'residential',
    label: 'Distance from residential areas',
    description: 'Buffers settlements and built-up neighborhoods.',
    dataset: 'Lilongwe_Residential_Suitability.tif',
  },
  {
    key: 'roads',
    label: 'Road accessibility',
    description: 'Proximity to road network for collection vehicles.',
    dataset: 'Lilongwe_Road_Suitability.tif',
  },
  {
    key: 'population',
    label: 'Population density',
    description: 'Prefers lower density areas from WorldPop raster.',
    dataset: 'Lilongwe_Population_Suitability.tif',
  },
  {
    key: 'landuse',
    label: 'Land use / land cover',
    description: 'Reclassifies ESA WorldCover land-cover categories.',
    dataset: 'Lilongwe_Landuse_Suitability.tif',
  },
]

export default function SuitabilityAnalysis() {
  const navigate = useNavigate()

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [activeProfile, setActiveProfile] = useState('environmental')
  const [weights, setWeights] = useState(PROFILES.environmental)
  const [minimumCandidateAreaHa, setMinimumCandidateAreaHa] = useState('0')

  const total =
    weights.water +
    weights.residential +
    weights.roads +
    weights.population +
    weights.landuse

  const isTotalValid = total === 100

  function selectProfile(name) {
    setActiveProfile(name)

    if (PROFILES[name]) {
      setWeights({ ...PROFILES[name] })
    }

    setError('')
  }

  function handleSliderChange(key, value) {
    const parsed = Math.max(0, Math.min(100, Number(value)))

    const otherTotal = Object.entries(weights).reduce(
      (sum, [k, val]) => (k === key ? sum : sum + val),
      0,
    )

    const maxAllowed = Math.max(0, 100 - otherTotal)

    if (parsed > weights[key] && weights[key] >= maxAllowed) {
      return
    }

    if (activeProfile !== 'custom') {
      setActiveProfile('custom')
    }

    setWeights((prev) => {
      const current = prev[key]

      const prevOtherTotal = Object.entries(prev).reduce(
        (sum, [k, val]) => (k === key ? sum : sum + val),
        0,
      )

      const prevMaxAllowed = Math.max(0, 100 - prevOtherTotal)

      if (parsed > current && current >= prevMaxAllowed) {
        return prev
      }

      const clamped = Math.min(parsed, prevMaxAllowed)

      if (clamped === current) {
        return prev
      }

      return {
        ...prev,
        [key]: clamped,
      }
    })

    setError('')
  }

  function handleSliderKeyDown(event) {
    const isIncreaseKey = ['ArrowRight', 'ArrowUp', 'PageUp', 'End'].includes(
      event.key,
    )

    if (isIncreaseKey && total >= 100) {
      event.preventDefault()
    }
  }

  // Send the selected profile and weights to the Flask GIS backend.
  async function handleRunClick() {
    const minimumArea = Number(minimumCandidateAreaHa)
    if (!isTotalValid || loading || minimumCandidateAreaHa === '' || !Number.isFinite(minimumArea) || minimumArea < 0) {
      if (minimumCandidateAreaHa === '' || !Number.isFinite(minimumArea) || minimumArea < 0) {
        setError('Minimum Candidate Area must be a non-negative number of hectares.')
      }
      return
    }

    setLoading(true)
    setError('')

    try {
      const payload =
        activeProfile === 'custom'
          ? {
              profile: 'custom',
              weights,
            }
          : {
              profile: activeProfile,
            }
      const analysisPayload = { ...payload, minimum_area_ha: minimumArea }

      const response = await fetch(
        'http://127.0.0.1:5000/api/analysis/run',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(analysisPayload),
        },
      )

      const data = await response.json()

      if (!response.ok || data.status !== 'success') {
        throw new Error(
          data.message || 'Analysis failed. Please try again.',
        )
      }

      // Navigate only after the backend successfully completes the analysis.
      navigate(`/suitability-map?run_id=${encodeURIComponent(data.results.analysis_run_id)}`, {
        state: {
          profile: activeProfile,
          weights,
          results: data.results,
        },
      })
    } catch (err) {
      console.error('Suitability analysis error:', err)

      setError(
        err.message || 'Unable to connect to the GIS backend.',
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#f6f8fa] text-light-on-surface font-body antialiased">
      <header className="h-16 shrink-0 bg-white border-b border-light-outline-variant px-4 sm:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="w-9 h-9 rounded bg-light-primary text-light-on-primary flex items-center justify-center"><span className="material-symbols-outlined text-[20px]" aria-hidden="true">recycling</span></div>
            <p className="font-headline text-title-md text-light-primary">WasteWatch GIS</p>
          </div>
          <span className="hidden md:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-light-surface-container text-light-on-surface font-label text-label-sm font-medium whitespace-nowrap"><span className="material-symbols-outlined text-[15px] text-light-primary" aria-hidden="true">location_on</span>Lilongwe City Study Area</span>
        </div>
        <div className="flex items-center gap-2 sm:gap-3">
          <label className="hidden sm:flex items-center gap-1.5 w-36 lg:w-60 rounded-lg bg-light-surface-container-low px-3 py-2 text-light-on-surface-variant" title="Global search is not available yet"><span className="material-symbols-outlined text-[18px]" aria-hidden="true">search</span><input aria-label="Global search unavailable" disabled placeholder="Search coordinates, wards, layers…" className="min-w-0 w-full bg-transparent text-body-sm placeholder:text-light-on-surface-variant disabled:cursor-not-allowed" /></label>
          <span className="inline-flex items-center justify-center w-8 h-8 text-light-on-surface-variant" title="Notifications are not available yet" aria-label="Notifications unavailable"><span className="material-symbols-outlined text-[19px]" aria-hidden="true">notifications</span></span>
          <span className="w-8 h-8 rounded-full bg-light-primary text-light-on-primary flex items-center justify-center" title="User profile is not available yet" aria-label="User profile unavailable"><span className="material-symbols-outlined text-[18px]" aria-hidden="true">person</span></span>
        </div>
      </header>

      <div className="flex flex-1 min-w-0">
        <AppSidebar showBrand={false} showNavigationHeading className="w-14 sm:w-16 md:w-64 lg:w-72 shrink-0 bg-white border-r border-light-outline-variant flex flex-col min-h-[calc(100vh-4rem)]" />
        <main className="flex-1 min-w-0 p-4 sm:p-5 lg:px-7 lg:py-6">
          <div className="mx-auto max-w-[1600px] flex flex-col gap-4">
            <section className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="font-headline text-headline-md text-light-on-surface">Locate potential site</h1>
              <Link to="/suitability-map" className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-white text-light-on-surface border border-light-outline-variant font-label text-label-md shadow-sm hover:bg-light-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary transition-colors"><span className="material-symbols-outlined text-[18px] text-light-primary" aria-hidden="true">map</span>View Map Results</Link>
            </section>
          {/* Guided Workflow Steps */}
          <section
            aria-label="Analysis workflow steps"
            className="flex flex-wrap items-center gap-1.5 rounded-lg bg-white px-3 py-2 shadow-sm"
          >
            <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-light-surface-container text-light-on-surface-variant text-label-sm">
              <span className="material-symbols-outlined text-[14px] text-light-primary" aria-hidden="true">check_circle</span>
              <span>1. Study Area: Lilongwe City</span>
            </span>

            <span
              className="material-symbols-outlined text-light-on-surface-variant text-[18px]"
              aria-hidden="true"
            >
              arrow_forward
            </span>

            <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-light-primary text-light-on-primary text-label-sm">
              <span className="w-1.5 h-1.5 rounded-full bg-white/30" aria-hidden="true" />
              <span>2. Select Profile &amp; Criteria Weights</span>
            </span>

            <span
              className="material-symbols-outlined text-light-on-surface-variant text-[18px]"
              aria-hidden="true"
            >
              arrow_forward
            </span>

            <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-light-on-surface-variant text-label-sm">
              <span className="material-symbols-outlined text-[14px]" aria-hidden="true">more_horiz</span>
              <span>3. Review candidate areas</span>
            </span>
          </section>

          {/* Profile / Category Selection Cards */}
          <section aria-label="Analysis profiles">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h2 className="font-headline text-headline-sm text-light-on-surface">Choose an Analysis Profile</h2>
              <span className="text-label-sm font-semibold tracking-wide text-light-on-surface-variant">SUITABILITY SCREENING PROFILES</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5 items-stretch">
              {PROFILE_CARDS.map((card) => {
                const isSelected = activeProfile === card.id
                const profileIcon = { balanced: 'balance', environmental: 'eco', accessibility: 'local_shipping', custom: 'tune' }[card.id]

                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => selectProfile(card.id)}
                    aria-pressed={isSelected}
                    className={`text-left min-h-[148px] bg-white rounded-lg p-3.5 flex flex-col justify-between gap-2.5 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary transition-all ${
                      isSelected ? 'ring-2 ring-light-primary shadow-md' : 'border border-light-outline-variant hover:-translate-y-0.5 hover:shadow-md'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <h3
                        className={`font-headline text-title-md ${
                          isSelected
                            ? 'text-light-primary'
                            : 'text-light-on-surface'
                        }`}
                      >
                        {card.title}
                      </h3>
                      {isSelected && <span className="material-symbols-outlined text-[20px] text-light-primary" aria-label="Selected">check_circle</span>}
                    </div>

                    <p
                      className={`text-body-sm text-pretty ${
                        isSelected
                          ? 'text-light-on-surface'
                          : 'text-light-on-surface-variant'
                      }`}
                    >
                      {card.description}
                    </p>

                    <span className="flex items-center justify-between gap-2">
                      <span className={`font-mono text-mono-sm tabular-nums ${card.isSummaryMuted ? 'text-light-on-surface-variant' : 'text-light-primary'}`}>{card.summary}</span>
                      <span className={`material-symbols-outlined text-[17px] ${isSelected ? 'text-light-primary' : 'text-light-on-surface-variant'}`} aria-hidden="true">{profileIcon}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          </section>

          {/* Two-Column Weighting Controls & Run Summary */}
          <section className="rounded-xl bg-white p-4 sm:p-5 shadow-sm" aria-label="Minimum candidate area filter">
              <div className="flex flex-wrap items-start justify-between gap-2"><label htmlFor="minimum-candidate-area" className="font-headline text-title-md text-light-on-surface">Minimum Candidate Area (ha)</label><span className="text-label-sm font-semibold tracking-wide text-light-on-surface-variant">SPATIAL FILTER THRESHOLD</span></div>
              <div className="flex flex-wrap items-center gap-2 mt-1.5"><div className="relative w-full max-w-sm"><input id="minimum-candidate-area" type="number" min="0" step="any" value={minimumCandidateAreaHa} onChange={(event) => setMinimumCandidateAreaHa(event.target.value)} aria-invalid={minimumCandidateAreaHa !== '' && (!Number.isFinite(Number(minimumCandidateAreaHa)) || Number(minimumCandidateAreaHa) < 0)} className="w-full rounded-lg border border-light-outline-variant bg-light-surface-container-low px-3 py-2 pr-20 text-body-sm focus:outline-2 focus:outline-light-primary" /><span className="absolute right-3 top-1/2 -translate-y-1/2 text-label-sm font-semibold text-light-on-surface-variant">hectares</span></div><button type="button" onClick={() => setMinimumCandidateAreaHa('0')} className="px-3 py-2 rounded-lg bg-light-surface-container text-light-on-surface-variant font-label text-label-sm hover:bg-light-surface-container-high">Reset</button></div>
            <p className="text-body-sm text-light-on-surface-variant mt-2">0 ha applies no minimum-area filtering. This is an optional screening filter, not an official legal or environmental requirement.</p>
          </section>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left: Five Criteria Sliders */}
            <section className="lg:col-span-8 rounded-xl bg-white p-4 shadow-sm flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-light-outline-variant pb-3">
                <div>
                  <h2 className="font-headline text-headline-sm text-light-on-surface">
                    Five Weighted Criteria
                  </h2>

                  <p className="text-body-sm text-light-on-surface-variant">
                    All weights must be non-negative and sum to exactly 100%.
                  </p>
                </div>

                <div className="flex items-center gap-gutter-sm">
                  <span className="text-label-sm font-semibold text-light-on-surface-variant">
                    TOTAL:
                  </span>

                  <span
                    role="status"
                    className={`inline-flex items-center justify-center px-3 py-1 rounded-full tabular-nums ${
                      isTotalValid
                        ? 'bg-light-primary text-light-on-primary'
                        : 'bg-light-error text-light-on-error'
                    }`}
                  >
                    <span className="font-mono text-mono-md">
                      {total}%
                    </span>
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-3">
                {CRITERIA.map((criterion) => (
                  <label
                    key={criterion.key}
                    className="flex flex-col gap-0.5 w-full"
                  >
                    <span className="flex items-center justify-between gap-3"><span className="font-label text-label-md text-light-on-surface">{criterion.label} <span className="font-mono text-mono-sm text-light-on-surface-variant">({criterion.key})</span></span><span className="font-mono text-mono-md font-semibold text-light-primary tabular-nums">{weights[criterion.key]}%</span></span>

                    <input
                      type="range"
                      min="0"
                      max="100"
                      step="1"
                      value={weights[criterion.key]}
                      onChange={(e) =>
                        handleSliderChange(criterion.key, e.target.value)
                      }
                      onKeyDown={handleSliderKeyDown}
                      aria-label={`${criterion.label} weight`}
                      className="w-full h-1.5 bg-light-surface-container-high rounded-full appearance-none cursor-pointer accent-light-primary"
                    />

                    <span className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-body-sm text-light-on-surface-variant"><span>{criterion.description}</span><span className="font-mono text-mono-sm">Layer: {criterion.dataset}</span></span>
                  </label>
                ))}
              </div>

              {!isTotalValid && (
                <div
                  className="flex items-start gap-2 p-3 rounded-lg bg-light-surface-container-low border border-status-warning"
                  role="alert"
                >
                  <span
                    className="material-symbols-outlined text-status-warning text-[18px] shrink-0 mt-0.5"
                    aria-hidden="true"
                  >
                    warning
                  </span>

                  <span className="text-body-sm text-light-on-surface">
                    Current total is {total}% ({100 - total}% remaining).
                    Adjust criteria so weights equal exactly 100%.
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-light-outline-variant">
                <button
                  type="button"
                  onClick={() => selectProfile('balanced')}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-light-surface-container text-light-primary border border-light-outline-variant font-label text-label-md hover:bg-light-surface-container-high transition-colors"
                >
                  <span>Reset to Balanced</span>
                </button>
              </div>
            </section>

            {/* Right: Mandatory Exclusions & Submit */}
            <aside className="lg:col-span-4 flex flex-col gap-4">
              <article className="order-2 bg-light-surface-container-lowest border border-light-outline-variant rounded-xl p-4 flex flex-col gap-2 shadow-sm">
                <header className="flex items-center justify-between">
                  <h2 className="font-headline text-headline-sm text-light-on-surface">Existing-site exclusions</h2>

                  <span
                    className="w-3 h-3 rounded-full bg-exclusion"
                    aria-hidden="true"
                  />
                </header>

                <p className="text-body-sm text-light-on-surface-variant text-pretty">
                  The analysis applies the current exclusion mask. This page and the analysis response do not confirm whether verified disposal-site geometries were used to create that mask. Confirm the source records and mask before relying on any existing-site exclusion.
                </p>

                <div className="bg-light-surface-container-low rounded p-3.5 flex flex-col gap-gutter-sm">
                  <div className="flex items-center justify-between">
                    <span className="font-label text-label-md text-light-on-surface">
                      Verified sites in this assessment
                    </span>

                    <span className="px-2 py-0.5 rounded-full bg-light-tertiary-container text-light-on-tertiary-container text-label-sm">
                      Not confirmed
                    </span>
                  </div>

                </div>
              </article>

              {/* Run Analysis */}
              <article className="order-1 bg-white rounded-xl p-4 flex flex-col gap-2.5 shadow-sm">
                <button
                  type="button"
                  onClick={handleRunClick}
                  disabled={!isTotalValid || loading}
                  className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-light-primary text-light-on-primary font-label text-label-md shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2 transition-colors ${
                    isTotalValid && !loading
                      ? 'hover:bg-light-primary-container'
                      : 'opacity-50 cursor-not-allowed'
                  }`}
                >
                  <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
                    {loading ? 'hourglass_top' : 'play_arrow'}
                  </span>

                  <span>
                    {loading
                      ? 'Assessing suitability…'
                      : 'Locate a Site'}
                  </span>
                </button>

                {loading && (
                  <p
                    className="text-body-sm text-light-on-surface-variant text-center"
                    role="status"
                  >
                    Processing spatial data. Please wait while the GIS engine
                    calculates suitability scores.
                  </p>
                )}

                {error && (
                  <div
                    className="p-3 rounded bg-light-surface-container-low border border-status-warning text-body-sm text-light-on-surface"
                    role="alert"
                  >
                    <strong>Analysis failed:</strong> {error}
                  </div>
                )}

                <p className="text-body-sm text-light-on-surface-variant text-center">
                  The results map will open automatically after successful
                  analysis.
                </p>
                <div className="border-t border-light-outline-variant pt-3"><p className="text-label-sm font-semibold text-light-on-surface">Existing-site exclusion</p><p className="text-body-sm text-light-on-surface-variant mt-1">The configured exclusion mask is used, but verified disposal-site geometries are not confirmed by this assessment.</p><span className="inline-flex mt-2 px-2 py-0.5 rounded-full bg-light-tertiary-container text-light-on-tertiary-container text-label-sm">Verified sites: not confirmed</span></div>
              </article>
            </aside>
          </div>
          </div>
        </main>
      </div>
    </div>
  )
}
