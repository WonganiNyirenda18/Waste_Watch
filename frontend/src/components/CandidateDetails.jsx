const CRITERION_LABELS = {
  water: 'Water-body distance suitability',
  residential: 'Residential-area distance suitability',
  roads: 'Road-access suitability',
  population: 'Population-density suitability',
  landuse: 'Land-use suitability',
}

function number(value, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return 'Unavailable'
  return Number(value).toLocaleString('en-US', { maximumFractionDigits: digits })
}

export default function CandidateDetails({ candidate }) {
  const properties = candidate?.properties || candidate || {}
  const statistics = properties.criterion_statistics
  const geographicNames = properties.geographic_names || []

  return (
    <div className="mt-4 border-t border-light-outline-variant pt-4 space-y-4">
      <section>
        <h4 className="font-label text-label-md">Why this area received its score</h4>
        <p className="text-body-sm text-light-on-surface-variant mt-1">
          The table reports the actual 0–100 criterion suitability scores used by this assessment. Each contribution follows the model’s per-grid-unit weighting and available-data normalization. Contributions are mean score points and should sum to the area’s mean score, subject to raster rounding.
        </p>
        {statistics ? (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-body-sm">
              <thead>
                <tr className="border-b border-light-outline-variant text-label-sm text-light-on-surface-variant">
                  <th className="py-2 pr-3">Criterion score</th>
                  <th className="py-2 pr-3">Mean / 100</th>
                  <th className="py-2 pr-3">Weight</th>
                  <th className="py-2 pr-3">Contribution</th>
                  <th className="py-2">Coverage</th>
                  <th className="py-2 pl-3">Model indication</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(CRITERION_LABELS).map(([key, label]) => {
                  const item = statistics[key]
                  return (
                    <tr key={key} className="border-b border-light-outline-variant/70 align-top">
                      <th className="py-2 pr-3 font-medium">{label}</th>
                      <td className="py-2 pr-3 tabular-nums">{number(item?.mean_suitability_score)}</td>
                      <td className="py-2 pr-3 tabular-nums">{number(item?.weight_percent, 1)}%</td>
                      <td className="py-2 pr-3 tabular-nums">{number(item?.mean_weighted_contribution)} pts</td>
                      <td className="py-2 tabular-nums">{number(item?.coverage_percent, 1)}% <span className="block text-label-sm text-light-on-surface-variant">{number(item?.valid_cells, 0)} / {number(item?.total_cells, 0)} grid units</span></td>
                      <td className="py-2 pl-3">{item?.interpretation || 'Unavailable'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <p className="text-body-sm text-light-on-surface-variant mt-3">
              Higher criterion scores contribute more favourably in this model. The criterion label is a model score, not a measured distance, population count, or environmental clearance.
            </p>
          </div>
        ) : (
          <p role="status" className="mt-3 rounded bg-amber-50 p-3 text-body-sm text-amber-900">
            Criterion-level values were not saved for this run, so an evidence-based explanation is unavailable. Run a new assessment to produce criterion summaries.
          </p>
        )}
      </section>

      <section>
        <h4 className="font-label text-label-md">Administrative overlap</h4>
        {geographicNames.length ? (
          <ul className="mt-2 space-y-1 text-body-sm text-light-on-surface-variant">
            {geographicNames.map((name, index) => (
              <li key={`${name.code || name.name}-${index}`}>
                {name.name} ({name.type}) · {number(name.overlap_percent, 3)}% overlap
                {name.code ? ` · ${name.code}` : ''}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-body-sm text-light-on-surface-variant mt-1">No positive-area overlap with a named COD-AB unit was recorded.</p>
        )}
        {properties.geographic_data_source && (
          <p className="text-label-sm text-light-on-surface-variant mt-2">Name source: {properties.geographic_data_source}</p>
        )}
        {geographicNames.find((item) => item.source_url)?.source_url && (
          <a className="inline-flex mt-2 text-label-sm text-light-primary underline" href={geographicNames.find((item) => item.source_url).source_url} target="_blank" rel="noreferrer">Open boundary dataset record</a>
        )}
        <p className="text-label-sm text-light-on-surface-variant mt-2">An administrative name describes the polygon’s boundary overlap. It does not identify an exact land parcel.</p>
      </section>
    </div>
  )
}
