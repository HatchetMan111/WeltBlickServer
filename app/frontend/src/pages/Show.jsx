import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { api } from '../api.js'
import Icon from '../icons.jsx'
import { Spinner } from '../ui.jsx'
import { BrandMark } from './Layout.jsx'
import ShowStage from '../show/ShowStage.jsx'
import { modelAsset } from '../show/models.js'

function shuffleArray(list) {
  const arr = [...list]
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

function buildPlay(places, shuffle, preferredId = null) {
  if (!places.length) return { order: [], index: 0, seq: 0 }
  const ids = places.map((p) => p.id)
  if (shuffle) {
    const hasPref = preferredId != null && ids.includes(preferredId)
    const rest = shuffleArray(ids.filter((id) => id !== preferredId))
    return { order: hasPref ? [preferredId, ...rest] : rest, index: 0, seq: 0 }
  }
  const hasPref = preferredId != null && ids.includes(preferredId)
  return { order: ids, index: hasPref ? ids.indexOf(preferredId) : 0, seq: 0 }
}

function approxLocalTime(lng, date) {
  const offset = Math.max(-12, Math.min(14, Math.round(Number(lng || 0) / 15)))
  try {
    const zone = offset === 0 ? 'Etc/GMT' : `Etc/GMT${offset > 0 ? '-' : '+'}${Math.abs(offset)}`
    return new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: zone }).format(date)
  } catch {
    return ''
  }
}

