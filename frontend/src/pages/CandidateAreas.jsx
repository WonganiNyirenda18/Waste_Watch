import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import CandidateDetails from '../components/CandidateDetails'

const API_BASE_URL = 'http://127.0.0.1:5000'
const CATEGORIES = [
  { name: 'Very High', color: '#166534', range: '80–100' },
  { name: 'High', color: '#65a30d', range: '60–79' },
  { name: 'Moderate', color: '#eab308', range: '40–59' },
  { name: 'Low', color: '#f97316', range: '20–39' },
  { name: 'Very Low', color: '#dc2626', range: 'Below 20' },
]

function format(value, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return 'Unavailable'
  return Number(value).toLocaleString('en-US', { maximumFractionDigits: digits })
}

function candidateUrl(runId, category) {
  return `/candidate-areas?run_id=${encodeURIComponent(runId)}&category=${encodeURIComponent(category)}`
}

export default function CandidateAreas() {
  const location = useLocation()
  const navigate = useNavigate()
  const requestedRunId = new URLSearchParams(location.search).get('run_id')
  const requestedCategory = new URLSearchParams(location.search).get('category')
  const category = CATEGORIES.some((item) => item.name === requestedCategory) ? requestedCategory : 'Very High'
  const [record, setRecord] = useState(null)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState('score')
  const [expandedId, setExpandedId] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    async function loadRun() {
      setStatus('loading')
      setError('')
      try {
        const endpoint = requestedRunId
          ? `${API_BASE_URL}/api/analysis/runs/${encodeURIComponent(requestedRunId)}`
          : `${API_BASE_URL}/api/analysis/latest`
        const response = await fetch(endpoint, { signal: controller.signal, cache: 'no-store' })
        const data = await response.json()
        if (!response.ok || data.status !== 'success') throw new Error(data.message || 'Assessment results could not be retrieved.')
        const loadedRecord = data.analysis || data.latest
        if (!loadedRecord?.results?.analysis_run_id) throw new Error('No saved assessment is available yet.')
        if (requestedRunId && loadedRecord.results.analysis_run_id !== requestedRunId) throw new Error('The saved assessment identifier does not match this page.')
        setRecord(loadedRecord)
        setStatus('ready')
      } catch (loadError) {
        if (loadError.name === 'AbortError') return
        setError(loadError.message || 'Assessment results could not be retrieved.')
        setStatus('error')
      }
    }
    loadRun()
    return () => controller.abort()
  }, [requestedRunId])

  const results = record?.results
  const runId = results?.analysis_run_id
  const currentCategory = CATEGORIES.find((item) => item.name === category)
  const features = useMemo(
    () => results?.candidate_areas?.status === 'success' ? results.candidate_areas.features || [] : [],
    [results],
  )
  const categoryFeatures = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase()
    const selected = features.filter((feature) => {
      const properties = feature.properties || {}
      if (properties.suitability_class !== category) return false
      if (!normalizedSearch) return true
      const names = (properties.geographic_names || []).map((item) => item.name).join(' ')
      return `${names} ${properties.geographic_name || ''} ${properties.candidate_id || ''}`.toLocaleLowerCase().includes(normalizedSearch)
    })
    return selected.sort((left, right) => {
      const a = left.properties || {}
      const b = right.properties || {}
      const key = sortBy === 'area' ? 'area_ha' : 'mean_suitability_score'
      return Number(b[key] || 0) - Number(a[key] || 0) || String(a.candidate_id).localeCompare(String(b.candidate_id))
    })
  }, [features, category, search, sortBy])

  function locateCandidate(candidateId) {
    navigate(`/suitability-map?run_id=${encodeURIComponent(runId)}&candidate_id=${encodeURIComponent(candidateId)}`)
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-light-surface text-light-on-surface font-body antialiased">
      <aside className="w-full lg:w-64 shrink-0 bg-light-surface-container-low border-b lg:border-b-0 lg:border-r border-light-outline-variant p-6">
        <div className="flex items-center gap-gutter-md mb-8">
          <div className="w-10 h-10 rounded bg-light-primary text-light-on-primary flex items-center justify-center"><span className="material-symbols-outlined">recycling</span></div>
          <div><p className="font-headline text-title-md">WasteWatch GIS</p><p className="text-body-sm text-light-on-surface-variant">Lilongwe City Council</p></div>
        </div>
        <nav aria-label="Primary navigation" className="flex flex-col gap-2">
          <Link to="/" className="px-3 py-2.5 rounded text-light-on-surface-variant hover:bg-light-surface-container">Overview</Link>
          <Link to="/suitability-analysis" className="px-3 py-2.5 rounded text-light-on-surface-variant hover:bg-light-surface-container">Locate a Site</Link>
          <Link to="/suitability-map" className="px-3 py-2.5 rounded text-light-on-surface-variant hover:bg-light-surface-container">Map Explorer</Link>
          <span aria-current="page" className="px-3 py-2.5 rounded bg-light-secondary-container text-light-on-secondary-container font-label">Candidate Areas</span>
        </nav>
      </aside>

      <div className="flex-1 min-w-0">
        <header className="bg-light-surface-container-lowest border-b border-light-outline-variant px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div><p className="text-label-md text-light-primary">PRELIMINARY SCREENING</p><h1 className="font-headline text-headline-md">Candidate areas</h1></div>
          <Link to={runId ? `/suitability-map?run_id=${encodeURIComponent(runId)}` : '/suitability-map'} className="px-4 py-2 rounded bg-light-primary text-light-on-primary font-label">Return to assessment map</Link>
        </header>

        <main className="p-6 lg:p-8 max-w-6xl mx-auto flex flex-col gap-gutter-lg">
          {status === 'loading' && <section aria-live="polite" className="rounded-md border border-light-outline-variant bg-white p-6">Loading the saved assessment and geographic areas…</section>}
          {status === 'error' && <section role="alert" className="rounded-md border border-light-error bg-white p-6"><h2 className="font-headline text-title-md">Candidate results unavailable</h2><p className="mt-2 text-body-sm text-light-on-surface-variant">{error}</p><p className="mt-2 text-body-sm text-light-on-surface-variant">Each page is tied to one assessment run. Return to the latest assessment and open its candidate list again.</p><Link to="/suitability-map" className="inline-flex mt-4 px-4 py-2 rounded bg-light-primary text-light-on-primary font-label">Open latest map</Link></section>}

          {status === 'ready' && (
            <>
              <section className="rounded-md border border-light-outline-variant bg-white p-5 lg:p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div><h2 className="font-headline text-headline-sm">Areas classified {category}</h2><p className="mt-1 text-body-sm text-light-on-surface-variant">Score range {currentCategory.range}. Connected grid units are grouped into separate geographic polygons; polygons are not merged just because they share a name. The list includes all classes for comparison; High and Very High are the strongest preliminary screening candidates.</p></div>
                  <div className="text-right"><p className="font-headline text-headline-sm tabular-nums">{categoryFeatures.length}</p><p className="text-label-sm text-light-on-surface-variant">matching areas</p></div>
                </div>
                <p className="mt-3 text-label-sm text-light-on-surface-variant">Assessment run: <span className="font-mono break-all">{runId}</span></p>
                <p className="mt-2 text-label-sm text-light-on-surface-variant">Administrative names come from the Malawi COD-AB boundary dataset. A name indicates boundary overlap, not a parcel identity. These screening areas are not approved disposal sites.</p>
              </section>

              <nav aria-label="Suitability category" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                {CATEGORIES.map((item) => (
                  <Link key={item.name} to={candidateUrl(runId, item.name)} aria-current={category === item.name ? 'page' : undefined} className={`rounded-md border p-3 ${category === item.name ? 'border-light-primary bg-light-secondary-container' : 'border-light-outline-variant bg-white hover:bg-light-surface-container-low'}`}>
                    <span className="inline-flex items-center gap-2 font-label text-label-md"><span className="w-3 h-3 rounded-sm" style={{ background: item.color }} />{item.name}</span><span className="block mt-1 text-label-sm text-light-on-surface-variant">{item.range}</span>
                  </Link>
                ))}
              </nav>

              <section className="rounded-md border border-light-outline-variant bg-white p-5">
                <div className="grid grid-cols-1 md:grid-cols-[1fr_220px] gap-3">
                  <label className="text-label-sm text-light-on-surface-variant">Search geographic name or candidate ID<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search areas…" className="mt-1 w-full rounded border border-light-outline-variant px-3 py-2 text-body-md text-light-on-surface focus:outline-2 focus:outline-light-primary" /></label>
                  <label className="text-label-sm text-light-on-surface-variant">Sort results<select value={sortBy} onChange={(event) => setSortBy(event.target.value)} className="mt-1 w-full rounded border border-light-outline-variant px-3 py-2 text-body-md text-light-on-surface"><option value="score">Suitability score: highest first</option><option value="area">Polygon area: largest first</option></select></label>
                </div>
              </section>

              {results.candidate_areas?.status !== 'success' ? (
                <section role="alert" className="rounded-md border border-status-warning bg-white p-5">Candidate-area extraction was not successful for this assessment.</section>
              ) : results.candidate_areas?.schema_version !== 2 ? (
                <section className="rounded-md border border-status-warning bg-white p-5"><h2 className="font-headline text-title-md">This saved run uses an older area format</h2><p className="mt-2 text-body-sm text-light-on-surface-variant">Five-class polygons and criterion-level explanations were not saved for this assessment. Run a new assessment to generate the expanded geographic results.</p><Link to="/suitability-analysis" className="inline-flex mt-4 px-4 py-2 rounded bg-light-primary text-light-on-primary font-label">Locate a Site</Link></section>
              ) : categoryFeatures.length === 0 ? (
                <section className="rounded-md border border-light-outline-variant bg-white p-6"><h2 className="font-headline text-title-md">No matching areas</h2><p className="mt-2 text-body-sm text-light-on-surface-variant">No polygons in this category match the current search.</p></section>
              ) : (
                <ol className="space-y-3">
                  {categoryFeatures.map((candidate) => {
                    const properties = candidate.properties || {}
                    const expanded = expandedId === properties.candidate_id
                    const names = properties.geographic_names || []
                    return (
                      <li key={properties.candidate_id} className="rounded-md border border-light-outline-variant bg-white p-5">
                        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                          <div className="min-w-0">
                            <p className="text-label-sm text-light-on-surface-variant">{properties.candidate_id} · {properties.suitability_class}</p>
                            <h3 className="font-headline text-title-lg mt-1">{properties.geographic_name || 'No verified administrative overlap'}</h3>
                            <p className="text-body-sm text-light-on-surface-variant mt-1">{names.length > 1 ? `${names.length} intersecting administrative units recorded` : properties.geographic_name_type || 'Administrative name unavailable'}</p>
                          </div>
                          <div className="flex flex-wrap gap-x-6 gap-y-2">
                            <div><p className="font-headline text-title-md tabular-nums">{format(properties.mean_suitability_score)}<span className="text-body-sm text-light-on-surface-variant"> / 100</span></p><p className="text-label-sm text-light-on-surface-variant">Mean score</p></div>
                            <div><p className="font-headline text-title-md tabular-nums">{format(properties.area_ha)} ha</p><p className="text-label-sm text-light-on-surface-variant">Polygon area</p></div>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2 mt-4">
                          <button type="button" aria-expanded={expanded} onClick={() => setExpandedId(expanded ? null : properties.candidate_id)} className="px-3 py-2 rounded border border-light-outline-variant font-label text-label-sm hover:bg-light-surface-container-low">{expanded ? 'Hide details' : 'Why this score?'}</button>
                          <button type="button" onClick={() => locateCandidate(properties.candidate_id)} className="px-3 py-2 rounded bg-light-primary text-light-on-primary font-label text-label-sm">Locate on map</button>
                        </div>
                        {expanded && <CandidateDetails candidate={candidate} />}
                      </li>
                    )
                  })}
                </ol>
              )}

              <section className="rounded-md border border-light-outline-variant bg-light-surface-container-low p-5 text-body-sm text-light-on-surface-variant">
                <h2 className="font-headline text-title-md text-light-on-surface">What to do next</h2>
                <p className="mt-2">Review the criterion coverage, verify the administrative overlap against current local records, and carry out field checks and environmental assessment before considering any site proposal. The exclusion mask currently reports {format(results.exclusion_mask_excluded_cells, 0)} excluded grid units; a zero count means no grid units were excluded by this mask for this run.</p>
              </section>
            </>
          )}
        </main>
      </div>
    </div>
  )
}
