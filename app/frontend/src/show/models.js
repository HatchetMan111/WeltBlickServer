// 3D-Modell-Nahansichten für Bauwerke mit guter OpenStreetMap-3D-Geometrie.
// Die Werte (Zoom, Neigung, Blickrichtung) sind für den Kartenstil „3D-Karte“ getunt:
// die Kamera umkreist das extrudierte Modell (Taj Mahal, Eiffelturm, Kolosseum …)
// und zeigt es als plastisches Architekturmodell statt als Luftbild von oben.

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
