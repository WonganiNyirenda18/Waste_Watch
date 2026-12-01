import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import AppSidebar from '../components/AppSidebar'

const API_BASE_URL = 'http://127.0.0.1:5000'
const SUITABILITY_CLASSES = [
  { label: 'Very High', colorClass: 'bg-suit-very-high' },
  { label: 'High', colorClass: 'bg-suit-high' },
  { label: 'Moderate', colorClass: 'bg-suit-moderate' },
  { label: 'Low', colorClass: 'bg-suit-low' },
  { label: 'Very Low', colorClass: 'bg-suit-very-low' },
]
const CRITERIA = [
  { key: 'water', label: 'Distance from water bodies' },
  { key: 'residential', label: 'Distance from residential areas' },
  { key: 'roads', label: 'Road accessibility' },
  { key: 'population', label: 'Population density' },
  { key: 'landuse', label: 'Land-use suitability' },
]
const PROFILE_LABELS = {
  balanced: 'Balanced',
  environmental: 'Environmental',
  accessibility: 'Accessibility',
  custom: 'Custom weights',
}
const CARD_HOVER = 'transition-[transform,box-shadow] duration-200 ease-out hover:-translate-y-1 hover:shadow-md motion-reduce:transition-none motion-reduce:hover:translate-y-0'

function formatNumber(value, decimals = 0) {
  if (value === undefined || value === null || !Number.isFinite(Number(value))) return '—'
  return Number(value).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
}

function formatAssessmentDate(value) {
  if (!value) return 'Date unavailable'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Date unavailable'
  return date.toLocaleString()
}

function formatWeight(value) {
  if (value === undefined || value === null || !Number.isFinite(Number(value))) return 'Not reported'
  const weight = Number(value)
  return `${formatNumber(weight <= 1 ? weight * 100 : weight, 0)}%`
}

