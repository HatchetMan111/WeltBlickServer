import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import * as THREE from 'three'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { TajMahalComplex } from './taj/components/TajMahalComplex.tsx'
import { EnvironmentLighting } from './taj/components/EnvironmentLighting.tsx'
import { SceneContext } from './taj/components/SceneContext.ts'
import { useMaterials } from './taj/lib/materials.ts'
import { QUALITY, TIME_PRESETS } from './taj/lib/settings.ts'

// Eigene 3D-Bühne für die kuratierten Wahrzeichen-Modelle (GLB + prozeduraler Taj Mahal).
// Liegt als Overlay über der MapLibre-Karte und wird von ShowStage eingeblendet,
// sobald eine Modell-Perspektive beginnt. Die Kamera umkreist das Modell ruhig
// (Yaw/Elevation/Abstand), damit alle Seiten plastisch sichtbar werden.

const FOV = { glb: 38, taj: 48 }
const TAJ_BASE_DIST = 290 // Meter; Basisabstand für die Übersicht des gesamten Komplexes
const TAJ_TARGET_Y = 34
const GLB_FIT_FACTOR = 2.95 // Basisabstand = bounding sphere radius * factor

// Schlankes Profil für die Show-Bühne: dieselben prozeduralen Marmor-/Sandstein-
// Texturen wie im Taj-Projekt, aber ohne Shadow-Map-Pass, Reflektor und Bloom.
// Das hält die Animation (auch auf Software-WebGL/älteren Geräten) flüssig und
// die Shader-/Geometrie-Kosten klein.
const SHOW_QUALITY = {
  ...QUALITY.performance,
  label: 'Show',
  dpr: [1, 1.25],
  shadows: false,
  shadowMapSize: 512,
  shadowRadius: 120,
  segments: 24,
  treeCount: 70,
  birds: 0,
  fountainDetail: 0,
  chhatriDetail: true,
  anisotropy: 2,
}

// Für Software-WebGL (z. B. Headless-Tests, schwache Geräte ohne GPU):
// weniger Bäume/Segmente, kleinere Renderfläche – das Motiv bleibt klar.
const SHOW_QUALITY_SOFT = {
  ...SHOW_QUALITY,
  label: 'Show (Software)',
  segments: 14,
  treeCount: 22,
  chhatriDetail: false,
  anisotropy: 1,
}

