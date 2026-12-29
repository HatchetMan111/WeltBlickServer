import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api.js'
import Icon from '../icons.jsx'
import { CategoryDot, ConfirmDialog, EmptyState, Modal, Spinner, formatCoords } from '../ui.jsx'

const EMPTY_FORM = {
  name: '',
  country: '',
  category: 'eigene',
  description: '',
  lat: '',
  lng: '',
  zoom: 13,
  pitch: 55,
  bearing: 0,
}

function PlaceModal({ place, categories, onClose, onSaved }) {
  const isEdit = Boolean(place)
  const [form, setForm] = useState(() => {
    if (!place) return { ...EMPTY_FORM }
    return {
      name: place.name,
      country: place.country || '',
      category: place.category || 'eigene',
      description: place.description || '',
      lat: String(place.lat),
      lng: String(place.lng),
      zoom: place.zoom,
      pitch: place.pitch,
      bearing: place.bearing,
    }
  })
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  // Google-Maps-Link / Koordinaten
  const [urlInput, setUrlInput] = useState('')
  const [urlBusy, setUrlBusy] = useState(false)
  const [urlError, setUrlError] = useState('')
  const [urlInfo, setUrlInfo] = useState('')

  // Ortssuche (OSM + Katalog)
  const [searchQ, setSearchQ] = useState('')
  const [searchBusy, setSearchBusy] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [searchRemoteError, setSearchRemoteError] = useState(false)
  const [searchResults, setSearchResults] = useState([])
  const [catalogHits, setCatalogHits] = useState([])
  const searchSeq = useRef(0)

  useEffect(() => {
    const q = searchQ.trim()
    if (q.length < 2) {
      // Laufende Anfrage verwerfen, damit sie nicht nach dem Leeren noch Ergebnisse einsetzt.
      searchSeq.current += 1
      setSearchResults([]); setCatalogHits([]); setSearchBusy(false); setSearchError('')
      setSearchRemoteError(false)
      return undefined
    }
    const seq = ++searchSeq.current
    setSearchBusy(true)
    setSearchError('')
    const timer = setTimeout(() => {
      api.geocode(q)
        .then((data) => {
          if (seq !== searchSeq.current) return
          const results = data.results || []
          setCatalogHits(results.filter((r) => r.source === 'catalog'))
          setSearchResults(results.filter((r) => r.source !== 'catalog'))
          setSearchRemoteError(Boolean(data.remote_error))
        })
        .catch((err) => {
          if (seq !== searchSeq.current) return
          setSearchError(err.message)
          setSearchResults([]); setCatalogHits([]); setSearchRemoteError(false)
        })
        .finally(() => { if (seq === searchSeq.current) setSearchBusy(false) })
    }, 420)
    return () => clearTimeout(timer)
  }, [searchQ])

  const setField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }))

  const fillFromCandidate = (cand, { withDescription = false } = {}) => {
    setForm((prev) => ({
      ...prev,
      name: cand.name || prev.name,
      country: cand.country || '',
      lat: String(cand.lat),
      lng: String(cand.lng),
      zoom: cand.zoom ?? prev.zoom,
      pitch: cand.pitch ?? prev.pitch,
      bearing: cand.bearing ?? prev.bearing,
      description: withDescription ? (cand.description || '') : prev.description,
    }))
  }

  const handleImport = async () => {
    const value = urlInput.trim()
    if (!value) { setUrlError('Bitte einen Google-Maps-Link oder Koordinaten eingeben.'); return }
    setUrlBusy(true); setUrlError(''); setUrlInfo('')
    try {
      const cand = await api.placeFromUrl(value)
      fillFromCandidate(cand)
      setUrlInfo(`Übernommen: ${cand.name}${cand.country ? `, ${cand.country}` : ''}. Bitte unten prüfen und speichern.`)
    } catch (err) {
      setUrlError(err.message)
    } finally {
      setUrlBusy(false)
    }
  }

  const handleSave = async (event) => {
    event.preventDefault()
    setSaveError('')
    const name = form.name.trim()
    const lat = Number(String(form.lat).replace(',', '.'))
    const lng = Number(String(form.lng).replace(',', '.'))
    const zoom = Number(form.zoom)
    const pitch = Number(form.pitch)
    const bearing = Number(form.bearing)
    if (!name) { setSaveError('Bitte einen Namen angeben.'); return }
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) { setSaveError('Breitengrad muss zwischen -90 und 90 liegen.'); return }
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) { setSaveError('Längengrad muss zwischen -180 und 180 liegen.'); return }
    if (!Number.isFinite(zoom) || zoom < 2 || zoom > 19) { setSaveError('Zoom muss zwischen 2 und 19 liegen.'); return }
    if (!Number.isFinite(pitch) || pitch < 0 || pitch > 75) { setSaveError('Neigung muss zwischen 0 und 75 liegen.'); return }
    if (!Number.isFinite(bearing) || bearing < -180 || bearing > 180) { setSaveError('Blickrichtung muss zwischen -180 und 180 liegen.'); return }
    const payload = {
      name,
      country: form.country.trim(),
      category: form.category,
      description: form.description.trim(),
      lat,
      lng,
      zoom,
      pitch,
      bearing,
    }
    setSaving(true)
    try {
      const saved = isEdit ? await api.updatePlace(place.id, payload) : await api.createPlace(payload)
      onSaved(saved)
    } catch (err) {
      setSaveError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title={isEdit ? 'Ort bearbeiten' : 'Ort hinzufügen'}
      subtitle={isEdit ? place.name : 'Google-Maps-Link einlesen, nach einem Ort suchen oder Koordinaten eintragen.'}
      onClose={onClose}
      size="lg"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>Abbrechen</button>
          <button type="submit" form="place-form" className="btn btn-primary" disabled={saving}>
            {saving ? <><Spinner /> Speichere …</> : <><Icon name="check" size={17} /> {isEdit ? 'Änderungen speichern' : 'Ort speichern'}</>}
          </button>
        </>
      }
    >
      {!isEdit && (
        <div className="import-box">
          <div className="import-block">
            <label className="field-label" htmlFor="place-url">Google-Maps-Link oder Koordinaten</label>
            <div className="input-action-row">
              <input
                id="place-url"
                className="input"
                type="text"
                inputMode="url"
                placeholder="https://maps.app.goo.gl/…  oder  48.8584, 2.2945"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleImport() } }}
              />
              <button type="button" className="btn btn-ghost" onClick={handleImport} disabled={urlBusy}>
                {urlBusy ? <Spinner /> : <Icon name="link" size={16} />} Einlesen
              </button>
            </div>
            <p className="field-hint">In Google Maps Ort öffnen → Teilen → Link kopieren. Kurzlinks werden aufgelöst.</p>
            {urlError && <p className="inline-msg inline-error"><Icon name="alert" size={14} /> {urlError}</p>}
            {urlInfo && <p className="inline-msg inline-ok"><Icon name="check" size={14} /> {urlInfo}</p>}
          </div>

          <div className="import-block">
            <label className="field-label" htmlFor="place-search">Oder nach einem Ort suchen</label>
            <div className="input-with-icon">
              <Icon name="search" size={17} />
              <input
                id="place-search"
                className="input"
                type="search"
                placeholder="z. B. Schloss Heidelberg, Grönland, Angkor …"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                autoComplete="off"
              />
              {searchBusy && <span className="input-status"><Spinner /></span>}
            </div>
            {searchError && <p className="inline-msg inline-error"><Icon name="alert" size={14} /> {searchError}</p>}
            {!searchError && searchRemoteError && (
              <p className="inline-msg"><Icon name="info" size={14} /> OpenStreetMap ist gerade nicht erreichbar – es werden nur Katalogtreffer angezeigt.</p>
            )}
            {catalogHits.length > 0 && (
              <p className="search-note">
                Bereits im Katalog: {catalogHits.slice(0, 3).map((r) => r.name).join(', ')}
              </p>
            )}
            {searchResults.length > 0 && (
              <ul className="search-results">
                {searchResults.map((r, idx) => (
                  <li key={`${r.lat}-${r.lng}-${idx}`}>
                    <button
                      type="button"
                      className="search-result"
                      onClick={() => {
                        fillFromCandidate(r)
                        setSearchQ('')
                        setSearchResults([])
                        setCatalogHits([])
                        setUrlInfo(`Übernommen: ${r.name}${r.country ? `, ${r.country}` : ''}. Bitte unten prüfen und speichern.`)
                      }}
                    >
                      <span className="search-result-main">
                        <strong>{r.name}</strong>
                        <small>{r.country || r.display_name}</small>
                      </span>
                      <span className="search-result-src">{r.source_label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="import-divider"><span>oder manuell</span></div>
        </div>
      )}

      <form id="place-form" className="form-grid" onSubmit={handleSave}>
        <div className="field span-2">
          <label className="field-label" htmlFor="place-name">Name *</label>
          <input id="place-name" className="input" type="text" required maxLength={120}
            value={form.name} onChange={(e) => setField('name', e.target.value)} placeholder="z. B. Schloss Heidelberg" />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="place-country">Land / Region</label>
          <input id="place-country" className="input" type="text" maxLength={80}
            value={form.country} onChange={(e) => setField('country', e.target.value)} placeholder="Deutschland" />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="place-category">Kategorie</label>
          <select id="place-category" className="input select" value={form.category}
            onChange={(e) => setField('category', e.target.value)}>
            {categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </select>
        </div>
        <div className="field span-2">
          <label className="field-label" htmlFor="place-desc">Beschreibung <span className="field-optional">für die Show</span></label>
          <textarea id="place-desc" className="input textarea" rows={2} maxLength={600}
            value={form.description} onChange={(e) => setField('description', e.target.value)}
            placeholder="Ein Satz, der den Ort im Film begleitet." />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="place-lat">Breitengrad *</label>
          <input id="place-lat" className="input" type="number" inputMode="decimal" step="any" min={-90} max={90} required
            value={form.lat} onChange={(e) => setField('lat', e.target.value)} placeholder="48.8584" />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="place-lng">Längengrad *</label>
          <input id="place-lng" className="input" type="number" inputMode="decimal" step="any" min={-180} max={180} required
            value={form.lng} onChange={(e) => setField('lng', e.target.value)} placeholder="2.2945" />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="place-zoom">Zoom <span className="field-optional">11–13 Landschaft, 15–17 Bauwerk</span></label>
          <input id="place-zoom" className="input" type="number" step="0.1" min={2} max={19}
            value={form.zoom} onChange={(e) => setField('zoom', e.target.value)} />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="place-pitch">Neigung <span className="field-optional">0–75°</span></label>
          <input id="place-pitch" className="input" type="number" step="1" min={0} max={75}
            value={form.pitch} onChange={(e) => setField('pitch', e.target.value)} />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="place-bearing">Blickrichtung <span className="field-optional">−180° bis 180°</span></label>
          <input id="place-bearing" className="input" type="number" step="1" min={-180} max={180}
            value={form.bearing} onChange={(e) => setField('bearing', e.target.value)} />
        </div>
        {saveError && <p className="inline-msg inline-error span-2"><Icon name="alert" size={14} /> {saveError}</p>}
      </form>
    </Modal>
  )
}

export default function Places() {
  const [places, setPlaces] = useState([])
  const [categories, setCategories] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [source, setSource] = useState('all')
  const [modal, setModal] = useState(null) // { place } | {}
  const [toDelete, setToDelete] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [notice, setNotice] = useState('')
  const [visibleCount, setVisibleCount] = useState(24)

  const load = async () => {
    setLoading(true)
    try {
      const [p, c] = await Promise.all([api.places(), api.categories()])
      setPlaces(p); setCategories(c); setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const catByKey = useMemo(() => Object.fromEntries(categories.map((c) => [c.key, c])), [categories])
  const usedCategories = useMemo(() => {
    const set = new Set(places.map((p) => p.category))
    return categories.filter((c) => set.has(c.key) || c.key !== 'eigene')
  }, [places, categories])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return places.filter((p) => {
      if (category !== 'all' && p.category !== category) return false
      if (source !== 'all' && p.source !== source) return false
      if (!q) return true
      return `${p.name} ${p.country} ${p.description}`.toLowerCase().includes(q)
    })
  }, [places, query, category, source])

  const counts = useMemo(() => {
    const byCat = {}
    for (const p of places) byCat[p.category] = (byCat[p.category] || 0) + 1
    return byCat
  }, [places])

  useEffect(() => { setVisibleCount(24) }, [query, category, source])
  const visiblePlaces = filtered.slice(0, visibleCount)

  const handleSaved = () => {
    setModal(null)
    load()
  }

  const handleDelete = async () => {
    if (!toDelete) return
    setDeleting(true)
    try {
      await api.deletePlace(toDelete.id)
      setToDelete(null)
      setNotice(`„${toDelete.name}“ wurde entfernt.`)
      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setDeleting(false)
    }
  }

  const handleRestore = async () => {
    setRestoring(true)
    setNotice('')
    try {
      const res = await api.restoreCatalog()
      setNotice(res.added > 0 ? `${res.added} Katalog-Orte ergänzt.` : 'Der Katalog ist vollständig.')
      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setRestoring(false)
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Orte</p>
          <h1>Orte der Welt</h1>
          <p className="page-sub">Kuratierter Katalog und eigene Orte – wähle, was auf dem Bildschirm erscheint.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setModal({})}>
          <Icon name="plus" size={18} /> Ort hinzufügen
        </button>
      </header>

      <div className="toolbar">
        <div className="input-with-icon toolbar-search">
          <Icon name="search" size={17} />
          <input
            className="input"
            type="search"
            placeholder="Orte durchsuchen …"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Orte durchsuchen"
          />
        </div>
        <div className="segmented" role="group" aria-label="Quelle filtern">
          {[
            { value: 'all', label: 'Alle' },
            { value: 'catalog', label: 'Katalog' },
            { value: 'custom', label: 'Eigene' },
          ].map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={`segmented-item ${source === opt.value ? 'is-active' : ''}`}
              onClick={() => setSource(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="chip-scroll" role="group" aria-label="Kategorie filtern">
        <button type="button" className={`filter-chip ${category === 'all' ? 'is-active' : ''}`} onClick={() => setCategory('all')}>
          Alle <span className="filter-count">{places.length}</span>
        </button>
        {usedCategories.map((c) => (
          <button
            key={c.key}
            type="button"
            className={`filter-chip ${category === c.key ? 'is-active' : ''}`}
            onClick={() => setCategory(c.key)}
          >
            <CategoryDot color={c.color} size={7} />
            {c.label}
            <span className="filter-count">{counts[c.key] || 0}</span>
          </button>
        ))}
      </div>

      {notice && (
        <div className="alert alert-ok">
          <Icon name="check" size={16} /> {notice}
          <button type="button" className="alert-close" onClick={() => setNotice('')} aria-label="Hinweis schließen">
            <Icon name="close" size={15} />
          </button>
        </div>
      )}
      {error && <div className="alert alert-error"><Icon name="alert" size={16} /> {error}</div>}

      {loading ? (
        <div className="loading-row"><Spinner /> Lade Orte …</div>
      ) : filtered.length === 0 ? (
        <EmptyState icon="map" title="Keine Orte gefunden">
          <p>Andere Suche probieren – oder einen eigenen Ort per Google-Maps-Link hinzufügen.</p>
          <button type="button" className="btn btn-primary" onClick={() => setModal({})}>
            <Icon name="plus" size={17} /> Ort hinzufügen
          </button>
        </EmptyState>
      ) : (
        <div className="place-grid">
          {visiblePlaces.map((p) => {
            const cat = catByKey[p.category] || { label: 'Eigener Ort', color: '#ffd234' }
            return (
              <article key={p.id} className="place-card">
                <div className="place-card-top">
                  <span className="cat-label" style={{ color: cat.color }}>
                    <CategoryDot color={cat.color} size={7} /> {cat.label}
                  </span>
                  {p.source === 'custom' && <span className="badge badge-custom">Eigener Ort</span>}
                </div>
                <h3 className="place-name">{p.name}</h3>
                {p.country && <p className="place-country">{p.country}</p>}
                {p.description && <p className="place-desc">{p.description}</p>}
                <div className="place-card-foot">
                  <span className="place-coords">{formatCoords(p.lat, p.lng)}</span>
                  <div className="place-actions">
                    <button type="button" className="icon-btn" title="Bearbeiten" aria-label={`${p.name} bearbeiten`}
                      onClick={() => setModal({ place: p })}>
                      <Icon name="pencil" size={16} />
                    </button>
                    <button type="button" className="icon-btn icon-btn-danger" title="Entfernen" aria-label={`${p.name} entfernen`}
                      onClick={() => setToDelete(p)}>
                      <Icon name="trash" size={16} />
                    </button>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {!loading && filtered.length > visibleCount && (
        <div className="load-more-row">
          <button type="button" className="btn btn-ghost" onClick={() => setVisibleCount((c) => c + 24)}>
            Weitere {Math.min(24, filtered.length - visibleCount)} Orte anzeigen
            <span className="load-more-count">{visibleCount} von {filtered.length}</span>
          </button>
        </div>
      )}

      <div className="places-footer">
        <span>Fehlt ein Katalog-Ort? </span>
        <button type="button" className="text-link" onClick={handleRestore} disabled={restoring}>
          <Icon name="refresh" size={14} className={restoring ? 'spin' : ''} />
          Katalog wiederherstellen
        </button>
      </div>

      {modal && (
        <PlaceModal
          place={modal.place}
          categories={categories}
          onClose={() => setModal(null)}
          onSaved={handleSaved}
        />
      )}

      {toDelete && (
        <ConfirmDialog
          title="Ort entfernen?"
          message={`„${toDelete.name}“ wird aus dem Fundus gelöscht und verschwindet auch aus allen Shows.`}
          confirmLabel="Ort entfernen"
          busy={deleting}
          onConfirm={handleDelete}
          onClose={() => setToDelete(null)}
        />
      )}
    </div>
  )
}
