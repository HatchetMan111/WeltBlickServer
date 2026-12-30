import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { modelConfig, modelAsset, modelPoses } from './models.js'
import { openCitiesPlaceKey, openCitiesTarget } from './opencitiesPlaces.js'

// MapLibre 6 liefert den Worker als separate Datei – Vite muss ihn mit ausliefern
maplibregl.setWorkerUrl(maplibreWorkerUrl)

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

// Marmor-/Elfenbein-Palette für extrudierte Gebäude: OSM-Farben bleiben erhalten,
// „white“ (z. B. Taj Mahal) bekommt eine warme Marmor-Schattierung statt Weissflächen.
const IVORY_GRADIENT = ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 0],
  0, '#cbbfa7', 40, '#ded2ba', 120, '#f0e4cc', 300, '#fff6e2']
const MARBLE_GRADIENT = ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 0],
  0, '#b9ac93', 15, '#d8ccb4', 40, '#efe5d2', 70, '#fffaf0', 300, '#ffffff']
const BUILDING_COLOR = ['case',
  ['==', ['downcase', ['to-string', ['coalesce', ['get', 'colour'], '']]], 'white'], MARBLE_GRADIENT,
  ['has', 'colour'], ['to-color', ['get', 'colour']],
  IVORY_GRADIENT,
]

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
 * Ruhiger Rundumblick: ca. 8°/s – bei 45 s rund 200°, bei 60 s 270°, ab 80 s der volle Kreis.
 * (Vorher 360° in ~17 s = über 20°/s; das wirkte beim Zuschauen schwindelerregend.)
 */
function orbitSweep(intervalSec) {
  return Math.round(Math.min(360, Math.max(90, intervalSec * 4.5)))
}

function singleShot(motion, zoom, pitch, bearing, styleKey) {
  if (motion === 'still') {
    return [{ style: styleKey, start: { zoom, pitch, bearing }, end: { zoom, pitch, bearing } }]
  }
  if (motion === 'zoom') {
    return [{
      style: styleKey,
      start: { zoom: clampZoom(zoom - 0.42), pitch, bearing: bearing - 2 },
      end: { zoom: clampZoom(zoom + 0.38), pitch, bearing: bearing + 4 },
    }]
  }
  return [{
    style: styleKey,
    start: { zoom: clampZoom(zoom - 0.12), pitch, bearing: bearing - 7 },
    end: { zoom: clampZoom(zoom + 0.16), pitch, bearing: bearing + 7 },
  }]
}

/** Komplette 3D-Karten-Sequenz um ein Bauwerksmodell (Weitwinkel → 360°-Orbit → Detail) */
function modelShots(model, motion, intervalSec) {
  const zoomBoost = motion === 'zoom' ? 0.22 : 0
  const orbitAmount = orbitSweep(intervalSec)
  const wide = {
    style: '3d',
    start: { zoom: clampZoom(model.zoom - 0.85), pitch: clampPitch(Math.max(22, model.pitch - 24)), bearing: model.bearing - 34 },
    end: { zoom: clampZoom(model.zoom - 0.55 + zoomBoost * 0.5), pitch: clampPitch(Math.max(24, model.pitch - 18)), bearing: model.bearing - 18 },
  }
  const orbit = {
    style: '3d',
    start: { zoom: clampZoom(model.zoom - 0.12), pitch: clampPitch(model.pitch), bearing: model.bearing - 10 },
    end: { zoom: clampZoom(model.zoom + 0.12 + zoomBoost), pitch: clampPitch(model.pitch), bearing: model.bearing - 10 + orbitAmount },
    orbit: orbitAmount,
  }
  if (intervalSec < 28) return [wide, orbit]
  const closeStart = orbit.end.bearing + 8
  const close = {
    style: '3d',
    start: { zoom: clampZoom(model.zoom + 0.26), pitch: clampPitch(model.pitch + 5), bearing: closeStart },
    end: { zoom: clampZoom(model.zoom + 0.42 + zoomBoost), pitch: clampPitch(model.pitch + 5), bearing: closeStart + 18 },
  }
  return [wide, orbit, close]
}

/**
 * Satellit-Show mit 3D-Modell-Ort: Weitwinkel im Luftbild → Wechsel auf die 3D-Karte,
 * wo das extrudierte Bauwerk im 360°-Orbit von allen Seiten gezeigt wird → Nahansicht.
 */
