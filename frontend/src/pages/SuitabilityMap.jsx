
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
        <aside className="w-full lg:w-64 shrink-0 bg-light-surface-container-low border-b lg:border-b-0 lg:border-r border-light-outline-variant p-6">
          <div className="flex items-center gap-gutter-md mb-8">
            <div className="w-10 h-10 rounded bg-light-primary text-light-on-primary flex items-center justify-center">
              <span className="material-symbols-outlined">recycling</span>
            </div>

            <div>
              <p className="font-headline text-title-md">WasteWatch GIS</p>
              <p className="text-body-sm text-light-on-surface-variant">
                Lilongwe City Council
              </p>
            </div>
          </div>

          <Link to="/" className="block py-2 text-light-on-surface-variant">
            Overview
          </Link>

          <Link
            to="/suitability-analysis"
            className="block py-2 text-light-on-surface-variant"
          >
            Locate a Site
          </Link>
          <Link to="/suitability-map" aria-current="page" className="block py-2 text-light-on-surface-variant">
            Map Explorer
          </Link>
        </aside>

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
      <aside className="w-full lg:w-64 shrink-0 bg-light-surface-container-low border-b lg:border-b-0 lg:border-r border-light-outline-variant flex flex-col justify-between">
        <div className="p-6 flex flex-col gap-gutter-lg">
          <div className="flex items-center gap-gutter-md">
            <div className="w-10 h-10 rounded bg-light-primary text-light-on-primary flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[22px]">
                recycling
              </span>
            </div>

            <div>
              <p className="font-headline text-title-md text-light-on-surface">
                WasteWatch GIS
              </p>
              <p className="text-body-sm text-light-on-surface-variant">
                Lilongwe City Council
              </p>
            </div>
          </div>

          <nav
            aria-label="Primary navigation"
            className="flex flex-col gap-gutter-xs"
          >
            <Link
              to="/"
              className="flex items-center gap-gutter-md px-3 py-2.5 rounded text-light-on-surface-variant hover:bg-light-surface-container font-label text-label-lg"
            >
              <span className="material-symbols-outlined text-[20px]">
                dashboard
              </span>
              Overview
            </Link>

            <Link
              to="/suitability-analysis"
              className="flex items-center gap-gutter-md px-3 py-2.5 rounded text-light-on-surface-variant hover:bg-light-surface-container font-label text-label-lg"
            >
              <span className="material-symbols-outlined text-[20px]">
                tune
              </span>
                    Locate a Site
            </Link>

            <Link
              to="/suitability-map"
              aria-current="page"
              className="flex items-center gap-gutter-md px-3 py-2.5 rounded bg-light-secondary-container text-light-on-secondary-container font-label text-label-lg"
            >
              <span
                className="material-symbols-outlined text-[20px]"
                style={{ fontVariationSettings: "'FILL' 1" }}
              >
                map
              </span>
              Map Explorer
            </Link>
          </nav>
        </div>
      </aside>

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

        <main className="flex-1 p-6 lg:p-8 flex flex-col gap-gutter-lg max-w-7xl w-full mx-auto">
          <section aria-label="Assessment overview" className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 lg:p-7">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-gutter-lg items-center">
              <div className="md:col-span-4">
                <p className="text-label-md text-light-primary">OVERALL SUITABILITY ASSESSMENT</p>
                <p className="font-headline text-display-lg text-light-primary tabular-nums mt-2">{formatNumber(statistics.mean_score, 2)}<span className="text-headline-sm text-light-on-surface-variant font-body"> / 100</span></p>
                <p className="text-body-sm text-light-on-surface-variant mt-2">Mean score across the assessed study area.</p>
              </div>
              <div className="md:col-span-8 md:border-l md:border-light-outline-variant md:pl-7">
                <h2 className="font-headline text-headline-sm">How to read this assessment</h2>
                <p className="text-body-md text-light-on-surface-variant mt-2">The score summarises how the study area performed against the selected criteria and weights. Higher scores indicate more favourable results within this screening model. They are an early planning signal, not a site recommendation or approval.</p>
                <div className="flex flex-wrap gap-2 mt-4">
                  <span className="px-3 py-1.5 rounded-full bg-light-secondary-container text-light-on-secondary-container font-label text-label-md">{profileLabel} profile</span>
                  <span className="px-3 py-1.5 rounded-full bg-light-surface-container text-light-on-surface-variant font-label text-label-md">{formatNumber(results.valid_cells)} analysis grid units assessed</span>
                </div>
              </div>
            </div>
          </section>

          {/* Map and Inspector */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-start">
            <section
              aria-label="Lilongwe City suitability map"
              className="lg:col-span-8 bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden flex flex-col"
            >
              <div className="px-4 py-3 bg-light-surface-container-low border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-headline text-title-md">
                    Lilongwe City Study Area
                  </h2>

                  <p className="text-body-sm text-light-on-surface-variant">
                    Suitability screening overlay over the selected street or satellite basemap
                  </p>
                </div>

                <label className="inline-flex items-center gap-2 text-label-md text-light-on-surface cursor-pointer">
                  <input type="checkbox" checked={showCandidates} onChange={(event) => setShowCandidates(event.target.checked)} disabled={!candidateCollection?.features?.length} className="accent-sky-700" />
                  Candidate areas
                </label>
              </div>

              <SuitabilityMapViewer rasterUrl={rasterUrl} candidateAreas={candidateCollection} showCandidates={showCandidates} focusCandidateId={focusCandidateId} />

              {/* Legend */}
              <div className="p-4 border-t border-light-outline-variant">
                <h3 className="font-label text-label-md mb-1">Map guide</h3>
                <div className="flex flex-wrap gap-4 mt-3 text-body-sm">
                  <span className="inline-flex items-center gap-2"><span className="w-3.5 h-3.5 rounded-sm" style={{ backgroundColor: CLASS_COLORS['Very High'] }} />Very High (80–100)</span>
                  <span className="inline-flex items-center gap-2"><span className="w-3.5 h-3.5 rounded-sm" style={{ backgroundColor: CLASS_COLORS.High }} />High (60–79)</span>
                  <span className="inline-flex items-center gap-2"><span className="w-3.5 h-3.5 rounded-sm" style={{ backgroundColor: CLASS_COLORS.Moderate }} />Moderate (40–59)</span>
                  <span className="inline-flex items-center gap-2"><span className="w-3.5 h-3.5 rounded-sm" style={{ backgroundColor: CLASS_COLORS.Low }} />Low (20–39)</span>
                  <span className="inline-flex items-center gap-2"><span className="w-3.5 h-3.5 rounded-sm" style={{ backgroundColor: CLASS_COLORS['Very Low'] }} />Very Low (below 20)</span>
                  <span className="inline-flex items-center gap-2"><span className="w-3.5 h-3.5 border-2 border-slate-900 bg-sky-300/50" />Candidate boundary</span>
                </div>
                <p className="text-body-sm text-light-on-surface-variant mt-3">Raster colours show model classes. Outlines show connected polygons by class; High and Very High areas are the strongest preliminary screening candidates. These areas need field verification and environmental assessment and are not approved sites.</p>
              </div>
            </section>

            {/* Right Inspector */}
            <aside className="lg:col-span-4 flex flex-col gap-gutter-lg">
              <article className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-5 flex flex-col gap-gutter-sm">
                <h2 className="font-headline text-title-md">Candidate area summary</h2>
                {candidateSummary ? (
                  <>
                    <p className="font-headline text-headline-sm text-light-primary tabular-nums">
                      {formatNumber(candidateSummary.candidate_count)} areas · {formatNumber(candidateSummary.combined_area_ha, 2)} ha combined
                    </p>
                    <p className="text-body-sm text-light-on-surface-variant">Separate connected polygons from the classification raster, grouped by the five suitability classes. No minimum area filter was applied.</p>
                    <p className="text-label-sm text-light-on-surface-variant">{candidateResult.naming_status}</p>
                    {candidateResult.geographic_data_source_url && (
                      <a className="text-label-sm text-light-primary underline" href={candidateResult.geographic_data_source_url} target="_blank" rel="noreferrer">Boundary source: OCHA / HDX COD-AB</a>
                    )}
                  </>
                ) : candidateResult?.status === 'failed' ? (
                  <p role="status" className="text-body-sm text-status-warning">{candidateResult.message || 'Candidate extraction failed for this assessment. Suitability results remain available.'}</p>
                ) : (
                  <p className="text-body-sm text-light-on-surface-variant">Candidate extraction was not included in this saved assessment. Run the analysis again to generate candidate areas.</p>
                )}
                <p className="text-label-sm text-light-on-surface-variant pt-2 border-t border-light-outline-variant">These are preliminary screening areas, not verified or approved disposal sites.</p>
              </article>

              {/* Class Counts */}
              <article className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-5 flex flex-col gap-gutter-md">
                <header className="flex items-center justify-between gap-2">
                  <h2 className="font-headline text-title-md">
                    Distribution by class
                  </h2>

                  <span className="font-mono text-mono-sm text-light-on-surface-variant">
                    {formatNumber(totalClassifiedCells)} grid units
                  </span>
                </header>

                <div className="flex flex-col gap-3 text-body-sm">
                  {classCounts.map((item) => {
                    const percentage =
                      totalClassifiedCells > 0
                        ? (item.count / totalClassifiedCells) * 100
                        : 0

                    return (
                      <div
                        key={item.label}
                        className="flex flex-col gap-1.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-2">
                            <span
                              className="w-2.5 h-2.5 rounded-sm"
                              style={{ backgroundColor: item.color }}
                            />

                            <span>{item.label} <span className="text-light-on-surface-variant">({item.range})</span></span>
                          </span>

                          <span className="font-mono text-mono-sm tabular-nums">
                            {formatNumber(item.count)}
                          </span>
                        </div>

                        <div className="w-full h-2 rounded-full bg-light-surface-container-high overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${percentage}%`,
                              backgroundColor: item.color,
                            }}
                          />
                        </div>

                        <p className="text-label-sm text-light-on-surface-variant">{item.meaning}</p>
                        <p className="text-label-sm text-light-on-surface-variant text-right">{formatNumber(percentage, 1)}%</p>
                      </div>
                    )
                  })}
                </div>
              </article>

              {/* Analysis Details */}
              <article className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-5 flex flex-col gap-gutter-md">
                <header className="flex items-center justify-between gap-2">
                  <h2 className="font-headline text-title-md">Criteria and weighting</h2>

                  <span className="font-mono text-mono-sm text-light-primary">
                    {profileLabel}
                  </span>
                </header>

                <div className="flex flex-col gap-3">
                  {weightEntries.map(([key, label]) => (
                    <div key={key} className="flex flex-col gap-1">
                      <div className="flex items-center justify-between text-body-sm">
                        <span>{label}</span>

                        <span className="font-mono tabular-nums">
                          {formatNumber(weights[key])}%
                        </span>
                      </div>

                      <div className="w-full h-2 rounded-full bg-light-surface-container-high overflow-hidden">
                        <div
                          className="h-full rounded-full bg-light-primary"
                          style={{
                            width: `${Math.max(
                              0,
                              Math.min(100, Number(weights[key] || 0)),
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="pt-3 border-t border-light-outline-variant text-body-sm flex justify-between">
                  <span className="text-light-on-surface-variant">
                    Combined weight
                  </span>

                  <strong className="font-mono">
                    {formatNumber(
                      Object.values(weights).reduce(
                        (sum, value) => sum + Number(value || 0),
                        0,
                      ),
                    )}
                    %
                  </strong>
                </div>
              </article>

              {/* GeoTIFF Downloads */}
              <article className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-5 flex flex-col gap-gutter-md">
                <header>
                  <h2 className="font-headline text-title-md">
                    GeoTIFF Raster Outputs
                  </h2>

                  <p className="text-body-sm text-light-on-surface-variant mt-1">
                    Download the generated spatial analysis files.
                  </p>
                </header>

                <div className="flex flex-col gap-gutter-sm">
                  {rasterOutputs.map((raster) => {
                    const downloadUrl = outputs[raster.key]

                    return (
                      <div
                        key={raster.key}
                        className="flex flex-col gap-2 p-3 rounded bg-light-surface-container-low"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="font-label text-label-md">
                              {raster.label}
                            </p>

                            <p className="text-label-sm text-light-on-surface-variant">
                              {raster.description}
                            </p>
                          </div>

                          <span className="font-mono text-mono-sm">
                            {raster.tag}
                          </span>
                        </div>

                        {downloadUrl ? (
                          <a
                            href={downloadUrl}
                            download
                            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded bg-light-secondary-container text-light-on-secondary-container font-label text-label-md hover:bg-light-surface-variant"
                          >
                            <span className="material-symbols-outlined text-[18px]">
                              download
                            </span>

                            Download GeoTIFF
                          </a>
                        ) : (
                          <p className="text-label-sm text-light-on-surface-variant">
                            Output unavailable
                          </p>
                        )}
                      </div>
                    )
                  })}
                </div>
              </article>
            </aside>
          </div>

          <section aria-labelledby="candidate-summary-title" className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-5 lg:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-label-md text-light-primary">GEOGRAPHIC AREAS</p>
                <h2 id="candidate-summary-title" className="font-headline text-headline-sm mt-1">Candidate areas by suitability class</h2>
                <p className="text-body-sm text-light-on-surface-variant mt-2">Each entry is a connected polygon from this assessment run, named only where it overlaps a documented Malawi COD-AB administrative unit. A boundary name is not an exact parcel address. All classes are shown for comparison; High and Very High are the strongest preliminary screening candidates.</p>
              </div>
              {candidateResult?.geographic_data_source_url && <a className="text-label-sm text-light-primary underline" href={candidateResult.geographic_data_source_url} target="_blank" rel="noreferrer">Boundary data source</a>}
            </div>
            {candidateResult?.schema_version === 2 && candidateCollection?.features?.length ? (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 mt-5">
                {LEGEND_ITEMS.map((category) => {
                  const entries = candidateCollection.features
                    .filter((feature) => feature.properties?.suitability_class === category.label)
                    .sort((left, right) => Number(right.properties?.mean_suitability_score || 0) - Number(left.properties?.mean_suitability_score || 0))
                  const shownEntries = entries.slice(0, 3)
                  const listUrl = `/candidate-areas?run_id=${encodeURIComponent(results.analysis_run_id)}&category=${encodeURIComponent(category.label)}`
                  return (
                    <article key={category.label} className="rounded-md border border-light-outline-variant p-4">
                      <header className="flex items-center justify-between gap-3">
                        <h3 className="inline-flex items-center gap-2 font-headline text-title-md"><span className="w-3 h-3 rounded-sm" style={{ backgroundColor: category.color }} />{category.label}</h3>
                        <span className="text-label-sm text-light-on-surface-variant">{entries.length} polygons</span>
                      </header>
                      {shownEntries.length ? (
                        <ul className="mt-3 divide-y divide-light-outline-variant">
                          {shownEntries.map((feature) => {
                            const properties = feature.properties || {}
                            const mapUrl = `/suitability-map?run_id=${encodeURIComponent(results.analysis_run_id)}&candidate_id=${encodeURIComponent(properties.candidate_id)}`
                            return (
                              <li key={properties.candidate_id} className="py-3 first:pt-0 last:pb-0">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <div className="min-w-0"><p className="font-label text-label-md">{properties.geographic_name || 'Administrative name unavailable'}</p><p className="text-label-sm text-light-on-surface-variant">{properties.candidate_id}{properties.geographic_name_type ? ` · ${properties.geographic_name_type}` : ''}</p></div>
                                  <div className="text-right text-body-sm tabular-nums"><p>Score {formatNumber(properties.mean_suitability_score, 2)} / 100</p><p className="text-light-on-surface-variant">{formatNumber(properties.area_ha, 2)} ha</p></div>
                                </div>
                                <Link to={mapUrl} className="inline-flex mt-2 text-label-sm text-light-primary underline">Locate on map</Link>
                              </li>
                            )
                          })}
                        </ul>
                      ) : (
                        <p className="text-body-sm text-light-on-surface-variant mt-3">No polygons were extracted in this class for this run.</p>
                      )}
                      {entries.length > 3 && <Link to={listUrl} className="inline-flex mt-3 text-label-md text-light-primary underline">View all {entries.length} areas</Link>}
                    </article>
                  )
                })}
              </div>
            ) : (
              <div className="mt-4 rounded bg-amber-50 p-4 text-body-sm text-amber-900">
                {candidateResult?.status === 'failed'
                  ? candidateResult.message
                  : candidateResult?.schema_version !== 2
                    ? 'This saved run predates the five-class area summaries and criterion explanations. Run a new assessment to generate these details from the current raster inputs.'
                    : 'No candidate polygons were saved for this assessment.'}
                {candidateResult?.schema_version !== 2 && <Link to="/suitability-analysis" className="ml-1 font-label underline">Locate a Site</Link>}
              </div>
            )}
            {results.analysis_run_id && <p className="text-label-sm text-light-on-surface-variant mt-4">Assessment run: <span className="font-mono break-all">{results.analysis_run_id}</span>. Results are preliminary screening outputs, not final approval.</p>}
          </section>

          <section className="grid grid-cols-1 md:grid-cols-2 gap-gutter-lg">
            <article className={`bg-light-surface-container-lowest border rounded-md p-5 ${Number(results.missing_landuse_cells) > 0 ? 'border-status-warning' : 'border-light-outline-variant'}`}>
              <div className="flex items-start gap-gutter-md">
                <span className={`material-symbols-outlined ${Number(results.missing_landuse_cells) > 0 ? 'text-status-warning' : 'text-light-primary'}`} aria-hidden="true">{Number(results.missing_landuse_cells) > 0 ? 'warning' : 'check_circle'}</span>
                <div>
                  <h2 className="font-headline text-title-md mb-2">Land-use data coverage</h2>
                  {Number(results.missing_landuse_cells) > 0 ? (
                    <p className="text-body-sm text-light-on-surface-variant">The backend reports {formatNumber(results.missing_landuse_cells)} assessed grid units with missing land-use information. Missing land-use data is a coverage limitation; it does not mean those units are automatically unclassified, because the analysis may calculate scores from other available criteria.</p>
                  ) : (
                    <p className="text-body-sm text-light-on-surface-variant">The backend reports no assessed units with missing land-use information for this run.</p>
                  )}
                </div>
              </div>
            </article>

            <article className="bg-light-surface-container-lowest border border-status-warning rounded-md p-5">
              <div className="flex items-start gap-gutter-md">
                <span className="material-symbols-outlined text-status-warning" aria-hidden="true">warning</span>
                <div>
                  <h2 className="font-headline text-title-md mb-2">Existing disposal-site exclusion not verified</h2>
                  <p className="text-body-sm text-light-on-surface-variant">The exclusion mask reports {formatNumber(results.exclusion_mask_excluded_cells, 0)} excluded grid units for this run. The current mask reports zero, so no grid units were excluded by it. The analysis does not confirm the use of verified existing disposal-site geometries.</p>
                </div>
              </div>
            </article>
          </section>

          <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 lg:p-7">
            <p className="text-label-md text-light-primary">DECISION SUPPORT</p>
            <h2 className="font-headline text-headline-sm mt-1">Recommended next steps</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-lg mt-5">
              <article><h3 className="font-label text-label-lg">1. Review the screening pattern</h3><p className="text-body-sm text-light-on-surface-variant mt-2">Use the class distribution and map to identify broad areas that may warrant follow-up. This interface does not identify named candidate sites.</p></article>
              <article><h3 className="font-label text-label-lg">2. Verify data and conditions</h3><p className="text-body-sm text-light-on-surface-variant mt-2">Check land-use coverage, confirm existing-site exclusions, and verify relevant conditions through current records and field visits.</p></article>
              <article><h3 className="font-label text-label-lg">3. Complete formal assessment</h3><p className="text-body-sm text-light-on-surface-variant mt-2">A high score is not approval. Any proposed site still requires field verification, environmental assessment and the applicable planning and regulatory reviews.</p></article>
            </div>
          </section>

          <div className="flex justify-end">
            <Link
              to="/suitability-analysis"
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:bg-light-primary-container"
            >
              <span className="material-symbols-outlined">tune</span>
              Run Another Analysis
            </Link>
          </div>
        </main>
      </div>
    </div>
  )
}
