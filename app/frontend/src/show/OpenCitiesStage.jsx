import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import * as THREE from 'three'
import { loadCity } from 'opencities/three'
import { openCitiesPlaceKey } from './opencitiesPlaces.js'

// Vierte Bühne: OpenCities 3D (https://opencities.dev).
// Wird nur geladen, wenn eine Show den Stil „opencities3d“ hat und der Ort in
// opencitiesPlaces.js einem OpenCities-Datensatz zugeordnet ist. Die Daten
// kommen direkt vom OpenCities-Server (ODbL); der Credit wird sichtbar
// eingeblendet. Ohne Zuordnung oder bei einem Fehler übernimmt ShowStage die
// normale Karte als Fallback.

const D2R = Math.PI / 180
const LOAD_TIMEOUT_MS = 25000
const SKY = 0xdbe7f2
const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

function numberOr(value, fallback) {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

function errorText(err) {
  const raw = String(err?.message || err || '')
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(raw)) {
    return 'OpenCities 3D konnte nicht geladen werden (Netzwerk).'
  }
  return raw || 'OpenCities 3D konnte nicht geladen werden.'
}

/** Kamerapose (Blickrichtung in Grad, Elevation, Distanz in Metern). */
function buildPose(city, place, target, opts = {}) {
  const radius = Math.max(200, numberOr(city?.radius, numberOr(target?.radius, 1200)))
  const zoom = clamp(numberOr(place?.zoom, 14), 10, 19)
  const pitch = clamp(numberOr(place?.pitch, 55), 20, 78)
  const bearing = numberOr(place?.bearing, 0)
  const elev = clamp(94 - pitch, 20, 58)
  const motion = ['orbit', 'zoom', 'still'].includes(opts.motion) ? opts.motion : 'orbit'
  const intervalSec = Math.max(2, numberOr(opts.intervalSec, 45))
  const sweep = clamp(intervalSec * 1.25, 18, 85)
  // Etwas weiter als die geladene Halbkante, damit die Stadt im Bild atmet.
  const dist = clamp(radius * 1.95, 650, 18000) * clamp(1 - (zoom - 13) * 0.035, 0.82, 1.12)

  let start
  let end
  if (motion === 'still') {
    // „Ruhig“ heißt wirklich ruhig: keine Bewegung während des Intervalls.
    start = { yaw: bearing, elev, dist }
    end = { ...start }
  } else if (motion === 'zoom') {
    start = { yaw: bearing - 7, elev, dist: dist * 1.12 }
    end = { yaw: bearing + 8, elev: clamp(elev + 2, 20, 58), dist: dist * 0.88 }
  } else {
    start = { yaw: bearing - sweep * 0.14 - 5, elev, dist: dist * 1.03 }
    end = { yaw: bearing + sweep * 0.86 + 5, elev: clamp(elev + 2, 20, 58), dist: dist * 0.96 }
  }
  return { start, end, duration: intervalSec * 1000 }
}

function applyCamera(camera, pose, aspect, targetY) {
  const yaw = pose.yaw * D2R
  const elev = clamp(pose.elev, 8, 78) * D2R
  const dist = Math.max(40, pose.dist)
  const flat = Math.cos(elev) * dist
  // Blickrichtung = bearing (0° = Norden): Die Kamera steht südlich des Ziels
  // und schaut nach Norden; y ist oben, z zeigt nach Süden.
  camera.position.set(-Math.sin(yaw) * flat, targetY + Math.sin(elev) * dist, Math.cos(yaw) * flat)
  camera.lookAt(0, targetY, 0)
  const near = clamp(dist * 0.002, 1, 30)
  if (Math.abs(camera.near - near) > 0.05) camera.near = near
  const far = Math.max(20000, dist * 14)
  if (camera.far !== far) camera.far = far
  camera.aspect = aspect
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
}

function disposeCity(st) {
  if (!st || !st.city) return
  try { st.city.group?.removeFromParent?.() } catch { /* egal */ }
  try { st.city.dispose?.() } catch { /* egal */ }
  st.city = null
  st.ready = false
  if (st.scene) st.scene.fog = null
}

