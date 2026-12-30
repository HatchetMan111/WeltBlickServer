// Zuordnung WeltBlick-Ort → OpenCities-Datensatz (https://opencities.dev).
//
// Bewusst als feste, geprüfte Liste statt automatischer Namenssuche: Nur Orte,
// deren Koordinaten im geladenen OpenCities-Ausschnitt liegen, werden an die
// OpenCities-3D-Bühne übergeben. Alles andere fällt auf die normale Karte
// (Satellit bzw. 3D-Modelle) zurück. `radius` ist die halbe Kantenlänge des
// geladenen Quadrats in Metern rund um die Ortskoordinaten; so bleiben die
// Szenen für den Kiosk-Betrieb leichtgewichtig.
// OpenCities-Karten: OpenCities (opencities.dev), © OpenStreetMap-Mitwirkende
// und weitere Quellen je Datensatz, Daten unter der ODbL 1.0.
export const OPENCITIES_PLACES = Object.freeze({
  // Städte (Beispiel-Show „Städte der Welt“)
  'new-york': Object.freeze({ id: 'us/new-york', radius: 1500 }),
  dubai: Object.freeze({ id: 'ae/dubai', radius: 1700 }),
  singapur: Object.freeze({ id: 'sg/singapore', radius: 1400 }),
  hongkong: Object.freeze({ id: 'hk/hong-kong', radius: 1400 }),
  tokio: Object.freeze({ id: 'jp/tokyo', radius: 1500 }),
  marrakesch: Object.freeze({ id: 'ma/marrakech', radius: 900 }),
  amsterdam: Object.freeze({ id: 'nl/amsterdam', radius: 1100 }),
  prag: Object.freeze({ id: 'cz/prague', radius: 1100 }),
  budapest: Object.freeze({ id: 'hu/budapest', radius: 1200 }),

  // Wahrzeichen in OpenCities-Städten
  eiffelturm: Object.freeze({ id: 'fr/paris', radius: 800 }),
  'sagrada-familia': Object.freeze({ id: 'es/barcelona', radius: 850 }),
  kolosseum: Object.freeze({ id: 'it/rome', radius: 900 }),
  'sydney-opera': Object.freeze({ id: 'au/sydney', radius: 1000 }),
  'big-ben': Object.freeze({ id: 'gb/london', radius: 900 }),
  'tower-bridge': Object.freeze({ id: 'gb/london', radius: 900 }),
  'koelner-dom': Object.freeze({ id: 'de/cologne', radius: 900 }),
  'golden-gate': Object.freeze({ id: 'us/san-francisco', radius: 1200 }),
  christusstatue: Object.freeze({ id: 'br/rio-de-janeiro', radius: 900 }),
  'burj-khalifa': Object.freeze({ id: 'ae/dubai', radius: 1500 }),
  gizeh: Object.freeze({ id: 'eg/giza', radius: 1400 }),
  tafelberg: Object.freeze({ id: 'za/cape-town', radius: 1600 }),

  // Nationalparks / Naturwunder
  petra: Object.freeze({ id: 'jo/petra', radius: 1600 }),
  'mount-everest': Object.freeze({ id: 'np/sagarmatha-everest', radius: 2800 }),
  'mount-fuji': Object.freeze({ id: 'jp/mount-fuji', radius: 3500 }),
  'milford-sound': Object.freeze({ id: 'nz/fiordland', radius: 2200 }),
  'grand-canyon': Object.freeze({ id: 'us/grand-canyon', radius: 2600 }),
})

export function openCitiesTarget(place) {
  const key = String(place?.slug || '')
  return key && Object.prototype.hasOwnProperty.call(OPENCITIES_PLACES, key)
    ? OPENCITIES_PLACES[key]
    : null
}

export function openCitiesPlaceKey(place) {
  return String(place?.slug || place?.id || '')
}
