import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api.js'
import Icon from '../icons.jsx'
import { EFFECT_LABELS, MOTION_LABELS, Spinner, copyText } from '../ui.jsx'

export default function Dashboard() {
  const [meta, setMeta] = useState(null)
  const [shows, setShows] = useState([])
  const [categories, setCategories] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')

  useEffect(() => {
    let alive = true
    Promise.all([api.meta(), api.shows(), api.categories()])
      .then(([m, s, c]) => {
        if (!alive) return
        setMeta(m); setShows(s); setCategories(c)
      })
      .catch((err) => { if (alive) setError(err.message) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [])

  const featured = shows.find((s) => s.slug === 'weltreise') || shows[0]
  const origin = window.location.origin

  const handleCopy = async (url, key) => {
    const ok = await copyText(url)
    if (ok) {
      setCopied(key)
      setTimeout(() => setCopied(''), 2000)
    }
  }

  return (
    <div className="page dashboard">
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow"><span className="eyebrow-dot" />Kunstinstallation für jeden Bildschirm</p>
          <h1>Die Welt,<br /><em>wie ein Film,</em><br />der nie endet.</h1>
          <p className="hero-sub">
            WeltBlick zeigt ausgewählte Orte der Erde als ruhige Satellitenflüge – mit 3D-Terrain,
            langsamer Kamera und weichem Wechsel. Ein Bildschirmschoner, der wie ein Kunstwerk wirkt.
          </p>
          <div className="hero-actions">
            {featured ? (
              <a className="btn btn-primary btn-lg" href={`/show/${featured.slug}`} target="_blank" rel="noreferrer">
                <Icon name="play" size={18} />
                Show im Vollbild öffnen
              </a>
            ) : (
              <Link className="btn btn-primary btn-lg" to="/shows">
                <Icon name="plus" size={18} />
                Erste Show anlegen
              </Link>
            )}
            <Link className="btn btn-ghost btn-lg" to="/orte">
              <Icon name="map" size={18} />
              Orte kuratieren
            </Link>
          </div>
          {featured && (
            <p className="hero-note">
              <Icon name="info" size={14} />
              Läuft direkt im Browser – <kbd>F</kbd> für Vollbild. Wechselt alle {featured.interval} s,
              danach endlos weiter.
            </p>
          )}
        </div>

        <div className="hero-art" aria-hidden="true">
          <div className="hero-orb">
            <div className="orb-ring ring-1" />
            <div className="orb-ring ring-2" />
            <div className="orb-ring ring-3" />
            <div className="orb-core">
              <svg viewBox="0 0 200 200" width="100%" height="100%">
                <circle cx="100" cy="100" r="64" fill="none" stroke="#ffd234" strokeWidth="1.3" opacity=".9" />
                <ellipse cx="100" cy="100" rx="29" ry="64" fill="none" stroke="#ffd234" strokeWidth="1" opacity=".55" />
                <ellipse cx="100" cy="100" rx="64" ry="24" fill="none" stroke="#ffd234" strokeWidth="1" opacity=".45" />
                <path d="M36 100h128" stroke="#ffd234" strokeWidth=".9" opacity=".45" />
                <circle cx="133" cy="66" r="5" fill="#ffd234" />
                <circle cx="133" cy="66" r="12" fill="none" stroke="#ffd234" strokeWidth="1" opacity=".5" />
                <circle cx="70" cy="126" r="2.4" fill="#ffd234" opacity=".8" />
                <circle cx="118" cy="132" r="2" fill="#ffd234" opacity=".7" />
              </svg>
            </div>
          </div>
          <div className="hero-caption">
            <span>48.8584° N</span>
            <span>2.2945° O</span>
            <span>Satellit · 3D-Terrain</span>
          </div>
        </div>
      </section>

      {loading ? (
        <div className="loading-row"><Spinner /> Lade Übersicht …</div>
      ) : error ? (
        <div className="alert alert-error"><Icon name="alert" size={18} /> {error}</div>
      ) : (
        <>
          <section className="stat-strip" aria-label="Kennzahlen">
            <div className="stat">
              <span className="stat-value">{meta?.places ?? '–'}</span>
              <span className="stat-label">Orte im Fundus</span>
            </div>
            <div className="stat">
              <span className="stat-value">{meta?.shows ?? '–'}</span>
              <span className="stat-label">Shows</span>
            </div>
            <div className="stat">
              <span className="stat-value">{categories.filter((c) => c.key !== 'eigene').length || '–'}</span>
              <span className="stat-label">Kategorien</span>
            </div>
            <div className="stat">
              <span className="stat-value">3D</span>
              <span className="stat-label">Terrain &amp; Kameraflug</span>
            </div>
          </section>

          <section className="section">
            <div className="section-head">
              <div>
                <p className="eyebrow">Shows</p>
                <h2>Was auf dem Bildschirm läuft</h2>
              </div>
              <Link className="text-link" to="/shows">Alle Shows verwalten <Icon name="arrowLeft" size={15} className="flip-x" /></Link>
            </div>

            {shows.length === 0 ? (
              <div className="panel empty-panel">
                <p>Noch keine Show angelegt.</p>
                <Link to="/shows" className="btn btn-primary"><Icon name="plus" size={17} /> Neue Show anlegen</Link>
              </div>
            ) : (
              <div className="show-grid">
                {shows.map((show) => {
                  const url = `${origin}/show/${show.slug}`
                  return (
                    <article key={show.id} className="show-card">
                      <div className="show-card-top">
                        <div>
                          <h3>{show.name}</h3>
                          <code className="show-path">/show/{show.slug}</code>
                        </div>
                        <button
                          type="button"
                          className="icon-btn"
                          title="Show-Link kopieren"
                          aria-label={`Link zu ${show.name} kopieren`}
                          onClick={() => handleCopy(url, `show-${show.id}`)}
                        >
                          <Icon name={copied === `show-${show.id}` ? 'check' : 'copy'} size={17} />
                        </button>
                      </div>
                      {show.description && <p className="show-desc">{show.description}</p>}
                      <div className="chip-row">
                        <span className="chip chip-accent"><Icon name="clock" size={13} /> {show.interval} s pro Ort</span>
                        <span className="chip"><Icon name="map" size={13} /> {show.place_count} Orte</span>
                        <span className="chip">{MOTION_LABELS[show.motion] || show.motion}</span>
                        <span className="chip">{EFFECT_LABELS[show.effect] || show.effect}</span>
                        {show.shuffle && <span className="chip"><Icon name="shuffle" size={13} /> Zufall</span>}
                        {show.terrain && <span className="chip">3D-Terrain</span>}
                      </div>
                      <div className="show-card-actions">
                        <a className="btn btn-primary" href={`/show/${show.slug}`} target="_blank" rel="noreferrer">
                          <Icon name="play" size={16} /> Öffnen
                        </a>
                        <Link className="btn btn-ghost" to={`/shows/${show.id}`}>
                          <Icon name="sliders" size={16} /> Bearbeiten
                        </Link>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>

          <section className="section">
            <div className="section-head">
              <div>
                <p className="eyebrow">Bildschirm-Modus</p>
                <h2>So wird der Bildschirm zur Bühne</h2>
              </div>
            </div>
            <div className="steps-grid">
              <div className="step-card">
                <span className="step-no">01</span>
                <h3>Orte aussuchen</h3>
                <p>Aus dem kuratierten Katalog wählen oder eigene Orte per Google-Maps-Link, Suche oder Koordinaten hinzufügen.</p>
                <Link className="text-link" to="/orte">Zu den Orten <Icon name="arrowLeft" size={14} className="flip-x" /></Link>
              </div>
              <div className="step-card">
                <span className="step-no">02</span>
                <h3>Takt &amp; Stil einstellen</h3>
                <p>Pro Show festlegen, wie oft gewechselt wird (5–900 s), wie der Übergang wirkt und wie sich die Kamera bewegt.</p>
                <Link className="text-link" to="/shows">Shows bearbeiten <Icon name="arrowLeft" size={14} className="flip-x" /></Link>
              </div>
              <div className="step-card">
                <span className="step-no">03</span>
                <h3>Vollbild starten</h3>
                <p>Show-URL auf dem Zielbildschirm öffnen – im Browser, TV-Browser oder per Chromecast-Tab. <kbd>F</kbd> aktiviert Vollbild.</p>
              </div>
            </div>
          </section>

          <section className="screen-panel">
            <div className="screen-panel-copy">
              <p className="eyebrow">Jeder Bildschirm, kein Abo</p>
              <h2>Die Show ist nur eine URL.</h2>
              <p>
                Öffne sie im Vollbild auf dem Bildschirm deiner Wahl. WeltBlick wechselt danach endlos weiter –
                Mausbewegung oder Tippen zeigt die Steuerung, <kbd>Leertaste</kbd> pausiert,
                <kbd>←</kbd>/<kbd>→</kbd> springen, <kbd>O</kbd> blendet das Overlay aus.
                Der Bildschirm bleibt wach, wo der Browser es erlaubt.
              </p>
            </div>
            {featured && (
              <div className="screen-url-box">
                <span className="screen-url-label">Show-URL · {featured.name}</span>
                <code className="screen-url">{origin}/show/{featured.slug}</code>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => handleCopy(`${origin}/show/${featured.slug}`, 'screen')}
                >
                  <Icon name={copied === 'screen' ? 'check' : 'copy'} size={16} />
                  {copied === 'screen' ? 'Kopiert' : 'URL kopieren'}
                </button>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}
