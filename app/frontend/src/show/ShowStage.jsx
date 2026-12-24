import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'

const IMAGERY_URL = import.meta.env.VITE_IMAGERY_URL
  || 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
const LABELS_URL = import.meta.env.VITE_LABELS_URL
  || 'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'
const DEM_URL = import.meta.env.VITE_DEM_URL
  || 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'

function clampZoom(z) {
  return Math.min(18.9, Math.max(2, z))
}

function clampPitch(p) {
  return Math.min(74, Math.max(0, p))
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

/**
 * Blickwinkel-Sequenz für einen Ort.
 * Mit Perspektiven: Weitwinkel (Kontext) → Heldenblick (3D) → Detail (nah).
 * Bei kurzem Intervall (< 14 s) oder „Ruhig“ bleibt es bei einem einzelnen Bild.
 */
function buildShots(place, motion, perspectives, intervalSec) {
  const zoom = clampZoom(Number(place.zoom) || 13)
  const pitch = clampPitch(Number(place.pitch ?? 55))
  const bearing = Number(place.bearing) || 0

  if (motion === 'still') {
    return [{ start: { zoom, pitch, bearing }, end: { zoom, pitch, bearing } }]
  }

  if (!perspectives || intervalSec < 14) {
    const spread = motion === 'zoom'
      ? { z0: -0.42, z1: 0.38, b0: -2, b1: 4 }
      : { z0: -0.12, z1: 0.16, b0: -7, b1: 7 }
    return [{
      start: { zoom: clampZoom(zoom + spread.z0), pitch, bearing: bearing + spread.b0 },
      end: { zoom: clampZoom(zoom + spread.z1), pitch, bearing: bearing + spread.b1 },
    }]
  }

  const wide = {
    start: { zoom: clampZoom(zoom - 1.15), pitch: clampPitch(Math.max(22, pitch - 26)), bearing: bearing - 32 },
    end: { zoom: clampZoom(zoom - 0.72), pitch: clampPitch(Math.max(24, pitch - 20)), bearing: bearing - 16 },
  }
  const hero = {
    start: { zoom: clampZoom(zoom - 0.12), pitch, bearing: bearing - 4 },
    end: { zoom: clampZoom(zoom + 0.28), pitch, bearing: bearing + 12 },
  }
  const close = {
    start: { zoom: clampZoom(zoom + 0.72), pitch: clampPitch(pitch + 8), bearing: bearing + 28 },
    end: { zoom: clampZoom(zoom + 1.08), pitch: clampPitch(pitch + 8), bearing: bearing + 44 },
  }
  if (motion === 'zoom') {
    for (const shot of [wide, hero, close]) {
      shot.end.zoom = clampZoom(shot.end.zoom + 0.22)
    }
  }
  return intervalSec >= 28 ? [wide, hero, close] : [wide, hero]
}

const ShowStage = forwardRef(function ShowStage({ show, initialPlace, onReady }, ref) {
  const containerRef = useRef(null)
  const veilRef = useRef(null)
  const mapRef = useRef(null)
  const readyRef = useRef(false)
  const timersRef = useRef(new Set())
  const genRef = useRef(0)
  const firstRef = useRef(true)
  const showRef = useRef(show)
  const onReadyRef = useRef(onReady)
  showRef.current = show
  onReadyRef.current = onReady

  const clearTimers = () => {
    for (const id of timersRef.current) clearTimeout(id)
    timersRef.current.clear()
  }
  const later = (fn, ms) => {
    const id = setTimeout(() => {
      timersRef.current.delete(id)
      fn()
    }, ms)
    timersRef.current.add(id)
    return id
  }

  useEffect(() => {
    const start = initialPlace || {}
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: {
        version: 8,
        sources: {
          sat: {
            type: 'raster',
            tiles: [IMAGERY_URL],
            tileSize: 256,
            maxzoom: 19,
            attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
          },
          labels: {
            type: 'raster',
            tiles: [LABELS_URL],
            tileSize: 256,
            maxzoom: 19,
          },
          dem: {
            type: 'raster-dem',
            tiles: [DEM_URL],
            tileSize: 256,
            maxzoom: 15,
            encoding: 'terrarium',
            attribution: 'Terrain © AWS / Mapzen',
          },
        },
        layers: [
          { id: 'bg', type: 'background', paint: { 'background-color': '#05070a' } },
          {
            id: 'sat',
            type: 'raster',
            source: 'sat',
            paint: {
              'raster-opacity': 1,
              'raster-fade-duration': 400,
              'raster-saturation': -0.05,
              'raster-contrast': 0.02,
            },
          },
          {
            id: 'labels',
            type: 'raster',
            source: 'labels',
            layout: { visibility: 'none' },
            paint: { 'raster-opacity': 0.82 },
          },
        ],
      },
      center: [start.lng ?? 2.2945, start.lat ?? 48.8584],
      zoom: Math.max(1.5, (Number(start.zoom) || 13) - 0.42),
      pitch: Number(start.pitch ?? 55),
      bearing: Number(start.bearing) || 0,
      interactive: false,
      attributionControl: false,
      antialias: true,
      maxPitch: 78,
      fadeDuration: 300,
    })
    mapRef.current = map

    const applyTerrain = (enabled) => {
      try {
        map.setTerrain(enabled ? { source: 'dem', exaggeration: 1.25 } : null)
      } catch { /* Terrain optional */ }
    }
    const applyLabels = (enabled) => {
      try {
        if (map.getLayer('labels')) map.setLayoutProperty('labels', 'visibility', enabled ? 'visible' : 'none')
      } catch { /* Layer noch nicht bereit */ }
    }

    map.on('load', () => {
      readyRef.current = true
      try {
        map.setSky({
          'sky-color': '#0b1220',
          'sky-horizon-blend': 0.35,
          'horizon-color': '#1c2736',
          'horizon-fog-blend': 0.55,
          'fog-color': '#0a0f18',
          'fog-ground-blend': 0.35,
        })
      } catch { /* Sky optional (MapLibre < 5) */ }
      applyTerrain(showRef.current?.terrain)
      applyLabels(Boolean(showRef.current?.labels))
      onReadyRef.current?.(true)
    })

    map.on('error', () => { /* Kachelfehler ignorieren – Show läuft weiter */ })

    return () => {
      clearTimers()
      readyRef.current = false
      mapRef.current = null
      try { map.remove() } catch { /* bereits entfernt */ }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Terrain & Labels live umschalten
  useEffect(() => {
    const map = mapRef.current
    if (!map || !readyRef.current) return
    try {
      map.setTerrain(show?.terrain ? { source: 'dem', exaggeration: 1.25 } : null)
    } catch { /* optional */ }
  }, [show?.terrain])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !readyRef.current) return
    try {
      if (map.getLayer('labels')) map.setLayoutProperty('labels', 'visibility', show?.labels ? 'visible' : 'none')
    } catch { /* optional */ }
  }, [show?.labels])

  useImperativeHandle(ref, () => ({
    goTo(place, opts = {}) {
      const map = mapRef.current
      const veil = veilRef.current
      if (!map || !place) return
      const gen = ++genRef.current
      clearTimers()

      const intervalSec = Math.max(2, Number(opts.interval) || 20)
      const intervalMs = intervalSec * 1000
      const effect = opts.effect === 'fly' ? 'fly' : 'fade'
      const motionOpt = ['orbit', 'zoom', 'still'].includes(opts.motion) ? opts.motion : 'orbit'
      const perspectives = opts.perspectives !== false
      const shots = buildShots(place, motionOpt, perspectives, intervalSec)
      const first = shots[0].start
      const center = [Number(place.lng), Number(place.lat)]
      const instant = Boolean(opts.instant) || firstRef.current
      firstRef.current = false

      const setVeil = (opacity, duration) => {
        if (!veil) return
        veil.style.transitionDuration = `${duration}s`
        veil.style.opacity = String(opacity)
      }
      const jump = (pose) => {
        if (gen !== genRef.current) return
        map.jumpTo({ center, zoom: pose.zoom, pitch: pose.pitch, bearing: pose.bearing })
      }
      const runSequence = (budgetMs) => {
        if (gen !== genRef.current) return
        const count = shots.length
        const total = Math.max(1400, budgetMs)
        if (count === 1) {
          const shot = shots[0]
          map.easeTo({
            center, zoom: shot.end.zoom, pitch: shot.end.pitch, bearing: shot.end.bearing,
            duration: total, easing: (t) => t, essential: true,
          })
          return
        }
        // Blickwinkel nacheinander: sanftes Driften im Blickwinkel, weicher Schwenk zum nächsten
        const transMs = Math.round(Math.min(3600, Math.max(1800, total * 0.1)))
        const driftMs = Math.max(900, Math.round((total - (count - 1) * transMs) / count))
        const drift = (idx) => {
          if (gen !== genRef.current) return
          const shot = shots[idx]
          map.easeTo({
            center, zoom: shot.end.zoom, pitch: shot.end.pitch, bearing: shot.end.bearing,
            duration: driftMs, easing: (t) => t, essential: true,
          })
          if (idx + 1 < count) {
            later(() => {
              if (gen !== genRef.current) return
              const next = shots[idx + 1].start
              map.easeTo({
                center, zoom: next.zoom, pitch: next.pitch, bearing: next.bearing,
                duration: transMs, easing: easeInOutCubic, essential: true,
              })
              later(() => drift(idx + 1), transMs)
            }, driftMs)
          }
        }
        drift(0)
      }

      if (instant) {
        jump(first)
        setVeil(0, 0)
        requestAnimationFrame(() => {
          if (gen !== genRef.current) return
          runSequence(intervalMs)
        })
        return
      }

      if (effect === 'fly') {
        const transitionMs = Math.min(Math.max(0.5, Number(opts.transition) || 2), 10) * 1000
        const flightMs = Math.max(600, Math.min(transitionMs, intervalMs * 0.55))
        setVeil(0, 0)
        map.flyTo({ center, zoom: first.zoom, pitch: first.pitch, bearing: first.bearing, duration: flightMs, curve: 1.35, essential: true })
        let moved = false
        const onEnd = () => {
          if (moved) return
          moved = true
          map.off('moveend', onEnd)
          if (gen !== genRef.current) return
          runSequence(Math.max(1500, intervalMs - flightMs - 60))
        }
        map.on('moveend', onEnd)
        later(() => {
          if (gen !== genRef.current) return
          if (!moved) {
            moved = true
            map.off('moveend', onEnd)
            runSequence(Math.max(1500, intervalMs - flightMs - 60))
          }
        }, flightMs + 500)
      } else {
        // Überblenden: kurz dunkel, auf den ersten Blickwinkel umschalten, weich auftauen, dann Perspektivenfahrt
        setVeil(1, 0.38)
        later(() => {
          if (gen !== genRef.current) return
          jump(first)
          later(() => {
            if (gen !== genRef.current) return
            setVeil(0, 0.95)
            later(() => runSequence(Math.max(1500, intervalMs - 1470)), 1000)
          }, 70)
        }, 400)
      }
    },
    forceTerrain() {
      const map = mapRef.current
      if (!map || !readyRef.current) return
      try { map.setTerrain(showRef.current?.terrain ? { source: 'dem', exaggeration: 1.25 } : null) } catch { /* optional */ }
    },
  }))

  return (
    <div className="show-stage">
      <div ref={containerRef} className="show-map" />
      <div ref={veilRef} className="show-veil" aria-hidden="true" />
    </div>
  )
})

export default ShowStage
