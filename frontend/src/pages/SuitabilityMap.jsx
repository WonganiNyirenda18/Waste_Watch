
import AppSidebar from '../components/AppSidebar'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  GeoJSON,
  MapContainer,
  TileLayer,
  useMap,
} from 'react-leaflet'
import L from 'leaflet'
import parseGeoraster from 'georaster'
import GeoRasterLayer from 'georaster-layer-for-leaflet'
import 'leaflet/dist/leaflet.css'

const PROFILE_LABELS = {
  balanced: 'Balanced',
  environmental: 'Environmental Priority',
  accessibility: 'Accessibility Priority',
  custom: 'Custom Weights',
}

const DEFAULT_WEIGHTS = {
  water: 35,
  residential: 30,
  roads: 10,
  population: 10,
  landuse: 15,
}

const BASEMAPS = {
  street: {
    label: 'Street View',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  },
  satellite: {
    label: 'Satellite View',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
  },
}

const CLASS_COLORS = {
  'Very High': '#166534',
  High: '#65a30d',
  Moderate: '#eab308',
  Low: '#f97316',
  'Very Low': '#dc2626',
}

const LEGEND_ITEMS = [
  { label: 'Very High', range: '80–100', meaning: 'High scores against the selected criteria; merits further investigation.', color: CLASS_COLORS['Very High'] },
  { label: 'High', range: '60–79', meaning: 'Relatively favourable screening scores.', color: CLASS_COLORS.High },
  { label: 'Moderate', range: '40–59', meaning: 'Mixed screening characteristics.', color: CLASS_COLORS.Moderate },
  { label: 'Low', range: '20–39', meaning: 'Less favourable screening scores.', color: CLASS_COLORS.Low },
  { label: 'Very Low', range: 'Below 20', meaning: 'The least favourable screening scores.', color: CLASS_COLORS['Very Low'] },
]

const CRITERIA_LABELS = {
  water: 'Distance from water bodies',
  residential: 'Distance from residential areas',
  roads: 'Road accessibility',
  population: 'Population density',
  landuse: 'Land use and land cover',
}

const API_BASE_URL = 'http://127.0.0.1:5000'

function formatNumber(value, decimals = 0) {
  if (value === undefined || value === null || Number.isNaN(Number(value))) {
    return '—'
  }

  return Number(value).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
}

function addCandidatePopup(feature, layer) {
  const properties = feature.properties || {}
  const content = document.createElement('div')
  const heading = document.createElement('strong')
  heading.textContent = properties.geographic_name
    ? `${properties.geographic_name} · ${properties.candidate_id}`
    : properties.candidate_id || 'Candidate area'
  content.appendChild(heading)

  const details = [
    `Suitability class: ${properties.suitability_class || 'Unavailable'}`,
    `Area: ${formatNumber(properties.area_ha, 2)} ha`,
    `Total contributing grid units: ${formatNumber(properties.total_contributing_cells)}`,
    `High cells: ${formatNumber(properties.high_cells)}`,
    `Very High cells: ${formatNumber(properties.very_high_cells)}`,
    `Mean suitability score: ${formatNumber(properties.mean_suitability_score, 2)} / 100`,
    `Profile: ${PROFILE_LABELS[properties.analysis_profile] || properties.analysis_profile || 'Unavailable'}`,
  ]
  for (const detail of details) {
    const line = document.createElement('div')
    line.textContent = detail
    content.appendChild(line)
  }

  const names = properties.geographic_names || []
  if (names.length) {
    const nameHeading = document.createElement('div')
    nameHeading.textContent = 'Geographic areas and overlap:'
    nameHeading.style.marginTop = '6px'
    content.appendChild(nameHeading)
    for (const name of names) {
      const line = document.createElement('div')
      line.textContent = `${name.name} (${name.type}) · ${formatNumber(name.overlap_percent, 1)}%`
      content.appendChild(line)
    }
  }

  if (properties.geographic_data_source) {
    const source = document.createElement('div')
    source.textContent = `Name source: ${properties.geographic_data_source}`
    source.style.marginTop = '6px'
    content.appendChild(source)
  }
  layer.bindPopup(content)
}