let SOFT_RENDERER = null
function isSoftwareRenderer() {
  if (SOFT_RENDERER !== null) return SOFT_RENDERER
  try {
    const c = document.createElement('canvas')
    const gl = c.getContext('webgl2') || c.getContext('webgl')
    if (!gl) { SOFT_RENDERER = false; return false }
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const renderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    SOFT_RENDERER = /swiftshader|llvmpipe|softpipe|software/i.test(String(renderer))
  } catch {
    SOFT_RENDERER = false
  }
  return SOFT_RENDERER
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

function numberOrNull(v) {
  if (v == null) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

function cleanPose(pose) {
  return {
    yaw: Number(pose?.yaw) || 0,
    elev: Number(pose?.elev) || 10,
    dist: Number(pose?.dist) > 0 ? Number(pose.dist) : 1,
    tx: numberOrNull(pose?.tx),
    ty: numberOrNull(pose?.ty),
    tz: numberOrNull(pose?.tz),
  }
}

function applyCamera(camera, pose, ctx) {
  const aspect = ctx.aspect || 1
  // Hochformat: weiter weg, damit das Modell nicht seitlich abgeschnitten wird
  const aspectFix = aspect < 1 ? Math.min(2.2, 1 / Math.max(0.42, aspect * 0.95)) : 1
  const dist = Math.max(0.05, pose.dist * ctx.baseDist * aspectFix)
  const yaw = THREE.MathUtils.degToRad(pose.yaw)
  const elev = THREE.MathUtils.degToRad(Math.max(-8, Math.min(82, pose.elev)))
  const tx = pose.tx ?? 0
  const ty = pose.ty ?? ctx.targetY
  const tz = pose.tz ?? 0
  camera.position.set(
    tx + Math.sin(yaw) * Math.cos(elev) * dist,
    ty + Math.sin(elev) * dist,
    tz + Math.cos(yaw) * Math.cos(elev) * dist,
  )
  camera.lookAt(tx, ty, tz)
  if (camera.fov !== ctx.fov) camera.fov = ctx.fov
  if (camera.near !== ctx.near) camera.near = ctx.near
  if (camera.far !== ctx.far) camera.far = ctx.far
  camera.updateProjectionMatrix()
}

/** Animiert die Kamera über eine gemeinsame Ref (unabhängig von React-Renders). */
function CameraRig({ camRef, ctxRef }) {
  const { camera, size } = useThree()
  useFrame(() => {
    const c = camRef.current
    const ctx = ctxRef.current
    ctx.aspect = size.width / Math.max(1, size.height)
    const pose = c.pose
    if (c.anim) {
      const a = c.anim
      const t = a.dur > 0 ? Math.min(1, (performance.now() - a.t0) / a.dur) : 1
      const k = a.ease ? a.ease(t) : t
      const fromTy = a.from.ty ?? ctx.targetY
      const toTy = a.to.ty ?? ctx.targetY
      const fromTx = a.from.tx ?? 0
      const toTx = a.to.tx ?? 0
      const fromTz = a.from.tz ?? 0
      const toTz = a.to.tz ?? 0
      pose.yaw = a.from.yaw + (a.to.yaw - a.from.yaw) * k
      pose.elev = a.from.elev + (a.to.elev - a.from.elev) * k
      pose.dist = a.from.dist + (a.to.dist - a.from.dist) * k
      pose.tx = fromTx + (toTx - fromTx) * k
      pose.ty = fromTy + (toTy - fromTy) * k
      pose.tz = fromTz + (toTz - fromTz) * k
      if (t >= 1) c.anim = null
    }
    applyCamera(camera, pose, ctx)
  })
  return null
}

// ── GLB-Modelle: laden, Geometrie zusammenführen, auf Einheitsgröße bringen ──

function disposeObject(root) {
  const geoms = new Set()
  const mats = new Set()
  const texs = new Set()
  root.traverse((obj) => {
    if (obj.geometry) geoms.add(obj.geometry)
    const list = Array.isArray(obj.material) ? obj.material : [obj.material]
    for (const mat of list) {
      if (!mat) continue
      mats.add(mat)
      for (const value of Object.values(mat)) {
        if (value && value.isTexture) texs.add(value)
      }
    }
  })
  for (const g of geoms) { try { g.dispose() } catch { /* egal */ } }
  for (const t of texs) { try { t.dispose() } catch { /* egal */ } }
  for (const m of mats) { try { m.dispose() } catch { /* egal */ } }
}

/** Many GLBs (v. a. Poly-by-Google-Exporte) bestehen aus hunderten Einzel-Meshes.
 *  Für die Show werden sie je Material und Attribut-Signatur zu wenigen Meshes
 *  verschmolzen – das spart Draw-Calls und macht die Animation flüssig. */
function mergeSceneMeshes(root) {
  root.updateMatrixWorld(true)
  const buckets = new Map()
  const singles = []
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return
    const geom = obj.geometry.clone()
    geom.applyMatrix4(obj.matrixWorld)
    const material = obj.material
    if (Array.isArray(material)) {
      singles.push({ geom, material })
      return
    }
    if (!material) return
    const attrs = Object.keys(geom.attributes).sort().join(',')
    const key = `${material.uuid}|${attrs}|${geom.index ? 'i' : 'n'}`
    if (!buckets.has(key)) buckets.set(key, { material, geoms: [] })
    buckets.get(key).geoms.push(geom)
  })

  const group = new THREE.Group()
  for (const { material, geoms } of buckets.values()) {
    let merged = null
    if (geoms.length === 1) {
      merged = geoms[0]
    } else {
      try { merged = mergeGeometries(geoms, false) } catch { merged = null }
    }
    if (merged) {
      const mesh = new THREE.Mesh(merged, material)
      mesh.frustumCulled = false
      group.add(mesh)
      if (geoms.length > 1) geoms.forEach((g) => g.dispose())
    } else {
      for (const g of geoms) {
        const mesh = new THREE.Mesh(g, material)
        mesh.frustumCulled = false
        group.add(mesh)
      }
    }
  }
  for (const { geom, material } of singles) {
    const mesh = new THREE.Mesh(geom, material)
    mesh.frustumCulled = false
    group.add(mesh)
  }
  return group
}