function satelliteModelShots(model, place, motion, intervalSec) {
  const rawZoom = Number(place.zoom) || 13
  const rawPitch = clampPitch(Number(place.pitch ?? 55))
  const rawBearing = Number(place.bearing) || 0
  const zoomBoost = motion === 'zoom' ? 0.22 : 0
  const orbitAmount = orbitSweep(intervalSec)
  const wide = {
    style: 'satellite',
    start: { zoom: clampZoom(rawZoom - 1.15), pitch: clampPitch(Math.max(22, rawPitch - 26)), bearing: rawBearing - 32 },
    end: { zoom: clampZoom(rawZoom - 0.72 + zoomBoost), pitch: clampPitch(Math.max(24, rawPitch - 20)), bearing: rawBearing - 16 },
  }
  const modelOrbit = {
    style: '3d',
    start: { zoom: clampZoom(model.zoom - 0.15), pitch: clampPitch(model.pitch), bearing: model.bearing - 10 },
    end: { zoom: clampZoom(model.zoom + 0.08 + zoomBoost), pitch: clampPitch(model.pitch), bearing: model.bearing - 10 + orbitAmount },
    orbit: orbitAmount,
  }
  if (intervalSec < 28) return [wide, modelOrbit]
  const modelCloseStart = modelOrbit.end.bearing + 8
  const modelClose = {
    style: '3d',
    start: { zoom: clampZoom(model.zoom + 0.24), pitch: clampPitch(model.pitch + 4), bearing: modelCloseStart },
    end: { zoom: clampZoom(model.zoom + 0.40 + zoomBoost), pitch: clampPitch(model.pitch + 4), bearing: modelCloseStart + 18 },
  }
  return [wide, modelOrbit, modelClose]
}

/**
 * Echte 3D-Modelle (GLB aus Poly Pizza bzw. prozeduraler Taj Mahal):
 * Weitwinkel in der Karte (Kontext) → ruhiger Modell-Orbit über alle Seiten →
 * Detail-Nahansicht. Bei kurzem Intervall oder ohne Perspektiven gibt es
 * direkt die Modellansicht („Ruhig“ = stehende Heldenansicht).
 */
function realModelShots(asset, model, place, motion, perspectives, intervalSec, baseStyle) {
  const poses = modelPoses(asset)
  const orbitAmount = orbitSweep(intervalSec)
  const zoomBoost = motion === 'zoom' ? 0.22 : 0
  const short = !perspectives || intervalSec < 14 || motion === 'still'

  if (short) {
    const hero = poses.hero
    if (motion === 'still') {
      return [{ style: 'model', model: true, kind: 'hero', start: { ...hero }, end: { ...hero } }]
    }
    const drift = motion === 'zoom' ? 14 : 9
    const zoom = motion === 'zoom' ? 0.12 : 0.06
    return [{
      style: 'model',
      model: true,
      kind: 'hero',
      start: { yaw: hero.yaw - drift, elev: hero.elev, dist: hero.dist * (1 + zoom), tx: hero.tx, ty: hero.ty, tz: hero.tz },
      end: { yaw: hero.yaw + drift, elev: hero.elev + 1.5, dist: hero.dist * (1 - zoom * 0.6), tx: hero.tx, ty: hero.ty, tz: hero.tz },
    }]
  }

  const wide = baseStyle === '3d'
    ? (() => {
        const cfg = model || {
          zoom: clampZoom(Number(place.zoom) || 15),
          pitch: clampPitch(Number(place.pitch ?? 55)),
          bearing: Number(place.bearing) || 0,
        }
        return {
          style: '3d',
          start: {
            zoom: clampZoom(cfg.zoom - 0.85),
            pitch: clampPitch(Math.max(22, cfg.pitch - 24)),
            bearing: cfg.bearing - 34,
          },
          end: {
            zoom: clampZoom(cfg.zoom - 0.55 + zoomBoost * 0.5),
            pitch: clampPitch(Math.max(24, cfg.pitch - 18)),
            bearing: cfg.bearing - 18,
          },
        }
      })()
    : (() => {
        const rawZoom = Number(place.zoom) || 13
        const rawPitch = clampPitch(Number(place.pitch ?? 55))
        const rawBearing = Number(place.bearing) || 0
        return {
          style: 'satellite',
          start: {
            zoom: clampZoom(rawZoom - 1.15),
            pitch: clampPitch(Math.max(22, rawPitch - 26)),
            bearing: rawBearing - 32,
          },
          end: {
            zoom: clampZoom(rawZoom - 0.72 + zoomBoost),
            pitch: clampPitch(Math.max(24, rawPitch - 20)),
            bearing: rawBearing - 16,
          },
        }
      })()

  const orbitPose = poses.orbit
  const orbit = {
    style: 'model',
    model: true,
    kind: 'orbit',
    start: {
      yaw: orbitPose.yaw - 8,
      elev: orbitPose.elev,
      dist: orbitPose.dist,
      tx: orbitPose.tx,
      ty: orbitPose.ty,
      tz: orbitPose.tz,
    },
    end: {
      yaw: orbitPose.yaw - 8 + orbitAmount,
      elev: orbitPose.elev + 2,
      dist: orbitPose.dist * (motion === 'zoom' ? 0.9 : 0.97),
      tx: orbitPose.tx,
      ty: orbitPose.ty,
      tz: orbitPose.tz,
    },
    orbit: orbitAmount,
  }
  if (intervalSec < 28) return [wide, orbit]

  const closePose = poses.close
  const closeStartYaw = orbit.end.yaw + 8
  const close = {
    style: 'model',
    model: true,
    kind: 'close',
    start: {
      yaw: closeStartYaw,
      elev: closePose.elev + 1,
      dist: closePose.dist * 1.05,
      tx: closePose.tx,
      ty: closePose.ty,
      tz: closePose.tz,
    },
    end: {
      yaw: closeStartYaw + 18,
      elev: closePose.elev,
      dist: closePose.dist,
      tx: closePose.tx,
      ty: closePose.ty,
      tz: closePose.tz,
    },
  }
  return [wide, orbit, close]
}