export default function Show() {
  const { slug } = useParams()
  const [searchParams] = useSearchParams()
  const rawInterval = Number(searchParams.get('interval'))
  const urlInterval = Number.isFinite(rawInterval) && rawInterval >= 5 && rawInterval <= 900 ? Math.round(rawInterval) : null
  const kiosk = searchParams.get('kiosk') === '1'
  const rawPlace = Number(searchParams.get('place'))
  const placeParam = Number.isFinite(rawPlace) && rawPlace > 0 ? rawPlace : null

  const [payload, setPayload] = useState(null)
  const [play, setPlay] = useState({ order: [], index: 0, seq: 0 })
  const [paused, setPaused] = useState(false)
  const [online, setOnline] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [uiVisible, setUiVisible] = useState(true)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [overlayAllowed, setOverlayAllowed] = useState(true)
  const [stageReady, setStageReady] = useState(false)
  const [activeView, setActiveView] = useState('map')
  const [now, setNow] = useState(() => new Date())

  const stageRef = useRef(null)
  const payloadRef = useRef(null)
  const playRef = useRef(play)
  const showRef = useRef(null)
  const sigRef = useRef('')
  const pausedRef = useRef(false)
  const remainingRef = useRef(null)
  const deadlineRef = useRef(0)
  const timerRef = useRef(null)
  const hideTimerRef = useRef(null)
  playRef.current = play

  // ── Daten laden & live aktualisieren ───────────────────────────────────────
  useEffect(() => {
    let stopped = false
    let retryId = null
    payloadRef.current = null
    sigRef.current = ''
    showRef.current = null
    playRef.current = { order: [], index: 0, seq: 0 }

    const applyFresh = (data, initial) => {
      const sig = JSON.stringify({ s: data.show, p: data.places, g: data.google3d?.api_key || '' })
      if (!initial && sig === sigRef.current) return
      const prev = payloadRef.current
      sigRef.current = sig
      payloadRef.current = data
      showRef.current = data.show
      setPayload(data)

      if (initial) {
        const nextPlay = buildPlay(data.places, data.show.shuffle, placeParam)
        playRef.current = nextPlay
        setPlay(nextPlay)
        return
      }

      setPlay((old) => {
        const ids = data.places.map((p) => p.id)
        if (!ids.length) return { order: [], index: 0, seq: old.seq }
        const cur = old.order[old.index]
        if (cur != null && ids.includes(cur)) {
          const sameMembers = old.order.length === ids.length && ids.every((id) => old.order.includes(id))
          const shuffleChanged = Boolean(prev?.show?.shuffle) !== Boolean(data.show.shuffle)
          if (data.show.shuffle) {
            if (sameMembers && prev?.show?.shuffle && !shuffleChanged) return old
            const next = buildPlay(data.places, true, cur)
            return { ...next, seq: old.seq }
          }
          return { order: ids, index: ids.indexOf(cur), seq: old.seq }
        }
        const next = buildPlay(data.places, data.show.shuffle, null)
        return { ...next, seq: old.seq + 1 }
      })
    }

    const load = async (initial) => {
      try {
        const data = await api.publicShow(slug)
        if (stopped) return
        applyFresh(data, initial)
        setOnline(true)
        setLoadError('')
      } catch (err) {
        if (stopped) return
        if (!payloadRef.current) {
          setLoadError(err.message || 'Keine Verbindung zum Server.')
          setOnline(false)
          retryId = setTimeout(() => load(true), 2500)
        } else {
          setOnline(false)
        }
      }
    }

    load(true)
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible' && payloadRef.current) load(false)
    }, 8000)
    const onOnline = () => { load(!payloadRef.current) }
    const onOffline = () => setOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      stopped = true
      clearTimeout(retryId)
      clearInterval(poll)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug])

  const show = payload?.show || null
  const places = payload?.places || []
  const placeMap = useMemo(() => new Map(places.map((p) => [p.id, p])), [places])
  const currentPlace = placeMap.get(play.order[play.index]) || null
  const currentId = currentPlace?.id ?? null
  const effectiveInterval = urlInterval || show?.interval || 45
  const intervalRef = useRef(effectiveInterval)
  intervalRef.current = effectiveInterval
  const hasPlaces = Boolean(currentPlace)
  const googleKey = show?.style === 'google3d' ? (payload?.google3d?.api_key || '') : ''

  // ── Ablauf-Steuerung ───────────────────────────────────────────────────────
  const step = useCallback((delta) => {
    setPlay((prev) => {
      if (!prev.order.length) return prev
      let order = prev.order
      let idx = prev.index + delta
      if (delta > 0 && idx >= order.length) {
        if (showRef.current?.shuffle && order.length > 1) {
          const next = shuffleArray(order)
          if (next[0] === order[order.length - 1]) {
            ;[next[0], next[1]] = [next[1], next[0]]
          }
          order = next
        }
        idx = 0
      } else if (delta < 0 && idx < 0) {
        idx = order.length - 1
      }
      return { order, index: idx, seq: prev.seq + 1 }
    })
  }, [])

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const scheduleTimer = useCallback(() => {
    clearTimer()
    const ms = Math.max(150, remainingRef.current ?? intervalRef.current * 1000)
    remainingRef.current = ms
    deadlineRef.current = Date.now() + ms
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      remainingRef.current = null
      step(1)
    }, ms)
  }, [clearTimer, step])

  // Neuer Ort / neues Intervall → Timer neu starten
  useEffect(() => {
    if (!currentId) return undefined
    remainingRef.current = intervalRef.current * 1000
    if (pausedRef.current) {
      clearTimer()
    } else {
      scheduleTimer()
    }
    return () => clearTimer()
  }, [currentId, play.seq, effectiveInterval, clearTimer, scheduleTimer])

  // Pause / Weiter
  useEffect(() => {
    pausedRef.current = paused
    if (paused) {
      const hadTimer = timerRef.current != null
      clearTimer()
      if (hadTimer) remainingRef.current = Math.max(0, deadlineRef.current - Date.now())
      if (remainingRef.current == null) remainingRef.current = intervalRef.current * 1000
    } else if (playRef.current.order.length) {
      if (remainingRef.current == null) remainingRef.current = intervalRef.current * 1000
      scheduleTimer()
    }
  }, [paused, clearTimer, scheduleTimer])

  // Karte an den aktuellen Ort bewegen
  useEffect(() => {
    if (!currentPlace || !stageReady) return
    const s = showRef.current || {}
    stageRef.current?.goTo(currentPlace, {
      effect: s.effect || 'fade',
      transition: s.transition ?? 2,
      motion: s.motion || 'orbit',
      interval: intervalRef.current,
      perspectives: s.perspectives !== false,
      style: s.style || 'satellite',
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    currentId, play.seq, stageReady, effectiveInterval,
    currentPlace?.slug, currentPlace?.lat, currentPlace?.lng,
    currentPlace?.zoom, currentPlace?.pitch, currentPlace?.bearing,
    show?.style, show?.motion, show?.perspectives, show?.buildings, show?.effect, show?.transition,
    googleKey,
  ])

  useEffect(() => {
    if (!currentId) setStageReady(false)
  }, [currentId])

  const handleStageReady = useCallback((value) => setStageReady(Boolean(value)), [])
  const handleViewChange = useCallback((view) => {
    setActiveView(
      view === 'model' ? 'model'
        : view === 'google' ? 'google'
          : view === 'opencities' ? 'opencities'
            : 'map',
    )
  }, [])

  // ── Vollbild, Wake Lock, Tastatur, UI-Einblendung ──────────────────────────
  const toggleFullscreen = useCallback(() => {
    try {
      if (!document.fullscreenElement) {
        const result = document.documentElement.requestFullscreen?.()
        if (result && typeof result.catch === 'function') result.catch(() => {})
      } else {
        const result = document.exitFullscreen?.()
        if (result && typeof result.catch === 'function') result.catch(() => {})
      }
    } catch { /* Vollbild nicht unterstützt */ }
  }, [])

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement))
    onFs()
    document.addEventListener('fullscreenchange', onFs)
    return () => document.removeEventListener('fullscreenchange', onFs)
  }, [])

  useEffect(() => {
    let wakeLock = null
    let cancelled = false
    const request = async () => {
      try {
        if (!cancelled && 'wakeLock' in navigator && document.visibilityState === 'visible') {
          wakeLock = await navigator.wakeLock.request('screen')
        }
      } catch { /* Wake Lock braucht HTTPS/localhost – optional */ }
    }
    request()
    const onVis = () => { if (document.visibilityState === 'visible') request() }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVis)
      try { wakeLock?.release?.() } catch { /* egal */ }
    }
  }, [])

  const revealUi = useCallback(() => {
    setUiVisible(true)
    clearTimeout(hideTimerRef.current)
    hideTimerRef.current = setTimeout(() => setUiVisible(false), 3600)
  }, [])

  useEffect(() => {
    revealUi()
    return () => clearTimeout(hideTimerRef.current)
  }, [revealUi])

  useEffect(() => {
    const onKey = (event) => {
      const target = event.target
      const tag = target?.tagName
      const interactive = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
        || Boolean(target?.isContentEditable)
        || Boolean(target?.closest?.('button, a, [role="button"]'))
      const isSpace = event.key === ' ' || event.code === 'Space'
      // Leertaste auf fokussierten Schaltflächen/Formularfeldern nicht kapern:
      // dort soll die native Bedienung (z. B. Pause-Button) funktionieren.
      if (isSpace && (interactive || event.repeat)) return
      if (interactive && tag !== 'BUTTON' && tag !== 'A' && tag !== 'HTML' && tag !== 'BODY') return
      if (isSpace) {
        event.preventDefault()
        setPaused((p) => !p)
        revealUi()
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        step(1)
        revealUi()
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault()
        step(-1)
        revealUi()
      } else if (event.key === 'f' || event.key === 'F') {
        toggleFullscreen()
      } else if (event.key === 'o' || event.key === 'O') {
        setOverlayAllowed((v) => !v)
        revealUi()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [step, toggleFullscreen, revealUi])

  // Ortszeit alle 20 s aktualisieren, beim Ortswechsel sofort
  useEffect(() => { setNow(new Date()) }, [currentId])
  useEffect(() => {
    if (!show?.clock) return undefined
    const tick = setInterval(() => setNow(new Date()), 20000)
    return () => clearInterval(tick)
  }, [show?.clock])

  // Seitentitel
  useEffect(() => {
    document.title = currentPlace ? `${currentPlace.name} – WeltBlick` : 'WeltBlick'
  }, [currentPlace?.id])
  useEffect(() => () => { document.title = 'WeltBlick' }, [])

  // ── Darstellung ────────────────────────────────────────────────────────────
  if (!payload) {
    if (loadError) {
      return (
        <div className="show-root show-state">
          <div className="show-state-box">
            <BrandMark size={48} />
            <h1>Keine Verbindung zur Show</h1>
            <p>{loadError}</p>
            <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
              <Icon name="refresh" size={17} /> Erneut versuchen
            </button>
          </div>
        </div>
      )
    }
    return (
      <div className="show-root show-state">
        <div className="show-state-box">
          <BrandMark size={48} />
          <Spinner />
          <p>WeltBlick wird geladen …</p>
        </div>
      </div>
    )
  }

  const showOverlay = Boolean(show?.overlay) && overlayAllowed
  const category = currentPlace
    ? (payload.categories || []).find((c) => c.key === currentPlace.category)
    : null
  const localTime = currentPlace && show?.clock ? approxLocalTime(currentPlace.lng, now) : ''
  const counter = hasPlaces ? `${String(play.index + 1).padStart(2, '0')}/${String(places.length).padStart(2, '0')}` : ''

  return (
    <div
      className={`show-root ${uiVisible ? '' : 'ui-idle'}${activeView === 'opencities' ? ' has-opencities' : ''}`}
      onPointerMove={revealUi}
      onPointerDown={revealUi}
    >
      {hasPlaces ? (
        <>
          <ShowStage ref={stageRef} show={show} initialPlace={currentPlace} googleKey={googleKey} onReady={handleStageReady} onView={handleViewChange} />
          <div className="show-vignette" aria-hidden="true" />

          <header className="show-top">
            <span className="show-brand"><BrandMark size={22} /> <span>WeltBlick</span></span>
            <div className="show-top-right">
              {paused && <span className="show-chip show-chip-paused">Pausiert</span>}
              {!online && <span className="show-chip show-chip-offline"><Icon name="alert" size={12} /> Offline – letzter Stand</span>}
              <span className="show-counter" aria-label={`Ort ${play.index + 1} von ${places.length}`}>{counter}</span>
            </div>
          </header>

          {showOverlay && (
            <section className="show-info" key={currentPlace.id}>
              <div className="show-info-meta">
                {category && (
                  <span className="show-cat">
                    <span className="show-cat-line" style={{ background: category.color || '#ffd234' }} />
                    {category.label}
                  </span>
                )}
                {localTime && (
                  <span className="show-localtime"><Icon name="clock" size={13} /> ≈ {localTime} Uhr Ortszeit</span>
                )}
              </div>
              <h1 className="show-title">{currentPlace.name}</h1>
              {currentPlace.country && <p className="show-country">{currentPlace.country}</p>}
              {currentPlace.description && <p className="show-desc">{currentPlace.description}</p>}
            </section>
          )}

          <div className="show-attrib" aria-hidden="true">
            {activeView === 'google'
              ? 'Google Photorealistic 3D Tiles · Kacheln © Google'
              : activeView === 'opencities'
                ? 'OpenCities 3D · Daten © OpenStreetMap-Mitwirkende · ODbL 1.0'
                : activeView === 'model' && show?.buildings !== false && modelAsset(currentPlace)
                  ? `3D-Modell: ${modelAsset(currentPlace).credit}`
                  : show?.style === '3d'
                    ? 'Karte © OpenFreeMap · Daten © OpenStreetMap-Mitwirkende · Höhe © AWS/Mapzen'
                    : 'Satellit © Esri, Maxar, Earthstar Geographics · 3D-Modell © OpenFreeMap/OpenStreetMap-Mitwirkende · Höhe © AWS/Mapzen'}
          </div>

          <div className={`show-controls ${uiVisible ? 'is-visible' : ''}`} role="group" aria-label="Show-Steuerung">
            <button type="button" className="show-ctrl" onClick={() => { step(-1); revealUi() }} aria-label="Vorheriger Ort" title="Vorheriger Ort (←)">
              <Icon name="prev" size={19} />
            </button>
            <button type="button" className="show-ctrl show-ctrl-main" onClick={() => { setPaused((p) => !p); revealUi() }} aria-label={paused ? 'Weiter' : 'Pause'} title={paused ? 'Weiter (Leertaste)' : 'Pause (Leertaste)'}>
              <Icon name={paused ? 'play' : 'pause'} size={21} />
            </button>
            <button type="button" className="show-ctrl" onClick={() => { step(1); revealUi() }} aria-label="Nächster Ort" title="Nächster Ort (→)">
              <Icon name="next" size={19} />
            </button>
            <span className="show-ctrl-sep" aria-hidden="true" />
            <button type="button" className="show-ctrl" onClick={() => { toggleFullscreen(); revealUi() }} aria-label={isFullscreen ? 'Vollbild beenden' : 'Vollbild starten'} title={isFullscreen ? 'Vollbild beenden (F)' : 'Vollbild (F)'}>
              <Icon name={isFullscreen ? 'fullscreenExit' : 'fullscreen'} size={18} />
            </button>
            <button type="button" className="show-ctrl" onClick={() => { setOverlayAllowed((v) => !v); revealUi() }} aria-label="Overlay ein- oder ausblenden" title="Overlay (O)">
              <Icon name={overlayAllowed ? 'eye' : 'eyeOff'} size={18} />
            </button>
          </div>

          <div className={`show-hint ${uiVisible && !kiosk ? 'is-visible' : ''}`} aria-hidden="true">
            <span><kbd>Leertaste</kbd> Pause</span>
            <span><kbd>←</kbd> <kbd>→</kbd> Ort</span>
            <span><kbd>F</kbd> Vollbild</span>
            <span><kbd>O</kbd> Overlay</span>
          </div>

          <div className={`show-progress ${paused ? 'is-paused' : ''}`} key={`${currentPlace.id}-${play.seq}-${effectiveInterval}`}>
            <span style={{ animationDuration: `${effectiveInterval}s` }} />
          </div>
        </>
      ) : (
        <>
          <header className="show-top">
            <span className="show-brand"><BrandMark size={22} /> <span>WeltBlick</span></span>
          </header>
          <div className="show-empty">
            <Icon name="globe" size={44} />
            <h1>Diese Show hat noch keine Orte.</h1>
            <p>Öffne die Verwaltung und füge Orte aus deinem Fundus hinzu – sie erscheinen dann sofort hier.</p>
            <Link className="btn btn-primary" to={`/shows/${show?.id ?? ''}`}>
              <Icon name="plus" size={17} /> Orte auswählen
            </Link>
          </div>
        </>
      )}
    </div>
  )
}
