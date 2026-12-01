import { Link, useLocation } from 'react-router-dom'

const NAV_ITEMS = [
  { to: '/', label: 'Overview', icon: 'dashboard', end: true },
  { to: '/suitability-analysis', label: 'Suitability Analysis', icon: 'tune' },
  { to: '/suitability-map', label: 'Map Explorer', icon: 'map' },
  { to: '/candidate-areas', label: 'Candidate Areas', icon: 'location_searching' },
]

export default function AppSidebar() {
  const { pathname } = useLocation()

  return (
    <aside className="w-full lg:w-64 shrink-0 bg-light-surface-container-low border-b lg:border-b-0 lg:border-r border-light-outline-variant flex flex-col">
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
          {NAV_ITEMS.map(({ to, label, icon, end }) => {
            const isActive = end ? pathname === to : pathname.startsWith(to)
            const itemClass = isActive
              ? 'flex items-center gap-gutter-md px-3 py-2.5 rounded bg-light-secondary-container text-light-on-secondary-container font-label text-label-lg'
              : 'flex items-center gap-gutter-md px-3 py-2.5 rounded text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface font-label text-label-lg'

            return (
              <Link key={to} to={to} aria-current={isActive ? 'page' : undefined} className={itemClass}>
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">{icon}</span>
                <span>{label}</span>
              </Link>
            )
          })}
        </nav>
      </div>
    </aside>
  )
}
