import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'

const IMAGERY_URL = import.meta.env.VITE_IMAGERY_URL
  || 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
const LABELS_URL = import.meta.env.VITE_LABELS_URL
  || 'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'
const DEM_URL = import.meta.env.VITE_DEM_URL
  || 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
const OSM_TILES_URL = import.meta.env.VITE_OSM_TILES_URL
  || 'https://tiles.openfreemap.org/planet'
const GLYPHS_URL = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf'

const DARK_SKY = {
  'sky-color': '#0b1220',
  'sky-horizon-blend': 0.35,
  'horizon-color': '#1c2736',
  'horizon-fog-blend': 0.55,
  'fog-color': '#0a0f18',
  'fog-ground-blend': 0.35,
}
const LIGHT_SKY = {
  'sky-color': '#dfe6ea',
  'sky-horizon-blend': 0.4,
  'horizon-color': '#f2eee5',
  'horizon-fog-blend': 0.6,
  'fog-color': '#f2eee5',
  'fog-ground-blend': 0.4,
}

// Vektor-Ebenen der 3D-Karte (OpenFreeMap / OpenMapTiles)
const VECTOR_BASE_LAYERS = ['landcover', 'park', 'water', 'waterway', 'boundary', 'road-minor', 'road-major']
const VECTOR_LABEL_LAYERS = ['place-small', 'place-city', 'water-name']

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
 * Mit Perspektiven: Weitwinkel (Kontext) → 360°-Orbit (alle Seiten in 3D) → Detail (nah).
 * Bei kurzem Intervall (< 14 s) oder „Ruhig“ bleibt es bei einem einzelnen Bild.
 * Die 3D-Karte startet etwas weiter weg, damit die Gebäude als Stadtmodell wirken.
 */