function normalizeGlbScene(scene) {
  const group = mergeSceneMeshes(scene)
  group.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(group)
  const size = box.getSize(new THREE.Vector3())
  const center = box.getCenter(new THREE.Vector3())
  const maxDim = Math.max(size.x, size.y, size.z) || 1
  const scale = 2 / maxDim

  group.scale.setScalar(scale)
  group.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale)
  group.updateMatrixWorld(true)

  const finalBox = new THREE.Box3().setFromObject(group)
  const sphere = finalBox.getBoundingSphere(new THREE.Sphere())
  const fSize = finalBox.getSize(new THREE.Vector3())
  return {
    group,
    box: finalBox,
    sphere,
    groundRadius: Math.max(0.5, Math.max(fSize.x, fSize.z) * 0.68),
    blobScale: Math.max(1.0, Math.max(fSize.x, fSize.z) * 0.95),
  }
}

function makeBlobTexture() {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 256
  const ctx = c.getContext('2d')
  const g = ctx.createRadialGradient(128, 128, 8, 128, 128, 126)
  g.addColorStop(0, 'rgba(0, 0, 0, 0.62)')
  g.addColorStop(0.42, 'rgba(0, 0, 0, 0.34)')
  g.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 256, 256)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function StageGround({ radius, blobScale }) {
  const blob = useMemo(() => makeBlobTexture(), [])
  useEffect(() => () => blob.dispose(), [blob])
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.006, 0]}>
        <circleGeometry args={[radius, 72]} />
        <meshStandardMaterial color="#161a22" roughness={0.96} metalness={0} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.003, 0]}>
        <planeGeometry args={[blobScale, blobScale]} />
        <meshBasicMaterial map={blob} transparent depthWrite={false} opacity={0.78} />
      </mesh>
    </group>
  )
}

function GlbScene({ spec, ctxRef, onAssetReady }) {
  const { gl, scene } = useThree()
  const { asset, place } = spec
  const [model, setModel] = useState(null)
  const slug = place?.slug || ''

  // Neutrale Studio-Umgebung für Reflexionen (Metallic-/Glanzlichter), rein lokal
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl)
    const envScene = new RoomEnvironment()
    const env = pmrem.fromScene(envScene, 0.04).texture
    scene.environment = env
    scene.environmentIntensity = 0.35
    gl.toneMapping = THREE.ACESFilmicToneMapping
    gl.toneMappingExposure = 0.95
    return () => {
      scene.environment = null
      scene.environmentIntensity = 1
      try { env.dispose() } catch { /* egal */ }
      try { pmrem.dispose() } catch { /* egal */ }
      try { envScene.dispose?.() } catch { /* egal */ }
    }
  }, [gl, scene])

  useEffect(() => {
    let cancelled = false
    let loadedRoot = null
    const loader = new GLTFLoader()
    loader.load(
      asset.file,
      (gltf) => {
        if (cancelled) { disposeObject(gltf.scene); return }
        try {
          const normalized = normalizeGlbScene(gltf.scene)
          loadedRoot = normalized.group
          ctxRef.current.baseDist = normalized.sphere.radius * GLB_FIT_FACTOR
          ctxRef.current.targetY = (normalized.box.min.y + normalized.box.max.y) / 2
          ctxRef.current.fov = FOV.glb
          ctxRef.current.near = Math.max(0.02, normalized.sphere.radius * 0.02)
          ctxRef.current.far = 120
          setModel(normalized)
          onAssetReady(slug, true)
        } catch (err) {
          console.error('WeltBlick: 3D-Modell konnte nicht aufbereitet werden', err)
          onAssetReady(slug, false)
        }
      },
      undefined,
      (err) => {
        if (cancelled) return
        console.error('WeltBlick: 3D-Modell konnte nicht geladen werden', asset.file, err)
        onAssetReady(slug, false)
      },
    )
    return () => {
      cancelled = true
      if (loadedRoot) disposeObject(loadedRoot)
    }
  }, [asset.file, ctxRef, onAssetReady, slug])

  return (
    <>
      <hemisphereLight args={['#e8f0ff', '#5d4c3b', 0.62]} />
      <directionalLight position={[4.5, 7, 5]} intensity={1.55} color="#fff4e2" />
      <directionalLight position={[-5, 3, -4]} intensity={0.55} color="#ffd9a0" />
      <ambientLight intensity={0.1} />
      {model && (
        <>
          <primitive object={model.group} />
          <StageGround radius={model.groundRadius} blobScale={model.blobScale} />
        </>
      )}
    </>
  )
}

