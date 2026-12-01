import { Link, useLocation } from 'react-router-dom'

const NAV_ITEMS = [
  { to: '/', label: 'Overview', icon: 'dashboard', end: true },
  { to: '/suitability-analysis', label: 'Suitability Analysis', icon: 'layers' },
  { to: '/suitability-map', label: 'Map Explorer', icon: 'map' },
  { to: '/candidate-areas', label: 'Candidate Areas', icon: 'fact_check' },
]

export default function AppSidebar({ showBrand = true, showNavigationHeading = false, className }) {
  const { pathname } = useLocation()

  return (
    <aside className={className || 'w-full lg:w-64 shrink-0 bg-white border-r border-light-outline-variant flex flex-col'}>
      {showBrand && (
        <div className="flex items-center gap-3 px-5 py-5 border-b border-light-outline-variant">
          <div className="w-10 h-10 rounded bg-light-primary text-light-on-primary flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[22px]" aria-hidden="true">recycling</span>
          </div>
          <div>
            <p className="font-headline text-title-md text-light-primary">WasteWatch GIS</p>
            <p className="text-body-sm text-light-on-surface-variant">Lilongwe City Council</p>
          </div>
        </div>
      )}

      <div className="flex flex-1 flex-col p-1.5 sm:p-2 lg:p-2">
        <nav aria-label="Primary navigation" className="flex flex-col gap-1">
          {showNavigationHeading && <p className="hidden md:block px-3 pt-3 pb-2 text-label-sm font-semibold tracking-wide text-light-on-surface-variant">NAVIGATION</p>}
          {NAV_ITEMS.map(({ to, label, icon, end }) => {
            const isActive = end ? pathname === to : pathname.startsWith(to)
            const itemClass = isActive
              ? 'flex items-center justify-center md:justify-start gap-3 px-2 md:px-3 py-3 rounded-lg bg-light-primary text-light-on-primary font-label text-label-lg font-semibold'
              : 'flex items-center justify-center md:justify-start gap-3 px-2 md:px-3 py-3 rounded-lg text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface font-label text-label-lg transition-colors'

            return (
              <Link key={to} to={to} aria-current={isActive ? 'page' : undefined} className={itemClass}>
                <span className="material-symbols-outlined text-[21px]" aria-hidden="true">{icon}</span>
                <span className="hidden md:inline">{label}</span>
              </Link>
            )
          })}
        </nav>

        <div className="mt-auto hidden border-t border-light-outline-variant pt-3 md:block">
          <span aria-disabled="true" title="Settings page is not available" className="flex items-center gap-3 rounded-lg px-3 py-3 text-light-on-surface-variant/70 font-label text-label-lg cursor-not-allowed">
            <span className="material-symbols-outlined text-[21px]" aria-hidden="true">settings</span>
            <span>Settings</span>
          </span>
        </div>
      </div>
    </aside>
  )
}
