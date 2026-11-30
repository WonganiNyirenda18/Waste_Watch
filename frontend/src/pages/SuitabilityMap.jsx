
import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  MapContainer,
  TileLayer,
  useMap,
} from 'react-leaflet'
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

const CLASS_COLORS = {
  'Very High': '#166534',
  High: '#65a30d',
  Moderate: '#eab308',
  Low: '#f97316',
  'Very Low': '#dc2626',
}

const LEGEND_ITEMS = [
  { label: 'Very High', color: CLASS_COLORS['Very High'] },
  { label: 'High', color: CLASS_COLORS.High },
  { label: 'Moderate', color: CLASS_COLORS.Moderate },
  { label: 'Low', color: CLASS_COLORS.Low },
  { label: 'Very Low', color: CLASS_COLORS['Very Low'] },
]

const CRITERIA_LABELS = {
  water: 'Water bodies',
  residential: 'Residential areas',
  roads: 'Road accessibility',
  population: 'Population density',
  landuse: 'Land use / land cover',
}

function formatNumber(value, decimals = 0) {
  if (value === undefined || value === null || Number.isNaN(Number(value))) {
    return '—'
  }

  return Number(value).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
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
function RasterOverlay({ rasterUrl, onStatusChange }) {
  const map = useMap()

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

        if (bounds && bounds.isValid()) {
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

function SuitabilityMapViewer({ rasterUrl }) {
  const [rasterStatus, setRasterStatus] = useState('Preparing map...')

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
        className="w-full h-full z-0"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <RasterOverlay
          rasterUrl={rasterUrl}
          onStatusChange={setRasterStatus}
        />
      </MapContainer>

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
            Actual GIS raster displayed
          </span>
        </div>
      )}
    </div>
  )
}