/**
 * Blickwinkel-Sequenz für einen Ort.
 * Mit Perspektiven: Weitwinkel (Kontext) → 360°-Orbit (alle Seiten in 3D) → Detail (nah).
 * Bei kurzem Intervall (< 14 s) oder „Ruhig“ bleibt es bei einem einzelnen Bild.
 * Bauwerke mit kuratiertem 3D-Modell zeigen eine echte Modellbühne; alle
 * übrigen Bauwerke wechseln für die Nahansicht auf die 3D-Karte.
 */
function buildShots(place, motion, perspectives, intervalSec, baseStyle, buildingsEnabled) {
  const rawZoom = Number(place.zoom) || 13
  const rawPitch = clampPitch(Number(place.pitch ?? 55))
  const rawBearing = Number(place.bearing) || 0
  const zoomBoost = motion === 'zoom' ? 0.22 : 0
  const model = buildingsEnabled ? modelConfig(place) : null
  const asset = buildingsEnabled ? modelAsset(place) : null
  const short = !perspectives || intervalSec < 14 || motion === 'still'

  if (asset) return realModelShots(asset, model, place, motion, perspectives, intervalSec, baseStyle)

  if (model) {
    if (short) return singleShot(motion, model.zoom, model.pitch, model.bearing, '3d')
    if (baseStyle === '3d') return modelShots(model, motion, intervalSec)
    return satelliteModelShots(model, place, motion, intervalSec)
  }

  if (baseStyle === '3d') {
    // 3D-Karte ohne Modell-Preset: etwas weiter weg, damit Gebäude als Stadtmodell wirken
    const zoom = clampZoom(Math.max(14.5, Math.min(15.3, rawZoom)))
    if (short) return singleShot(motion, zoom, rawPitch, rawBearing, '3d')
    const wide = {
      style: '3d',
      start: { zoom: clampZoom(zoom - 1.15), pitch: clampPitch(Math.max(22, rawPitch - 26)), bearing: rawBearing - 32 },
      end: { zoom: clampZoom(zoom - 0.72 + zoomBoost), pitch: clampPitch(Math.max(24, rawPitch - 20)), bearing: rawBearing - 16 },
    }
    const orbitAmount = orbitSweep(intervalSec)
    const orbit = {
      style: '3d',
      start: { zoom: clampZoom(zoom - 0.18), pitch: rawPitch, bearing: rawBearing - 12 },
      end: { zoom: clampZoom(zoom + 0.18 + zoomBoost), pitch: rawPitch, bearing: rawBearing - 12 + orbitAmount },
      orbit: orbitAmount,
    }
    if (intervalSec < 28) return [wide, orbit]
    const closeStart = orbit.end.bearing + 8
    const close = {
      style: '3d',
      start: { zoom: clampZoom(zoom + 0.35), pitch: clampPitch(rawPitch + 8), bearing: closeStart },
      end: { zoom: clampZoom(zoom + 0.6 + zoomBoost), pitch: clampPitch(rawPitch + 8), bearing: closeStart + 18 },
    }
    return [wide, orbit, close]
  }

  // Satellit ohne 3D-Modell
  const zoom = clampZoom(rawZoom)
  if (short) return singleShot(motion, zoom, rawPitch, rawBearing, 'satellite')
  const wide = {
    style: 'satellite',
    start: { zoom: clampZoom(zoom - 1.15), pitch: clampPitch(Math.max(22, rawPitch - 26)), bearing: rawBearing - 32 },
    end: { zoom: clampZoom(zoom - 0.72 + zoomBoost), pitch: clampPitch(Math.max(24, rawPitch - 20)), bearing: rawBearing - 16 },
  }
  const orbitAmount = orbitSweep(intervalSec)
  const orbit = {
    style: 'satellite',
    start: { zoom: clampZoom(zoom - 0.18), pitch: rawPitch, bearing: rawBearing - 12 },
    end: { zoom: clampZoom(zoom + 0.18 + zoomBoost), pitch: rawPitch, bearing: rawBearing - 12 + orbitAmount },
    orbit: orbitAmount,
  }
  if (intervalSec < 28) return [wide, orbit]
  const closeStart = orbit.end.bearing + 8
  const close = {
    style: 'satellite',
    start: { zoom: clampZoom(zoom + 0.65), pitch: clampPitch(rawPitch + 8), bearing: closeStart },
    end: { zoom: clampZoom(zoom + 1.0 + zoomBoost), pitch: clampPitch(rawPitch + 8), bearing: closeStart + 18 },
  }
  return [wide, orbit, close]
}