function buildShots(place, motion, perspectives, intervalSec, styleKey) {
  const rawZoom = Number(place.zoom) || 13
  // Die 3D-Karte (Vektorkacheln bis Zoom 14) wirkt zwischen ~14,5 und ~15,3 am besten
  const zoom = styleKey === '3d'
    ? clampZoom(Math.max(14.5, Math.min(15.3, rawZoom)))
    : clampZoom(rawZoom)
  const pitch = clampPitch(Number(place.pitch ?? 55))
  const bearing = Number(place.bearing) || 0
  const zoomBoost = motion === 'zoom' ? 0.22 : 0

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
    end: { zoom: clampZoom(zoom - 0.72 + zoomBoost), pitch: clampPitch(Math.max(24, pitch - 20)), bearing: bearing - 16 },
  }
  const orbitAmount = intervalSec >= 28 ? 360 : 180
  const orbit = {
    start: { zoom: clampZoom(zoom - 0.18), pitch, bearing: bearing - 12 },
    end: { zoom: clampZoom(zoom + 0.18 + zoomBoost), pitch, bearing: bearing - 12 + orbitAmount },
    orbit: orbitAmount,
  }
  if (intervalSec < 28) return [wide, orbit]

  const closeFrom = styleKey === '3d' ? 0.35 : 0.65
  const closeTo = styleKey === '3d' ? 0.6 : 1.0
  const close = {
    start: { zoom: clampZoom(zoom + closeFrom), pitch: clampPitch(pitch + 8), bearing: bearing - 68 },
    end: { zoom: clampZoom(zoom + closeTo + zoomBoost), pitch: clampPitch(pitch + 8), bearing: bearing - 48 },
  }
  return [wide, orbit, close]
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

  const applyMapStyle = (styleKey, labels, buildings) => {
    const map = mapRef.current
    if (!map || !readyRef.current) return
    const is3d = styleKey === '3d'
    const setVis = (id, visible) => {
      try {
        if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none')
      } catch { /* Layer noch nicht bereit */ }
    }
    try { map.setPaintProperty('bg', 'background-color', is3d ? '#f2eee5' : '#05070a') } catch { /* optional */ }
    setVis('sat', !is3d)
    setVis('labels', !is3d && Boolean(labels))
    for (const id of VECTOR_BASE_LAYERS) setVis(id, is3d)
    setVis('buildings-3d', is3d && buildings !== false)
    for (const id of VECTOR_LABEL_LAYERS) setVis(id, is3d && Boolean(labels))
    try { map.setSky(is3d ? LIGHT_SKY : DARK_SKY) } catch { /* Sky optional */ }
  }

  useEffect(() => {
    const start = initialPlace || {}
    const initialShow = showRef.current || {}
    const start3d = initialShow.style === '3d'
    const startLabels = Boolean(initialShow.labels)
    const startBuildings = initialShow.buildings !== false
    const showVis = (visible) => (visible ? 'visible' : 'none')
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: {
        version: 8,
        glyphs: GLYPHS_URL,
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
          osm3d: {
            type: 'vector',
            url: OSM_TILES_URL,
            attribution: 'Karte © OpenFreeMap · Daten © OpenStreetMap-Mitwirkende',
          },
        },
        layers: [
          {
            id: 'bg',
            type: 'background',
            paint: { 'background-color': start3d ? '#f2eee5' : '#05070a' },
          },
          {
            id: 'sat',
            type: 'raster',
            source: 'sat',
            layout: { visibility: showVis(!start3d) },
            paint: {
              'raster-opacity': 1,
              'raster-fade-duration': 400,
              'raster-saturation': -0.05,
              'raster-contrast': 0.02,
            },
          },
          {
            id: 'landcover',
            type: 'fill',
            source: 'osm3d',
            'source-layer': 'landcover',
            layout: { visibility: showVis(start3d) },
            paint: {
              'fill-color': ['match', ['get', 'class'],
                'wood', '#d5e0c4', 'grass', '#dde5cd', 'sand', '#efe4c2',
                'ice', '#e6eff1', 'wetland', '#cfe0d2', '#dfe6d2'],
              'fill-opacity': 1,
              'fill-antialias': false,
            },
          },
          {
            id: 'park',
            type: 'fill',
            source: 'osm3d',
            'source-layer': 'park',
            layout: { visibility: showVis(start3d) },
            paint: { 'fill-color': '#d3dfc0' },
          },
          {
            id: 'water',
            type: 'fill',
            source: 'osm3d',
            'source-layer': 'water',
            layout: { visibility: showVis(start3d) },
            paint: { 'fill-color': '#a9cadb' },
          },
          {
            id: 'waterway',
            type: 'line',
            source: 'osm3d',
            'source-layer': 'waterway',
            layout: { visibility: showVis(start3d) },
            paint: {
              'line-color': '#a9cadb',
              'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.6, 16, 2.5],
            },
          },
          {
            id: 'boundary',
            type: 'line',
            source: 'osm3d',
            'source-layer': 'boundary',
            layout: { visibility: showVis(start3d) },
            paint: { 'line-color': '#b9b2a2', 'line-width': 1, 'line-dasharray': [3, 2] },
          },
          {
            id: 'road-minor',
            type: 'line',
            source: 'osm3d',
            'source-layer': 'transportation',
            minzoom: 12,
            filter: ['all',
              ['!=', ['get', 'brunnel'], 'tunnel'],
              ['in', ['get', 'class'], ['literal', ['minor', 'service', 'track', 'path', 'pedestrian']]],
            ],
            layout: { visibility: showVis(start3d), 'line-cap': 'round', 'line-join': 'round' },
            paint: {
              'line-color': '#ffffff',
              'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.5, 16, 3.2],
            },
          },
          {
            id: 'road-major',
            type: 'line',
            source: 'osm3d',
            'source-layer': 'transportation',
            minzoom: 11,
            filter: ['all',
              ['!=', ['get', 'brunnel'], 'tunnel'],
              ['in', ['get', 'class'], ['literal', ['primary', 'secondary', 'tertiary', 'trunk', 'motorway']]],
            ],
            layout: { visibility: showVis(start3d), 'line-cap': 'round', 'line-join': 'round' },
            paint: {
              'line-color': ['match', ['get', 'class'],
                'motorway', '#f3c96b', 'trunk', '#f6d488', '#fbe4ae'],
              'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1, 16, 6],
            },
          },
          {
            id: 'buildings-3d',
            type: 'fill-extrusion',
            source: 'osm3d',
            'source-layer': 'building',
            minzoom: 13,
            layout: { visibility: showVis(start3d && startBuildings) },
            paint: {
              'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
              'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 0],
              'fill-extrusion-color': ['coalesce', ['get', 'colour'],
                ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 0],
                  0, '#d8d0c0', 40, '#e7e0d2', 120, '#f5f0e6', 300, '#ffffff'],
              ],
              'fill-extrusion-opacity': 1,
              'fill-extrusion-vertical-gradient': true,
            },
          },
          {
            id: 'labels',
            type: 'raster',
            source: 'labels',
            layout: { visibility: showVis(!start3d && startLabels) },
            paint: { 'raster-opacity': 0.82 },
          },
          {
            id: 'place-small',
            type: 'symbol',
            source: 'osm3d',
            'source-layer': 'place',
            minzoom: 13,
            filter: ['in', ['get', 'class'], ['literal', ['suburb', 'neighbourhood', 'quarter', 'hamlet', 'village']]],
            layout: {
              visibility: showVis(start3d && startLabels),
              'text-field': ['get', 'name'],
              'text-font': ['Noto Sans Regular'],
              'text-size': ['interpolate', ['linear'], ['zoom'], 13, 10, 16, 14],
              'text-transform': 'uppercase',
              'text-letter-spacing': 0.12,
            },
            paint: {
              'text-color': '#8b8272',
              'text-halo-color': '#f7f4ec',
              'text-halo-width': 1.3,
            },
          },
          {
            id: 'place-city',
            type: 'symbol',
            source: 'osm3d',
            'source-layer': 'place',
            minzoom: 10,
            filter: ['in', ['get', 'class'], ['literal', ['city', 'town', 'state', 'country']]],
            layout: {
              visibility: showVis(start3d && startLabels),
              'text-field': ['get', 'name'],
              'text-font': ['Noto Sans Bold'],
              'text-size': ['interpolate', ['linear'], ['zoom'], 10, 11, 15, 17],
              'text-max-width': 8,
            },
            paint: {
              'text-color': '#3d372c',
              'text-halo-color': '#f7f4ec',
              'text-halo-width': 1.8,
            },
          },
          {
            id: 'water-name',
            type: 'symbol',
            source: 'osm3d',
            'source-layer': 'water_name',
            minzoom: 12,
            layout: {
              visibility: showVis(start3d && startLabels),
              'text-field': ['get', 'name'],
              'text-font': ['Noto Sans Italic'],
              'text-size': 12,
              'text-letter-spacing': 0.08,
            },
            paint: {
              'text-color': '#4f7f9c',
              'text-halo-color': '#f7f4ec',
              'text-halo-width': 1.3,
            },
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

    map.on('load', () => {
      readyRef.current = true
      applyTerrain(showRef.current?.terrain)
      applyMapStyle(
        showRef.current?.style || 'satellite',
        Boolean(showRef.current?.labels),
        showRef.current?.buildings !== false,
      )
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

  const applyTerrain = (enabled) => {
    const map = mapRef.current
    if (!map || !readyRef.current) return
    try {
      map.setTerrain(enabled ? { source: 'dem', exaggeration: 1.25 } : null)
    } catch { /* Terrain optional */ }
  }

  // Terrain live umschalten
  useEffect(() => {
    applyTerrain(show?.terrain)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show?.terrain])

  // Kartenstil, Labels & 3D-Gebäude live umschalten
  useEffect(() => {
    applyMapStyle(
      show?.style || 'satellite',
      Boolean(show?.labels),
      show?.buildings !== false,
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show?.style, show?.labels, show?.buildings])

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
      const styleOpt = opts.style === '3d' ? '3d' : 'satellite'
      const shots = buildShots(place, motionOpt, perspectives, intervalSec, styleOpt)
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
        // Blickwinkel nacheinander: sanftes Driften, 360°-Orbit, weicher Schwenk zum nächsten
        const transMs = Math.round(Math.min(3600, Math.max(1800, total * 0.1)))
        const driftAvailable = Math.max(1800, total - (count - 1) * transMs)
        const weights = count === 2 ? [0.32, 0.68] : [0.22, 0.48, 0.30]
        const driftDurations = []
        let used = 0
        weights.forEach((w, i) => {
          const remaining = driftAvailable - used
          const dur = i === weights.length - 1
            ? Math.max(700, remaining)
            : Math.max(700, Math.round(driftAvailable * w))
          driftDurations.push(dur)
          used += dur
        })
        const driftShot = (idx) => {
          if (gen !== genRef.current) return
          const shot = shots[idx]
          const dur = driftDurations[idx]
          if (shot.orbit) {
            // Orbit in Segmenten (≤ 40°), damit MapLibre nicht auf den kürzesten Weg abkürzt
            const segments = Math.max(4, Math.ceil(Math.abs(shot.orbit) / 40))
            const segMs = Math.max(180, Math.round(dur / segments))
            const runSeg = (k) => {
              if (gen !== genRef.current || k >= segments) return
              const f = (k + 1) / segments
              map.easeTo({
                center,
                zoom: shot.start.zoom + (shot.end.zoom - shot.start.zoom) * f,
                pitch: shot.start.pitch + (shot.end.pitch - shot.start.pitch) * f,
                bearing: shot.start.bearing + shot.orbit * f,
                duration: segMs, easing: (t) => t, essential: true,
              })
              if (k + 1 < segments) later(() => runSeg(k + 1), segMs)
            }
            runSeg(0)
          } else {
            map.easeTo({
              center, zoom: shot.end.zoom, pitch: shot.end.pitch, bearing: shot.end.bearing,
              duration: dur, easing: (t) => t, essential: true,
            })
          }
          if (idx + 1 < count) {
            later(() => {
              if (gen !== genRef.current) return
              const next = shots[idx + 1].start
              map.easeTo({
                center, zoom: next.zoom, pitch: next.pitch, bearing: next.bearing,
                duration: transMs, easing: easeInOutCubic, essential: true,
              })
              later(() => driftShot(idx + 1), transMs)
            }, dur)
          }
        }
        driftShot(0)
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
      applyTerrain(showRef.current?.terrain)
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