function candidateStyle(feature, focusCandidateId) {
  const properties = feature?.properties || {}
  const color = CLASS_COLORS[properties.suitability_class] || '#0f172a'
  const isFocused = properties.candidate_id === focusCandidateId
  return {
    color: isFocused ? '#0f172a' : color,
    weight: isFocused ? 4 : 1.5,
    opacity: 0.95,
    fillColor: isFocused ? '#38bdf8' : color,
    fillOpacity: isFocused ? 0.38 : 0.08,
  }
}

function FocusCandidate({ candidate }) {
  const map = useMap()
  const candidateId = candidate?.properties?.candidate_id

  useEffect(() => {
    if (!candidate?.geometry) return
    const bounds = L.geoJSON(candidate).getBounds()
    if (!bounds.isValid()) return
    map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 })
    map.eachLayer((layer) => {
      if (typeof layer.eachLayer !== 'function') return
      layer.eachLayer((featureLayer) => {
        if (featureLayer.feature?.properties?.candidate_id === candidateId) {
          featureLayer.openPopup()
        }
      })
    })
  }, [map, candidate, candidateId])

  return null
}

/*
 * Loads the actual classification GeoTIFF generated
 * by the Flask GIS backend and displays it on Leaflet.
 *
 * Confirmed raster values:
 * 1 = Very Low
 * 2 = Low
 * 3 = Moderate
 * 4 = High
 * 5 = Very High
 * 0 = NoData (transparent)
 */
function RasterOverlay({ rasterUrl, onStatusChange, focusCandidateId }) {
  const map = useMap()
  const focusCandidateIdRef = useRef(focusCandidateId)

  useEffect(() => {
    focusCandidateIdRef.current = focusCandidateId
  }, [focusCandidateId])

  useEffect(() => {
    if (!rasterUrl) {
      onStatusChange('No classification raster was returned by the API.')
      return
    }

    let rasterLayer = null
    let cancelled = false

    const controller = new AbortController()

    async function loadRaster() {
      try {
        onStatusChange('Loading suitability raster...')

        const response = await fetch(rasterUrl, {
          signal: controller.signal,
        })

        if (!response.ok) {
          throw new Error(
            `Could not download the raster. HTTP ${response.status}`,
          )
        }

        const arrayBuffer = await response.arrayBuffer()

        if (cancelled) return

        const georaster = await parseGeoraster(arrayBuffer)

        if (cancelled) return

        // Exact classification values confirmed from the GeoTIFF.
        const classValueColors = {
          1: CLASS_COLORS['Very Low'],
          2: CLASS_COLORS.Low,
          3: CLASS_COLORS.Moderate,
          4: CLASS_COLORS.High,
          5: CLASS_COLORS['Very High'],
        }

        const colorPixel = (values) => {
          const value = values?.[0]

          if (
            value === null ||
            value === undefined ||
            !Number.isFinite(Number(value))
          ) {
            return null
          }

          const numericValue = Number(value)

          // Zero is the NoData value in the classification raster.
          if (
            numericValue === 0 ||
            numericValue === Number(georaster.noDataValue)
          ) {
            return null
          }

          // Return the colour matching the exact raster class.
          return classValueColors[numericValue] || null
        }

        rasterLayer = new GeoRasterLayer({
          georaster,
          opacity: 0.78,
          resolution: 256,
          pixelValuesToColorFn: colorPixel,
        })

        rasterLayer.addTo(map)

        const bounds = rasterLayer.getBounds()

        if (!focusCandidateIdRef.current && bounds && bounds.isValid()) {
          map.fitBounds(bounds, {
            padding: [25, 25],
            maxZoom: 14,
          })
        }

        if (!cancelled) {
          onStatusChange('Raster displayed successfully.')
        }
      } catch (error) {
        if (error.name === 'AbortError' || cancelled) return

        console.error('Raster loading error:', error)

        onStatusChange(
          error.message || 'Unable to display the suitability raster.',
        )
      }
    }

    loadRaster()

    return () => {
      cancelled = true
      controller.abort()

      if (rasterLayer && map.hasLayer(rasterLayer)) {
        map.removeLayer(rasterLayer)
      }
    }
  }, [map, rasterUrl, onStatusChange])

  return null
}