const ShowStage = forwardRef(function ShowStage({ show, initialPlace, googleKey = '', onReady, onView }, ref) {
  const containerRef = useRef(null)
  const veilRef = useRef(null)
  const mapRef = useRef(null)
  const readyRef = useRef(false)
  const timersRef = useRef(new Set())
  const genRef = useRef(0)
  const firstRef = useRef(true)
  const showRef = useRef(show)
  const onReadyRef = useRef(onReady)
  const onViewRef = useRef(onView)
  const shotStyleRef = useRef(null)
  const modelStageRef = useRef(null)
  const modelActiveRef = useRef(false)
  const pendingModelCallsRef = useRef([])
  const [ModelComp, setModelComp] = useState(null)
  const modelImportRef = useRef(false)
  // Optionale Google-Photorealistic-3D-Bühne (nur mit Key und Show-Stil „google3d“)
  const googleStageRef = useRef(null)
  const googleActiveRef = useRef(false)
  const googleFailedRef = useRef(false)
  const pendingGoogleCallsRef = useRef([])
  const googleImportRef = useRef(false)
  const googleKeyRef = useRef('')
  const goToRef = useRef(null)
  const lastRequestRef = useRef(null)
  const [GoogleComp, setGoogleComp] = useState(null)
  const [googleShown, setGoogleShown] = useState(false)
  const [googleAttrib, setGoogleAttrib] = useState('')
  // Optionale OpenCities-3D-Bühne (Show-Stil „opencities3d“, ohne API-Key).
  // Daten unter ODbL; Orte ohne geprüften Datensatz fallen auf die Karte zurück.
  const openCitiesStageRef = useRef(null)
  const openCitiesActiveRef = useRef(false)
  const openCitiesImportRef = useRef(false)
  const openCitiesImportFailedRef = useRef(false)
  const openCitiesEngineFailedRef = useRef(false)
  const openCitiesFailedRef = useRef(new Set())
  const pendingOpenCitiesCallsRef = useRef([])
  const [OpenCitiesComp, setOpenCitiesComp] = useState(null)
  const [openCitiesShown, setOpenCitiesShown] = useState(false)
  const [openCitiesAttrib, setOpenCitiesAttrib] = useState('')
  googleKeyRef.current = googleKey || ''
  showRef.current = show
  onReadyRef.current = onReady
  onViewRef.current = onView

  // Die Modellbühne (Three.js + R3F + Taj-Code) wird als eigener Chunk geladen,
  // damit die normale Karten-/Verwaltungsansicht schlank bleibt – und zwar erst,
  // wenn tatsächlich ein kuratierter Modell-Ort in der Show vorkommt.
  const loadModelStage = useCallback(() => {
    if (modelImportRef.current) return
    modelImportRef.current = true
    import('./ModelStage.jsx')
      .then((mod) => { setModelComp(() => mod.default) })
      .catch((err) => {
        modelImportRef.current = false
        console.error('WeltBlick: Modellbühne konnte nicht geladen werden', err)
      })
  }, [])

  const loadGoogleStage = useCallback(() => {
    if (googleImportRef.current) return
    googleImportRef.current = true
    import('./GoogleStage.jsx')
      .then((mod) => { setGoogleComp(() => mod.default) })
      .catch((err) => {
        googleImportRef.current = false
        console.error('WeltBlick: Google-3D-Bühne konnte nicht geladen werden', err)
        googleFailedRef.current = true
        googleActiveRef.current = false
        setGoogleShown(false)
        setGoogleAttrib('')
        onViewRef.current?.('map')
        const last = lastRequestRef.current
        if (last?.place) goToRef.current?.(last.place, { ...last.opts, _skipGoogle: true })
      })
  }, [])

  const loadOpenCitiesStage = useCallback(() => {
    if (openCitiesImportRef.current) return
    openCitiesImportRef.current = true
    import('./OpenCitiesStage.jsx')
      .then((mod) => { setOpenCitiesComp(() => mod.default) })
      .catch((err) => {
        openCitiesImportRef.current = false
        openCitiesImportFailedRef.current = true
        console.error('WeltBlick: OpenCities-3D-Bühne konnte nicht geladen werden', err)
        openCitiesActiveRef.current = false
        setOpenCitiesShown(false)
        setOpenCitiesAttrib('')
        onViewRef.current?.('map')
        const last = lastRequestRef.current
        if (last?.place) goToRef.current?.(last.place, { ...last.opts, _skipOpenCities: true })
      })
  }, [])

  const callOpenCities = (fn) => {
    const api = openCitiesStageRef.current
    if (api) fn(api)
    else pendingOpenCitiesCallsRef.current.push(fn)
  }
  const handleOpenCitiesMounted = useCallback(() => {
    const queue = pendingOpenCitiesCallsRef.current
    pendingOpenCitiesCallsRef.current = []
    const api = openCitiesStageRef.current
    if (api) queue.forEach((fn) => fn(api))
  }, [])
  const handleOpenCitiesAttribution = useCallback((text) => {
    setOpenCitiesAttrib(text || '')
  }, [])
  const handleOpenCitiesError = useCallback((message, placeKey) => {
    if (placeKey == null) {
      openCitiesEngineFailedRef.current = true
    } else {
      openCitiesFailedRef.current.add(placeKey)
    }
    if (!openCitiesActiveRef.current) return
    openCitiesActiveRef.current = false
    setOpenCitiesShown(false)
    setOpenCitiesAttrib('')
    console.warn('WeltBlick: OpenCities 3D nicht verfügbar – Karte wird als Ersatz gezeigt.', message)
    callOpenCities((api) => api.hide(true))
    onViewRef.current?.('map')
    const last = lastRequestRef.current
    if (last?.place) goToRef.current?.(last.place, { ...last.opts, _skipOpenCities: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    // Stil erneut gewählt → frühere Fehlversuche (z. B. Offline-Start) vergessen.
    if (show?.style === 'opencities3d') {
      openCitiesFailedRef.current.clear()
      openCitiesEngineFailedRef.current = false
      if (openCitiesImportFailedRef.current) {
        openCitiesImportFailedRef.current = false
        openCitiesImportRef.current = false
      }
    }
  }, [show?.style])

  const callGoogle = (fn) => {
    const api = googleStageRef.current
    if (api) fn(api)
    else pendingGoogleCallsRef.current.push(fn)
  }
  const handleGoogleMounted = useCallback(() => {
    const queue = pendingGoogleCallsRef.current
    pendingGoogleCallsRef.current = []
    const api = googleStageRef.current
    if (api) queue.forEach((fn) => fn(api))
  }, [])
  const handleGoogleAttribution = useCallback((text) => {
    setGoogleAttrib(text || '')
  }, [])
  const handleGoogleError = useCallback((message) => {
    if (googleFailedRef.current) return
    googleFailedRef.current = true
    googleActiveRef.current = false
    setGoogleShown(false)
    setGoogleAttrib('')
    console.warn('WeltBlick: Google 3D nicht verfügbar – Karte wird als Ersatz gezeigt.', message)
    callGoogle((api) => api.hide(true))
    onViewRef.current?.('map')
    const last = lastRequestRef.current
    if (last?.place) goToRef.current?.(last.place, { ...last.opts, _skipGoogle: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    // Neuer Key (z. B. in den Einstellungen gesetzt) → Google 3D darf erneut versuchen
    googleFailedRef.current = false
  }, [googleKey])

  const callModel = (fn) => {
    const api = modelStageRef.current
    if (api) fn(api)
    else pendingModelCallsRef.current.push(fn)
  }
  const handleModelMounted = useCallback(() => {
    const queue = pendingModelCallsRef.current
    pendingModelCallsRef.current = []
    const api = modelStageRef.current
    if (api) queue.forEach((fn) => fn(api))
  }, [])
  const showModel = (place, asset, shot, opts = {}) => {
    if (!asset || !place) return
    modelActiveRef.current = true
    onViewRef.current?.('model')
    callModel((api) => api.enter(place, asset, shot, opts))
  }
  const hideModel = (immediate = true) => {
    if (!modelActiveRef.current) return
    modelActiveRef.current = false
    onViewRef.current?.('map')
    callModel((api) => api.hide(immediate))
  }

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

  const applyShotStyle = (shot) => {
    const s = showRef.current || {}
    const base = s.style === '3d' ? '3d' : 'satellite'
    if (shot?.style === 'model') {
      // Die Karte bleibt im zuletzt gesetzten Stil unter der Modellbühne liegen
      shotStyleRef.current = base
      return
    }
    const styleKey = shot?.style || base
    shotStyleRef.current = styleKey
    applyMapStyle(styleKey, Boolean(s.labels), s.buildings !== false)
  }

  const applyTerrain = (enabled) => {
    const map = mapRef.current
    if (!map || !readyRef.current) return
    try {
      map.setTerrain(enabled ? { source: 'dem', exaggeration: 1.25 } : null)
    } catch { /* Terrain optional */ }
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
        light: { anchor: 'viewport', color: '#fff6e8', intensity: 0.45, position: [1.2, 205, 35] },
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
              'fill-extrusion-color': BUILDING_COLOR,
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

  // Terrain live umschalten
  useEffect(() => {
    applyTerrain(show?.terrain)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show?.terrain])

  // Labels & 3D-Gebäude live umschalten (Kartenstil des laufenden Shots beibehalten)
  useEffect(() => {
    const s = show || {}
    const styleKey = shotStyleRef.current || (s.style === '3d' ? '3d' : 'satellite')
    applyMapStyle(styleKey, Boolean(s.labels), s.buildings !== false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show?.style, show?.labels, show?.buildings])

  useImperativeHandle(ref, () => {
    const api = {
    goTo(place, opts = {}) {
      const map = mapRef.current
      const veil = veilRef.current
      if (!map || !place) return
      lastRequestRef.current = { place, opts }
      const gen = ++genRef.current
      clearTimers()
      pendingModelCallsRef.current = []
      pendingGoogleCallsRef.current = []
      pendingOpenCitiesCallsRef.current = []

      const activeShow = showRef.current || {}
      const rawInterval = Number(opts.interval) || 0
      const intervalSec = Math.max(2, rawInterval || 20)
      const stageIntervalSec = Math.max(2, rawInterval || 45)
      const transitionSec = Math.min(15, Math.max(0.5, Number(opts.transition) || 2))
      const transitionMs = opts.instant ? 0 : (opts.effect === 'fly' ? 600 : Math.round(Math.min(1800, Math.max(350, transitionSec * 380))))

      // Optionaler Google-3D-Modus: Show-Stil „google3d“ + gespeicherter Key.
      // Die Karte bleibt darunter als Satellit-Fallback synchron am Ort.
      const wantGoogle = !opts._skipGoogle
        && activeShow.style === 'google3d'
        && Boolean(googleKeyRef.current)
        && !googleFailedRef.current
      // OpenCities-3D-Modus: Show-Stil „opencities3d“ + geprüfter Ortsdatensatz.
      // Kein Key nötig; die Karte bleibt als Satellit-Fallback synchron am Ort.
      const openCitiesKey = openCitiesPlaceKey(place)
      const openCitiesDest = activeShow.style === 'opencities3d' ? openCitiesTarget(place) : null
      const wantOpenCities = !opts._skipOpenCities
        && activeShow.style === 'opencities3d'
        && Boolean(openCitiesDest?.id)
        && !openCitiesImportFailedRef.current
        && !openCitiesEngineFailedRef.current
        && !openCitiesFailedRef.current.has(openCitiesKey)
      if (wantOpenCities) {
        if (modelActiveRef.current) {
          modelActiveRef.current = false
          callModel((api2) => api2.hide(true))
        }
        if (googleActiveRef.current) {
          googleActiveRef.current = false
          setGoogleShown(false)
          setGoogleAttrib('')
          callGoogle((api2) => api2.hide(true))
        }
        const rawZoom = Number(place.zoom) || 13
        const rawPitch = clampPitch(Number(place.pitch ?? 55))
        const rawBearing = Number(place.bearing) || 0
        applyShotStyle({ style: 'satellite' })
        try {
          map.jumpTo({
            center: [Number(place.lng), Number(place.lat)],
            zoom: clampZoom(rawZoom - 1),
            pitch: rawPitch,
            bearing: rawBearing,
          })
        } catch { /* Karte noch nicht bereit */ }
        openCitiesActiveRef.current = true
        setOpenCitiesShown(true)
        setOpenCitiesAttrib('')
        onViewRef.current?.('opencities')
        loadOpenCitiesStage()
        callOpenCities((api3) => api3.enter(place, openCitiesDest, {
          intervalSec: stageIntervalSec,
          motion: opts.motion,
          transitionMs,
        }))
        return
      }
      if (openCitiesActiveRef.current) {
        openCitiesActiveRef.current = false
        setOpenCitiesShown(false)
        setOpenCitiesAttrib('')
        callOpenCities((api2) => api2.hide(true))
      }
      if (wantGoogle) {
        if (modelActiveRef.current) {
          modelActiveRef.current = false
          callModel((api2) => api2.hide(true))
        }
        const rawZoom = Number(place.zoom) || 13
        const rawPitch = clampPitch(Number(place.pitch ?? 55))
        const rawBearing = Number(place.bearing) || 0
        applyShotStyle({ style: 'satellite' })
        try {
          map.jumpTo({
            center: [Number(place.lng), Number(place.lat)],
            zoom: clampZoom(rawZoom - 1),
            pitch: rawPitch,
            bearing: rawBearing,
          })
        } catch { /* Karte noch nicht bereit */ }
        googleActiveRef.current = true
        setGoogleShown(true)
        onViewRef.current?.('google')
        loadGoogleStage()
        callGoogle((api3) => api3.enter(place, {
          intervalSec: stageIntervalSec,
          motion: opts.motion,
          transitionMs,
        }))
        return
      }
      if (googleActiveRef.current) {
        googleActiveRef.current = false
        setGoogleShown(false)
        setGoogleAttrib('')
        callGoogle((api2) => api2.hide(true))
      }

      // Beim Ortswechsel zuerst wieder die Karten-Attribution zeigen; sobald die
      // Modellbühne übernimmt, meldet showModel()/driftShot() wieder 'model'.
      // (Wichtig bei kurzen Intervallen, wenn der erste Shot direkt ein Modell ist:
      //  showModel() überschreibt 'map' noch im selben Aufruf.)
      onViewRef.current?.('map')

      // Eine nur vorgeladene (noch nicht sichtbare) Modellbühne stoppen, damit
      // kein unsichtbarer WebGL-Canvas weiterrendert, wenn der Ort übersprungen wird.
      if (!modelActiveRef.current) callModel((api2) => api2.hide(true))

      const intervalMs = intervalSec * 1000
      const requestedTransitionSec = transitionSec
      const motionOpt = ['orbit', 'zoom', 'still'].includes(opts.motion) ? opts.motion : 'orbit'
      const perspectives = opts.perspectives !== false
      const buildingsEnabled = activeShow.buildings !== false
      const baseStyle = opts.style === '3d' || activeShow.style === '3d' ? '3d' : 'satellite'
      const shots = buildShots(
        place, motionOpt, perspectives, intervalSec, baseStyle, buildingsEnabled,
      )
      const realAsset = buildingsEnabled ? modelAsset(place) : null
      if (realAsset) loadModelStage()
      const prevModelActive = modelActiveRef.current
      let effect = opts.effect === 'fly' ? 'fly' : 'fade'
      // Aus einer laufenden Modellbühne heraus immer weich überblenden
      if (effect === 'fly' && (prevModelActive || shots[0].style === 'model')) effect = 'fade'
      const first = shots[0].start
      const center = [Number(place.lng), Number(place.lat)]
      const instant = Boolean(opts.instant) || firstRef.current
      firstRef.current = false

      // Modell früh vorladen, solange die Karte noch den Weitwinkel zeigt
      if (realAsset && !prevModelActive) callModel((api) => api.prepare(place, realAsset))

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
          applyShotStyle(shots[0])
          const shot = shots[0]
          if (shot.style === 'model') {
            showModel(place, realAsset, shot, { transitionMs: 0 })
            callModel((api) => api.drift(shot, total))
          } else {
            map.easeTo({
              center, zoom: shot.end.zoom, pitch: shot.end.pitch, bearing: shot.end.bearing,
              duration: total, easing: (t) => t, essential: true,
            })
          }
          return
        }
        // Blickwinkel nacheinander: sanftes Driften, 360°-Orbit, weicher Schwenk zum nächsten
        const transMs = Math.round(Math.min(3600, Math.max(1800, total * 0.1)))
        const driftAvailable = Math.max(1800, total - (count - 1) * transMs)
        const has3d = shots.some((shot) => shot.style === '3d' || shot.style === 'model')
        // Ruhiger Takt: Orbit bekommt den größten Anteil, Weitwinkel & Detail bleiben kurz
        const weights = count === 2
          ? (shots[0].style === 'satellite' ? [0.20, 0.80] : [0.24, 0.76])
          : (has3d ? [0.14, 0.68, 0.18] : [0.16, 0.66, 0.18])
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
          if (shot.style === 'model') {
            onViewRef.current?.('model')
            callModel((api) => api.drift(shot, dur))
          } else {
            applyShotStyle(shot)
            if (shot.orbit) {
              // Orbit in Segmenten (≤ 30°), damit MapLibre nicht auf den kürzesten Weg abkürzt
              const segments = Math.max(4, Math.ceil(Math.abs(shot.orbit) / 30))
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
          }
          if (idx + 1 < count) {
            later(() => {
              if (gen !== genRef.current) return
              const nextShot = shots[idx + 1]
              if (nextShot.style === 'model') {
                if (shot.style === 'model') {
                  // Orbit → Detail: Kamera führt die Drehung weich fort
                  callModel((api) => api.moveTo(nextShot, transMs, easeInOutCubic))
                } else {
                  // Karte → Modell: Bühne blendet ein, Kamera startet am Anfangswinkel
                  showModel(place, realAsset, nextShot, { transitionMs: transMs })
                }
                later(() => driftShot(idx + 1), transMs)
                return
              }
              if (shot.style === 'model') {
                // Modell → Karte (Fallback, falls eine Sequenz je zurückwechselt)
                hideModel(false)
                applyShotStyle(nextShot)
                jump(nextShot.start)
                later(() => driftShot(idx + 1), 820)
                return
              }
              const next = nextShot.start
              // Kartenstil schon zu Beginn des Übergangs wechseln (z. B. Luftbild → 3D-Karte)
              applyShotStyle(nextShot)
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
        applyShotStyle(shots[0])
        if (shots[0].style === 'model') {
          showModel(place, realAsset, shots[0], { transitionMs: 0 })
        } else {
          hideModel(true)
          jump(first)
        }
        setVeil(0, 0)
        requestAnimationFrame(() => {
          if (gen !== genRef.current) return
          runSequence(intervalMs)
        })
        return
      }

      if (effect === 'fly') {
        applyShotStyle(shots[0])
        const transitionMs = requestedTransitionSec * 1000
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
        // Überblenden: Dauer kommt aus der Show-Einstellung (auf 45 % des Intervalls begrenzt).
        // Bei 2 s Standard: 400 ms dunkel, 70 ms halten, 1000 ms auftauen (wie zuvor),
        // bei längerer Einstellung entsprechend längerer Schwarz-Effekt.
        const fadeTargetMs = Math.max(500, Math.min(requestedTransitionSec * 1000, intervalMs * 0.45))
        const fadeOutMs = Math.round(Math.max(180, Math.min(1500, fadeTargetMs * 0.2)))
        const holdMs = 70
        const fadeInMs = Math.round(Math.max(280, Math.min(4000, fadeTargetMs * 0.5)))
        const settleMs = 40
        const fadeTotalMs = fadeOutMs + holdMs + fadeInMs + settleMs
        setVeil(1, fadeOutMs / 1000)
        later(() => {
          if (gen !== genRef.current) return
          applyShotStyle(shots[0])
          if (shots[0].style === 'model') {
            showModel(place, realAsset, shots[0], { transitionMs: 0 })
          } else {
            hideModel(true)
            if (realAsset && prevModelActive) callModel((api) => api.prepare(place, realAsset))
            jump(first)
          }
          later(() => {
            if (gen !== genRef.current) return
            setVeil(0, fadeInMs / 1000)
            later(() => runSequence(Math.max(1500, intervalMs - fadeTotalMs)), fadeInMs + settleMs)
          }, holdMs)
        }, fadeOutMs)
      }
    },
    forceTerrain() {
      applyTerrain(showRef.current?.terrain)
    },
    }
    goToRef.current = api.goTo
    return api
  })

  return (
    <div className="show-stage">
      <div ref={containerRef} className="show-map" />
      {ModelComp && <ModelComp ref={modelStageRef} onMounted={handleModelMounted} />}
      {OpenCitiesComp && (
        <OpenCitiesComp
          ref={openCitiesStageRef}
          onMounted={handleOpenCitiesMounted}
          onError={handleOpenCitiesError}
          onAttribution={handleOpenCitiesAttribution}
        />
      )}
      {openCitiesShown && (
        <div className="opencities-attrib" data-opencities-attrib>
          <span className="opencities-wordmark">OpenCities</span>
          <span className="opencities-attrib-text">
            {openCitiesAttrib || 'Map: OpenCities (opencities.dev), © OpenStreetMap contributors, data under the ODbL'}
          </span>
        </div>
      )}
      {GoogleComp && googleKey && (
        <GoogleComp
          key={googleKey}
          ref={googleStageRef}
          apiKey={googleKey}
          onMounted={handleGoogleMounted}
          onError={handleGoogleError}
          onAttribution={handleGoogleAttribution}
        />
      )}
      {googleShown && (
        <div className="google-attrib" data-google-attrib>
          <span className="google-wordmark">Google</span>
          <span className="google-attrib-text">{googleAttrib || 'Photorealistic 3D Tiles'}</span>
        </div>
      )}
      <div ref={veilRef} className="show-veil" aria-hidden="true" />
    </div>
  )
})

export default ShowStage
