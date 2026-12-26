// 3D-Darstellung für Bauwerke:
//
// 1. `MODEL_PLACES` – Kamerawerte für die OpenStreetMap-3D-Karte (extrudierte
//    Gebäude als Marmor-/Elfenbeinmodell). Das ist der Fallback für alle
//    Bauwerke ohne eigenes 3D-Modell und für Städte.
// 2. `MODEL_ASSETS` – kuratierte, frei lizenzierte 3D-Modelle (GLB von Poly
//    Pizza bzw. das prozedurale Taj-Mahal-Projekt). Sie werden in der Show als
//    eigenständige, plastische 3D-Modelle umkreist und nah gezeigt.
//
// Quellen und Lizenzen stehen zusätzlich in public/models/CREDITS.md.

const clamp = (v, min, max) => Math.min(max, Math.max(min, v))

const MODEL_PLACES = {
  'eiffelturm': { zoom: 16.4, pitch: 58, bearing: -10 },
  'sagrada-familia': { zoom: 16.0, pitch: 58, bearing: -5 },
  'taj-mahal': { zoom: 16.55, pitch: 58, bearing: -24 },
  'sydney-opera': { zoom: 16.2, pitch: 58, bearing: -5 },
  'burj-khalifa': { zoom: 15.0, pitch: 55, bearing: 0 },
  'neuschwanstein': { zoom: 15.8, pitch: 58, bearing: -8 },
  'koelner-dom': { zoom: 16.0, pitch: 58, bearing: -10 },
  'brandenburger-tor': { zoom: 16.2, pitch: 56, bearing: -12 },
  'big-ben': { zoom: 16.3, pitch: 58, bearing: -5 },
  'tower-bridge': { zoom: 16.0, pitch: 58, bearing: -8 },
  'freiheitsstatue': { zoom: 16.2, pitch: 58, bearing: -8 },
  'angkor-wat': { zoom: 15.8, pitch: 58, bearing: -25 },
  'chichen-itza': { zoom: 16.2, pitch: 58, bearing: -25 },
  'gizeh': { zoom: 15.0, pitch: 56, bearing: -10 },
  'akropolis': { zoom: 15.8, pitch: 58, bearing: -12 },
  'kolosseum': { zoom: 16.2, pitch: 58, bearing: -8 },
  'verbotene-stadt': { zoom: 15.2, pitch: 58, bearing: -25 },
  'teotihuacan': { zoom: 14.8, pitch: 56, bearing: -20 },
  'golden-gate': { zoom: 15.2, pitch: 56, bearing: -10 },
  'christusstatue': { zoom: 16.0, pitch: 58, bearing: -12 },
}

export function modelConfig(place) {
  if (!place) return null
  const preset = MODEL_PLACES[place.slug]
  if (preset) return preset
  // Städte bekommen ebenfalls eine 3D-Stadtmodell-Nahansicht (Hochhäuser, Straßen, Flüsse)
  if (place.category === 'staedte') {
    const zoom = clamp((Number(place.zoom) || 13.5) + 1.2, 14.8, 15.5)
    const pitch = clamp(Number(place.pitch ?? 55), 54, 62)
    return { zoom, pitch, bearing: (Number(place.bearing) || 0) - 24 }
  }
  return null
}