export default function OverviewDashboard() {
  const [latest, setLatest] = useState(null)
  const [loadState, setLoadState] = useState('loading')
  const [error, setError] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)

  const loadLatest = useCallback(async (signal) => {
    setLoadState('loading')
    setError('')
    try {
      const response = await fetch(`${API_BASE_URL}/api/analysis/latest`, { signal, cache: 'no-store' })
      const data = await response.json()
      if (!response.ok || data.status !== 'success') throw new Error(data.message || 'Unable to retrieve the latest assessment.')
      setLatest(data.latest || null)
      setLoadState(data.latest ? 'ready' : 'empty')
    } catch (loadError) {
      if (loadError.name === 'AbortError') return
      setError(loadError.message || 'Unable to connect to the WasteWatch service.')
      setLoadState('error')
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    loadLatest(controller.signal)
    return () => controller.abort()
  }, [loadLatest, refreshKey])

  const results = latest?.results
  const statistics = results?.statistics || {}
  const classCounts = results?.classification_counts || {}
  const classifiedUnits = useMemo(
    () => SUITABILITY_CLASSES.reduce((sum, item) => sum + (Number(classCounts[item.label]) || 0), 0),
    [classCounts],
  )
  const missingLanduse = Number(results?.missing_landuse_cells) || 0

  return (
    <div className="min-h-screen flex flex-col bg-[#f6f8fa] text-light-on-surface font-body">
      <header className="h-16 shrink-0 bg-white border-b border-light-outline-variant px-4 sm:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="w-9 h-9 rounded bg-light-primary text-light-on-primary flex items-center justify-center"><span className="material-symbols-outlined text-[20px]" aria-hidden="true">recycling</span></div>
            <p className="font-headline text-title-md text-light-primary">WasteWatch GIS</p>
          </div>
          <span className="hidden md:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-light-surface-container text-light-on-surface font-label text-label-sm font-medium whitespace-nowrap">
            <span className="material-symbols-outlined text-[15px] text-light-primary" aria-hidden="true">location_on</span>Lilongwe City Study Area
          </span>
        </div>
        <div className="flex items-center gap-2 sm:gap-3">
          <label className="hidden sm:flex items-center gap-1.5 w-36 lg:w-60 rounded-lg bg-light-surface-container-low px-3 py-2 text-light-on-surface-variant" title="Global search is not available yet">
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">search</span>
            <input aria-label="Global search unavailable" disabled placeholder="Search coordinates, wards, layers…" className="min-w-0 w-full bg-transparent text-body-sm placeholder:text-light-on-surface-variant disabled:cursor-not-allowed" />
          </label>
          <span className="inline-flex relative items-center justify-center w-8 h-8 text-light-on-surface-variant" title="Notifications are not available yet" aria-label="Notifications unavailable"><span className="material-symbols-outlined text-[19px]">notifications</span><span className="sr-only">Notifications unavailable</span></span>
          <span className="w-8 h-8 rounded-full bg-light-primary text-light-on-primary flex items-center justify-center" title="User profile is not available yet" aria-label="User profile unavailable"><span className="material-symbols-outlined text-[18px]">person</span></span>
        </div>
      </header>

      <div className="flex flex-1 min-w-0 flex-row">
        <AppSidebar showBrand={false} showNavigationHeading className="w-14 sm:w-16 md:w-64 lg:w-72 shrink-0 bg-white border-r border-light-outline-variant flex flex-col min-h-[calc(100vh-4rem)]" />
        <main className="flex-1 min-w-0 p-4 sm:p-5 lg:px-6 lg:py-5">
          <div className="mx-auto w-full max-w-[1600px] flex flex-col gap-5">
            <section className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="font-headline text-headline-md text-light-on-surface">Overview Dashboard</h1>
                <p className="text-body-sm text-light-on-surface-variant mt-1">Multi-criteria environmental screening for waste disposal site planning.</p>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" aria-label="Refresh latest assessment" title="Refresh assessment" onClick={() => setRefreshKey((value) => value + 1)} className="w-10 h-10 rounded-lg bg-white text-light-on-surface-variant shadow-sm hover:bg-light-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"><span className="material-symbols-outlined text-[19px]" aria-hidden="true">refresh</span></button>
                <Link to="/suitability-analysis" className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-light-primary text-light-on-primary font-label text-label-md shadow-sm transition-colors hover:bg-light-primary-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2"><span className="material-symbols-outlined text-[18px]" aria-hidden="true">location_searching</span>Locate a Site</Link>
              </div>
            </section>

            {loadState === 'loading' && <section aria-live="polite" className="rounded-xl bg-white border border-light-outline-variant p-5"><h2 className="font-headline text-title-md">Retrieving latest assessment</h2><p className="text-body-sm text-light-on-surface-variant mt-1">Checking the WasteWatch service for saved results.</p></section>}

            {loadState === 'error' && <section role="alert" className="rounded-xl bg-white border border-light-error p-5"><h2 className="font-headline text-headline-sm">Assessment data unavailable</h2><p className="text-body-sm text-light-on-surface-variant mt-2">{error}</p><p className="text-body-sm text-light-on-surface-variant mt-1">No cached figures are being presented as current. Check the backend connection or refresh this page.</p><button type="button" onClick={() => setRefreshKey((value) => value + 1)} className="mt-3 px-3 py-2 rounded-lg bg-light-primary text-light-on-primary font-label text-label-sm">Try again</button></section>}

            {loadState === 'empty' && <section className="rounded-xl bg-white border border-light-outline-variant p-5 lg:p-6"><p className="text-label-md text-light-primary font-semibold">CITY-WIDE SCREENING</p><h2 className="font-headline text-headline-md mt-2">No suitability assessment has been conducted yet</h2><p className="text-body-sm text-light-on-surface-variant mt-3 max-w-3xl">WasteWatch combines information about water bodies, residential areas, roads, population density and land use to screen the Lilongwe study area for places that may merit further investigation. It supports planning decisions; it does not identify approved disposal sites.</p><Link to="/suitability-analysis" className="inline-flex items-center gap-1.5 mt-4 px-4 py-2.5 rounded-lg bg-light-primary text-light-on-primary font-label text-label-md"><span className="material-symbols-outlined text-[18px]" aria-hidden="true">tune</span>Start an assessment</Link></section>}

            {loadState === 'ready' && results && (
              <>
                <section aria-label="Latest assessment summary" className="min-h-[58px] flex flex-wrap items-center gap-2.5 rounded-lg bg-white px-4 py-3 shadow-sm border border-light-outline-variant">
                  <span className="inline-flex items-center rounded bg-emerald-100 px-2.5 py-1 text-label-sm font-semibold tracking-wide text-emerald-800">LATEST ASSESSMENT</span>
                  <h2 className="font-headline text-title-md">Screening summary</h2>
                  <span className="flex items-center gap-2 text-body-sm text-light-on-surface-variant sm:ml-2"><span className="material-symbols-outlined text-[18px]" aria-hidden="true">schedule</span>Completed {formatAssessmentDate(latest.generated_at)}</span>
                </section>

                <section aria-label="Assessment indicators" className="grid max-w-6xl grid-cols-1 lg:grid-cols-2 gap-4">
                  <article className={`min-h-[150px] rounded-xl bg-white p-4 shadow-sm ${CARD_HOVER}`}><div className="flex items-start justify-between"><p className="text-label-sm font-semibold tracking-wide text-[#77817a]">MEAN SUITABILITY SCORE</p><span className="w-8 h-8 rounded-lg bg-light-surface-container text-light-primary flex items-center justify-center"><span className="material-symbols-outlined text-[18px]" aria-hidden="true">speed</span></span></div><p className="font-headline text-headline-md text-light-primary tabular-nums mt-2">{formatNumber(statistics.mean_score, 2)} <span className="text-body-sm text-light-on-surface-variant font-body">/ 100</span></p><p className="text-body-sm text-light-on-surface-variant mt-2">Average screening score across assessed units.</p></article>
                  <article className={`min-h-[150px] rounded-xl bg-white p-4 shadow-sm ${CARD_HOVER}`}><div className="flex items-start justify-between"><p className="text-label-sm font-semibold tracking-wide text-[#77817a]">AREA ASSESSED</p><span className="w-8 h-8 rounded-lg bg-light-surface-container text-light-primary flex items-center justify-center"><span className="material-symbols-outlined text-[18px]" aria-hidden="true">grid_on</span></span></div><p className="font-headline text-headline-md tabular-nums mt-3">{formatNumber(results.valid_cells)} <span className="text-label-sm font-semibold text-light-on-surface-variant">UNITS</span></p><p className="text-body-sm text-light-on-surface-variant mt-2">Analysis grid units, not individual sites or properties.</p></article>
                  <article className={`min-h-[132px] rounded-xl bg-white p-4 shadow-sm ${CARD_HOVER}`}><div className="flex items-start justify-between"><p className="text-label-sm font-semibold tracking-wide text-[#77817a]">WEIGHTING PROFILE</p><span className="w-8 h-8 rounded-lg bg-light-surface-container text-light-primary flex items-center justify-center"><span className="material-symbols-outlined text-[18px]" aria-hidden="true">tune</span></span></div><p className="font-headline text-headline-sm mt-2">{PROFILE_LABELS[results.profile] || 'Profile not reported'}</p><p className="text-body-sm text-light-on-surface-variant mt-1">Used to combine the five criteria.</p></article>
                  <article className={`min-h-[132px] rounded-xl bg-white p-4 shadow-sm ${CARD_HOVER} ${missingLanduse > 0 ? 'ring-1 ring-status-warning/30' : ''}`}><div className="flex items-start justify-between"><p className="text-label-sm font-semibold tracking-wide text-[#77817a]">LAND-USE DATA QUALITY</p><span className={`w-8 h-8 rounded-lg flex items-center justify-center ${missingLanduse > 0 ? 'bg-red-50 text-status-warning' : 'bg-light-surface-container text-light-primary'}`}><span className="material-symbols-outlined text-[18px]" aria-hidden="true">{missingLanduse > 0 ? 'warning' : 'check_circle'}</span></span></div><p className={`font-headline text-headline-sm tabular-nums mt-2 ${missingLanduse > 0 ? 'text-status-warning' : ''}`}>{formatNumber(missingLanduse)} units missing data</p><p className="text-body-sm text-light-on-surface-variant mt-1">Interpret affected results with care.</p></article>
                </section>

                <div className="grid grid-cols-1 xl:grid-cols-12 gap-7 items-start">
                  <section className={`xl:col-span-8 rounded-xl bg-white p-4 sm:p-5 shadow-sm ${CARD_HOVER}`}>
                    <div className="flex flex-wrap items-start justify-between gap-3 mb-5"><div><h2 className="font-headline text-headline-sm">Assessment distribution</h2><p className="text-body-sm text-light-on-surface-variant mt-1">Share of assessed grid units in each suitability class.</p></div><Link to="/suitability-map" className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-light-surface-container text-light-primary font-label text-label-md transition-colors hover:bg-light-primary hover:text-light-on-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2">Open map <span className="material-symbols-outlined text-[16px]" aria-hidden="true">arrow_forward</span></Link></div>
                    <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-light-surface-container" role="img" aria-label="Suitability class distribution">{SUITABILITY_CLASSES.map((item) => { const count = Number(classCounts[item.label]) || 0; const share = classifiedUnits > 0 ? count / classifiedUnits * 100 : 0; return <div key={item.label} className={item.colorClass} style={{ width: `${share}%` }} title={`${item.label}: ${formatNumber(share, 1)}%`} /> })}</div>
                    <div className="mt-5 flex flex-col gap-4">{SUITABILITY_CLASSES.map((item) => { const count = Number(classCounts[item.label]) || 0; const percentage = classifiedUnits > 0 ? count / classifiedUnits * 100 : 0; return <div key={item.label} className="flex flex-col gap-1.5"><div className="flex flex-wrap items-center justify-between gap-2"><span className="flex items-center gap-2 font-label text-label-md font-semibold"><span className={`w-3 h-3 rounded-full ${item.colorClass}`} aria-hidden="true" />{item.label}</span><span className="text-body-sm text-light-on-surface-variant tabular-nums">{formatNumber(count)} units <span className="mx-1">·</span> <strong className="rounded bg-light-surface-container px-1.5 py-0.5 text-light-on-surface">{formatNumber(percentage, 1)}%</strong></span></div><div className="w-full h-2 bg-light-surface-container rounded-full overflow-hidden" role="img" aria-label={`${item.label}: ${formatNumber(percentage, 1)} percent of classified units`}><div className={`h-full ${item.colorClass} rounded-full`} style={{ width: `${Math.max(0, Math.min(100, percentage))}%` }} /></div></div> })}</div>
                    <p className="text-body-sm text-light-on-surface-variant mt-4 pt-3 border-t border-light-outline-variant">Analysis units are model grid units, not candidate sites or approved locations.</p>
                  </section>

                  <aside className="xl:col-span-4 flex flex-col gap-4">
                    <article className={`rounded-xl bg-white p-4 shadow-sm ${CARD_HOVER}`}><div className="flex items-center gap-2.5 mb-3"><span className="w-9 h-9 rounded-full bg-emerald-100 text-light-primary flex items-center justify-center"><span className="material-symbols-outlined text-[19px]" aria-hidden="true">tune</span></span><div><h2 className="font-headline text-title-md">Assessment settings</h2><p className="text-label-sm text-[#77817a] font-semibold">{PROFILE_LABELS[results.profile] || 'Profile not reported'} profile · Criteria weights</p></div></div><div className="rounded-lg bg-light-surface-container-low p-3 flex flex-col gap-2">{CRITERIA.map(({ key, label }) => <div key={key} className="flex items-center justify-between gap-3 text-body-sm"><span className="text-light-on-surface-variant">{label}</span><strong className="text-light-on-surface tabular-nums">{formatWeight(results.weights?.[key])}</strong></div>)}</div><Link to="/suitability-analysis" className="mt-3 w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-light-surface-container text-light-primary font-label text-label-md transition-colors hover:bg-light-primary hover:text-light-on-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2">Configure run <span className="material-symbols-outlined text-[16px]" aria-hidden="true">arrow_forward</span></Link></article>

                    <article role="status" className={`rounded-xl bg-light-surface-container-low p-4 shadow-sm ${CARD_HOVER}`}><div className="flex items-center gap-2 text-light-primary"><span className="material-symbols-outlined text-[18px]" aria-hidden="true">fact_check</span><h2 className="text-label-sm font-semibold">SCREENING LIMITATIONS</h2></div><p className="text-body-sm text-light-on-surface-variant mt-2">High scores indicate areas for further investigation, not approval for a disposal site. Field verification and detailed environmental assessment are required.</p><p className="text-body-sm text-light-on-surface-variant mt-2">{results.exclusion_mask_excluded_cells === undefined ? 'Existing disposal-site exclusion was not reported for this assessment.' : Number(results.exclusion_mask_excluded_cells) > 0 ? `${formatNumber(results.exclusion_mask_excluded_cells)} grid units were excluded by the configured mask; verified disposal-site geometries are not confirmed by this result.` : 'No units were excluded by the configured mask; the result does not confirm verified disposal-site geometries were available.'}</p></article>

                    <Link to="/suitability-map" className={`rounded-xl bg-white p-4 shadow-sm flex items-center gap-3 ${CARD_HOVER}`}><div className="h-16 w-20 shrink-0 rounded-lg bg-light-surface-container flex items-center justify-center text-light-primary"><span className="material-symbols-outlined text-[26px]" aria-hidden="true">map</span></div><div><p className="text-label-sm font-semibold tracking-wide text-[#77817a]">SPATIAL RESULTS</p><h2 className="font-headline text-title-md mt-1">Map Explorer</h2><p className="text-body-sm text-light-on-surface-variant mt-1">View suitability and available candidate areas.</p></div></Link>
                  </aside>
                </div>
              </>
            )}
          </div>
        </main>
      </div>
    </div>
  )
}