function TajScene({ ctxRef, onAssetReady, slug, soft }) {
  const q = soft ? SHOW_QUALITY_SOFT : SHOW_QUALITY
  const preset = TIME_PRESETS.day
  const mats = useMaterials('performance', preset)
  const value = useMemo(() => ({ q, mats, preset }), [mats, preset])

  useEffect(() => {
    ctxRef.current.baseDist = TAJ_BASE_DIST
    ctxRef.current.targetY = TAJ_TARGET_Y
    ctxRef.current.fov = FOV.taj
    ctxRef.current.near = 0.3
    ctxRef.current.far = 4600
    let raf1 = 0
    let raf2 = 0
    // Erst melden, wenn mindestens ein Bild mit Texturen gezeichnet wurde
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => onAssetReady(slug, true))
    })
    return () => {
      cancelAnimationFrame(raf1)
      cancelAnimationFrame(raf2)
    }
  }, [ctxRef, onAssetReady, slug])

  return (
    <SceneContext.Provider value={value}>
      <color attach="background" args={['#bcd8f5']} />
      <EnvironmentLighting />
      <TajMahalComplex />
    </SceneContext.Provider>
  )
}

function ModelScene({ spec, ctxRef, onAssetReady, soft }) {
  const slug = spec?.place?.slug || ''
  if (!spec) return null
  if (spec.asset.type === 'taj') {
    return <TajScene key={`taj-${slug}`} ctxRef={ctxRef} onAssetReady={onAssetReady} slug={slug} soft={soft} />
  }
  return <GlbScene key={`glb-${slug}-${spec.asset.file}`} spec={spec} ctxRef={ctxRef} onAssetReady={onAssetReady} />
}

const INITIAL_POSE = { yaw: -10, elev: 12, dist: 1, tx: null, ty: null, tz: null }

