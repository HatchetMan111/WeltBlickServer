# 3D-Modell-Credits / 3D model credits

WeltBlick bündelt eine kleine kuratierte Auswahl frei lizenzierter 3D-Modelle,
damit Bauwerke wie Taj Mahal, Eiffelturm oder Kolosseum als echte, plastische
3D-Modelle von allen Seiten gezeigt werden können – ohne Google-Konto oder
kostenpflichtige Karten-API.

Die Modelle wurden für die Anzeige technisch aufbereitet (zentriert, auf eine
einheitliche Größe skaliert, Geometrie je Material zusammengeführt). Der
Modellinhalt selbst wurde nicht verändert. Die Zuordnung in der App steht in
`app/frontend/src/show/models.js`.

| Datei | Ort in WeltBlick | Original | Urheber:in | Lizenz | Quelle |
| --- | --- | --- | --- | --- | --- |
| `eiffel-tower.glb` | Eiffelturm | „SM - EIffel Tower“ | Scott Marshall | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | [Poly Pizza](https://poly.pizza/m/aIpJchqtRTg) |
| `kolosseum.glb` | Kolosseum | „Colosseum“ | CreativeTrio | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | [Poly Pizza](https://poly.pizza/m/83ftBPyiSf) |
| `parthenon.glb` | Akropolis | „Parthenon“ | Nick Kramer | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | [Poly Pizza](https://poly.pizza/m/bEWe7XrrOjG) |
| `chichen-itza.glb` | Chichén Itzá | „Mayan Temple“ | Steve Atkins | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | [Poly Pizza](https://poly.pizza/m/cf3QwX0JqGN) |
| `freiheitsstatue.glb` | Freiheitsstatue | „Lady Liberty“ | Anna M | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | [Poly Pizza](https://poly.pizza/m/ef9Yd09Doxh) |
| `big-ben.glb` | Big Ben & Westminster | „BigBen“ | Daqian Dong | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | [Poly Pizza](https://poly.pizza/m/8PaQZ_nLFIQ) |
| `golden-gate.glb` | Golden Gate Bridge | „Golden Gate bridge“ | Steren Giannini | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | [Poly Pizza](https://poly.pizza/m/a648BwpXx-A) |
| `rio-christus.glb` | Christusstatue | „Rio de Janeiro“ | Alan Zimmerman | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | [Poly Pizza](https://poly.pizza/m/2binsxeOBve) |

## Taj Mahal (prozedural, kein GLB)

Der Taj Mahal wird nicht als GLB geladen, sondern live mit Three.js aus dem
Open-Source-Projekt **Open Taj Mahal 3D** aufgebaut (Kuppel, Minarette,
Mausoleum, Charbagh-Garten, Moschee, Fluss). Der Quellcode-Ausschnitt liegt in
`app/frontend/src/show/taj/`.

- Projekt: [aryamthecodebreaker/open-taj-mahal-3d](https://github.com/aryamthecodebreaker/open-taj-mahal-3d)
- Urheber: Aryam Goyal
- Lizenz: MIT (Volltext in `app/frontend/src/show/taj/LICENSE`)

## Nicht verwendete / verworfene Quellen

- **Google Photorealistic 3D Tiles**: nicht verwendet; setzt Google-Cloud-
  Abrechnungskonto, API-Key und CesiumJS voraus und ist für EEA-Abrechnungskonten
  seit Juli 2025 nicht verfügbar (HTTP 403).
- **Sketchfab**: passende CC-Modelle vorhanden, Downloads sind aber nur mit
  Sketchfab-Login/Token möglich und werden hier nicht umgangen.
- **Poly-Pizza-Modelle ohne echte Entsprechung** (z. B. „Shrine“ statt Taj
  Mahal, generische Kathedralen statt Sagrada Família) wurden bewusst nicht
  aufgenommen; diese Orte bleiben bei der OpenStreetMap-3D-Karte.