function SuitabilityMapViewer({ rasterUrl, candidateAreas, showCandidates, focusCandidateId }) {
  const [rasterStatus, setRasterStatus] = useState('Preparing map...')
  const [basemap, setBasemap] = useState('street')

  const isLoaded = rasterStatus === 'Raster displayed successfully.'

  const hasError =
    rasterStatus !== 'Preparing map...' &&
    rasterStatus !== 'Loading suitability raster...' &&
    !isLoaded

  return (
    <div className="relative w-full h-[520px] bg-slate-100">
      <MapContainer
        center={[-13.9833, 33.7833]}
        zoom={11}
        scrollWheelZoom
        zoomControl
        className="w-full h-full z-0"
      >
        <TileLayer {...BASEMAPS[basemap]} />

        <RasterOverlay
          rasterUrl={rasterUrl}
          onStatusChange={setRasterStatus}
          focusCandidateId={focusCandidateId}
        />

        {showCandidates && candidateAreas?.features?.length > 0 && (
          <GeoJSON
            key={candidateAreas.features[0]?.properties?.analysis_run_id || candidateAreas.features.length}
            data={candidateAreas}
            style={(feature) => candidateStyle(feature, focusCandidateId)}
            onEachFeature={addCandidatePopup}
          />
        )}
        {showCandidates && focusCandidateId && (
          <FocusCandidate candidate={candidateAreas?.features?.find((feature) => feature.properties?.candidate_id === focusCandidateId)} />
        )}
      </MapContainer>

      <div
        role="group"
        aria-label="Choose map view"
        className="absolute left-3 top-[76px] z-[500] flex rounded-lg bg-white p-1 shadow-lg ring-1 ring-slate-900/10"
      >
        {Object.entries(BASEMAPS).map(([view, option]) => {
          const isActive = basemap === view
          return (
            <button
              key={view}
              type="button"
              aria-pressed={isActive}
              onClick={() => setBasemap(view)}
              className={`min-h-10 rounded-md px-3 text-label-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 ${isActive ? 'bg-sky-800 text-white shadow-sm' : 'text-slate-700 hover:bg-slate-100'}`}
            >
              {option.label}
            </button>
          )
        })}
      </div>

      {!isLoaded && (
        <div className="absolute inset-0 z-[500] flex items-center justify-center pointer-events-none">
          <div className="bg-white rounded-lg shadow-lg border border-slate-200 p-5 max-w-sm mx-4 text-center">
            <span className="material-symbols-outlined text-3xl text-light-primary">
              {hasError ? 'error' : 'map'}
            </span>

            <p className="font-label text-label-lg mt-2">
              {hasError ? 'Map loading problem' : 'Loading GIS map'}
            </p>

            <p className="text-body-sm text-slate-600 mt-1">
              {rasterStatus}
            </p>
          </div>
        </div>
      )}

      {isLoaded && (
        <div className="absolute top-3 right-3 z-[500] bg-white/95 shadow rounded px-3 py-2 text-label-sm text-green-800 pointer-events-none">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-green-600" />
            Assessment layer displayed
          </span>
        </div>
      )}
    </div>
  )
}