const ModelStage = forwardRef(function ModelStage({ onMounted }, ref) {
  const [spec, setSpec] = useState(null)
  const [mounted, setMounted] = useState(false)
  const [rendering, setRendering] = useState(false)
  const [visible, setVisible] = useState(false)
  const [ready, setReady] = useState(false)

  const wrapRef = useRef(null)
  const specRef = useRef(null)
  const camRef = useRef({ pose: { ...INITIAL_POSE }, anim: null })
  const ctxRef = useRef({
    baseDist: 3,
    targetY: 1,
    fov: FOV.glb,
    near: 0.05,
    far: 120,
    aspect: 16 / 9,
  })
  const hideTimerRef = useRef(null)
  const [soft] = useState(() => isSoftwareRenderer())

  const clearHideTimer = () => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current)
      hideTimerRef.current = null
    }
  }

  const prepare = useCallback((place, asset) => {
    if (!place || !asset) return
    const cur = specRef.current
    if (cur && cur.place.slug === place.slug && cur.asset.file === asset.file) {
      setRendering(true)
      return
    }
    clearHideTimer()
    const ctx = ctxRef.current
    if (asset.type === 'taj') {
      ctx.baseDist = TAJ_BASE_DIST
      ctx.targetY = TAJ_TARGET_Y
      ctx.fov = FOV.taj
      ctx.near = 0.3
      ctx.far = 4600
    } else {
      ctx.baseDist = 2.95
      ctx.targetY = 1
      ctx.fov = FOV.glb
      ctx.near = 0.05
      ctx.far = 120
    }
    const next = { place: { slug: place.slug, name: place.name }, asset }
    specRef.current = next
    camRef.current.anim = null
    camRef.current.pose = { ...INITIAL_POSE }
    setReady(false)
    setSpec(next)
    setMounted(true)
    setVisible(false)
    setRendering(true)
  }, [])

  const handleAssetReady = useCallback((slug, ok) => {
    if (!specRef.current || specRef.current.place.slug !== slug) return
    setReady(Boolean(ok))
  }, [])

  useEffect(() => {
    onMounted?.()
  }, [onMounted])

  useEffect(() => () => clearHideTimer(), [])

  useImperativeHandle(ref, () => ({
    prepare(place, asset) {
      prepare(place, asset)
    },
    enter(place, asset, shot, opts = {}) {
      prepare(place, asset)
      clearHideTimer()
      const ms = Math.max(0, Number(opts.transitionMs) || 0)
      const el = wrapRef.current
      if (el) el.style.transitionDuration = `${ms}ms`
      const c = camRef.current
      c.anim = null
      c.pose = cleanPose(shot?.start)
      setRendering(true)
      setVisible(true)
    },
    moveTo(shot, ms, ease) {
      const c = camRef.current
      if (!shot) return
      const to = cleanPose(shot.start)
      const dur = Math.max(0, Number(ms) || 0)
      if (dur <= 0) {
        c.anim = null
        c.pose = to
        return
      }
      c.anim = {
        from: { ...c.pose },
        to,
        t0: performance.now(),
        dur,
        ease: typeof ease === 'function' ? ease : easeInOutCubic,
      }
    },
    drift(shot, ms) {
      const c = camRef.current
      if (!shot) return
      const to = cleanPose(shot.end)
      const dur = Math.max(1, Number(ms) || 1)
      c.anim = {
        from: { ...c.pose },
        to,
        t0: performance.now(),
        dur,
        ease: null,
      }
    },
    hide(immediate = false) {
      clearHideTimer()
      const el = wrapRef.current
      if (el) el.style.transitionDuration = immediate ? '0ms' : '750ms'
      camRef.current.anim = null
      setVisible(false)
      if (immediate) {
        setRendering(false)
      } else {
        hideTimerRef.current = setTimeout(() => {
          hideTimerRef.current = null
          setRendering(false)
        }, 820)
      }
    },
  }), [prepare])

  return (
    <div
      ref={wrapRef}
      className={`model-stage ${visible ? 'is-visible' : ''} ${visible && ready ? 'is-ready' : ''}`}
      data-model-stage={visible ? 'active' : 'idle'}
      data-model-ready={ready ? '1' : '0'}
      data-model-rendering={rendering ? '1' : '0'}
      data-model-kind={spec?.asset?.type || ''}
      data-model-slug={spec?.place?.slug || ''}
      aria-hidden="true"
    >
      {mounted && spec && (
        <Canvas
          className="model-canvas"
          frameloop={rendering ? 'always' : 'never'}
          dpr={soft ? (spec.asset.type === 'taj' ? 0.72 : 0.9) : [1, 1.6]}
          gl={{
            antialias: !(soft && spec.asset.type === 'taj'),
            alpha: true,
            powerPreference: 'high-performance',
          }}
          camera={{ fov: FOV.glb, near: 0.05, far: 4600, position: [0, 1.4, 3.1] }}
        >
          <ModelScene spec={spec} ctxRef={ctxRef} onAssetReady={handleAssetReady} soft={soft} />
          <CameraRig camRef={camRef} ctxRef={ctxRef} />
        </Canvas>
      )}
    </div>
  )
})

export default ModelStage
