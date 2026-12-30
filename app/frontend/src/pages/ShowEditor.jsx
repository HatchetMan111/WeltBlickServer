import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../api.js'
import Icon from '../icons.jsx'
import { CategoryDot, Segmented, Spinner, Toggle, copyText, formatCoords } from '../ui.jsx'

const MOTION_OPTIONS = [
  { value: 'orbit', label: 'Orbit', hint: 'Die Kamera kreist langsam um den Ort.' },
  { value: 'zoom', label: 'Sanfter Zoom', hint: 'Die Kamera gleitet langsam näher heran.' },
  { value: 'still', label: 'Ruhig', hint: 'Die Kamera bleibt stehen.' },
]

const EFFECT_OPTIONS = [
  { value: 'fade', label: 'Überblenden', hint: 'Kurzes Schwarz, dann erscheint der nächste Ort.' },
  { value: 'fly', label: 'Flug', hint: 'Die Kamera fliegt sichtbar zum nächsten Ort.' },
]

const STYLE_OPTIONS = [
  { value: 'satellite', label: 'Satellit', hint: 'Echte Luftaufnahmen mit 3D-Terrain, ruhigem Rundumblick und echten 3D-Modellen für Wahrzeichen.' },
  { value: '3d', label: '3D-Karte', hint: 'Vektor-Karte mit plastischen 3D-Gebäuden, Straßen und Ortsnamen – Wahrzeichen wechseln zusätzlich aufs 3D-Modell.' },
  { value: 'google3d', label: 'Google 3D', hint: 'Fotorealistische 3D-Kacheln von Google (Photorealistic 3D Tiles) – optional mit eigenem Google-Maps-API-Key.' },
  { value: 'opencities3d', label: 'OpenCities 3D', hint: 'Frei zugängliche 3D-Stadtmodelle von OpenCities (opencities.dev) auf Basis von OpenStreetMap-Daten (ODbL) – ohne API-Key.' },
]

const QUICK_INTERVALS = [15, 30, 45, 60, 90, 120, 180, 300, 600]
const MAX_INTERVAL = 900

function pickForm(show) {
  return {
    name: show.name || '',
    description: show.description || '',
    interval: show.interval ?? 45,
    transition: show.transition ?? 2,
    shuffle: Boolean(show.shuffle),
    motion: show.motion || 'orbit',
    effect: show.effect || 'fade',
    terrain: Boolean(show.terrain),
    labels: Boolean(show.labels),
    overlay: Boolean(show.overlay),
    clock: Boolean(show.clock),
    perspectives: show.perspectives !== false,
    buildings: show.buildings !== false,
    style: show.style === 'opencities3d'
      ? 'opencities3d'
      : show.style === 'google3d' ? 'google3d' : show.style === '3d' ? '3d' : 'satellite',
  }
}