export default function SuitabilityMap() {
  const location = useLocation()
  const query = new URLSearchParams(location.search)
  const requestedRunId = query.get('run_id')
  const focusCandidateId = query.get('candidate_id')
  const [savedLatest, setSavedLatest] = useState(null)
  const [latestStatus, setLatestStatus] = useState(location.state?.results ? 'ready' : 'loading')
  const [latestError, setLatestError] = useState('')
  const [showCandidates, setShowCandidates] = useState(true)

  useEffect(() => {
    const navigationResults = location.state?.results
    if (navigationResults && (!requestedRunId || navigationResults.analysis_run_id === requestedRunId)) {
      return undefined
    }

    const controller = new AbortController()
    async function loadLatest() {
      setSavedLatest(null)
      setLatestStatus('loading')
      try {
        const endpoint = requestedRunId
          ? `${API_BASE_URL}/api/analysis/runs/${encodeURIComponent(requestedRunId)}`
          : `${API_BASE_URL}/api/analysis/latest`
        const response = await fetch(endpoint, {
          signal: controller.signal,
          cache: 'no-store',
        })
        const data = await response.json()
        if (!response.ok || data.status !== 'success') {
          throw new Error(data.message || 'Could not retrieve saved assessment results.')
        }
        const record = data.analysis || data.latest || null
        if (requestedRunId && record?.results?.analysis_run_id !== requestedRunId) {
          throw new Error('The saved assessment identifier does not match this map request.')
        }
        setSavedLatest(record)
        setLatestStatus(record?.results ? 'ready' : 'empty')
      } catch (error) {
        if (error.name === 'AbortError') return
        setLatestError(error.message || 'Could not connect to the WasteWatch service.')
        setLatestStatus('error')
      }
    }
    loadLatest()
    return () => controller.abort()
  }, [location.state, requestedRunId])

  const stateResults = location.state?.results
  const results = (stateResults && (!requestedRunId || stateResults.analysis_run_id === requestedRunId))
    ? stateResults
    : latestStatus === 'ready' ? savedLatest?.results : null

  const activeProfile =
    results?.profile || location.state?.profile || 'environmental'

  const profileLabel =
    PROFILE_LABELS[activeProfile] || 'Analysis Profile'

  const weights =
    results?.weights || location.state?.weights || DEFAULT_WEIGHTS

  const statistics = results?.statistics || {}
  const classificationCounts = results?.classification_counts || {}
  const outputs = results?.outputs || {}
  const candidateResult = results?.candidate_areas
  const candidateCollection = useMemo(
    () => candidateResult?.status === 'success'
      ? { type: 'FeatureCollection', features: candidateResult.features || [] }
      : null,
    [candidateResult],
  )
  const candidateSummary = candidateResult?.summary

  const hasResults = Boolean(results)

  const classCounts = LEGEND_ITEMS.map((item) => ({
    ...item,
    count: Number(classificationCounts[item.label] || 0),
  }))

  const totalClassifiedCells = classCounts.reduce((sum, item) => sum + item.count, 0)

  const rasterUrl =
    outputs.classification_raster || outputs.suitability_raster || ''

  const rasterOutputs = [
    {
      key: 'classification_raster',
      label: 'Classification Raster',
      tag: '5-Class',
      description: 'Suitability classification GeoTIFF.',
    },
    {
      key: 'suitability_raster',
      label: 'Suitability Raster',
      tag: '0–100',
      description: 'Continuous suitability scores GeoTIFF.',
    },
    {
      key: 'missing_landuse_mask',
      label: 'Missing Land-Use Mask',
      tag: 'Mask',
      description: 'Identifies cells without land-use data.',
    },
  ]

  const weightEntries = Object.entries(CRITERIA_LABELS)

  if (!hasResults) {
    return (
      <div className="min-h-screen flex flex-col lg:flex-row bg-light-surface text-light-on-surface font-body antialiased">
        <AppSidebar />

        <main className="flex-1 p-6 lg:p-10 flex items-center justify-center">
          <section className="max-w-lg w-full bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-8 text-center">
            <span className="material-symbols-outlined text-4xl text-light-primary">
              analytics
            </span>

            <h1 className="font-headline text-headline-sm mt-3">
              {latestStatus === 'loading' ? 'Retrieving saved assessment' : latestStatus === 'error' ? 'Assessment results unavailable' : 'No assessment results yet'}
            </h1>

            <p className="text-body-sm text-light-on-surface-variant mt-3">
              {latestStatus === 'loading'
                ? 'Checking the backend for the latest saved results.'
                : latestStatus === 'error'
                  ? `${latestError} The map is not showing stale results.`
                  : 'Run an assessment to view its score distribution, criteria, map overlay and downloadable outputs. Results are screening information and do not approve a disposal site.'}
            </p>

            <Link
              to="/suitability-analysis"
              className="inline-flex items-center justify-center gap-2 mt-6 px-5 py-3 rounded bg-light-primary text-light-on-primary font-label"
            >
              <span className="material-symbols-outlined">tune</span>
              {latestStatus === 'error' ? 'Try again' : 'Locate a Site'}
            </Link>
          </section>
        </main>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-light-surface text-light-on-surface font-body antialiased">
      {/* Sidebar */}
      <AppSidebar />

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-light-surface-container-lowest border-b border-light-outline-variant px-6 py-4 flex flex-wrap items-center justify-between gap-gutter-md">
          <div className="flex flex-wrap items-center gap-gutter-md">
            <h1 className="font-headline text-headline-md text-light-on-surface">
              Assessment results
            </h1>

            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-light-secondary-container text-light-on-secondary-container font-label text-label-md">
                    Profile: {profileLabel}
            </span>
          </div>

          <Link
            to="/suitability-analysis"
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded bg-light-surface-container-lowest text-light-primary border border-light-outline-variant font-label text-label-lg hover:bg-light-surface-container-low"
          >
            <span className="material-symbols-outlined text-[18px]">
              tune
            </span>
            Adjust Weights
          </Link>
        </header>

        <main className="flex-1 px-4 py-5 sm:px-6 lg:px-8 flex flex-col gap-6 max-w-7xl w-full mx-auto">
          {/* A short, decision-ready summary */}
          <section aria-label="Assessment overview" className="rounded-xl bg-white px-5 py-4 shadow-sm ring-1 ring-slate-200">
            <div className="flex flex-wrap items-start justify-between gap-5">
              <div className="min-w-0">
                <p className="text-label-sm font-semibold uppercase tracking-wide text-emerald-800">Suitability assessment ? Lilongwe City</p>
                <h1 className="mt-1 font-headline text-title-lg text-slate-900">Results at a glance</h1>
                <p className="mt-2 max-w-3xl text-body-sm leading-6 text-slate-600">Higher scores mean an area performed more favourably against the selected criteria. These results are an early screening guide and do not approve a disposal site.</p>
              </div>
              <Link to="/suitability-analysis" className="inline-flex shrink-0 items-center gap-2 rounded-md bg-emerald-800 px-4 py-2.5 font-label text-label-md text-white hover:bg-emerald-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800">
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">tune</span>Adjust assessment
              </Link>
            </div>
            <dl className="mt-5 grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 sm:grid-cols-3">
              <div><dt className="text-label-sm text-slate-500">Assessment profile</dt><dd className="mt-1 font-label text-label-lg text-slate-900">{profileLabel}</dd></div>
              <div><dt className="text-label-sm text-slate-500">Average suitability score</dt><dd className="mt-1 font-headline text-headline-sm tabular-nums text-emerald-900">{formatNumber(statistics.mean_score, 2)} <span className="font-body text-body-sm text-slate-500">/ 100</span></dd></div>
              <div><dt className="text-label-sm text-slate-500">Grid units assessed</dt><dd className="mt-1 font-headline text-headline-sm tabular-nums text-slate-900">{formatNumber(results.valid_cells)}</dd></div>
            </dl>
          </section>

          {/* Keep important data limitations visible without letting them dominate. */}
          <section aria-label="Important data limitations" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-amber-950">
              <span className="material-symbols-outlined mt-0.5 text-amber-700" aria-hidden="true">warning</span>
              <p className="text-body-sm"><strong>Land-use coverage:</strong> {formatNumber(results.missing_landuse_cells, 0)} assessed grid units have missing land-use information.</p>
            </div>
            <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-amber-950">
              <span className="material-symbols-outlined mt-0.5 text-amber-700" aria-hidden="true">warning</span>
              <p className="text-body-sm"><strong>Existing-site check:</strong> {formatNumber(results.exclusion_mask_excluded_cells, 0)} grid units were excluded. The current exclusion mask is unverified and reports zero exclusions.</p>
            </div>
          </section>

          {/* The map is the main workspace. */}
          <section aria-label="Lilongwe City suitability map" className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
              <div>
                <h2 className="font-headline text-title-md text-slate-900">Explore the suitability map</h2>
                <p className="mt-1 text-body-sm text-slate-600">Use the map to compare screening results across Lilongwe City.</p>
              </div>
              <label className="inline-flex min-h-10 items-center gap-2 rounded-md px-2 text-label-md text-slate-800 cursor-pointer">
                <input type="checkbox" checked={showCandidates} onChange={(event) => setShowCandidates(event.target.checked)} disabled={!candidateCollection?.features?.length} className="h-4 w-4 accent-emerald-800" />
                Show potential area outlines
              </label>
            </div>
            <SuitabilityMapViewer rasterUrl={rasterUrl} candidateAreas={candidateCollection} showCandidates={showCandidates} focusCandidateId={focusCandidateId} />
            <div className="border-t border-slate-200 px-4 py-4 sm:px-5">
              <h3 className="font-label text-label-md text-slate-900">Map key</h3>
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-body-sm text-slate-700">
                {LEGEND_ITEMS.map((item) => <span key={item.label} className="inline-flex items-center gap-2"><span className="h-3.5 w-3.5 rounded-sm" style={{ backgroundColor: item.color }} />{item.label}</span>)}
                <span className="inline-flex items-center gap-2"><span className="h-3.5 w-3.5 rounded-sm border-2 border-slate-900 bg-sky-300/50" />Potential area boundary</span>
              </div>
              <p className="mt-3 text-body-sm leading-5 text-slate-600">High and Very High areas may be worth investigating further. They are preliminary screening results, not approved disposal sites.</p>
            </div>
          </section>

          {/* The five groups keep stronger preliminary results first while retaining all classes. */}
          <section aria-labelledby="potential-areas-title" className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:p-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-label-sm font-semibold uppercase tracking-wide text-emerald-800">Follow-up screening</p>
                <h2 id="potential-areas-title" className="mt-1 font-headline text-headline-sm text-slate-900">Potential areas to investigate</h2>
                <p className="mt-1 max-w-3xl text-body-sm text-slate-600">Names refer to administrative boundary overlaps, not exact parcels. Review these areas in the field before any planning decision.</p>
              </div>
              {candidateSummary && <p className="text-label-sm tabular-nums text-slate-600">{formatNumber(candidateSummary.candidate_count)} areas ? {formatNumber(candidateSummary.combined_area_ha, 2)} ha combined</p>}
            </div>
            {candidateResult?.status === 'success' && candidateCollection?.features?.length ? (
              <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
                {LEGEND_ITEMS.map((category) => {
                  const entries = candidateCollection.features
                    .filter((feature) => feature.properties?.suitability_class === category.label)
                    .sort((left, right) => Number(right.properties?.mean_suitability_score || 0) - Number(left.properties?.mean_suitability_score || 0))
                  const listUrl = `/candidate-areas?run_id=${encodeURIComponent(results.analysis_run_id)}&category=${encodeURIComponent(category.label)}`
                  const isPriority = category.label === 'Very High' || category.label === 'High'
                  return (
                    <article key={category.label} className={`rounded-lg p-4 ${isPriority ? 'border border-emerald-200 bg-emerald-50/60' : 'border border-slate-200 bg-slate-50/60'}`}>
                      <header className="flex items-center justify-between gap-3">
                        <h3 className="inline-flex items-center gap-2 font-label text-label-lg text-slate-900"><span className="h-3 w-3 rounded-sm" style={{ backgroundColor: category.color }} />{category.label}{isPriority && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-label-sm text-emerald-900">Review first</span>}</h3>
                        <span className="text-label-sm tabular-nums text-slate-600">{entries.length} areas</span>
                      </header>
                      {entries.length ? <ul className="mt-3 divide-y divide-slate-200">
                        {entries.slice(0, 3).map((feature) => {
                          const properties = feature.properties || {}
                          const mapUrl = `/suitability-map?run_id=${encodeURIComponent(results.analysis_run_id)}&candidate_id=${encodeURIComponent(properties.candidate_id)}`
                          return <li key={properties.candidate_id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                            <div className="min-w-0"><p className="truncate font-label text-label-md text-slate-900">{properties.geographic_name || 'Name unavailable'}</p><p className="text-label-sm text-slate-600">Reference: {properties.candidate_id}</p><p className="mt-1 text-body-sm tabular-nums text-slate-700">Average score {formatNumber(properties.mean_suitability_score, 2)} / 100 <span className="text-slate-400">&middot;</span> {formatNumber(properties.area_ha, 2)} ha</p></div>
                            <Link to={mapUrl} className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-md border border-emerald-800 px-3 py-2 font-label text-label-sm text-emerald-900 hover:bg-emerald-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"><span className="material-symbols-outlined text-[18px]" aria-hidden="true">my_location</span>Locate on map</Link>
                          </li>
                        })}
                      </ul> : <p className="mt-3 text-body-sm text-slate-600">No areas were identified in this class for this assessment.</p>}
                      {entries.length > 3 && <Link to={listUrl} className="mt-3 inline-flex min-h-10 items-center font-label text-label-sm text-emerald-900 underline">View all {entries.length} {category.label} areas</Link>}
                    </article>
                  )
                })}
              </div>
            ) : (
              <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-body-sm text-slate-700">
                {candidateResult?.status === 'failed'
                  ? `Potential areas could not be prepared: ${candidateResult.message || 'the area extraction did not complete.'}`
                  : candidateResult?.status === 'success'
                    ? 'No potential areas were identified in this assessment.'
                    : 'Potential areas were not included in this saved assessment. Run a new assessment to generate them.'}
                {candidateResult?.status !== 'success' && <Link to="/suitability-analysis" className="ml-2 font-label text-emerald-900 underline">Run an assessment</Link>}
              </div>
            )}
            <p className="mt-4 border-t border-slate-200 pt-3 text-label-sm text-slate-600">Areas are preliminary screening outputs. Geographic labels show boundary overlap, not parcel addresses. They are not confirmed or approved disposal sites.</p>
          </section>

          {/* Secondary methodology, data checks, provenance and files. */}
          <details className="group rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-4 font-label text-label-lg text-slate-900 sm:px-5 [&::-webkit-details-marker]:hidden">
              <span className="inline-flex items-center gap-2"><span className="material-symbols-outlined text-emerald-800" aria-hidden="true">fact_check</span>Assessment details, data quality and downloads</span>
              <span className="material-symbols-outlined text-slate-500 transition-transform group-open:rotate-180" aria-hidden="true">expand_more</span>
            </summary>
            <div className="grid grid-cols-1 gap-5 border-t border-slate-200 p-4 lg:grid-cols-2 sm:p-5">
              <section aria-labelledby="criteria-title">
                <h3 id="criteria-title" className="font-headline text-title-md text-slate-900">Selected criteria and weights</h3>
                <p className="mt-1 text-body-sm text-slate-600">The assessment combines these criteria using the {profileLabel} profile.</p>
                <div className="mt-4 space-y-3">{weightEntries.map(([key, label]) => <div key={key}>
                  <div className="flex justify-between gap-3 text-body-sm"><span>{label}</span><strong className="tabular-nums">{formatNumber(weights[key])}%</strong></div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-800" style={{ width: `${Math.max(0, Math.min(100, Number(weights[key] || 0)))}%` }} /></div>
                </div>)}</div>
                <p className="mt-3 text-label-sm text-slate-600">Combined weight: {formatNumber(Object.values(weights).reduce((sum, value) => sum + Number(value || 0), 0))}%</p>
              </section>

              <section aria-labelledby="distribution-title">
                <h3 id="distribution-title" className="font-headline text-title-md text-slate-900">Results by suitability class</h3>
                <p className="mt-1 text-body-sm text-slate-600">Share of the {formatNumber(totalClassifiedCells)} classified grid units.</p>
                <div className="mt-4 space-y-3">{classCounts.map((item) => {
                  const percentage = totalClassifiedCells > 0 ? (item.count / totalClassifiedCells) * 100 : 0
                  return <div key={item.label}>
                    <div className="flex justify-between gap-3 text-body-sm"><span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: item.color }} />{item.label} ({item.range})</span><span className="tabular-nums text-slate-600">{formatNumber(item.count)} ? {formatNumber(percentage, 1)}%</span></div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full" style={{ width: `${percentage}%`, backgroundColor: item.color }} /></div>
                  </div>
                })}</div>
              </section>

              <section aria-labelledby="quality-title" className="lg:col-span-2">
                <h3 id="quality-title" className="font-headline text-title-md text-slate-900">Data quality and limitations</h3>
                <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-4"><h4 className="font-label text-label-md text-amber-950">Land-use data coverage</h4><p className="mt-1 text-body-sm text-amber-950">{formatNumber(results.missing_landuse_cells, 0)} assessed grid units have missing land-use information. Scores may still use other available criteria for those units.</p></div>
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-4"><h4 className="font-label text-label-md text-amber-950">Existing disposal-site exclusion</h4><p className="mt-1 text-body-sm text-amber-950">The current exclusion mask reports {formatNumber(results.exclusion_mask_excluded_cells, 0)} excluded grid units (zero in the current mask). Its use of verified existing disposal-site boundaries has not been confirmed.</p></div>
                </div>
                {candidateResult?.naming_status && <p className="mt-3 text-body-sm text-slate-600">Area names: {candidateResult.naming_status} Geographic names come from administrative boundary overlap and are not exact parcel addresses.</p>}
                {candidateResult?.geographic_data_source_url && <p className="mt-2 text-body-sm">Boundary source: <a className="text-emerald-900 underline" href={candidateResult.geographic_data_source_url} target="_blank" rel="noreferrer">OCHA / HDX COD-AB administrative boundaries</a></p>}
                {results.analysis_run_id && <p className="mt-2 text-label-sm text-slate-500">Assessment run reference: <span className="break-all font-mono">{results.analysis_run_id}</span></p>}
              </section>

              <section aria-labelledby="downloads-title" className="lg:col-span-2">
                <h3 id="downloads-title" className="font-headline text-title-md text-slate-900">Download assessment files</h3>
                <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">{rasterOutputs.map((raster) => {
                  const downloadUrl = outputs[raster.key]
                  const label = raster.key === 'classification_raster' ? 'Suitability map data' : raster.key === 'suitability_raster' ? 'Continuous suitability scores' : 'Missing land-use mask'
                  return <div key={raster.key} className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 p-4">
                    <div><p className="font-label text-label-md text-slate-900">{label}</p><p className="mt-1 text-body-sm text-slate-600">{raster.description}</p></div>
                    {downloadUrl ? <a href={downloadUrl} download className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-emerald-800 px-3 py-2 font-label text-label-sm text-white hover:bg-emerald-900"><span className="material-symbols-outlined text-[18px]" aria-hidden="true">download</span>Download GeoTIFF</a> : <p className="text-label-sm text-slate-500">File unavailable</p>}
                  </div>
                })}</div>
              </section>
            </div>
          </details>

          <section className="rounded-xl bg-slate-50 px-4 py-4 sm:px-5">
            <h2 className="font-headline text-title-md text-slate-900">What to do next</h2>
            <p className="mt-1 text-body-sm leading-6 text-slate-600">Use High and Very High areas as a starting point for review. Confirm the data, check site conditions in the field, and complete environmental, planning and regulatory reviews before considering any site.</p>
          </section>

          <div className="flex justify-end">
            <Link to="/suitability-analysis" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-emerald-800 px-5 py-3 font-label text-label-md text-white hover:bg-emerald-900">
              <span className="material-symbols-outlined" aria-hidden="true">tune</span>Run another assessment
            </Link>
          </div>
        </main>
      </div>
    </div>
  )
}
