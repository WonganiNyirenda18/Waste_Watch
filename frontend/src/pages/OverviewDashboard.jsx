import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

const API_BASE_URL = 'http://127.0.0.1:5000'

const SUITABILITY_CLASSES = [
  { label: 'Very High', colorClass: 'bg-suit-very-high' },
  { label: 'High', colorClass: 'bg-suit-high' },
  { label: 'Moderate', colorClass: 'bg-suit-moderate' },
  { label: 'Low', colorClass: 'bg-suit-low' },
  { label: 'Very Low', colorClass: 'bg-suit-very-low' },
]

const PROFILE_LABELS = {
  balanced: 'Balanced',
  environmental: 'Environmental',
  accessibility: 'Accessibility',
  custom: 'Custom weights',
}

function formatNumber(value, decimals = 0) {
  if (value === undefined || value === null || !Number.isFinite(Number(value))) {
    return '—'
  }

  return Number(value).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
}

function formatAssessmentDate(value) {
  if (!value) return 'Date unavailable'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Date unavailable'
  return date.toLocaleString()
}

export default function OverviewDashboard() {
  const [latest, setLatest] = useState(null)
  const [loadState, setLoadState] = useState('loading')
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()

    async function loadLatest() {
      setLoadState('loading')
      setError('')

      try {
        const response = await fetch(`${API_BASE_URL}/api/analysis/latest`, {
          signal: controller.signal,
          cache: 'no-store',
        })
        const data = await response.json()

        if (!response.ok || data.status !== 'success') {
          throw new Error(data.message || 'Unable to retrieve the latest assessment.')
        }

        setLatest(data.latest || null)
        setLoadState(data.latest ? 'ready' : 'empty')
      } catch (loadError) {
        if (loadError.name === 'AbortError') return
        setError(loadError.message || 'Unable to connect to the WasteWatch service.')
        setLoadState('error')
      }
    }

    loadLatest()
    return () => controller.abort()
  }, [])

  const results = latest?.results
  const statistics = results?.statistics || {}
  const classCounts = results?.classification_counts || {}
  const totalCells = Number(results?.valid_cells || 0)

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-light-surface text-light-on-surface font-body">
      <aside className="w-full lg:w-64 shrink-0 bg-light-surface-container-low border-b lg:border-b-0 lg:border-r border-light-outline-variant flex flex-col justify-between">
        <div className="p-6 flex flex-col gap-gutter-lg">
          <div className="flex items-center gap-gutter-md">
            <div className="w-10 h-10 rounded bg-light-primary text-light-on-primary flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[22px]" aria-hidden="true">recycling</span>
            </div>
            <div>
              <p className="font-headline text-title-md text-light-on-surface">WasteWatch GIS</p>
              <p className="text-body-sm text-light-on-surface-variant">Lilongwe City Council</p>
            </div>
          </div>

          <nav aria-label="Primary navigation" className="flex flex-col gap-gutter-xs">
            <Link to="/" aria-current="page" className="flex items-center gap-gutter-md px-3 py-2.5 rounded bg-light-secondary-container text-light-on-secondary-container font-label text-label-lg">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">dashboard</span><span>Overview</span>
            </Link>
            <Link to="/suitability-analysis" className="flex items-center gap-gutter-md px-3 py-2.5 rounded text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface font-label text-label-lg">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">tune</span><span>Suitability Analysis</span>
            </Link>
            <Link to="/suitability-map" className="flex items-center gap-gutter-md px-3 py-2.5 rounded text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface font-label text-label-lg">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">map</span><span>Map Explorer</span>
            </Link>
            <Link to="/candidate-areas" className="flex items-center gap-gutter-md px-3 py-2.5 rounded text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface font-label text-label-lg">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">location_searching</span><span>Candidate Areas</span>
            </Link>
          </nav>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-light-surface-container-lowest border-b border-light-outline-variant px-6 py-4 flex flex-wrap items-center justify-between gap-gutter-md">
          <div className="flex items-center gap-gutter-md">
            <h1 className="font-headline text-headline-md text-light-on-surface">Overview Dashboard</h1>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-light-surface-container text-light-on-surface-variant font-label text-label-md">
              <span className="material-symbols-outlined text-[16px] text-light-primary" aria-hidden="true">location_on</span>
              Lilongwe City Study Area
            </span>
          </div>
          <Link to="/suitability-analysis" className="inline-flex items-center justify-center gap-gutter-sm px-5 py-2.5 rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:bg-light-primary-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2">
            Locate a Site
          </Link>
        </header>

        <main className="flex-1 p-6 lg:p-8 flex flex-col gap-gutter-lg max-w-7xl w-full mx-auto">
          {loadState === 'loading' && (
            <section aria-live="polite" className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-8">
              <p className="font-headline text-title-md">Retrieving latest assessment</p>
              <p className="text-body-sm text-light-on-surface-variant mt-1">Checking the WasteWatch service for saved results.</p>
            </section>
          )}

          {loadState === 'error' && (
            <section role="alert" className="bg-light-surface-container-lowest border border-light-error rounded-md p-6">
              <h2 className="font-headline text-headline-sm">Assessment data unavailable</h2>
              <p className="text-body-sm text-light-on-surface-variant mt-2">{error}</p>
              <p className="text-body-sm text-light-on-surface-variant mt-1">The dashboard is not showing previously cached figures. Check the backend connection and reload this page.</p>
              <Link to="/suitability-analysis" className="inline-flex mt-4 px-4 py-2 rounded bg-light-primary text-light-on-primary font-label text-label-md">Go to suitability analysis</Link>
            </section>
          )}

          {loadState === 'empty' && (
            <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-8 lg:p-10">
              <p className="text-label-md text-light-primary">CITY-WIDE SCREENING</p>
              <h2 className="font-headline text-headline-md mt-2">No suitability assessment has been conducted yet</h2>
              <p className="text-body-md text-light-on-surface-variant mt-3 max-w-3xl">
                WasteWatch combines information about water bodies, residential areas, roads, population density and land use to screen the Lilongwe study area for places that may merit further investigation. It supports planning decisions; it does not identify approved disposal sites.
              </p>
              <Link to="/suitability-analysis" className="inline-flex items-center gap-2 mt-6 px-5 py-3 rounded bg-light-primary text-light-on-primary font-label text-label-lg">
                <span className="material-symbols-outlined" aria-hidden="true">tune</span>Locate a Site
              </Link>
            </section>
          )}

          {loadState === 'ready' && results && (
            <>
              <section aria-label="Latest assessment summary" className="flex flex-col gap-gutter-md">
                <div className="flex flex-wrap items-end justify-between gap-gutter-md">
                  <div>
                    <p className="text-label-md text-light-primary">LATEST ASSESSMENT</p>
                    <h2 className="font-headline text-headline-sm mt-1">Screening summary</h2>
                    <p className="text-body-sm text-light-on-surface-variant mt-1">Completed {formatAssessmentDate(latest.generated_at)}</p>
                  </div>
                  <span className="inline-flex items-center gap-2 px-3 py-2 rounded-full bg-light-secondary-container text-light-on-secondary-container font-label text-label-md">
                    <span className="w-2 h-2 rounded-full bg-light-primary" aria-hidden="true" />Assessment complete
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-gutter-md">
                  <article className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-5">
                    <p className="text-label-md text-light-on-surface-variant">Mean suitability score</p>
                    <p className="font-headline text-headline-lg text-light-primary tabular-nums mt-1">{formatNumber(statistics.mean_score, 2)} <span className="text-body-md text-light-on-surface-variant font-body">/ 100</span></p>
                    <p className="text-body-sm text-light-on-surface-variant mt-2">Average screening score across assessed units.</p>
                  </article>
                  <article className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-5">
                    <p className="text-label-md text-light-on-surface-variant">Area assessed</p>
                    <p className="font-headline text-headline-lg tabular-nums mt-1">{formatNumber(results.valid_cells)}</p>
                    <p className="text-body-sm text-light-on-surface-variant mt-2">Analysis grid units, not individual sites or properties.</p>
                  </article>
                  <article className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-5">
                    <p className="text-label-md text-light-on-surface-variant">Weighting profile</p>
                    <p className="font-headline text-headline-sm mt-2">{PROFILE_LABELS[results.profile] || 'Custom weights'}</p>
                    <p className="text-body-sm text-light-on-surface-variant mt-2">Used to combine the five assessment criteria.</p>
                  </article>
                  <article className={`bg-light-surface-container-lowest border rounded-md p-5 ${Number(results.missing_landuse_cells) > 0 ? 'border-status-warning' : 'border-light-outline-variant'}`}>
                    <p className="text-label-md text-light-on-surface-variant">Land-use data quality</p>
                    <p className={`font-headline text-headline-sm tabular-nums mt-2 ${Number(results.missing_landuse_cells) > 0 ? 'text-status-warning' : ''}`}>{formatNumber(results.missing_landuse_cells)} units missing data</p>
                    <p className="text-body-sm text-light-on-surface-variant mt-2">Interpret affected parts of the assessment with care.</p>
                  </article>
                </div>
              </section>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-start">
                <section className="lg:col-span-7 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6">
                  <div className="flex flex-wrap items-start justify-between gap-gutter-sm mb-5">
                    <div>
                      <h2 className="font-headline text-headline-sm">Assessment distribution</h2>
                      <p className="text-body-sm text-light-on-surface-variant mt-1">Share of assessed grid units in each suitability class.</p>
                    </div>
                    <Link to="/suitability-map" className="inline-flex items-center gap-1 text-label-lg text-light-primary hover:underline">Open map <span className="material-symbols-outlined text-[18px]" aria-hidden="true">arrow_forward</span></Link>
                  </div>
                  <div className="flex flex-col gap-gutter-md">
                    {SUITABILITY_CLASSES.map((item) => {
                      const count = Number(classCounts[item.label] || 0)
                      const percentage = totalCells > 0 ? (count / totalCells) * 100 : 0
                      return (
                        <div key={item.label} className="flex flex-col gap-1.5">
                          <div className="flex items-center justify-between gap-3 text-body-md">
                            <span className="flex items-center gap-2 font-label text-label-lg"><span className={`w-3 h-3 rounded-sm ${item.colorClass}`} aria-hidden="true" />{item.label}</span>
                            <span className="text-light-on-surface-variant tabular-nums">{formatNumber(count)} units · {formatNumber(percentage, 1)}%</span>
                          </div>
                          <div className="w-full h-2.5 bg-light-surface-container rounded-full overflow-hidden" aria-label={`${item.label}: ${formatNumber(percentage, 1)} percent`}>
                            <div className={`h-full ${item.colorClass} rounded-full`} style={{ width: `${Math.max(0, Math.min(100, percentage))}%` }} />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                  <p className="text-body-sm text-light-on-surface-variant mt-5 pt-4 border-t border-light-outline-variant">Grid units are the model’s analysis units. They are not candidate sites or approved locations.</p>
                </section>

                <aside className="lg:col-span-5 flex flex-col gap-gutter-md">
                  <article role="status" className="bg-light-surface-container-lowest border border-status-warning rounded-md p-5">
                    <div className="flex items-start gap-gutter-md">
                      <span className="material-symbols-outlined text-status-warning" aria-hidden="true">warning</span>
                      <div>
                        <h2 className="font-headline text-title-md">Existing-site exclusion not confirmed</h2>
                        <p className="text-body-sm text-light-on-surface-variant mt-2">{results.exclusion_mask_excluded_cells === undefined ? 'The record does not report the number of grid units excluded by its mask.' : `The exclusion mask reports ${formatNumber(results.exclusion_mask_excluded_cells)} excluded grid units. A zero count means no units were excluded by this mask.`} The assessment does not confirm that verified existing disposal-site geometries were used.</p>
                      </div>
                    </div>
                  </article>
                  <Link to="/suitability-analysis" className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-5 flex items-start gap-gutter-md hover:border-light-primary">
                    <div className="w-10 h-10 rounded bg-light-secondary-container text-light-on-secondary-container flex items-center justify-center shrink-0"><span className="material-symbols-outlined" aria-hidden="true">tune</span></div>
                    <div><h2 className="font-headline text-title-md">Assessment settings</h2><p className="text-body-sm text-light-on-surface-variant mt-1">Review criteria and weighting profiles for another screening run.</p></div>
                  </Link>
                </aside>
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  )
}