export default function ShowEditor() {
  const { id } = useParams()
  const showId = Number(id)
  const [detail, setDetail] = useState(null)
  const [allPlaces, setAllPlaces] = useState([])
  const [categories, setCategories] = useState([])
  const [form, setForm] = useState(null)
  const [placeIds, setPlaceIds] = useState([])
  const [baseline, setBaseline] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [savedAt, setSavedAt] = useState(null)
  const [pickerQuery, setPickerQuery] = useState('')
  const [pickerCat, setPickerCat] = useState('all')
  const [copied, setCopied] = useState(false)
  const [toast, setToast] = useState('')
  const toastTimer = useRef(null)
  // Optionaler Google-3D-Zugang (Map Tiles API). Der Key bleibt serverseitig;
  // die Oberfläche bekommt nur den Status und die letzten vier Zeichen.
  const [google3d, setGoogle3d] = useState(null)
  const [googleKeyInput, setGoogleKeyInput] = useState('')
  const [googleKeyBusy, setGoogleKeyBusy] = useState(false)
  const [googleKeyError, setGoogleKeyError] = useState('')
  const [googleKeyMsg, setGoogleKeyMsg] = useState('')

  useEffect(() => {
    let alive = true
    api.settings()
      .then((data) => { if (alive) setGoogle3d(data.google3d) })
      .catch(() => { if (alive) setGoogle3d({ configured: false, key_hint: null }) })
    return () => { alive = false }
  }, [])

  useEffect(() => {
    let alive = true
    setLoading(true)
    Promise.all([api.show(showId), api.places(), api.categories()])
      .then(([show, places, cats]) => {
        if (!alive) return
        const nextForm = pickForm(show)
        setDetail(show); setAllPlaces(places); setCategories(cats)
        setForm(nextForm); setPlaceIds(show.place_ids || [])
        setBaseline(JSON.stringify({ form: nextForm, placeIds: show.place_ids || [] }))
        setLoadError('')
      })
      .catch((err) => { if (alive) setLoadError(err.message) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [showId])

  const dirty = Boolean(form) && JSON.stringify({ form, placeIds }) !== baseline

  useEffect(() => {
    if (!dirty) return undefined
    const handler = (event) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty])

  const catByKey = useMemo(() => Object.fromEntries(categories.map((c) => [c.key, c])), [categories])
  const placeById = useMemo(() => Object.fromEntries(allPlaces.map((p) => [p.id, p])), [allPlaces])
  const playlist = useMemo(() => placeIds.map((pid) => placeById[pid]).filter(Boolean), [placeIds, placeById])

  const available = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase()
    const chosen = new Set(placeIds)
    return allPlaces.filter((p) => {
      if (chosen.has(p.id)) return false
      if (pickerCat !== 'all' && p.category !== pickerCat) return false
      if (!q) return true
      return `${p.name} ${p.country} ${p.description}`.toLowerCase().includes(q)
    })
  }, [allPlaces, placeIds, pickerQuery, pickerCat])

  const setField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }))

  const showToast = (message) => {
    setToast(message)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(''), 2200)
  }

  const handleSaveGoogleKey = async (event) => {
    event.preventDefault()
    const key = googleKeyInput.trim()
    if (!key) { setGoogleKeyError('Bitte einen Google-API-Key eingeben.'); return }
    setGoogleKeyBusy(true); setGoogleKeyError(''); setGoogleKeyMsg('')
    try {
      const data = await api.saveGoogleKey(key)
      setGoogle3d(data.google3d)
      setGoogleKeyInput('')
      setGoogleKeyMsg('API-Key gespeichert.')
    } catch (err) {
      setGoogleKeyError(err.message || 'API-Key konnte nicht gespeichert werden.')
    } finally {
      setGoogleKeyBusy(false)
    }
  }

  const handleClearGoogleKey = async () => {
    setGoogleKeyBusy(true); setGoogleKeyError(''); setGoogleKeyMsg('')
    try {
      const data = await api.clearGoogleKey()
      setGoogle3d(data.google3d)
      setGoogleKeyMsg('API-Key entfernt.')
    } catch (err) {
      setGoogleKeyError(err.message || 'API-Key konnte nicht entfernt werden.')
    } finally {
      setGoogleKeyBusy(false)
    }
  }

  const addPlace = (pid) => setPlaceIds((prev) => (prev.includes(pid) ? prev : [...prev, pid]))
  const removePlace = (pid) => setPlaceIds((prev) => prev.filter((x) => x !== pid))
  const movePlace = (index, delta) => {
    setPlaceIds((prev) => {
      const target = index + delta
      if (target < 0 || target >= prev.length) return prev
      const next = [...prev]
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
  }

  const handleSave = async () => {
    if (!form) return
    if (!form.name.trim()) { setSaveError('Bitte einen Namen für die Show angeben.'); return }
    setSaving(true); setSaveError('')
    try {
      const payload = { ...form, name: form.name.trim(), description: form.description.trim(), place_ids: placeIds }
      const updated = await api.updateShow(showId, payload)
      const nextForm = pickForm(updated)
      setDetail(updated); setForm(nextForm); setPlaceIds(updated.place_ids || [])
      setBaseline(JSON.stringify({ form: nextForm, placeIds: updated.place_ids || [] }))
      setSavedAt(new Date())
      showToast('Gespeichert – die Show übernimmt die Änderungen live.')
    } catch (err) {
      setSaveError(err.message)
    } finally {
      setSaving(false)
    }
  }

  const handleCopySlug = async () => {
    if (!detail) return
    const url = `${window.location.origin}/show/${detail.slug}`
    if (await copyText(url)) {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  if (loading) {
    return <div className="page"><div className="loading-row"><Spinner /> Lade Show …</div></div>
  }

  if (loadError || !form || !detail) {
    return (
      <div className="page">
        <Link to="/shows" className="back-link"><Icon name="arrowLeft" size={16} /> Zurück zu den Shows</Link>
        <div className="alert alert-error"><Icon name="alert" size={18} /> {loadError || 'Show nicht gefunden.'}</div>
      </div>
    )
  }

  const usedCats = categories.filter((c) => allPlaces.some((p) => p.category === c.key))

  return (
    <div className="page editor-page">
      <Link to="/shows" className="back-link"><Icon name="arrowLeft" size={16} /> Shows</Link>

      <header className="editor-head">
        <div className="editor-title">
          <p className="eyebrow">Show bearbeiten</p>
          <input
            className="title-input"
            value={form.name}
            maxLength={120}
            aria-label="Name der Show"
            onChange={(e) => setField('name', e.target.value)}
            placeholder="Name der Show"
          />
          <div className="editor-meta-row">
            <code className="show-path">/show/{detail.slug}</code>
            <button type="button" className="icon-btn icon-btn-sm" onClick={handleCopySlug} title="Show-Link kopieren" aria-label="Show-Link kopieren">
              <Icon name={copied ? 'check' : 'copy'} size={15} />
            </button>
            <a className="text-link" href={`/show/${detail.slug}`} target="_blank" rel="noreferrer">
              Show öffnen <Icon name="external" size={14} />
            </a>
            <span className={`save-state ${dirty ? 'is-dirty' : ''}`}>
              {dirty ? '● Ungespeicherte Änderungen' : savedAt ? `✓ Gespeichert ${savedAt.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : '✓ Auf dem neuesten Stand'}
            </span>
          </div>
        </div>
        <div className="editor-actions">
          <a className="btn btn-ghost" href={`/show/${detail.slug}`} target="_blank" rel="noreferrer">
            <Icon name="play" size={16} /> Vorschau
          </a>
          <button type="button" className="btn btn-primary" onClick={handleSave} disabled={!dirty || saving}>
            {saving ? <><Spinner /> Speichere …</> : <><Icon name="check" size={17} /> Speichern</>}
          </button>
        </div>
      </header>

      {saveError && <div className="alert alert-error"><Icon name="alert" size={16} /> {saveError}</div>}

      <div className="editor-grid">
        <div className="editor-col">
          <section className="panel">
            <h2 className="panel-title"><Icon name="clock" size={18} /> Takt</h2>

            <div className="setting">
              <div className="setting-head">
                <label htmlFor="interval-range" className="field-label">Wechsel-Intervall</label>
                <output className="setting-value" htmlFor="interval-range">{form.interval} s</output>
              </div>
              <input
                id="interval-range"
                className="range"
                type="range"
                min={5}
                max={MAX_INTERVAL}
                step={1}
                value={form.interval}
                onChange={(e) => setField('interval', Number(e.target.value))}
              />
              <div className="quick-row">
                {QUICK_INTERVALS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    className={`quick-chip ${form.interval === sec ? 'is-active' : ''}`}
                    onClick={() => setField('interval', sec)}
                  >
                    {sec} s
                  </button>
                ))}
              </div>
              <p className="field-hint">So lange bleibt jeder Ort auf dem Bildschirm, bevor weich zum nächsten gewechselt wird (5–900 s; die Beispiel-Shows starten mit 45–60 s).</p>
            </div>

            <div className="setting">
              <span className="field-label">Wechsel-Effekt</span>
              <Segmented options={EFFECT_OPTIONS} value={form.effect} onChange={(v) => setField('effect', v)} ariaLabel="Wechsel-Effekt" />
            </div>

            <div className="setting">
              <div className="setting-head">
                <label htmlFor="transition-range" className="field-label">Dauer des Übergangs</label>
                <output className="setting-value" htmlFor="transition-range">{form.transition.toFixed(1).replace('.', ',')} s</output>
              </div>
              <input
                id="transition-range"
                className="range"
                type="range"
                min={0.5}
                max={15}
                step={0.5}
                value={form.transition}
                onChange={(e) => setField('transition', Number(e.target.value))}
              />
              <p className="field-hint">Dauer des Wechsels (0,5–15 s): beim Flug die sichtbare Flugdauer, beim Überblenden die Länge des Schwarz-Effekts. Bei kurzen Intervallen wird sie automatisch begrenzt.</p>
            </div>

            <div className="setting">
              <span className="field-label">Kamerabewegung</span>
              <Segmented options={MOTION_OPTIONS} value={form.motion} onChange={(v) => setField('motion', v)} ariaLabel="Kamerabewegung" />
            </div>

            <Toggle
              label="Mehrere Perspektiven pro Ort"
              hint="Weitwinkel → ruhiger Rundumblick (ca. 200° bei 45 s, 360° ab 80 s) → Detail: Die Kamera umkreist den Ort langsam und zeigt alle Seiten. Bei „Ruhig“ bleibt die Kamera stehen."
              checked={form.perspectives}
              onChange={(v) => setField('perspectives', v)}
              id="show-perspectives"
            />

            <Toggle
              label="Zufällige Reihenfolge"
              hint="Nach jeder Runde neu gemischt – kein Ort kommt direkt doppelt."
              checked={form.shuffle}
              onChange={(v) => setField('shuffle', v)}
              id="show-shuffle"
            />
          </section>

          <section className="panel">
            <h2 className="panel-title"><Icon name="layers" size={18} /> Karte &amp; Overlay</h2>
            <div className="setting">
              <span className="field-label">Kartenstil</span>
              <Segmented options={STYLE_OPTIONS} value={form.style} onChange={(v) => setField('style', v)} ariaLabel="Kartenstil" />
              <p className="field-hint">
                {form.style === 'google3d'
                  ? 'Google 3D: fotorealistische 3D-Kacheln von Google (Photorealistic 3D Tiles) zeigen Städte und Wahrzeichen als echte, begehbare Umgebung. Benötigt einen Google-Maps-API-Key mit aktivierter Map Tiles API und Internetzugang; ohne Key oder bei einem Fehler fällt die Show automatisch auf Satellit zurück.'
                  : form.style === 'opencities3d'
                    ? 'OpenCities 3D: frei zugängliche 3D-Stadtmodelle von OpenCities (opencities.dev) mit Gebäuden, Straßen und Gelände aus OpenStreetMap-Daten (ODbL) – ohne API-Key. Für Orte mit OpenCities-Datensatz; Orte ohne Datensatz oder bei einem Ladefehler fallen automatisch auf Satellit bzw. 3D-Modelle zurück.'
                    : form.style === '3d'
                      ? '3D-Karte: Straßen, Wasser, Grünflächen und extrudierte Gebäude aus OpenStreetMap – wirkt wie ein Stadtmodell und lässt sich von allen Seiten umkreisen.'
                      : 'Satellit: echte Satelliten- und Luftaufnahmen von Esri, mit 3D-Terrain in den Bergen. Bauwerke mit kuratiertem 3D-Modell (z. B. Taj Mahal, Eiffelturm, Kolosseum …) werden als frei lizenzierte 3D-Modelle von allen Seiten gezeigt; übrige Bauwerke wechseln auf die 3D-Karte.'}
              </p>
            </div>

            {form.style === 'opencities3d' && (
              <div className="setting opencities-info" data-opencities-info>
                <p className="field-hint">
                  OpenCities 3D benötigt keinen API-Key. Die Show blendet den Quellen- und Lizenzhinweis
                  je Ort sichtbar ein: <strong>Map: OpenCities (opencities.dev), © OpenStreetMap-Mitwirkende
                  und weitere Quellen, Daten unter der ODbL 1.0</strong>. Die OpenCities-Software steht unter
                  der MIT-Lizenz (© William Zhu and OpenCities contributors); Avatare, Porträts und Musik
                  von OpenCities werden nicht verwendet. Gebäude, Gelände und Beschriftungen kommen direkt
                  aus dem OpenCities-Datensatz; die Schalter für Terrain, 3D-Gebäude und Ortsnamen gelten
                  für die übrigen Kartenstile.
                </p>
                <p className="field-hint">
                  <a className="text-link" href="https://opencities.dev" target="_blank" rel="noreferrer">
                    opencities.dev <Icon name="external" size={12} />
                  </a>
                  {' '}·{' '}
                  <a className="text-link" href="https://github.com/william-wei-zhu/opencities/blob/main/ATTRIBUTION.md" target="_blank" rel="noreferrer">
                    OpenCities-Attribution <Icon name="external" size={12} />
                  </a>
                  {' '}·{' '}
                  <a className="text-link" href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noreferrer">
                    ODbL 1.0 <Icon name="external" size={12} />
                  </a>
                </p>
              </div>
            )}

            {form.style === 'google3d' && (
            <div className="setting google-access">
              <div className="setting-head">
                <span className="field-label">Google-3D-Zugang <span className="field-optional">optional</span></span>
                <span className={`key-status ${google3d?.configured ? 'is-configured' : ''}`}>
                  {google3d?.configured ? `Key gespeichert (${google3d.key_hint || '…'})` : 'Kein Key gespeichert'}
                </span>
              </div>
              <p className="field-hint">
                Für den Kartenstil „Google 3D“: In der Google Cloud Console die <strong>Map Tiles API</strong> aktivieren,
                einen API-Key erstellen (empfohlen: beschränkt auf die Map Tiles API und deine Website) und hier eintragen.
                Der Key wird nur auf diesem Server gespeichert und ausschließlich an Show-Seiten im Stil „Google 3D“ übermittelt.
              </p>
              <form className="google-key-form" onSubmit={handleSaveGoogleKey}>
                <label className="sr-only" htmlFor="google-key">Google-Maps-API-Key</label>
                <input
                  id="google-key"
                  className="input"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={200}
                  placeholder={google3d?.configured ? 'Neuen Key eingeben …' : 'AIza…'}
                  value={googleKeyInput}
                  onChange={(e) => { setGoogleKeyInput(e.target.value); setGoogleKeyError(''); setGoogleKeyMsg('') }}
                />
                <button type="submit" className="btn btn-ghost btn-sm" disabled={googleKeyBusy || !googleKeyInput.trim()}>
                  {googleKeyBusy ? <Spinner /> : <Icon name="check" size={15} />} Key speichern
                </button>
                {google3d?.configured && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={handleClearGoogleKey} disabled={googleKeyBusy}>
                    Entfernen
                  </button>
                )}
              </form>
              {googleKeyError && <p className="inline-msg inline-error"><Icon name="alert" size={14} /> {googleKeyError}</p>}
              {googleKeyMsg && <p className="inline-msg"><Icon name="check" size={14} /> {googleKeyMsg}</p>}
              <p className="field-hint">
                <a className="text-link" href="https://developers.google.com/maps/documentation/tile/3d-tiles" target="_blank" rel="noreferrer">
                  Anleitung: Google Photorealistic 3D Tiles <Icon name="external" size={12} />
                </a>
                {' '}· Ohne Key bleibt „Google 3D“ deaktiviert und die Show nutzt Satellit.
              </p>
            </div>
            )}
            {form.style !== 'opencities3d' && (
              <>
                <Toggle
                  label="3D-Terrain"
                  hint="Berge und Täler erhalten Höhe – die Kamera neigt sich über das Gelände."
                  checked={form.terrain}
                  onChange={(v) => setField('terrain', v)}
                  id="show-terrain"
                />
                <Toggle
                  label="3D-Gebäude & 3D-Modelle"
                  hint="Extrudierte Häuser aus OpenStreetMap für die 3D-Karte und kuratierte, frei lizenzierte 3D-Modelle (Taj Mahal, Eiffelturm, Kolosseum, Big Ben, Golden Gate …) für die plastische Nahansicht."
                  checked={form.buildings}
                  onChange={(v) => setField('buildings', v)}
                  id="show-buildings"
                />
                <Toggle
                  label="Ortsnamen auf der Karte"
                  hint={form.style === '3d'
                    ? 'Zeigt Orts-, Stadt- und Gewässernamen auf der 3D-Karte.'
                    : 'Blendet Kartenbeschriftungen über das Satellitenbild ein.'}
                  checked={form.labels}
                  onChange={(v) => setField('labels', v)}
                  id="show-labels"
                />
              </>
            )}
            <Toggle
              label="Titel & Beschreibung"
              hint="Name, Land, Kategorie und Text des Ortes als Overlay."
              checked={form.overlay}
              onChange={(v) => setField('overlay', v)}
              id="show-overlay"
            />
            <Toggle
              label="Ortszeit einblenden"
              hint="Zeigt die ungefähre lokale Uhrzeit des Ortes."
              checked={form.clock}
              onChange={(v) => setField('clock', v)}
              id="show-clock"
            />
            <div className="field setting-text">
              <label className="field-label" htmlFor="show-desc">Beschreibung der Show <span className="field-optional">optional</span></label>
              <textarea
                id="show-desc"
                className="input textarea"
                rows={2}
                maxLength={400}
                value={form.description}
                onChange={(e) => setField('description', e.target.value)}
                placeholder="Ein Satz darüber, was diese Show zeigt."
              />
            </div>
          </section>
        </div>

        <div className="editor-col">
          <section className="panel">
            <div className="panel-head-row">
              <h2 className="panel-title"><Icon name="play" size={17} /> Orte der Show</h2>
              <span className="count-badge">{playlist.length} {playlist.length === 1 ? 'Ort' : 'Orte'} · {(playlist.length * form.interval / 60).toFixed(playlist.length * form.interval >= 600 ? 0 : 1).replace('.', ',')} Min pro Runde</span>
            </div>

            {playlist.length === 0 ? (
              <div className="playlist-empty">
                <Icon name="map" size={24} />
                <p>Noch keine Orte in dieser Show. Füge unten aus deinem Fundus hinzu.</p>
              </div>
            ) : (
              <ol className="playlist">
                {playlist.map((p, idx) => {
                  const cat = catByKey[p.category] || { label: 'Eigener Ort', color: '#ffd234' }
                  return (
                    <li key={p.id} className="playlist-item">
                      <span className="playlist-index">{String(idx + 1).padStart(2, '0')}</span>
                      <span className="playlist-info">
                        <span className="playlist-name">{p.name}</span>
                        <span className="playlist-sub">
                          <CategoryDot color={cat.color} size={6} /> {p.country || cat.label}
                        </span>
                      </span>
                      <span className="playlist-actions">
                        <button type="button" className="icon-btn icon-btn-sm" onClick={() => movePlace(idx, -1)} disabled={idx === 0} aria-label={`${p.name} nach oben`} title="Nach oben">
                          <Icon name="arrowUp" size={15} />
                        </button>
                        <button type="button" className="icon-btn icon-btn-sm" onClick={() => movePlace(idx, 1)} disabled={idx === playlist.length - 1} aria-label={`${p.name} nach unten`} title="Nach unten">
                          <Icon name="arrowDown" size={15} />
                        </button>
                        <button type="button" className="icon-btn icon-btn-sm icon-btn-danger" onClick={() => removePlace(p.id)} aria-label={`${p.name} entfernen`} title="Entfernen">
                          <Icon name="close" size={15} />
                        </button>
                      </span>
                    </li>
                  )
                })}
              </ol>
            )}
          </section>

          <section className="panel">
            <div className="panel-head-row">
              <h2 className="panel-title"><Icon name="plus" size={17} /> Orte hinzufügen</h2>
              <span className="count-badge">{available.length} verfügbar</span>
            </div>
            <div className="picker-tools">
              <div className="input-with-icon">
                <Icon name="search" size={16} />
                <input
                  className="input"
                  type="search"
                  placeholder="Fundus durchsuchen …"
                  value={pickerQuery}
                  onChange={(e) => setPickerQuery(e.target.value)}
                  aria-label="Verfügbare Orte durchsuchen"
                />
              </div>
              <select className="input select picker-select" value={pickerCat} onChange={(e) => setPickerCat(e.target.value)} aria-label="Kategorie filtern">
                <option value="all">Alle Kategorien</option>
                {usedCats.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
            </div>
            <ul className="picker-list">
              {available.length === 0 && (
                <li className="picker-empty">Keine weiteren Orte gefunden.</li>
              )}
              {available.slice(0, 60).map((p) => {
                const cat = catByKey[p.category] || { label: 'Eigener Ort', color: '#ffd234' }
                return (
                  <li key={p.id} className="picker-item">
                    <span className="playlist-info">
                      <span className="playlist-name">{p.name}</span>
                      <span className="playlist-sub">
                        <CategoryDot color={cat.color} size={6} /> {p.country || cat.label} · {formatCoords(p.lat, p.lng)}
                      </span>
                    </span>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => addPlace(p.id)}>
                      <Icon name="plus" size={15} /> Hinzufügen
                    </button>
                  </li>
                )
              })}
            </ul>
            {available.length > 60 && <p className="field-hint">Zeige die ersten 60 von {available.length} – nutze Suche oder Kategorie.</p>}
          </section>
        </div>
      </div>

      <div className="editor-bottom-save">
        <button type="button" className="btn btn-primary btn-lg" onClick={handleSave} disabled={!dirty || saving}>
          {saving ? <><Spinner /> Speichere …</> : <><Icon name="check" size={18} /> {dirty ? 'Änderungen speichern' : 'Alles gespeichert'}</>}
        </button>
      </div>

      {toast && <div className="toast" role="status"><Icon name="check" size={16} /> {toast}</div>}
    </div>
  )
}
