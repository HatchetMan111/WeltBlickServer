import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { api } from '../api.js'
import Icon from '../icons.jsx'

export function BrandMark({ size = 30 }) {
  return (
    <span className="brand-mark" style={{ width: size, height: size }}>
      <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
        <rect width="64" height="64" rx="16" fill="#14181f" />
        <circle cx="32" cy="32" r="17" fill="none" stroke="#ffd234" strokeWidth="3" />
        <ellipse cx="32" cy="32" rx="7.8" ry="17" fill="none" stroke="#ffd234" strokeWidth="2" opacity=".8" />
        <path d="M15 32h34" stroke="#ffd234" strokeWidth="2" opacity=".8" />
        <circle cx="41" cy="24" r="3.4" fill="#ffd234" />
      </svg>
    </span>
  )
}

const NAV = [
  { to: '/', label: 'Übersicht', icon: 'globe', end: true },
  { to: '/orte', label: 'Orte', icon: 'map' },
  { to: '/shows', label: 'Shows', icon: 'layers' },
]

export default function Layout() {
  const [meta, setMeta] = useState(null)

  useEffect(() => {
    api.meta().then(setMeta).catch(() => {})
  }, [])

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link to="/" className="brand">
          <BrandMark size={34} />
          <span className="brand-text">
            <strong>WeltBlick</strong>
            <small>Kunstinstallation</small>
          </span>
        </Link>

        <nav className="side-nav" aria-label="Hauptnavigation">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `nav-item ${isActive ? 'is-active' : ''}`}
            >
              <Icon name={item.icon} size={19} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="side-foot">
          <span className="foot-line" />
          <p>Ein Fenster zur Welt,<br />das sich immer weiterdreht.</p>
          <span className="side-version">
            {meta ? `v${meta.version} · ${meta.places} Orte · ${meta.shows} Shows` : 'WeltBlick'}
          </span>
        </div>
      </aside>

      <div className="app-column">
        <header className="mobile-top">
          <Link to="/" className="brand">
            <BrandMark size={30} />
            <span className="brand-text">
              <strong>WeltBlick</strong>
              <small>Kunstinstallation</small>
            </span>
          </Link>
          {meta && <span className="mobile-version">v{meta.version}</span>}
        </header>
        <main className="app-content">
          <Outlet />
        </main>
      </div>

      <nav className="bottom-nav" aria-label="Navigation">
        {NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) => `bottom-item ${isActive ? 'is-active' : ''}`}
          >
            <Icon name={item.icon} size={21} />
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