// ── Kuratierte 3D-Modelle ───────────────────────────────────────────────────
// `file` liegt unter app/frontend/public/models/. `pose` überschreibt bei Bedarf
// die Standard-Kamerawerte (yaw/elev in Grad, dist als Faktor des Basisabstands).
export const MODEL_ASSETS = {
  'taj-mahal': {
    type: 'taj',
    title: 'Taj Mahal',
    author: 'Aryam Goyal (Open Taj Mahal 3D)',
    license: 'MIT',
    licenseUrl: 'https://github.com/aryamthecodebreaker/open-taj-mahal-3d/blob/main/LICENSE',
    sourceUrl: 'https://github.com/aryamthecodebreaker/open-taj-mahal-3d',
    source: 'Open Taj Mahal 3D',
    credit: '„Taj Mahal“ von Aryam Goyal · Open Taj Mahal 3D (MIT)',
  },
  'eiffelturm': {
    type: 'glb',
    file: '/models/eiffel-tower.glb',
    title: 'SM - EIffel Tower',
    author: 'Scott Marshall',
    license: 'CC BY 3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/3.0/',
    sourceUrl: 'https://poly.pizza/m/aIpJchqtRTg',
    source: 'Poly Pizza',
    credit: '„SM - EIffel Tower“ von Scott Marshall (CC BY 3.0, Poly Pizza)',
    pose: { hero: { yaw: -18, elev: 10, dist: 0.8 }, orbit: { yaw: -18, elev: 16, dist: 1.0 }, close: { yaw: -18, elev: 8, dist: 0.88 } },
  },
  'kolosseum': {
    type: 'glb',
    file: '/models/kolosseum.glb',
    title: 'Colosseum',
    author: 'CreativeTrio',
    license: 'CC0 1.0',
    licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    sourceUrl: 'https://poly.pizza/m/83ftBPyiSf',
    source: 'Poly Pizza',
    credit: '„Colosseum“ von CreativeTrio (CC0 1.0, Poly Pizza)',
    pose: { hero: { yaw: -20, elev: 10, dist: 0.7 }, orbit: { yaw: -20, elev: 18, dist: 0.86 }, close: { yaw: -20, elev: 9, dist: 0.64 } },
  },
  'akropolis': {
    type: 'glb',
    file: '/models/parthenon.glb',
    title: 'Parthenon',
    author: 'Nick Kramer',
    license: 'CC BY 3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/3.0/',
    sourceUrl: 'https://poly.pizza/m/bEWe7XrrOjG',
    source: 'Poly Pizza',
    credit: '„Parthenon“ von Nick Kramer (CC BY 3.0, Poly Pizza)',
    pose: { hero: { yaw: -24, elev: 12, dist: 0.72 }, orbit: { yaw: -24, elev: 20, dist: 0.86 }, close: { yaw: -24, elev: 10, dist: 0.6 } },
  },
  'chichen-itza': {
    type: 'glb',
    file: '/models/chichen-itza.glb',
    title: 'Mayan Temple',
    author: 'Steve Atkins',
    license: 'CC BY 3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/3.0/',
    sourceUrl: 'https://poly.pizza/m/cf3QwX0JqGN',
    source: 'Poly Pizza',
    credit: '„Mayan Temple“ von Steve Atkins (CC BY 3.0, Poly Pizza)',
    pose: { orbit: { yaw: -24, elev: 18, dist: 1.0 }, close: { yaw: -24, elev: 10, dist: 0.72 } },
  },
  'freiheitsstatue': {
    type: 'glb',
    file: '/models/freiheitsstatue.glb',
    title: 'Lady Liberty',
    author: 'Anna M',
    license: 'CC BY 3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/3.0/',
    sourceUrl: 'https://poly.pizza/m/ef9Yd09Doxh',
    source: 'Poly Pizza',
    credit: '„Lady Liberty“ von Anna M (CC BY 3.0, Poly Pizza)',
    pose: { hero: { yaw: -16, elev: 10, dist: 0.76 }, orbit: { yaw: -16, elev: 14, dist: 0.96 }, close: { yaw: -16, elev: 8, dist: 0.74 } },
  },
  'big-ben': {
    type: 'glb',
    file: '/models/big-ben.glb',
    title: 'BigBen',
    author: 'Daqian Dong',
    license: 'CC BY 3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/3.0/',
    sourceUrl: 'https://poly.pizza/m/8PaQZ_nLFIQ',
    source: 'Poly Pizza',
    credit: '„BigBen“ von Daqian Dong (CC BY 3.0, Poly Pizza)',
    pose: { hero: { yaw: -18, elev: 8, dist: 0.76 }, orbit: { yaw: -18, elev: 12, dist: 0.95 }, close: { yaw: -18, elev: 6, dist: 0.84 } },
  },
  'golden-gate': {
    type: 'glb',
    file: '/models/golden-gate.glb',
    title: 'Golden Gate bridge',
    author: 'Steren Giannini',
    license: 'CC BY 3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/3.0/',
    sourceUrl: 'https://poly.pizza/m/a648BwpXx-A',
    source: 'Poly Pizza',
    credit: '„Golden Gate bridge“ von Steren Giannini (CC BY 3.0, Poly Pizza)',
    pose: { hero: { yaw: -28, elev: 12, dist: 0.78 }, orbit: { yaw: -28, elev: 18, dist: 0.95 }, close: { yaw: -28, elev: 10, dist: 0.78 } },
  },
  'christusstatue': {
    type: 'glb',
    file: '/models/rio-christus.glb',
    title: 'Rio de Janeiro',
    author: 'Alan Zimmerman',
    license: 'CC BY 3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/3.0/',
    sourceUrl: 'https://poly.pizza/m/2binsxeOBve',
    source: 'Poly Pizza',
    credit: '„Rio de Janeiro“ von Alan Zimmerman (CC BY 3.0, Poly Pizza)',
    // Die Rio-Diorama zeigt die ganze Stadt; die Helden- und Detailansicht
    // zoomen auf die Christusstatue (normierte Zielkoordinaten im Modell).
    pose: {
      hero: { yaw: -22, elev: 14, dist: 0.24, tx: 0.8, ty: 0.43, tz: 0.665 },
      orbit: { yaw: -12, elev: 20, dist: 1.0 },
      close: { yaw: -18, elev: 10, dist: 0.2, tx: 0.8, ty: 0.43, tz: 0.665 },
    },
  },
}

export function modelAsset(place) {
  if (!place?.slug) return null
  return MODEL_ASSETS[place.slug] || null
}

/**
 * Kameraposen für ein kuratiertes 3D-Modell.
 * `dist` ist ein Faktor des modellabhängigen Basisabstands (1 = Übersicht),
 * `elev` die Erhöhung über dem Zielpunkt in Grad, `yaw` die Blickrichtung.
 */
export function modelPoses(asset) {
  if (!asset) return null
  const defaults = asset.type === 'taj'
    ? {
        hero: { yaw: 0, elev: 4, dist: 0.84, ty: 20 },
        orbit: { yaw: 0, elev: 13, dist: 1.0, ty: 34 },
        close: { yaw: 18, elev: 8, dist: 0.58, ty: 34 },
      }
    : {
        hero: { yaw: -18, elev: 10, dist: 0.76 },
        orbit: { yaw: -18, elev: 16, dist: 1.0 },
        close: { yaw: -18, elev: 8, dist: 0.70 },
      }
  const out = {}
  for (const key of ['hero', 'orbit', 'close']) {
    out[key] = { ...defaults[key], ...(asset.pose?.[key] || {}) }
  }
  return out
}