export default function SuitabilityMap() {
  const location = useLocation()

  const results = location.state?.results

  const activeProfile =
    results?.profile || location.state?.profile || 'environmental'

  const profileLabel =
    PROFILE_LABELS[activeProfile] || 'Analysis Profile'

  const weights =
    results?.weights || location.state?.weights || DEFAULT_WEIGHTS

  const statistics = results?.statistics || {}
  const classificationCounts = results?.classification_counts || {}
  const outputs = results?.outputs || {}

  const hasResults = Boolean(results)

  const classCounts = LEGEND_ITEMS.map((item) => ({
    ...item,
    count: Number(classificationCounts[item.label] || 0),
  }))

  const totalClassifiedCells =
    Number(results?.valid_cells) ||
    classCounts.reduce((sum, item) => sum + item.count, 0)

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
            Suitability Analysis
          </Link>
        </aside>

        <main className="flex-1 p-6 lg:p-10 flex items-center justify-center">
          <section className="max-w-lg w-full bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-8 text-center">
            <span className="material-symbols-outlined text-4xl text-light-primary">
              analytics
            </span>

            <h1 className="font-headline text-headline-sm mt-3">
              No Analysis Results Yet
            </h1>

            <p className="text-body-sm text-light-on-surface-variant mt-3">
              Run a suitability analysis first. Your map, statistics,
              classification counts and raster downloads will appear here.
            </p>

            <Link
              to="/suitability-analysis"
              className="inline-flex items-center justify-center gap-2 mt-6 px-5 py-3 rounded bg-light-primary text-light-on-primary font-label"
            >
              <span className="material-symbols-outlined">tune</span>
              Go to Suitability Analysis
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
              Suitability Analysis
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
              Suitability Map &amp; Results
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

        <main className="flex-1 p-6 flex flex-col gap-gutter-lg max-w-7xl w-full mx-auto">
          {/* Statistics */}
          <section
            aria-label="Analysis summary statistics"
            className="grid grid-cols-2 lg:grid-cols-5 gap-gutter-md"
          >
            {[
              {
                label: 'Minimum Score',
                value: formatNumber(statistics.minimum_score, 2),
              },
              {
                label: 'Mean Score',
                value: formatNumber(statistics.mean_score, 2),
                highlight: true,
              },
              {
                label: 'Maximum Score',
                value: formatNumber(statistics.maximum_score, 2),
              },
              {
                label: 'Valid Raster Cells',
                value: formatNumber(results.valid_cells),
              },
              {
                label: 'Missing Land-Use Cells',
                value: formatNumber(results.missing_landuse_cells),
              },
            ].map((stat) => (
              <div
                key={stat.label}
                className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-3.5"
              >
                <p className="text-label-md text-light-on-surface-variant">
                  {stat.label}
                </p>

                <p
                  className={`font-headline text-headline-sm tabular-nums mt-0.5 ${
                    stat.highlight
                      ? 'text-light-primary'
                      : 'text-light-on-surface'
                  }`}
                >
                  {stat.value}
                </p>
              </div>
            ))}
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
                    Actual GIS classification raster over OpenStreetMap
                  </p>
                </div>

                <span className="font-mono text-mono-sm text-light-on-surface-variant">
                  EPSG:32736
                </span>
              </div>

              <SuitabilityMapViewer rasterUrl={rasterUrl} />

              {/* Legend */}
              <div className="p-4 border-t border-light-outline-variant">
                <h3 className="font-label text-label-md mb-3">
                  Suitability Classification Legend
                </h3>

                <div className="flex flex-wrap gap-4">
                  {LEGEND_ITEMS.map((item) => (
                    <div key={item.label} className="flex items-center gap-2">
                      <span
                        className="w-3.5 h-3.5 rounded-sm"
                        style={{ backgroundColor: item.color }}
                      />

                      <span className="text-body-sm">{item.label}</span>
                    </div>
                  ))}
                </div>

                <p className="text-label-sm text-light-on-surface-variant mt-3">
                  Zoom and pan to explore the raster. The map overlay is
                  generated from the GeoTIFF returned by the analysis API.
                </p>
              </div>
            </section>

            {/* Right Inspector */}
            <aside className="lg:col-span-4 flex flex-col gap-gutter-lg">
              {/* Class Counts */}
              <article className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-5 flex flex-col gap-gutter-md">
                <header className="flex items-center justify-between gap-2">
                  <h2 className="font-headline text-title-md">
                    Class Counts
                  </h2>

                  <span className="font-mono text-mono-sm text-light-on-surface-variant">
                    {formatNumber(totalClassifiedCells)} total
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

                            {item.label}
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

                        <p className="text-label-sm text-light-on-surface-variant text-right">
                          {formatNumber(percentage, 1)}%
                        </p>
                      </div>
                    )
                  })}
                </div>
              </article>

              {/* Analysis Details */}
              <article className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-5 flex flex-col gap-gutter-md">
                <header className="flex items-center justify-between gap-2">
                  <h2 className="font-headline text-title-md">
                    Analysis Details
                  </h2>

                  <span className="font-mono text-mono-sm text-light-primary">
                    {activeProfile}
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
                    Total weight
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

          {/* Data Notes */}
          <section className="grid grid-cols-1 md:grid-cols-2 gap-gutter-lg">
            <article className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-5">
              <h2 className="font-headline text-title-md mb-2">
                Data Coverage
              </h2>

              <p className="text-body-sm text-light-on-surface-variant">
                The analysis contains {formatNumber(results.valid_cells)}
                {' '}valid raster cells. A further{' '}
                {formatNumber(results.missing_landuse_cells)}
                {' '}cells have missing land-use information. These missing
                cells should be considered when interpreting the results.
              </p>
            </article>

            <article className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-5">
              <h2 className="font-headline text-title-md mb-2">
                Existing Disposal Site Exclusion
              </h2>

              <p className="text-body-sm text-light-on-surface-variant">
                The existing disposal-site database currently contains no
                recorded geometries. Therefore, no existing disposal-site
                locations or surrounding buffers were excluded by that
                database during this analysis. Verified site locations should
                be added before relying on this exclusion.
              </p>
            </article>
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
