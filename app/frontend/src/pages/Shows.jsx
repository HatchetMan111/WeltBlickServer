import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api.js'
import Icon from '../icons.jsx'
import { ConfirmDialog, EFFECT_LABELS, EmptyState, MOTION_LABELS, Modal, Spinner } from '../ui.jsx'

export default function Shows() {
  const navigate = useNavigate()
  const [shows, setShows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [newOpen, setNewOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState('')
  const [toDelete, setToDelete] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [busyId, setBusyId] = useState(null)

  const load = async () => {
    try {
      setShows(await api.shows())
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const handleCreate = async (event) => {
    event.preventDefault()
    const name = newName.trim()
    if (!name) { setCreateError('Bitte einen Namen angeben.'); return }
    setCreating(true); setCreateError('')
    try {
      const created = await api.createShow({ name })
      setNewOpen(false)
      navigate(`/shows/${created.id}`)
    } catch (err) {
      setCreateError(err.message)
    } finally {
      setCreating(false)
    }
  }

  const handleDuplicate = async (show) => {
    setBusyId(show.id)
    try {
      await api.duplicateShow(show.id)
      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusyId(null)
    }
  }

  const handleDelete = async () => {
    if (!toDelete) return
    setDeleting(true)
    try {
      await api.deleteShow(toDelete.id)
      setToDelete(null)
      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Shows</p>
          <h1>Deine Shows</h1>
          <p className="page-sub">Jede Show ist eine Playlist aus Orten mit eigenem Takt – abspielbar auf jedem Bildschirm.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => { setNewName(''); setCreateError(''); setNewOpen(true) }}>
          <Icon name="plus" size={18} /> Neue Show
        </button>
      </header>

      {error && <div className="alert alert-error"><Icon name="alert" size={16} /> {error}</div>}

      {loading ? (
        <div className="loading-row"><Spinner /> Lade Shows …</div>
      ) : shows.length === 0 ? (
        <EmptyState icon="layers" title="Noch keine Show">
          <p>Lege eine Show an, wähle Orte aus und starte sie im Vollbild auf deinem Bildschirm.</p>
          <button type="button" className="btn btn-primary" onClick={() => setNewOpen(true)}>
            <Icon name="plus" size={17} /> Neue Show anlegen
          </button>
        </EmptyState>
      ) : (
        <div className="show-list">
          {shows.map((show) => (
            <article key={show.id} className="show-row">
              <div className="show-row-main">
                <div className="show-row-title">
                  <h2>{show.name}</h2>
                  <code className="show-path">/show/{show.slug}</code>
                </div>
                {show.description && <p className="show-desc">{show.description}</p>}
                <div className="chip-row">
                  <span className="chip chip-accent"><Icon name="clock" size={13} /> {show.interval} s pro Ort</span>
                  <span className="chip"><Icon name="map" size={13} /> {show.place_count} Orte</span>
                  <span className="chip">{MOTION_LABELS[show.motion] || show.motion}</span>
                  <span className="chip">{EFFECT_LABELS[show.effect] || show.effect}</span>
                  {show.shuffle && <span className="chip"><Icon name="shuffle" size={13} /> Zufall</span>}
                  {show.terrain && <span className="chip">3D-Terrain</span>}
                  {!show.overlay && <span className="chip">Ohne Overlay</span>}
                </div>
              </div>
              <div className="show-row-actions">
                <a className="btn btn-primary" href={`/show/${show.slug}`} target="_blank" rel="noreferrer">
                  <Icon name="play" size={16} /> Öffnen
                </a>
                <Link className="btn btn-ghost" to={`/shows/${show.id}`}>
                  <Icon name="sliders" size={16} /> Bearbeiten
                </Link>
                <div className="show-row-minor">
                  <button type="button" className="icon-btn" title="Duplizieren" aria-label={`${show.name} duplizieren`}
                    disabled={busyId === show.id} onClick={() => handleDuplicate(show)}>
                    {busyId === show.id ? <Spinner /> : <Icon name="copy" size={16} />}
                  </button>
                  <button type="button" className="icon-btn icon-btn-danger" title="Löschen" aria-label={`${show.name} löschen`}
                    onClick={() => setToDelete(show)}>
                    <Icon name="trash" size={16} />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {newOpen && (
        <Modal
          title="Neue Show"
          subtitle="Ein Name genügt – Orte und Takt stellst du gleich danach ein."
          onClose={() => setNewOpen(false)}
          footer={
            <>
              <button type="button" className="btn btn-ghost" onClick={() => setNewOpen(false)} disabled={creating}>Abbrechen</button>
              <button type="submit" form="new-show-form" className="btn btn-primary" disabled={creating}>
                {creating ? <><Spinner /> Lege an …</> : <><Icon name="plus" size={17} /> Show anlegen</>}
              </button>
            </>
          }
        >
          <form id="new-show-form" onSubmit={handleCreate} className="form-grid">
            <div className="field span-2">
              <label className="field-label" htmlFor="new-show-name">Name der Show</label>
              <input id="new-show-name" className="input" type="text" maxLength={120} autoFocus
                placeholder="z. B. Nachtansichten, Küsten der Welt …"
                value={newName} onChange={(e) => setNewName(e.target.value)} />
            </div>
            {createError && <p className="inline-msg inline-error span-2"><Icon name="alert" size={14} /> {createError}</p>}
          </form>
        </Modal>
      )}

      {toDelete && (
        <ConfirmDialog
          title="Show löschen?"
          message={`„${toDelete.name}“ wird gelöscht. Die Orte selbst bleiben im Fundus erhalten.`}
          confirmLabel="Show löschen"
          busy={deleting}
          onConfirm={handleDelete}
          onClose={() => setToDelete(null)}
        />
      )}
    </div>
  )
}
