import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'

const IMAGERY_URL = import.meta.env.VITE_IMAGERY_URL
  || 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
const LABELS_URL = import.meta.env.VITE_LABELS_URL
  || 'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'
const DEM_URL = import.meta.env.VITE_DEM_URL
  || 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'

function computePose(place, motion) {
  const zoom = Number(place.zoom) || 13
  const pitch = Math.min(75, Math.max(0, Number(place.pitch ?? 55)))
  const bearing = Number(place.bearing) || 0
  let z0 = zoom
  let z1 = zoom
  let b0 = bearing
  let b1 = bearing
  if (motion === 'orbit') {
    z0 = zoom - 0.12
    z1 = Math.min(19.2, zoom + 0.16)
    b0 = bearing - 7
    b1 = bearing + 7
  } else if (motion === 'zoom') {
    z0 = zoom - 0.42
    z1 = Math.min(19.2, zoom + 0.38)
    b0 = bearing - 2
    b1 = bearing + 4
  }
  return { z0, z1, b0, b1, pitch }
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

      const intervalMs = Math.max(2, Number(opts.interval) || 20) * 1000
      const effect = opts.effect === 'fly' ? 'fly' : 'fade'
      const motionOpt = ['orbit', 'zoom', 'still'].includes(opts.motion) ? opts.motion : 'orbit'
      const { z0, z1, b0, b1, pitch } = computePose(place, motionOpt)
      const center = [Number(place.lng), Number(place.lat)]
      const instant = Boolean(opts.instant) || firstRef.current
      firstRef.current = false

      const setVeil = (opacity, duration) => {
        if (!veil) return
        veil.style.transitionDuration = `${duration}s`
        veil.style.opacity = String(opacity)
      }
      const jump = () => {
        if (gen !== genRef.current) return
        map.jumpTo({ center, zoom: z0, pitch, bearing: b0 })
      }
      const startMotion = (delayMs) => {
        if (gen !== genRef.current) return
        const duration = Math.max(900, intervalMs - delayMs)
        map.easeTo({
          center, zoom: z1, pitch, bearing: b1,
          duration, easing: (t) => t, essential: true,
        })
      }

      if (instant) {
        jump()
        setVeil(0, 0)
        requestAnimationFrame(() => {
          if (gen !== genRef.current) return
          startMotion(0)
        })
        return
      }

      if (effect === 'fly') {
        const transitionMs = Math.min(Math.max(0.5, Number(opts.transition) || 2), 10) * 1000
        const flightMs = Math.max(600, Math.min(transitionMs, intervalMs * 0.55))
        setVeil(0, 0)
        map.flyTo({ center, zoom: z0, pitch, bearing: b0, duration: flightMs, curve: 1.35, essential: true })
        let moved = false
        const onEnd = () => {
          if (moved) return
          moved = true
          map.off('moveend', onEnd)
          if (gen !== genRef.current) return
          startMotion(flightMs + 60)
        }
        map.on('moveend', onEnd)
        later(() => {
          if (gen !== genRef.current) return
          if (!moved) { moved = true; map.off('moveend', onEnd); startMotion(flightMs + 60) }
        }, flightMs + 500)
      } else {
        // Überblenden: kurz dunkel, umschalten, weich auftauen, dann langsame Bewegung
        setVeil(1, 0.38)
        later(() => {
          if (gen !== genRef.current) return
          jump()
          later(() => {
            if (gen !== genRef.current) return
            setVeil(0, 0.95)
            startMotion(1000)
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
