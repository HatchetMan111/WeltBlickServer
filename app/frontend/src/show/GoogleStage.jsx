import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import * as THREE from 'three'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { TilesRenderer } from '3d-tiles-renderer/three'
import { GoogleCloudAuthPlugin } from '3d-tiles-renderer/core/plugins'
import { GLTFExtensionsPlugin, ReorientationPlugin, TilesFadePlugin } from '3d-tiles-renderer/three/plugins'

// Optionale echte 3D-Bühne: Google Photorealistic 3D Tiles.
// Wird nur geladen und genutzt, wenn eine Show den Stil „google3d“ hat und ein
// Google-Maps-API-Key (Map Tiles API) hinterlegt ist. Die Kacheln werden direkt
// im Browser bei Google angefordert; der Key kommt vom eigenen Backend.

const D2R = Math.PI / 180
const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

function numberOr(value, fallback) {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

/** Kamerapose (Yaw/Elevation in Grad, Distanz in Metern) aus den Ortswerten. */
function buildPose(place, opts = {}) {
  const zoom = clamp(numberOr(place.zoom, 14), 10, 19)
  const pitch = clamp(numberOr(place.pitch, 55), 20, 78)
  const bearing = numberOr(place.bearing, 0)
  // Angelehnt an MapLibre-Zoomstufen: je Zoomstufe halbiert sich der Abstand.
  const dist = clamp(7500 / Math.pow(2, zoom - 13), 140, 80000)
  const elev = clamp(92 - pitch, 22, 66)
  const motion = ['orbit', 'zoom', 'still'].includes(opts.motion) ? opts.motion : 'orbit'
  const intervalSec = Math.max(2, numberOr(opts.intervalSec, 45))
  const sweep = clamp(intervalSec * 1.1, 18, 95)

  let start
  let end
  if (motion === 'still') {
    start = { yaw: bearing - 3, elev, dist }
    end = { yaw: bearing + 3, elev, dist }
  } else if (motion === 'zoom') {
    start = { yaw: bearing - 8, elev, dist: dist * 1.1 }
    end = { yaw: bearing + 10, elev: clamp(elev + 2, 22, 66), dist: dist * 0.92 }
  } else {
    start = { yaw: bearing - sweep * 0.16 - 6, elev, dist }
    end = { yaw: bearing + sweep * 0.84 + 6, elev: clamp(elev + 2, 22, 66), dist: dist * 0.96 }
  }
  return { start, end, duration: intervalSec * 1000 }
}

function applyCamera(camera, pose, aspect) {
  const yaw = pose.yaw * D2R
  const elev = clamp(pose.elev, 8, 82) * D2R
  const dist = Math.max(20, pose.dist)
  const targetY = dist * 0.12
  camera.aspect = aspect
  camera.position.set(
    -Math.sin(yaw) * Math.cos(elev) * dist,
    targetY + Math.sin(elev) * dist,
    -Math.cos(yaw) * Math.cos(elev) * dist,
  )
  camera.lookAt(0, targetY, 0)
  const near = Math.max(2, dist * 0.008)
  if (Math.abs(camera.near - near) > 0.01) camera.near = near
  if (camera.far !== 4000000) camera.far = 4000000
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
}

function collectAttribution(tiles) {
  try {
    const list = tiles.getAttributions?.() || []
    return list
      .map((item) => (typeof item === 'string' ? item : item?.value))
      .filter(Boolean)
      .join(' · ')
  } catch {
    return ''
  }
}

function isFatalTileError(tile, error, url) {
  const message = String(error?.message || error || '')
  const target = String(url || '')
  if (tile == null) return true
  return /GoogleCloudAuth|error code 40[0134]|API[\s_-]?key|Forbidden|Unauthorized/i.test(`${message} ${target}`)
}

const GoogleStage = forwardRef(function GoogleStage({
  apiKey,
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
    const key = String(apiKey || '').trim()
    if (!wrap || !key) {
      callbacksRef.current.onMounted?.()
      return undefined
    }

    let disposed = false
    let resizeObserver = null
    let removeWindowResize = null
    let st = null

    const fail = (message) => {
      if (disposed) return
      const current = engineRef.current
      if (current?.failed) return
      if (current) {
        current.failed = true
        current.rendering = false
      }
      const text = String(message || 'Google 3D ist nicht verfügbar.')
      setFatal(text)
      setVisible(false)
      visibleRef.current = false
      callbacksRef.current.onError?.(text)
    }

    let renderer
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
        logarithmicDepthBuffer: true,
      })
      renderer.setClearColor(0x0b1220, 1)
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
      renderer.domElement.setAttribute('aria-hidden', 'true')
      wrap.appendChild(renderer.domElement)
    } catch (err) {
      callbacksRef.current.onMounted?.()
      fail(err?.message || 'WebGL ist nicht verfügbar.')
      return undefined
    }

    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#0b1220')
    scene.add(new THREE.HemisphereLight('#eaf2ff', '#3a3f47', 2.1))
    const sun = new THREE.DirectionalLight('#fff4e2', 2.4)
    sun.position.set(1, 2, 1)
    scene.add(sun)
    const camera = new THREE.PerspectiveCamera(52, 16 / 9, 2, 4000000)

    let tiles = null
    let reorient = null
    const dracoLoader = new DRACOLoader()
    dracoLoader.setDecoderPath('/draco/')
    try {
      tiles = new TilesRenderer()
      tiles.errorTarget = 20
      tiles.registerPlugin(new GoogleCloudAuthPlugin({
        apiToken: key,
        autoRefreshToken: true,
        useRecommendedSettings: true,
      }))
      // Google-Tiles sind draco-komprimiert – Decoder liegt lokal unter /draco/.
      // autoDispose=false: Der Loader wird unten explizit entsorgt.
      tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader, autoDispose: false }))
      tiles.registerPlugin(new TilesFadePlugin())
      reorient = new ReorientationPlugin({ lat: 0, lon: 0, height: 0, recenter: true })
      tiles.registerPlugin(reorient)
      tiles.addEventListener('load-error', (event) => {
        const { tile, error, url } = event || {}
        if (isFatalTileError(tile, error, url)) {
          fail(error?.message || 'Google 3D Kacheln konnten nicht geladen werden.')
        }
      })
      scene.add(tiles.group)
    } catch (err) {
      callbacksRef.current.onMounted?.()
      try { tiles?.dispose?.() } catch { /* egal */ }
      try { dracoLoader.dispose() } catch { /* egal */ }
      try { renderer.dispose() } catch { /* egal */ }
      fail(err?.message || 'Google 3D konnte nicht initialisiert werden.')
      return undefined
    }

    const resize = () => {
      if (disposed || !wrap) return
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
      tiles,
      reorient,
      failed: false,
      disposed: false,
      running: false,
      frameId: 0,
      rendering: false,
      ready: false,
      slug: '',
      pose: { yaw: 0, elev: 36, dist: 1200 },
      anim: null,
      firstEnterAt: 0,
      attribTick: 0,
      lastAttrib: '',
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
      applyCamera(camera, pose, aspect)

      try {
        tiles.setCamera(camera)
        tiles.setResolutionFromRenderer(camera, renderer)
        tiles.update()
        renderer.render(scene, camera)
      } catch (err) {
        fail(err?.message || 'Google 3D Darstellung fehlgeschlagen.')
        return
      }

      if (!st.ready) {
        if (tiles.visibleTiles.size > 0) {
          st.ready = true
          if (!disposed) setReady(true)
        } else if (st.firstEnterAt && now - st.firstEnterAt > 25000) {
          fail('Google 3D hat nicht rechtzeitig Kacheln geladen.')
          return
        }
      }

      st.attribTick += 1
      if (st.attribTick % 30 === 0) {
        const text = collectAttribution(tiles)
        if (text !== st.lastAttrib) {
          st.lastAttrib = text
          callbacksRef.current.onAttribution?.(text)
        }
      }
    }

    st.startLoop = () => {
      if (disposed || st.failed || st.running) return
      st.running = true
      st.frameId = requestAnimationFrame(loop)
    }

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
      }
      try { tiles?.dispose?.() } catch { /* egal */ }
      try { dracoLoader.dispose() } catch { /* egal */ }
      try { renderer.dispose() } catch { /* egal */ }
      try { renderer.domElement?.remove() } catch { /* egal */ }
      if (engineRef.current === st) engineRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey])

  useImperativeHandle(ref, () => ({
    enter(place, opts = {}) {
      const st = engineRef.current
      if (!st) {
        callbacksRef.current.onError?.('Google 3D ist nicht verfügbar.')
        return
      }
      if (st.failed) return
      if (!place) return
      const lat = Number(place.lat)
      const lng = Number(place.lng)
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        callbacksRef.current.onError?.('Ungültige Koordinaten für Google 3D.')
        return
      }

      clearTimeout(hideTimerRef.current)
      hideTimerRef.current = null

      const placeKey = String(place.slug || place.id || '')
      const changed = st.slug !== placeKey
      const pose = buildPose(place, opts)

      try {
        const latRad = lat * D2R
        const lonRad = lng * D2R
        st.reorient.lat = latRad
        st.reorient.lon = lonRad
        st.reorient.height = 0
        st.reorient.transformLatLonHeightToOrigin(latRad, lonRad, 0)
        if (changed) st.tiles.resetFailedTiles?.()
      } catch (err) {
        callbacksRef.current.onError?.(err?.message || 'Google 3D Position konnte nicht gesetzt werden.')
        return
      }

      if (changed) {
        st.slug = placeKey
        st.ready = false
        st.firstEnterAt = performance.now()
        setReady(false)
        setSlug(placeKey)
      }

      st.pose = { ...pose.start }
      st.anim = { from: pose.start, to: pose.end, t0: performance.now(), dur: pose.duration }
      st.rendering = true
      visibleRef.current = true

      const wrap = wrapRef.current
      if (wrap) wrap.style.transitionDuration = `${Math.max(0, Number(opts.transitionMs) || 0)}ms`
      setVisible(true)
      st.startLoop?.()
    },
    hide(immediate = false) {
      const st = engineRef.current
      visibleRef.current = false
      clearTimeout(hideTimerRef.current)
      hideTimerRef.current = null
      const wrap = wrapRef.current
      if (wrap) wrap.style.transitionDuration = immediate ? '0ms' : '650ms'
      setVisible(false)
      if (st) {
        st.anim = null
        if (immediate) {
          st.rendering = false
        } else {
          hideTimerRef.current = setTimeout(() => {
            hideTimerRef.current = null
            const cur = engineRef.current
            if (cur && !visibleRef.current) cur.rendering = false
          }, 700)
        }
      }
    },
  }), [])

  return (
    <div
      ref={wrapRef}
      className={`google-stage ${visible ? 'is-visible' : ''} ${visible && ready ? 'is-ready' : ''}`}
      data-google-stage={visible ? 'active' : 'idle'}
      data-google-ready={ready ? '1' : '0'}
      data-google-slug={slug}
      data-google-error={fatal || undefined}
      aria-hidden="true"
    >
      {!ready && visible && !fatal && (
        <div className="google-loading">Google 3D wird geladen …</div>
      )}
    </div>
  )
})

export default GoogleStage