const OpenCitiesStage = forwardRef(function OpenCitiesStage({
  onMounted,
  onError,
  onAttribution,
}, ref) {
  const wrapRef = useRef(null)
  const engineRef = useRef(null)
  const callbacksRef = useRef({ onMounted, onError, onAttribution })
  const visibleRef = useRef(false)
  const hideTimerRef = useRef(null)
  const [visible, setVisible] = useState(false)
  const [ready, setReady] = useState(false)
  const [slug, setSlug] = useState('')
  const [fatal, setFatal] = useState('')

  callbacksRef.current = { onMounted, onError, onAttribution }

  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) {
      callbacksRef.current.onMounted?.()
      return undefined
    }

    let disposed = false
    let resizeObserver = null
    let removeWindowResize = null
    let st = null

    // Fehler, die die Bühne selbst unbrauchbar machen (WebGL/Renderer).
    const failEngine = (message) => {
      if (disposed) return
      const current = engineRef.current
      if (current) {
        if (current.failed) return
        current.failed = true
        current.rendering = false
        current.running = false
        current.requestGen += 1
        clearTimeout(current.timeoutTimer)
        current.timeoutTimer = null
        current.loading = false
        disposeCity(current)
      }
      const text = String(message || 'OpenCities 3D ist nicht verfügbar.')
      setFatal(text)
      setVisible(false)
      setReady(false)
      visibleRef.current = false
      // placeKey = null kennzeichnet einen globalen Engine-Fehler (WebGL).
      callbacksRef.current.onError?.(text, null)
    }

    let renderer
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      })
      renderer.setClearColor(SKY, 1)
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
      renderer.outputColorSpace = THREE.SRGBColorSpace
      renderer.toneMapping = THREE.ACESFilmicToneMapping
      renderer.toneMappingExposure = 1.08
      renderer.domElement.setAttribute('aria-hidden', 'true')
      wrap.appendChild(renderer.domElement)
    } catch (err) {
      callbacksRef.current.onMounted?.()
      failEngine(err?.message || 'WebGL ist nicht verfügbar.')
      return undefined
    }

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(SKY)
    // OpenCities liefert fertige MeshStandardMaterialien; Tageslicht von oben,
    // eine kühle Füllung und ein weicher Schattenverlauf genügen für die Bühne.
    const hemi = new THREE.HemisphereLight(0xf5f9ff, 0x9b8f7c, 2.0)
    scene.add(hemi)
    const sun = new THREE.DirectionalLight(0xfff1dc, 2.5)
    sun.position.set(0.7, 1.0, 0.45)
    scene.add(sun)
    const fill = new THREE.DirectionalLight(0xbcd6ff, 0.6)
    fill.position.set(-0.8, 0.5, -0.6)
    scene.add(fill)
    const camera = new THREE.PerspectiveCamera(46, 16 / 9, 4, 40000)

    const resize = () => {
      if (disposed || !wrap || !st) return
      const width = Math.max(1, wrap.clientWidth)
      const height = Math.max(1, wrap.clientHeight)
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
    }

    st = {
      renderer,
      scene,
      camera,
      city: null,
      failed: false,
      disposed: false,
      running: false,
      rendering: false,
      loading: false,
      ready: false,
      frameId: 0,
      slug: '',
      placeKey: '',
      requestGen: 0,
      timeoutTimer: null,
      pose: { yaw: 0, elev: 38, dist: 2000 },
      anim: null,
      targetY: 0,
      enterOpts: {},
    }
    engineRef.current = st
    resize()

    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(resize)
      resizeObserver.observe(wrap)
    } else {
      window.addEventListener('resize', resize)
      removeWindowResize = () => window.removeEventListener('resize', resize)
    }

    const loop = () => {
      if (disposed || !st || st.disposed) return
      if (!st.rendering || st.failed) {
        st.running = false
        return
      }
      st.frameId = requestAnimationFrame(loop)

      const now = performance.now()
      const pose = st.pose
      if (st.anim) {
        const a = st.anim
        const t = a.dur > 0 ? Math.min(1, (now - a.t0) / a.dur) : 1
        pose.yaw = a.from.yaw + (a.to.yaw - a.from.yaw) * t
        pose.elev = a.from.elev + (a.to.elev - a.from.elev) * t
        pose.dist = a.from.dist + (a.to.dist - a.from.dist) * t
        if (t >= 1) st.anim = null
      }

      const aspect = Math.max(0.2, (wrap.clientWidth || 16) / Math.max(1, wrap.clientHeight || 9))
      applyCamera(camera, pose, aspect, st.targetY)
      try {
        renderer.render(scene, camera)
      } catch (err) {
        failEngine(err?.message || 'OpenCities 3D Darstellung fehlgeschlagen.')
      }
    }

    st.startLoop = () => {
      if (disposed || !st || st.failed || st.running) return
      st.running = true
      st.frameId = requestAnimationFrame(loop)
    }

    const failLoad = (message, gen) => {
      if (disposed || !st || st.failed || gen !== st.requestGen) return
      // Laufende Anfrage entwerten, damit eine späte Antwort nicht doch noch
      // die Bühne übernimmt; die Engine bleibt für andere Orte verwendbar.
      st.requestGen += 1
      clearTimeout(st.timeoutTimer)
      st.timeoutTimer = null
      st.loading = false
      st.ready = false
      st.anim = null
      st.rendering = false
      visibleRef.current = false
      disposeCity(st)
      const text = String(message || 'OpenCities 3D ist nicht verfügbar.')
      setFatal(text)
      setVisible(false)
      setReady(false)
      callbacksRef.current.onError?.(text, st.placeKey)
    }

    st.failLoad = failLoad

    callbacksRef.current.onMounted?.()

    return () => {
      disposed = true
      clearTimeout(hideTimerRef.current)
      hideTimerRef.current = null
      try { resizeObserver?.disconnect() } catch { /* egal */ }
      removeWindowResize?.()
      if (st) {
        st.disposed = true
        st.rendering = false
        st.running = false
        cancelAnimationFrame(st.frameId)
        clearTimeout(st.timeoutTimer)
        st.timeoutTimer = null
        disposeCity(st)
      }
      try { renderer.dispose?.() } catch { /* egal */ }
      try { renderer.domElement?.remove() } catch { /* egal */ }
      if (engineRef.current === st) engineRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useImperativeHandle(ref, () => ({
    enter(place, target, opts = {}) {
      const st = engineRef.current
      if (!st) {
        callbacksRef.current.onError?.('OpenCities 3D ist nicht verfügbar.')
        return
      }
      if (st.failed || st.disposed) {
        callbacksRef.current.onError?.('OpenCities 3D ist nicht verfügbar.', null)
        return
      }
      if (!place || !target?.id) return
      const lat = Number(place.lat)
      const lng = Number(place.lng)
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        // Auch ein fehlerhafter Ort muss laufende Ladevorgänge entwerten und
        // darf nicht mit einem alten Timeout kollidieren.
        clearTimeout(st.timeoutTimer)
        st.timeoutTimer = null
        const key = openCitiesPlaceKey(place)
        const badGen = ++st.requestGen
        st.placeKey = key
        st.failLoad?.('Ungültige Koordinaten für OpenCities 3D.', badGen)
        return
      }

      clearTimeout(hideTimerRef.current)
      hideTimerRef.current = null
      clearTimeout(st.timeoutTimer)
      st.timeoutTimer = null

      const gen = ++st.requestGen
      const radius = numberOr(target.radius, 1200) > 0 ? numberOr(target.radius, 1200) : 1200
      const placeKey = openCitiesPlaceKey(place)
      const sceneKey = `${target.id}|${lat},${lng}|${radius}`

      // Alten Ort sofort freigeben – während des Ladens zeigt die Bühne den
      // Hintergrund samt Ladehinweis, nie eine veraltete Stadt.
      disposeCity(st)
      st.loading = true
      st.ready = false
      st.anim = null
      st.placeKey = placeKey
      st.slug = sceneKey
      st.enterOpts = {
        motion: ['orbit', 'zoom', 'still'].includes(opts.motion) ? opts.motion : 'orbit',
        intervalSec: Math.max(2, numberOr(opts.intervalSec, 45)),
      }
      st.rendering = true
      visibleRef.current = true
      setFatal('')
      setReady(false)
      setSlug(sceneKey)
      setVisible(true)

      const wrap = wrapRef.current
      if (wrap) wrap.style.transitionDuration = `${Math.max(0, Number(opts.transitionMs) || 0)}ms`
      st.startLoop?.()

      // Optional für Tests/Langstrecken: Timeout global verkürzbar; im Betrieb 25 s.
      const override = Number(globalThis.__WB_OPENCITIES_TIMEOUT_MS__)
      const defaultTimeout = Number.isFinite(override) && override >= 300 ? override : LOAD_TIMEOUT_MS
      const timeoutMs = Math.max(250, numberOr(opts.timeoutMs, defaultTimeout))
      st.timeoutTimer = setTimeout(() => {
        if (gen !== st.requestGen) return
        st.failLoad?.('OpenCities 3D hat nicht rechtzeitig Daten geladen.', gen)
      }, timeoutMs)

      loadCity(target.id, { at: [lat, lng], radius }).then((city) => {
        if (!engineRef.current || gen !== st.requestGen || st.disposed) {
          try { city?.dispose?.() } catch { /* egal */ }
          return
        }
        clearTimeout(st.timeoutTimer)
        st.timeoutTimer = null
        st.loading = false
        st.city = city
        const radiusLoaded = numberOr(city.radius, radius)
        st.scene.fog = new THREE.Fog(SKY, Math.max(1400, radiusLoaded * 3.0), Math.max(7000, radiusLoaded * 7.5))
        st.scene.add(city.group)
        st.targetY = numberOr(city.ground?.(0, 0), 0) + Math.max(4, radiusLoaded * 0.02)
        const pose = buildPose(city, place, target, st.enterOpts)
        st.pose = { ...pose.start }
        st.anim = { from: pose.start, to: pose.end, t0: performance.now(), dur: pose.duration }
        st.ready = true
        setReady(true)
        setFatal('')
        callbacksRef.current.onAttribution?.(city.credit?.text || '')
        st.startLoop?.()
      }).catch((err) => {
        if (!st || gen !== st.requestGen || st.disposed) return
        st.failLoad?.(errorText(err), gen)
      })
    },
    hide(immediate = false) {
      const st = engineRef.current
      visibleRef.current = false
      clearTimeout(hideTimerRef.current)
      hideTimerRef.current = null
      const wrap = wrapRef.current
      if (wrap) wrap.style.transitionDuration = immediate ? '0ms' : '650ms'
      setVisible(false)
      setReady(false)
      if (!st) return
      st.anim = null
      // Ausstehende Ladevorgänge sofort entwerten; ein späteres Ergebnis wird
      // verworfen und wieder freigegeben.
      st.requestGen += 1
      clearTimeout(st.timeoutTimer)
      st.timeoutTimer = null
      st.loading = false
      const release = () => {
        const cur = engineRef.current
        if (!cur || visibleRef.current) return
        cur.rendering = false
        disposeCity(cur)
        setReady(false)
      }
      if (immediate) {
        st.rendering = false
        release()
      } else {
        hideTimerRef.current = setTimeout(() => {
          hideTimerRef.current = null
          release()
        }, 700)
      }
    },
  }), [])

  return (
    <div
      ref={wrapRef}
      className={`opencities-stage ${visible ? 'is-visible' : ''} ${visible && ready ? 'is-ready' : ''}`}
      data-opencities-stage={visible ? 'active' : 'idle'}
      data-opencities-ready={ready ? '1' : '0'}
      data-opencities-slug={slug}
      data-opencities-error={fatal || undefined}
      aria-hidden="true"
    >
      {!ready && visible && !fatal && (
        <div className="opencities-loading">OpenCities 3D wird geladen …</div>
      )}
    </div>
  )
})

export default OpenCitiesStage
