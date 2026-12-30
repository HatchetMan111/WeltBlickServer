# WeltBlick – Kunstinstallation & Bildschirmschoner für Proxmox

![Vorschaubild der WeltBlick-Web-UI](docs/preview.png)

**WeltBlick** verwandelt jeden Bildschirm in ein Fenster zur Welt: Ausgewählte Orte werden als
ruhige Satellitenflüge, als plastische **3D-Karte** mit 3D-Terrain, als **echte 3D-Modelle**
frei lizenzierter Wahrzeichen (Taj Mahal, Eiffelturm, Kolosseum, Big Ben, Golden Gate …), als
frei zugängliche **OpenCities-3D-Stadtmodelle** (ohne API-Key) oder – optional mit eigenem
Google-API-Key – als fotorealistische **Google-3D-Umgebung** (Photorealistic 3D Tiles) angezeigt –
endlos, wie ein Kunstwerk oder Bildschirmschoner. **Aktuelle Version: 1.6.1** (OpenCities 3D
inkl. responsiver Quellen-Attribution, stillem „Ruhig“-Modus und aufgeräumtem Editor; Details in
der [Versionshistorie](#live-test-auf-proxmox)). Jeder Ort
wird dabei aus **mehreren Perspektiven** gezeigt (Weitwinkel → ruhiger Rundumblick mit ca. 8°/s →
Detail), damit man Landschaft und Bauwerk von allen Seiten gut erkennt. Kuratierte Wahrzeichen
werden als plastische 3D-Modelle langsam umkreist; alle übrigen Bauwerke mit guter
OpenStreetMap-Geometrie wechseln für die Nahansicht auf die 3D-Karte. Die Orte stellst du aus
einem kuratierten Katalog zusammen oder fügst eigene per Google-Maps-Link, Suche oder Koordinaten
hinzu. Pro Show legst du fest, **wie oft gewechselt wird** (5–900 Sekunden, Standard 45 s; die
Beispiel-Shows laufen mit 45–60 s), ob Satellit, 3D-Karte, OpenCities 3D oder Google 3D, wie der
Übergang aussieht und wie sich die Kamera bewegt. Zehn Beispiel-Shows sind sofort spielbereit.

Läuft als schlanker **LXC-Container** auf Proxmox VE (FastAPI + React/Vite + SQLite + Three.js,
eigener systemd-Service, keine Docker-Abhängigkeit). Ohne eigenen Google-API-Key stehen alle
Kartenstile offen; OpenCities 3D und Google 3D laden ihre Szenen online, die übrigen Ansichten
nutzen freie Kartenquellen.

| Show-Ansicht (Vollbild) | Mobil |
|---|---|
| ![Show-Seite mit 3D-Satellitenansicht](docs/preview-show.webp) | ![Mobile Dashboard](docs/preview-mobile.png) |

## Ein-Klick-Installation (Proxmox VE)

Auf dem Proxmox-Host als `root` ausführen:

```bash
bash -c "$(wget --no-cache --no-cookies -qLO - https://raw.githubusercontent.com/HatchetMan111/WeltBlickServer/main/install/weltblick.sh)"
```

Das Script fragt nach Container-ID, CPU, RAM, Disk, unprivileged, optional statischer IP und
Root-Passwort (oder alles per Umgebungsvariablen / `--non-interactive`). Es lädt das
Debian-13-Template (Arch-Filter), legt einen unprivilegierten LXC mit `onboot: 1` an, installiert
die Pakete, baut das Frontend, richtet die Python-venv ein, installiert den systemd-Service,
prüft den Health-Endpunkt und zeigt am Ende die URLs.

**Nicht-interaktiv** (z. B. für Automation):

```bash
CTID=123 CPU=2 RAM=2048 DISK=6 \
bash -c "$(wget --no-cache --no-cookies -qLO - https://raw.githubusercontent.com/HatchetMan111/WeltBlickServer/main/install/weltblick.sh)" -- --non-interactive
```

Nach der Installation:

- **Verwaltung:** `http://<CT-IP>:8797/` – Übersicht, Orte, Shows, Show-Editor
- **Show (Vollbild):** `http://<CT-IP>:8797/show/weltreise` (Standard-Show mit 14 Orten)
- **3D-Karte:** `http://<CT-IP>:8797/show/staedte-der-welt` (13 Metropolen als 3D-Stadtmodell)
- **Weitere Beispiel-Shows:** `naturwunder`, `geschichte-entdecken`, `kuesten-der-welt`,
  `berge-und-vulkane`, `wahrzeichen-der-welt`, `wueste-und-eis`, `wasserwelten`,
  `ganzer-planet` (alle 89 Orte, zufällig)

## Was die App kann

- **Orte:** 89 kuratierte Orte in 8 Kategorien (Naturwunder, Berge & Vulkane, Küste & Inseln,
  Städte, Geschichte & Kultur, Architektur, Wasserfälle & Seen, Wüste & Eis) – alle mit
  Beschreibung, Zoom, Neigung und Blickrichtung.
- **Eigene Orte:** Google-Maps-Link einfügen (auch `maps.app.goo.gl`-Kurzlinks werden serverseitig
  aufgelöst), nach Orten suchen (OpenStreetMap/Nominatim) oder Koordinaten eingeben. Der
  Katalog lässt sich jederzeit über „Katalog wiederherstellen“ vervollständigen.
- **Shows:** Zehn vorkonfigurierte Beispiel-Shows (Weltreise, Naturwunder, Städte der Welt,
  Geschichte entdecken, Küsten & Inseln, Berge & Vulkane, Architektur & Wahrzeichen, Wüste & Eis,
  Wasserwelten, Der ganze Planet) und beliebig viele eigene Playlists; pro Show einstellbar:
  - **Wechsel-Intervall** 5–900 s (Schieberegler + Schnellwahl 15/30/45/60/90/120/180/300/600 s;
    neue Shows starten mit 45 s; die Beispiel-Shows laufen mit 45–60 s: „Weltreise“ 60 s,
    „Naturwunder“ 55 s, „Der ganze Planet“ 45 s, übrige 55–60 s)
  - **Mehrere Perspektiven pro Ort:** Weitwinkel (Kontext) → **ruhiger Rundumblick** (alle Seiten
    in 3D) → Detail (nah); Drehgeschwindigkeit ca. 8°/s (bei 45 s rund 200°, bei 60 s 270°, ab 80 s
    voller 360°-Kreis), unter 14 s oder bei „Ruhig“ nur eine Perspektive
  - **Kartenstil:** **Satellit** (echte Luftaufnahmen von Esri + 3D-Terrain), **3D-Karte**
    (Vektorkarte von OpenFreeMap mit plastisch extrudierten Gebäuden, Straßen, Flüssen, Parks und
    Ortsnamen – wirkt wie ein Stadtmodell), **OpenCities 3D** (frei zugängliche 3D-Stadtmodelle
    von OpenCities ohne API-Key, Daten unter ODbL; nicht zugeordnete Orte fallen automatisch auf
    Satellit/3D-Karte zurück, siehe [OpenCities 3D](#opencities-3d-ohne-api-key)) oder **Google 3D**
    (optionale fotorealistische Photorealistic 3D Tiles von Google mit eigenem API-Key; ohne Key
    oder bei Fehlern automatisch Satellit als Fallback, siehe [Google 3D](#google-3d-optional))
  - **3D-Gebäude & 3D-Modelle:** Kuratierte, frei lizenzierte **3D-Modelle** für Taj Mahal,
    Eiffelturm, Kolosseum, Akropolis, Chichén Itzá, Freiheitsstatue, Big Ben, Golden Gate Bridge
    und Christusstatue (GLB von Poly Pizza bzw. prozeduraler Taj Mahal, Three.js-Bühne mit
    langsamem Orbit und Nahansicht); für alle übrigen Bauwerke mit OSM-3D-Geometrie (Sagrada
    Família, Angkor Wat, Pyramiden von Gizeh, Schloss Neuschwanstein, Kölner Dom, Brandenburger
    Tor, Tower Bridge, Sydney Opera, Burj Khalifa, Verbotene Stadt, Teotihuacán, Städte …)
    extrudierte Marmor-/Elfenbein-Modelle auf der 3D-Karte.
  - **Wechsel-Effekt:** Überblenden (kurz dunkel) oder Flug (Kamera fliegt sichtbar)
  - **Übergangsdauer** 0,5–15 s (beim Flug die sichtbare Flugdauer, beim Überblenden die
    Länge des Schwarz-Effekts; bei kurzen Intervallen automatisch begrenzt)
  - **Kamerabewegung:** Orbit, Sanfter Zoom oder Ruhig
  - **Zufällige Reihenfolge** (mit Reshuffle nach jeder Runde)
  - **3D-Terrain**, Karten-Labels, Titel/Beschreibung (Overlay), Ortszeit
  - Reihenfolge der Orte (hoch/runter), Duplizieren, Löschen
- **Show-Seite (Vollbild/Stream):** Satellit oder 3D-Karte + 3D-Terrain über MapLibre, davor eine
  eigene **3D-Modellbühne** (Three.js / React Three Fiber) für die kuratierten Wahrzeichen, die
  optionale **OpenCities-3D-Bühne** (`opencities`/Three.js, ohne API-Key, mit sichtbarem
  Quellen-/ODbL-Credit) oder optional die **Google-3D-Bühne** (`3d-tiles-renderer`,
  Photorealistic 3D Tiles) mit API-Key; langsame
  Kamera mit mehreren Blickwinkeln pro Ort (ruhiger Rundumblick, ca. 8°/s), großer Titel + lesbare
  Beschreibung, Fortschrittsbalken, Ortszeit, Tastatur- und Touch-Steuerung, Wake Lock (Bildschirm
  bleibt wach, wo der Browser es erlaubt).
- **Live-Änderungen:** Die Show-Seite pollt alle 8 s; Intervall-, Orts- und Design-Änderungen
  greifen ohne Neuladen (der aktuelle Ort bleibt erhalten).
- **PWA:** Manifest, Icons (192/512/maskable), Service Worker, App-Shell und geladene 3D-Modelle
  offline gecacht; im LAN-HTTP eingeschränkt (siehe Offline-Verhalten).

### 3D-Karte & echte 3D-Modelle

![3D-Karte mit extrudierten Gebäuden](docs/preview-3d.webp)

Im Kartenstil **3D-Karte** (Beispiel-Show: `staedte-der-welt`) zeigt WeltBlick statt des
Satellitenbilds eine helle Vektorkarte mit echten, aus OpenStreetMap-Daten extrudierten Gebäuden:
Hochhäuser, Straßen, Flüsse, Parks und Ortsnamen. Die Kamera umkreist die Stadt im ruhigen Rundumblick,
Zoom und Neigung sind auf das Vektormaterial abgestimmt. Für Natur- und Wahrzeichen-Orte bleibt
der Satellit mit 3D-Terrain die detailreichste Wahl – beides lässt sich pro Show umschalten.

#### Kuratierte 3D-Modelle (GLB + prozeduraler Taj Mahal)

| Taj Mahal (prozedural, 3D-Modell) | Eiffelturm (GLB) | Christusstatue (GLB-Diorama mit Zoom) |
|---|---|---|
| ![Taj Mahal als 3D-Modell](docs/preview-model.webp) | ![Eiffelturm als 3D-Modell](docs/preview-eiffel.webp) | ![Christusstatue als 3D-Modell](docs/preview-christus.webp) |

Für die wichtigsten Wahrzeichen bündelt WeltBlick eine kleine kuratierte Auswahl **frei lizenzierter
3D-Modelle** direkt im Container – ohne Google-Konto, ohne Karten-API-Key. Die Modelle werden auf
einer eigenen Three.js-Bühne (React Three Fiber) über der Karte eingeblendet, ruhig von allen Seiten
umkreist (ca. 8°/s) und anschließend in einer ruhigen Nahansicht gezeigt. Die Kamera führt dabei die
Drehung weich fort (kein Rückschwenk). Bei kurzem Intervall (< 14 s), „Ruhig“ oder ohne Perspektiven
erscheint direkt die Heldenansicht des Modells.

| Ort in WeltBlick | Modell | Urheber:in | Lizenz | Quelle |
| --- | --- | --- | --- | --- |
| Taj Mahal | „Taj Mahal“ (prozedural: Kuppel, Minarette, Charbagh-Garten, Moschee, Fluss) | Aryam Goyal | MIT | [Open Taj Mahal 3D](https://github.com/aryamthecodebreaker/open-taj-mahal-3d) |
| Eiffelturm | „SM - EIffel Tower“ | Scott Marshall | CC BY 3.0 | [Poly Pizza](https://poly.pizza/m/aIpJchqtRTg) |
| Kolosseum | „Colosseum“ | CreativeTrio | CC0 1.0 | [Poly Pizza](https://poly.pizza/m/83ftBPyiSf) |
| Akropolis | „Parthenon“ | Nick Kramer | CC BY 3.0 | [Poly Pizza](https://poly.pizza/m/bEWe7XrrOjG) |
| Chichén Itzá | „Mayan Temple“ | Steve Atkins | CC BY 3.0 | [Poly Pizza](https://poly.pizza/m/cf3QwX0JqGN) |
| Freiheitsstatue | „Lady Liberty“ | Anna M | CC BY 3.0 | [Poly Pizza](https://poly.pizza/m/ef9Yd09Doxh) |
| Big Ben & Westminster | „BigBen“ | Daqian Dong | CC BY 3.0 | [Poly Pizza](https://poly.pizza/m/8PaQZ_nLFIQ) |
| Golden Gate Bridge | „Golden Gate bridge“ | Steren Giannini | CC BY 3.0 | [Poly Pizza](https://poly.pizza/m/a648BwpXx-A) |
| Christusstatue | „Rio de Janeiro“ (Diorama, Detailansicht zoomt auf die Statue) | Alan Zimmerman | CC BY 3.0 | [Poly Pizza](https://poly.pizza/m/2binsxeOBve) |

Die vollständigen Lizenz- und Quellenangaben (inkl. Hinweis auf die Normalisierung/Zusammenführung
der Geometrie) stehen in [`app/frontend/public/models/CREDITS.md`](app/frontend/public/models/CREDITS.md)
und werden auf der Show-Seite passend zur aktiven Ansicht eingeblendet (Modell-Credit bei aktiver
Modellbühne, Karten-Attribution bei Karte/Satellit). Der Taj-Mahal-Quellcode-Ausschnitt liegt unter
`app/frontend/src/show/taj/` (MIT-Volltext in `app/frontend/src/show/taj/LICENSE`).

**Ablauf in der Show:** Bei Satellit-Shows folgt nach dem Satelliten-Weitwinkel der Wechsel auf die
Modellbühne (Orbit → Detail); bei 3D-Karte-Shows nach dem 3D-Karten-Weitwinkel. Danach bleibt das
Modell bis zum Ortswechsel sichtbar. Der Schalter „3D-Gebäude & 3D-Modelle“ steuert die
Modellbühne global; ausgeschaltet bleibt es beim reinen Luftbild.

**Fallback ohne kuratiertes Modell:** Für Sagrada Família, Angkor Wat, Pyramiden von Gizeh, Schloss
Neuschwanstein, Kölner Dom, Brandenburger Tor, Tower Bridge, Sydney Opera, Burj Khalifa, Verbotene
Stadt, Teotihuacán und alle Städte bleibt die bisherige **OSM-3D-Nahansicht** auf der 3D-Karte aktiv
(Marmor-/Elfenbein-Palette, getunte Presets in `models.js`). Für diese Orte gab es auf Poly Pizza
kein überzeugendes frei lizenziertes Modell (nur generische Kathedralen/Burgen bzw. „Shrine“ statt
Taj Mahal); Sketchfab-Downloads brauchen einen Login. Details und geprüfte Quellen stehen in
`CREDITS.md`. Wer eine fotorealistische Umgebung für diese und alle anderen Orte möchte, kann
zusätzlich den optionalen Kartenstil **Google 3D** mit eigenem Google-API-Key nutzen.

### Google 3D (optional)

Der dritte Kartenstil **Google 3D** zeigt den Ort als fotorealistische 3D-Umgebung mit
**Google Photorealistic 3D Tiles** – Häuser, Straßen, Bäume und Gelände als echte 3D-Kacheln.
WeltBlick rendert sie im Browser über `3d-tiles-renderer` + Three.js (eigener, nachgeladener
Chunk `GoogleStage.jsx`, inkl. lokalem Draco-Decoder unter `/draco/`). Die Kamera umkreist den Ort
in der für die Show gewählten Bewegung (Orbit / Sanfter Zoom / Ruhig). Google 3D ist eine
**optionale Zusatzansicht** und standardmäßig nicht aktiv:

1. In der [Google Cloud Console](https://console.cloud.google.com/) ein Projekt wählen bzw.
   anlegen und die **Map Tiles API** aktivieren (Abrechnungskonto erforderlich; Google berechnet
   Kachel-Abrufe gemäß den aktuellen Map-Tiles-Preisen/Freikontingent).
2. Einen **API-Key** erstellen und nach Möglichkeit auf die **Map Tiles API** sowie per
   **HTTP-Referrer** auf die Adresse deiner WeltBlick-Instanz beschränken
   (z. B. `http://10.120.1.241:8797/*`; ohne HTTPS ist der Referrer bei manchen Browsern
   eingeschränkt – siehe Hinweise unten).
3. In WeltBlick eine Show öffnen (bzw. neu anlegen), unter **Kartenstil** „Google 3D“ wählen und
   im Feld **Google-3D-Zugang** den Key eintragen und speichern. Der Key wird serverseitig in der
   SQLite-Datenbank (`meta`-Tabelle) gespeichert; die Verwaltung zeigt nur „Key gespeichert (…abcd)“
   und niemals den vollständigen Key. Ein bereits gespeicherter Key kann jederzeit wieder entfernt
   oder durch einen neuen ersetzt werden.
4. Show speichern und öffnen – die Show-Seite bekommt den Key nur dann vom Server, wenn ihre Show
   den Stil `google3d` nutzt, und lädt die Kacheln direkt beim Browser von Google.

**Fallback & Verhalten:** Ohne gespeicherten Key bleibt die Show-Seite im Satellit-Stil (der
Google-3D-Schalter ist dann wirkungslos und der Editor weist darauf hin). Schlägt das Laden der
Google-Kacheln fehl (ungültiger/gesperrter Key, HTTP 403, kein Internet, Timeout > 25 s), blendet
die Bühne aus und die Show läuft automatisch als Satellit weiter – mit einem Hinweis in der
Browser-Konsole, ohne hängenden schwarzen Bildschirm. Google-Kacheln werden nicht vom Service
Worker gecacht (Online-Pflicht); die eingeblendete Attribution nennt „Google Photorealistic 3D
Tiles“ bzw. den von Google gelieferten Copyright-Text.

**Wichtig zu wissen:**

- **Der Key ist im Browser sichtbar:** Weil die Kacheln direkt vom Browser bei Google angefragt
  werden (Map Tiles API verlangt den Key in der Anfrage), erhält jede Show-Seite im Stil
  „Google 3D“ den Key über `/api/show/<slug>`. Die Verwaltungs-API (`/api/settings`,
  `/api/meta`, `/api/shows`) gibt ihn nie heraus. Wer eine `google3d`-Show aufrufen kann, kann den
  Key daher technisch auslesen – beschränke ihn unbedingt auf die Map Tiles API und deine
  WeltBlick-Adresse und nutze ein eigenes Projekt mit Kostenlimits/Abrechnungsalarmen.
- **Speicherung:** Der Key liegt im Klartext in `/opt/weltblick/data/weltblick.db` (Rechte des
  Dienstusers `weltblick`); Proxmox-Snapshots/Backups des Containers enthalten ihn. Ein Update
  überschreibt die Datenbank nicht.
- **Verfügbarkeit:** Google Photorealistic 3D Tiles sind nicht in allen Ländern/Abrechnungskonten
  verfügbar (für EEA-Abrechnungskonten meldet Google seit Juli 2025 HTTP 403). In diesem Fall
  bleibt der Satellit-Fallback aktiv; die übrigen Kartenstile und 3D-Modelle sind davon unberührt.
- **Datenschutz:** Bei Nutzung von Google 3D kontaktiert der Browser Google-Server
  (`tile.googleapis.com`, `tile.gstatic.com` o. ä.) und übermittelt dabei den Key sowie die
  IP-Adresse. Ohne Google-3D-Shows finden keine Verbindungen zu Google-Tile-Servern statt.
- **Ressourcen:** Google-3D-WebGL benötigt einen aktuellen Browser mit WebGL2 und ist auf
  Software-Renderern (Headless/SwiftShader) deutlich langsamer; die Bühne wird wie die
  Modellbühne erst bei Bedarf geladen.

### OpenCities 3D (ohne API-Key)

Der vierte Kartenstil **OpenCities 3D** zeigt Städte, Wahrzeichen und Nationalparks als frei
zugängliche 3D-Szene von [OpenCities](https://opencities.dev) – mit Gebäuden, Straßen, Wasser,
Gelände und Bäumen. Die Daten stammen aus dem OpenCities-Projekt (Code MIT, Stadt- und
Kartendaten ODbL 1.0, © OpenStreetMap-Mitwirkende und weitere Quellen je Ort). WeltBlick lädt
die Szene im Browser über das npm-Paket `opencities` 0.2.1 (`loadCity` aus `opencities/three`)
in einem eigenen, lazy geladenen Three.js-Chunk (`OpenCitiesStage.jsx`) – **ohne API-Key,
Konto oder Google-Dienste**. Verwendet werden nur die im Editor geprüften Zuordnungen aus
`app/frontend/src/show/opencitiesPlaces.js`; die Kamera übernimmt Bewegung (Orbit / Sanfter
Zoom / Ruhig) und Takt aus der Show.

**Abgedeckte Orte (geprüfte Zuordnung in `opencitiesPlaces.js`):**

- **Städte:** New York, Dubai, Singapur, Hongkong, Tokio, Marrakesch, Amsterdam, Prag, Budapest
- **Wahrzeichen:** Eiffelturm, Sagrada Família, Kolosseum, Sydney Opera, Big Ben, Tower Bridge,
  Kölner Dom, Golden Gate Bridge, Christusstatue, Burj Khalifa, Pyramiden von Gizeh, Tafelberg
- **Naturwunder:** Petra, Mount Everest, Mount Fuji, Milford Sound, Grand Canyon
- **Nicht zugeordnet** (z. B. Venedig, Shanghai, Istanbul, Florenz, Machu Picchu oder
  Banff/Lake Louise, das außerhalb des Banff-Ausschnitts liegt): Diese Orte fallen automatisch
  auf den gewohnten Satellit-/3D-Kartenablauf mit kuratierten 3D-Modellen zurück.

**Fallback & Verhalten:** Fehlt die Zuordnung, schlägt der Abruf fehl, ist die Szene nach 25 s
noch nicht geladen oder steht kein WebGL zur Verfügung, blendet die Bühne aus und die Show
läuft mit dem synchron am Ort stehenden Satellitenbild, den vorhandenen 3D-Modellen und der
3D-Karte weiter. Ein Fehler wird nur für den betroffenen Ort gemerkt; andere OpenCities-Orte
versuchen es weiter. Die Szenendateien (ca. 1,5–12 MB je Ort) werden nur bei aktivem Stil
direkt von `opencities.dev` bzw. `maps.opencities.dev` geladen (Online-Pflicht, nicht im
Service-Worker-Cache) und nach dem Ortswechsel wieder freigegeben.

**Sichtbare Attribution & Lizenzen:**

- Der `city.credit`-Hinweis von OpenCities wird dauerhaft sichtbar eingeblendet und nennt
  **Map: OpenCities (opencities.dev)**, **© OpenStreetMap contributors**, alle ortsspezifischen
  `sources` aus `place.json` (z. B. IGN/BD TOPO für Paris, Terrain Tiles, Stadt- und
  Landmarken-Quellen) sowie **data under the ODbL** mit Lizenz-URL. Auf Desktop steht er oben
  rechts unter der Kopfzeile; auf schmalen Displays und im kurzen Querformat wird er zum
  kompakten Balken unter der Kopfzeile, der Titel und Steuerung nicht überlagert.
- Zusätzlich nennt die Karten-Attribution der Show „OpenCities 3D · Daten ©
  OpenStreetMap-Mitwirkende · ODbL 1.0“.
- Der Show-Editor zeigt bei Auswahl von „OpenCities 3D“ einen Lizenz- und Attributionshinweis
  mit Links zu OpenCities, zum Attributionsleitfaden und zur ODbL; ein API-Key-Feld gibt es
  nicht. Die Schalter für Terrain, 3D-Gebäude und Ortsnamen werden dort ausgeblendet, weil
  OpenCities Gebäude, Gelände und Beschriftungen selbst darstellt (Overlay, Uhrzeit, Bewegung
  und Effekte bleiben einstellbar).
- Die MIT-Lizenz von OpenCities (© 2026 William Zhu and OpenCities contributors), der
  vollständige ODbL-Text und eine Zusammenfassung liegen unter
  [`app/frontend/public/opencities/`](app/frontend/public/opencities/) und werden als
  `/opencities/LICENSE`, `/opencities/DATA-LICENSE.md` und `/opencities/NOTICE.md`
  mit ausgeliefert. Avatare, Porträts und Musik von opencities.dev werden nicht verwendet.
- **Datenschutz:** Bei OpenCities-3D-Shows kontaktiert der Browser `opencities.dev` und
  `maps.opencities.dev` und übermittelt dabei die IP-Adresse; Keys oder Kontodaten werden nicht
  übertragen. Ohne OpenCities-3D-Shows finden keine Verbindungen dorthin statt.

### Bildschirm-Modus / „Stream“

Die Show ist einfach eine URL – kein Abo, keine App:

1. Show in der Verwaltung öffnen („Öffnen“/„Vorschau“) oder direkt
   `http://<CT-IP>:8797/show/<slug>` auf dem Zielbildschirm aufrufen.
2. Vollbild starten: Button **⛶** in der Steuerung oder Taste **F**. Alternativ Browser im
   Kiosk-/Vollbildmodus starten, Screensaver-Browser nutzen oder den Browser-Tab per Chromecast
   auf den Fernseher casten.
3. Die Show startet sofort und wechselt endlos weiter. Mausbewegung/Tippen zeigt die Steuerung,
   nach ~3,5 s verschwindet sie wieder (Cursor wird ausgeblendet).

| Taste | Wirkung |
|---|---|
| `Leertaste` | Pause / Weiter |
| `←` / `→` | vorheriger / nächster Ort |
| `F` | Vollbild an/aus |
| `O` | Overlay (Titel/Text) ein/aus |
| `Maus/Touch` | Steuerung einblenden |

**URL-Parameter für die Show-Seite:** `?interval=30` (Wechsel-Intervall in Sekunden überschreiben,
5–900), `?kiosk=1` (Tastatur-Hinweise ausblenden), `?place=<Orts-ID>` (mit einem bestimmten Ort
starten). Die Show-Seite ist für die Steuerung ausgelegt; die Karte selbst ist nicht per
Maus/Pinch verschiebbar, damit nichts versehentlich die Komposition verlässt.

## Ressourcen

| Lastprofil | vCPU | RAM | Disk | Anmerkung |
|---|---|---|---|---|
| Standard (empfohlen) | 2 | 2048 MB | 6 GB | Reicht für Build (Vite), Python-venv, SQLite und viele Jahre Daten |
| Minimum | 1 | 1024 MB | 4 GB | Build kann bei 1 GB RAM knapp werden; `npm run build` braucht ~1 GB |

Template: Debian 13 (Fallback Debian 12), unprivileged, `onboot: 1`, `features: nesting=1,keyctl=1`.
Der Installer wählt automatisch den Storage: Thin-Pools (`lvmthin`/`zfspool`/`btrfs`) nur, wenn
nach der Disk mindestens 25 % (min. 5 GB) frei bleiben, sonst `dir`/`lvm` mit genug Platz, sonst
Abbruch vor dem Anlegen.

## Update, Status, Entfernen

```bash
# Update (Code + Frontend-Build + Python-Pakete; .env und Daten bleiben erhalten)
bash -c "$(wget --no-cache --no-cookies -qLO - https://raw.githubusercontent.com/HatchetMan111/WeltBlickServer/main/install/weltblick.sh)" -- --update

# Status (Container, Service, IP, Healthcheck)
bash -c "$(wget --no-cache --no-cookies -qLO - https://raw.githubusercontent.com/HatchetMan111/WeltBlickServer/main/install/weltblick.sh)" -- --status

# Entfernen (fragt nach; mit --yes ohne Rückfrage)
bash -c "$(wget --no-cache --no-cookies -qLO - https://raw.githubusercontent.com/HatchetMan111/WeltBlickServer/main/install/weltblick.sh)" -- --uninstall
```

`--update`/`--status`/`--uninstall` finden den Container automatisch über den Hostnamen
`weltblick` oder mit `--id <CTID>` / `CTID=<id>`. Weitere Optionen: `--force` (vorhandenen
WeltBlick-Container an derselben ID neu aufsetzen), `--debug` (Bash-Trace), `--non-interactive`,
`--yes`, `--port <Port>` (Default 8797).

**Daten & Backups:** Alles (SQLite-Datenbank mit Orten und Shows) liegt in `/opt/weltblick/data`.
`.env` liegt in `/opt/weltblick/.env` (Rechte 600, Dienstuser `weltblick`). Ein Update überschreibt
beides nicht. Für ein Backup reicht ein Proxmox-Snapshot des Containers oder `vzdump`.

## Offline-Verhalten & PWA

- **Online-only für Karten & Daten:** Satellitenkacheln (Esri), Terrain (AWS/Mapzen),
  Vektorkacheln/Gebäude (OpenFreeMap), optionale Google-3D-Kacheln und Ortsdaten kommen aus dem
  Netz; die App ist daher bewusst online-only.
- **App-Shell offline:** Der Service Worker cached die Shell (HTML/JS/CSS/Icons) und lädt
  `/assets/`-Chunks, `/draco/`-Decoder sowie bereits besuchte `/models/*.glb` in den
  Runtime-Cache. Google-Kacheln werden nicht gecacht (fremde Domain, nur online); schlägt ihr
  Laden offline fehl, greift der Satellit-Fallback. Nach einem
  Online-Besuch zeigt die App offline eine klare Meldung („Keine Verbindung zum Server.“ /
  „Keine Verbindung zur Show“ mit „Erneut versuchen“) statt einer weißen Seite.
  Getestet in Playwright (`context.set_offline(True)`).
- **Service Worker / Installierbarkeit / Wake Lock** brauchen einen **Secure Context** (HTTPS
  oder `localhost`). Im LAN unter `http://<CT-IP>:8797` funktionieren Manifest, Icons und
  iOS-Web-Clip; Chrome-Install-Prompt, Offline-Service-Worker und Wake Lock erst über HTTPS
  (z. B. interner Reverse-Proxy/Caddy oder Test per SSH-Tunnel auf `http://localhost:8797`).
  Das ist im Code berücksichtigt (Registrierung nur wenn `window.isSecureContext`).

## Technik

```
WeltBlickServer/
├── install/weltblick.sh          # One-Liner-Installer (Host) inkl. Container-Setup
├── deploy/weltblick.service      # systemd-Unit (Quelle der Wahrheit, wird mitinstalliert)
├── app/backend/                  # FastAPI + SQLite
│   ├── main.py                   # API, Statik-Auslieferung, PWA-Routen, SPA-Fallback
│   ├── db.py                     # Schema, Seeding, Helfer
│   ├── catalog.py                # 89 kuratierte Orte, Kategorien, Beispiel-Shows
│   └── geocode.py                # Google-Maps-Link-Parser + Nominatim-Suche (Cache)
├── app/frontend/                 # React 19 + Vite 8 + MapLibre GL JS 6 + Three.js / React Three Fiber
│   ├── src/pages/                # Dashboard, Orte, Shows, Show-Editor, Show (Vollbild)
│   ├── src/show/ShowStage.jsx    # MapLibre: Esri-Satellit + OpenFreeMap 3D-Karte, Terrain, Shot-Sequenzen
│   ├── src/show/ModelStage.jsx   # 3D-Modellbühne: GLB-Loader/Merge + prozeduraler Taj Mahal, Kamera-Orbit
│   ├── src/show/GoogleStage.jsx  # optionale Google-3D-Bühne (Photorealistic 3D Tiles, 3d-tiles-renderer)
│   ├── src/show/OpenCitiesStage.jsx # OpenCities-3D-Bühne (opencities/three, ohne Key, ODbL-Credit)
│   ├── src/show/opencitiesPlaces.js # geprüfte Zuordnung WeltBlick-Ort → OpenCities-Datensatz + Radius
│   ├── src/show/models.js        # OSM-3D-Presets + kuratierte 3D-Modelle, Lizenzen, Kameraposen
│   ├── src/show/taj/             # MIT-Ausschnitt „Open Taj Mahal 3D“ (prozedurale Geometrie/Texturen)
│   └── public/                   # Manifest, Service Worker, Icons, draco/*, models/*.glb + CREDITS.md
├── harness/                      # Tests: test_api.py, ui_check.py, run.sh, verify_catalog.py
├── docs/                         # Vorschaubilder
└── LICENSE                       # MIT
```

- **Backend:** FastAPI (Python 3), SQLite (WAL), `httpx` für Nominatim/Google-Shortlink-Auflösung.
  Endpunkte u. a. `/health`, `/api/places`, `/api/places/from-url`, `/api/geocode`, `/api/shows`,
  `/api/show/<slug>`, `/api/meta`, `/api/settings` (`GET` liefert nur `configured`/`key_hint`,
  `PUT`/`DELETE /api/settings/google3d` speichert/entfernt den Google-Key). `/api/show/<slug>`
  liefert den Key ausschließlich für Shows mit `style: "google3d"` aus.
- **Frontend:** React 19, React Router, Vite 8, MapLibre GL JS 6 (ESM; Worker wird über
  `setWorkerUrl` aus dem Vite-Build geladen). Für die 3D-Modellbühne: Three.js 0.185.1,
  @react-three/fiber 9.8.2 und @react-three/drei 10.7.9. Die Bühne wird per dynamischem Import als
  eigener Vite-Chunk geladen (~1,05 MB, gzip ~282 KB) und erst beim ersten Modell-Ort initialisiert.
  Für Google 3D: `3d-tiles-renderer` 0.5.5 (`TilesRenderer`, `GoogleCloudAuthPlugin`,
  `ReorientationPlugin`, `TilesFadePlugin`, `GLTFExtensionsPlugin` + `DRACOLoader`) in einem
  eigenen, lazy geladenen Chunk (`GoogleStage`, ~122 KB gzip ~38 KB), nur bei `google3d`-Shows mit
  Key. Für OpenCities 3D: `opencities` 0.2.1 (MIT, Export `opencities/three` → `loadCity`) in
  einem eigenen, lazy geladenen Chunk (`OpenCitiesStage`, ~90 KB gzip ~36 KB) plus
  gemeinschaftlichem Three.js-Chunk, nur bei `opencities3d`-Shows mit zugeordnetem Ort. Keine
  UI-Bibliothek, kein Tracking, keine externen Fonts.
- **3D-Modelle:** GLB-Dateien liegen unter `app/frontend/public/models/` (zusammen ~10 MB) und
  werden über `/models/<name>.glb` mit `Content-Type: model/gltf-binary` ausgeliefert. Beim Laden
  werden Poly-Pizza-Exporte mit hunderten Einzelmeshes je Material/Attributen zusammengeführt, auf
  eine einheitliche Größe normalisiert (Grundfläche auf y=0, Zentrum x/z=0) und mit Studio-Licht,
  Bodenscheibe und weichem Schatten in Szene gesetzt. Der Taj Mahal wird dagegen vollständig
  prozedural aufgebaut (Marmor-/Sandstein-Texturen, Kuppel, Minarette, Garten, Moschee, Fluss) und
  nutzt ein schlankes Show-Qualitätsprofil (ohne Shadow-Map/Bloom; bei Software-WebGL zusätzlich
  reduzierte Segmente/Baumzahl). Kameraposen (Yaw/Elevation/Abstand, optional Ziel-Offset) stehen
  in `models.js`.
- **Karten:** Satellit © Esri, Maxar, Earthstar Geographics; Labels © Esri; 3D-Karte:
  OpenFreeMap / OpenMapTiles © OpenStreetMap-Mitwirkende (Gebäude mit `render_height` und
  `render_min_height` als `fill-extrusion`); Höhe: AWS Terrain Tiles / Mapzen (Terrarium).
  Attribution wird auf der Show-Seite eingeblendet. Ohne den optionalen Stil „Google 3D“ ist kein
  Google-API-Key nötig; „Google-Maps-Places“ werden als Links/Koordinaten importiert. Eigene
  Kachel-URLs können beim Build über `VITE_IMAGERY_URL`, `VITE_LABELS_URL`, `VITE_DEM_URL`,
  `VITE_OSM_TILES_URL` gesetzt werden.
- **Google 3D:** `GoogleStage.jsx` registriert `GoogleCloudAuthPlugin` (Session/Token, Key als
  `key`-Parameter), `GLTFExtensionsPlugin` mit lokalem `DRACOLoader` (`/draco/`),
  `TilesFadePlugin` und `ReorientationPlugin` (Ortskoordinaten → Ursprung; X westlich, Z nördlich,
  Y oben). Pro Ort wird eine ruhige Kamerafahrt (Orbit/Zoom/Ruhig) aus Zoom/Pitch/Bearing
  abgeleitet; die Szene rendert nur bei sichtbarer Bühne. Fehler beim Root-Tileset oder
  Auth-/Kachelfehler (HTTP 400/401/403/404, Timeout 25 s) melden `ShowStage` den Fallback auf
  Satellit. Der Draco-Decoder (drei Dateien, ~760 KB) liegt unter `public/draco/`.
- **OpenCities 3D:** `OpenCitiesStage.jsx` ruft `loadCity(id, { at, radius })` aus
  `opencities/three` auf und rendert die gelieferte Three.js-Gruppe in einer eigenen Szene
  (Ursprung = geladene Ortskoordinaten, x nach Osten, y oben, z nach Süden; Hemisphere- plus
  zwei Directional-Lichter, Nebel). `opencitiesPlaces.js` ordnet 9 Städte, 12 Wahrzeichen und
  5 Naturorte OpenCities-Datensätzen samt Radius (800–3500 m) zu. Die Kamera folgt Bewegung und
  Intervall der Show; „Ruhig“ hält die Kamera wirklich still; `city.credit` wird sichtbar
  eingeblendet (oben rechts, auf schmalen/quer liegenden Displays als kompakter Balken unter
  der Kopfzeile). 25-s-Lade-Timeout,
  Fehler-/Unmapped-Fallback auf die darunterliegende Karte, Freigabe der Geometrie beim Wechsel.
- **Sicherheit:** Keine Authentifizierung – gedacht für das eigene LAN. Port 8797 nicht ins
  Internet freigeben. Der Google-Link-Import kontaktiert nur Google-Hosts (kein SSRF) und
  Nominatim wird nur auf Nutzeraktion angefragt. Der optionale Google-Key wird nur maskiert in der
  Verwaltung angezeigt und nur an Zuschauer von `google3d`-Shows ausgeliefert (technisch im Browser
  sichtbar, siehe [Google 3D](#google-3d-optional)); er liegt im Klartext in der SQLite-Datenbank.
  OpenCities 3D benötigt keinen Key; der Browser lädt Szenendaten nur bei diesem Stil von
  `opencities.dev`/`maps.opencities.dev`.

## Tests & Verifikation

Alles ohne Proxmox lauffähig:

```bash
# Backend-/API-/Parser-Tests (24 Tests, ohne Netz)
.venv/bin/python -m pytest harness/test_api.py -q      # oder: pip install pytest

# Mock-PVE-Harness für den Installer (64 Checks, ohne Proxmox)
bash harness/run.sh

# Syntax & Lint
bash -n install/weltblick.sh
shellcheck -S warning install/weltblick.sh harness/run.sh

# UI-, PWA-, Show- und Admin-Checks mit Playwright (Chromium; WebGL per SwiftShader)
python3 harness/ui_check.py --base http://127.0.0.1:8000 --shots /tmp/weltblick-ui-shots
```

- **Mock-Harness (`harness/run.sh`):** prüft u. a. One-Liner-Formen (`--`, `$0`-Fallback,
  überzähliges Anführungszeichen), Storage-Wahl (KiB/Bytes, Thin-Reserve, Fallback, Abbruch),
  Template-Arch-Filter, `pct create`-Argumente, `onboot`, VM-ID-Kollision, Idempotenz, Update,
  Status, Uninstall-Schutz, `--force`, Fehlerkette/ERR-Trap, Summary-URLs.
- **UI-Check (`harness/ui_check.py`):** Mobile 320/360/375/390/414/430 px und Desktop
  768/1024/1280/1440/1920 px (kein horizontales Scrollen, keine Überläufer, Inputs ≥ 16 px,
  Touch-Ziele ≥ 40 px, Fokus sichtbar), PWA-Bausteine, Service Worker + Offline-Test über
  `localhost`, Show-Seite (MapLibre-Canvas, Satellit + Terrain + Labels-Toggle, Auto-Wechsel,
  Pause/Weiter, Pfeiltasten, Overlay-Toggle, Vollbild-Button), 3D-Karte (Vektor-Kacheln,
  Ortsnamen-Font, Attribution, keine Satellitenkacheln), **3D-Modellbühne** (Taj Mahal in
  `weltreise`: prozedurale Bühne wird sichtbar/ready, Modell-Attribution MIT, helle Aufnahme;
  Eiffelturm in `wahrzeichen-der-welt` mit kurzem Intervall: GLB lokal per HTTP 200 geladen,
  Urheber-/CC-BY-Attribution, helle Aufnahme), **Terrain-Regression** (Machu-Picchu-Orbit bleibt
  sichtbar, kein schwarzer Canvas), **Google 3D** (Fallback ohne Key auf Satellit; mit Test-Key
  wird die Bühne sichtbar geladen, fordert Kacheln mit `key=…` an und fällt bei abgebrochenen
  Kachel-Requests wieder auf Satellit zurück – ohne echten Google-Key), **OpenCities 3D**
  (Editor-Stil und Lizenzhinweis ohne Key-Panel, echter Petra-Datensatz mit sichtbarer Bühne,
  WebGL-Canvas, `city.credit` inkl. OSM, ODbL und Petra-Quelle, helle Aufnahme; ungemappter Ort
  Venedig blendet die Bühne aus und fällt auf Satellit/3D-Karte zurück; gemockter Netzwerkfehler
  und 25-s-Timeout-Fallback auf Satellit – alles ohne JS-Fehler; Quellenhinweis ohne Überlappung
  mit Titel/Steuerung auf Desktop, Hochformat und kurzem Querformat), **Admin-Abläufe**
  (Ort anlegen/bearbeiten/löschen, Google-Link-Import, Show anlegen, Orte wählen, Kartenstil
  Satellit/3D-Karte/Google 3D, Google-Key speichern/maskiert anzeigen/entfernen, 3D-Gebäude-Schalter,
  Intervall setzen, speichern, öffentliche Show, löschen), Übergangsdauer (Überblenden/Flug),
  Modellwechsel Eiffelturm → Big Ben (Attribution schaltet mit um) und Leertaste auf fokussierten
  Schaltflächen. **Aktueller Stand: 335/335 Checks grün** (lokal und live).
- **Katalog-Koordinaten:** `python3 harness/verify_catalog.py` prüft alle Orte grob gegen
  OpenStreetMap (Nominatim, mit Rate-Limit).
- **Build:** `cd app/frontend && npm ci && npm run build`.

### Live-Test auf Proxmox

**Real auf Proxmox VE 9.1.1 getestet (2026-12-24, ProxSmartHome 10.120.1.11):**

- **Installation:** `install/weltblick.sh` (Commit `640b52e`/`4c47913`) über die
  `--non-interactive --id 124`-Variante gegen einen lokalen Git-Mirror des Repos
  (`REPO_URL=…`, weil das öffentliche GitHub-Repo zum Testzeitpunkt noch nicht angelegt war) →
  **Exit 0**. CT **124** `weltblick` @ **10.120.1.137:8797** (DHCP), Storage `local` (dir, 6 GB;
  Thin-Pool `local-lvm` hatte nicht genug Reserve), `unprivileged: 1`, `onboot: 1`,
  `features: nesting=1,keyctl=1`. Template `debian-13-standard_13.6-1_amd64`.
  `systemctl is-active weltblick` = `active`; `GET /health` = `{"status":"ok","app":"weltblick","version":"1.0.0"}`;
  `GET /` = `200 text/html`.
- **Reboot-Test:** `pct reboot 124` → Service wieder `active`, IP unverändert
  `10.120.1.137`, `/health` = `ok`, `GET /` = `200`, `onboot: 1`.
- **Update-Test:** `--update --id 124 --non-interactive` → **Exit 0**; `.env` vorher/nachher
  identisch (SHA-256 `005218b5…`), ein vorher angelegter Test-Ort (ID 90) und die Shows blieben
  erhalten, Service + HTTP danach grün. Daten liegen in `/opt/weltblick/data/weltblick.db`.
- **UI/PWA/Offline:** `harness/ui_check.py --base http://localhost:18797` (per SSH-Tunnel auf den
  Live-CT, Secure Context) → **240/240 Checks grün**: Mobile 320–430 px + Desktop 768–1920 px,
  PWA-Manifest/Icons/Service Worker, Offline-Shell + klare Offline-Meldung, Show-Seite
  (Satellit + Terrain + Labels-Toggle, Auto-Wechsel, Pause/Weiter, Pfeiltasten, Overlay-Toggle,
  Vollbild-Button) sowie Admin-Abläufe (Ort anlegen/bearbeiten/löschen, Google-Link-Import,
  Show anlegen/befüllen/speichern/löschen).
- **Vorschaubilder:** `docs/preview.png` (1440×900), `docs/preview-mobile.png` (390×844),
  `docs/preview-show.webp` (1440×900) – alle von der Live-Instanz aufgenommen.
- **Stolpersteine aus dem Live-Lauf (behoben):** Dummes HTTP unterstützt kein `git clone --depth 1`
  → Clone/Fetch auf vollständig umgestellt; Inner-Script nutzte `${APP_NAME}` statt Platzhalter →
  korrigiert und Mock-Harness-Check ergänzt.
- **Update auf v1.1.0 (2026-12-24):** `--update --id 124 --non-interactive` → Exit 0; Service +
  Health `1.1.0` grün; „Mehrere Perspektiven pro Ort“ aktiv, Standard-Intervalle der Shows auf
  45 s (Weltreise) bzw. 40 s (Naturwunder) erhöht; UI-Check gegen die Live-Instanz erneut
  **240/240 grün**. Vorschaubilder von der Live-Instanz neu aufgenommen
  (Taj Mahal im Heldenblick, 03/14).
- **Update auf v1.2.0 (2026-12-24, Commit `35fa061`):** `--update --id 124 --non-interactive`
  → Exit 0; Service + Health `1.2.0` grün. Die Datenbank-Migration ergänzte die Spalten
  `perspectives`, `buildings`, `style` und einmalig acht neue Beispiel-Shows – die bestehenden
  Shows blieben unverändert (Weltreise weiter 45 s/14 Orte, Naturwunder 40 s/12 Orte), insgesamt
  **10 Shows, 89 Orte**; `staedte-der-welt` startet als 3D-Karte (`style: 3d`, Labels an).
  UI-Check gegen die Live-Instanz: **252/252 grün** (inkl. 3D-Karte mit OpenFreeMap-Vektorkacheln,
  Ortsnamen-Font, Kartenstil-Umschalter, 3D-Gebäude-Toggle). Vorschaubilder von der Live-Instanz
  neu aufgenommen (`preview.png`, `preview-mobile.png`, `preview-show.webp` mit Taj Mahal 03/14,
  neu `preview-3d.webp` mit Manhattan in der 3D-Karte).
- **v1.3.0 (26.12.2026, Commit `d0a6335`):** MapLibre-6-Upgrade behebt den Terrain-Blackscreen
  (Machu Picchu, Matterhorn, Everest) – nachgewiesen mit Helligkeits-Regression im UI-Check und
  Frame-/State-Analyse (MapLibre 5.24 lieferte mit Terrain beim Orbit einen leeren Canvas,
  MapLibre 6.23.1 nicht; Worker wird per `setWorkerUrl` aus dem Vite-Build geladen).
  Neu: **3D-Modell-Nahansichten** (Taj Mahal, Eiffelturm, Kolosseum, Angkor Wat, Pyramiden,
  Städte …) mit Marmor-/Elfenbein-Palette; Satellit-Shows wechseln für die Detailansicht
  automatisch auf die 3D-Karte. Lokal getestet: pytest **15/15**, Mock-Harness **63/63**,
  Playwright **262/262** (inkl. Taj-Modellwechsel und Machu-Picchu-Terrain-Regression).
  Vorschau: `docs/preview-model.webp` (Taj Mahal als 3D-Modell).
- **v1.3.1 (26.12.2026, Commit `dfed767`):** Drehtempo deutlich reduziert: Der Rundumblick läuft
  jetzt mit ca. **8°/s** (bei 45 s rund 200°, bei 60 s 270°, ab 80 s 360°) statt zuvor über 20°/s;
  im 3D-Modell-Orbit ebenso. Der Übergang zum Detail schwenkt nicht mehr zurück, sondern führt
  die Drehung sanft weiter (+8° im Übergang, +18° im Detail). Neue Gewichtung: Orbit bekommt
  ~66–68 % der Zeit, Weitwinkel und Detail bleiben kurz.
  **Live-Neuinstallation nach Host-Ausfall (26.12.2026):** ProxSmartHome war zwischenzeitlich
  offline; nach dem Wiederanlauf fehlte der alte CT 124 (Config + Disk weg). Frisch-Installation
  per Installer (`install/weltblick.sh`, `CTID=124 --non-interactive`, `REPO_URL` lokaler Mirror,
  Commit `dfed767`) → **Exit 0**, Debian-13-Template, Storage `local` 6 GB, Service `active`,
  `GET /health` = `{"status":"ok","app":"weltblick","version":"1.3.1"}`, **10 Shows, 89 Orte**,
  neue DHCP-IP **10.120.1.65:8797** (Verwaltung `http://10.120.1.65:8797/`). UI-Check live per
  SSH-Tunnel: **pytest 15/15**, Mock-Harness **63/63**, Playwright **262/262 grün** (inkl.
  Taj-Modellwechsel, 3D-Karte, Machu-Picchu-Terrain-Regression, PWA/Offline). Vorschaubilder von
  der Live-Instanz neu aufgenommen: `preview.png`, `preview-mobile.png`, `preview-show.webp`
  (Machu Picchu im Satellit-Orbit), `preview-3d.webp` (Manhattan in der 3D-Karte),
  `preview-model.webp` (Taj Mahal als 3D-Modell).
- **v1.4.0 (26.12.2026, Commit `03259ab`):** Kuratierte 3D-Modelle auf eigener Three.js-Bühne
  (`ModelStage.jsx`): Taj Mahal prozedural aus dem MIT-Projekt Open Taj Mahal 3D (Kuppel, Minarette,
  Garten, Moschee, Fluss) sowie acht frei lizenzierte GLB-Modelle von Poly Pizza (CC BY 3.0/CC0) für
  Eiffelturm, Kolosseum, Parthenon/Akropolis, Chichén Itzá, Freiheitsstatue, Big Ben, Golden Gate
  Bridge und Christusstatue (Rio-Diorama mit Zoom auf die Statue). Ablauf: Karten-Weitwinkel →
  Modell-Orbit (~8°/s) → Detail-Nahansicht; bei kurzem Intervall oder „Ruhig“ direkt die
  Heldenansicht; OSM-3D-Karte bleibt Fallback für die übrigen Bauwerke. Attribution wechselt
  ansichtsabhängig, Credits in `public/models/CREDITS.md`, Modelle im Service-Worker-Cache,
  Software-WebGL-Schonprofil. Lokal: pytest **15/15**, Mock-Harness **63/63**, Playwright
  **268/268**. **Live-Update auf CT 124** (`10.120.1.65:8797`) per lokalem Mirror
  (`REPO_URL=http://10.120.1.11:8099/…`, `--update --id 124 --non-interactive`) → **Exit 0**,
  Health `{"status":"ok","app":"weltblick","version":"1.4.0"}`, 10 Shows/89 Orte,
  `/models/eiffel-tower.glb` = `200 model/gltf-binary`, Frontend-Build in 5 s; UI-Check live per
  SSH-Tunnel → **268/268 grün** (inkl. Taj-Bühne, Eiffelturm-GLB, Machu-Picchu-Terrain, PWA/Offline,
  Admin). **Reboot-Test:** `pct reboot 124` → Service wieder `active`, `GET /health` =
  `{"status":"ok","app":"weltblick","version":"1.4.0"}`, `onboot: 1`. Vorschaubilder:
  `preview-model.webp` (Taj 3D), `preview-eiffel.webp`, `preview-christus.webp` neu;
  `preview.png`/`preview-mobile.png` von der Live-Instanz.
- **v1.4.1 (29.12.2026, Commit `4dbca52`, öffentliches Repo
  `https://github.com/HatchetMan111/WeltBlickServer`):** Bugfix-Release – Modellwechsel blendet
  die Attribution korrekt um (Eiffelturm → Big Ben), die Modellbühne lädt erst bei tatsächlichem
  Modell-Ort (kleinerer Start-Chunk), Übergangsdauer 0,5–15 s wird bei Überblenden und Flug
  tatsächlich beachtet (bei kurzen Intervallen automatisch begrenzt), Schnellwahl im Show-Editor
  mit 15/30/45/60/90/120/300 s, Leertaste kapert keine fokussierten Schaltflächen mehr,
  Orts-/Show-Bearbeitung lehnt reine Leerzeichen-Namen ab und ignoriert `null`-Werte,
  `/models/{name}` liefert korrekten MIME-Typ bzw. JSON-404, Offline-Suche meldet nicht
  erreichbares OpenStreetMap. Lokal: pytest **20/20**, Mock-Harness **64/64**, Playwright
  **274/274** (inkl. neuer Checks für Übergangsdauer, Modellwechsel-Attribution und
  Leertaste).
  **Live-Test des veröffentlichten GitHub-One-Liners (29.12.2026, ProxSmartHome 10.120.1.11):**
  Frisch-Installation exakt mit dem README-Einzeiler (`CTID=113 CPU=2 RAM=2048 DISK=6 … --non-interactive`,
  `raw.githubusercontent.com/HatchetMan111/WeltBlickServer/main/install/weltblick.sh`) → **Exit 0**;
  CT **113** `weltblick` @ **10.120.1.241:8797** (DHCP), Storage `local` (dir, 6 GB; `local-lvm`
  mit 83 % Belegung → Reserve-Regel), Debian-13-Template, `unprivileged: 1`, `onboot: 1`,
  `features: nesting=1,keyctl=1`. Service `active`; `/health` =
  `{"status":"ok","app":"weltblick","version":"1.4.1"}`; `/api/meta` = 10 Shows / 89 Orte;
  `/models/eiffel-tower.glb` = `200 model/gltf-binary` (3,1 MB), `/models/nope.glb` =
  `404 application/json`, `/sw.js` und `/manifest.webmanifest` = `200`. **Reboot-Test:**
  `pct reboot 113` → Service wieder `active`, IP unverändert, `/health` 1.4.1, `onboot: 1`.
  **Update-Test:** `--update` über denselben veröffentlichten Einzeiler → **Exit 0**, `.env`
  byte-identisch (SHA-256 `005218b5…`), Daten erhalten, Service + Health grün; `--status` findet
  Container 113 automatisch und meldet HTTP 200. **UI-Check live per SSH-Tunnel**
  (`http://localhost:18113`) → **274/274 grün** (inkl. PWA/Offline, Taj-Bühne, Eiffelturm-GLB,
  Modellwechsel Big Ben, Machu-Picchu-Terrain, Admin-Abläufe).

- **v1.6.1 (30.12.2026):** Bugfix-Release für OpenCities 3D.
  - **Quellenhinweis auf kleinen Displays:** Der vollständige `city.credit`-Text wird auf
    schmalen Displays und im kurzen Querformat (z. B. 667×375, 844×390) als kompakter Balken
    unter der Kopfzeile angezeigt und überlagert nicht mehr Titel, Ortsinfo oder Steuerung;
    die zweite OpenCities-Attribution unten rechts ist dort ausgeblendet und generell
    einzeilig gekürzt („OpenCities 3D · Daten © OpenStreetMap-Mitwirkende · ODbL 1.0“).
  - **„Ruhig“ hält still:** Die OpenCities-Kamera driftet bei Kamerabewegung „Ruhig“ nicht
    mehr (±2,5°), sondern bleibt während des Intervalls unverändert stehen.
  - **Fehlerhafte Ortsdaten:** Ungültige Koordinaten entwerten laufende Ladevorgänge und
    brechen sauber mit Timeout-Aufräumen und Fallback ab.
  - **Keine wirkungslosen Schalter:** Im OpenCities-Editor werden Terrain-, 3D-Gebäude- und
    Ortsnamen-Schalter ausgeblendet (OpenCities rendert Gebäude, Gelände und Labels selbst);
    der Hinweis erklärt dies, beim Wechsel zu Satellit/3D erscheinen die Schalter wieder.
  - **Tests:** pytest **24/24**, Mock-Harness **64/64**, Playwright **335/335** lokal
    (neue Layout-Regressionen für den Quellenhinweis auf 1280×800, 390×844, 667×375 und
    844×390 sowie Sichtbarkeitschecks der Editor-Schalter).
  - **Live-Test auf CT 113 (30.12.2026, `10.120.1.154:8797`):** Frischinstallation exakt mit
    dem veröffentlichten README-Einzeiler (`CTID=113 CPU=2 RAM=2048 DISK=6 … --non-interactive`,
    `raw.githubusercontent.com/HatchetMan111/WeltBlickServer/main/install/weltblick.sh`) →
    **Exit 0**; Template `debian-13-standard_13.6-1_amd64`, Storage `local` (dir, 6 GB),
    `unprivileged: 1`, `onboot: 1`, `features: nesting=1,keyctl=1`, Service `active`.
    `/health` = `{"status":"ok","app":"weltblick","version":"1.6.1"}`, `/api/meta` = 10 Shows /
    89 Orte / `google3d_configured:false`, `/api/settings` ohne Key, `/sw.js` =
    `weltblick-shell-v1.6.1`, `/opencities/{LICENSE,DATA-LICENSE.md,NOTICE.md}`,
    `/models/eiffel-tower.glb`, `/manifest.webmanifest` und `/show/weltreise` = `200`.
    **Update-Test** über denselben veröffentlichten Einzeiler (`--update --non-interactive`,
    Container automatisch gefunden) → **Exit 0**, Test-Show und `.env` (Rechte 600) erhalten.
    **Status** (`--status`) findet CT 113 automatisch und meldet HTTP 200. **Reboot-Test:**
    `pct reboot 113` → Service nach 4 s wieder `active`, `onboot: 1`, `/health` 1.6.1.
    **UI-Check live per SSH-Tunnel** (`http://localhost:18113`) → **335/335 grün** (inkl.
    echtem OpenCities-Datensatz Petra, Layout-Regressionen, Editor-Schaltern, Fallbacks,
    PWA/Offline, Modellen, Terrain und Admin).
- **v1.6.0 (30.12.2026):** OpenCities 3D – vierter Kartenstil ohne API-Key.
  - **OpenCities 3D:** Neuer Stil `opencities3d` auf Basis des npm-Pakets `opencities` 0.2.1
    (MIT, © 2026 William Zhu and OpenCities contributors; Stadt-/Kartendaten ODbL 1.0). Die Szene
    wird über `loadCity(id, { at, radius })` in einem eigenen lazy geladenen Three.js-Chunk
    (`OpenCitiesStage.jsx`) gerendert; 26 geprüfte Orte (9 Städte, 12 Wahrzeichen, 5 Naturorte)
    sind in `opencitiesPlaces.js` mit Radius zugeordnet. Kein Google-Key, kein Key-Panel im Editor.
  - **Lizenzen & Attribution:** Der vollständige `city.credit`-Hinweis (Map: OpenCities,
    © OpenStreetMap-Mitwirkende, ortsspezifische `sources`, ODbL-URL) wird dauerhaft oben rechts
    eingeblendet; die Karten-Attribution der Show nennt zusätzlich OpenCities 3D/ODbL. Der Editor
    zeigt bei Auswahl des Stils einen Lizenzhinweis mit Links zu OpenCities, Attributionsleitfaden
    und ODbL. MIT-Lizenz, ODbL-Volltext und `NOTICE.md` liegen unter `/opencities/` und werden
    mit ausgeliefert. Avatare, Porträts und Musik von opencities.dev werden bewusst nicht genutzt.
  - **Fallback:** Nicht zugeordnete Orte (z. B. Venedig), Netzwerk-/Ladefehler, WebGL-Fehler und
    eine Überschreitung des 25-s-Timeouts blenden die Bühne aus und entfernen die OpenCities-
    Attribution; die Show läuft mit Satellit/3D-Karte und vorhandenen 3D-Modellen weiter.
    Fehlversuche werden nur pro Ort gemerkt; die Szenen werden nicht vom Service Worker gecacht.
  - **Tests:** pytest **24/24** (inkl. `opencities3d` in Show-/Update-Validierung), Mock-Harness
    **64/64**, Playwright **327/327** lokal (u. a. Editor-Stil + Lizenzhinweis ohne Key-Panel,
    echter Petra-Datensatz mit sichtbarer Bühne, WebGL-Canvas und vollständigem Credit,
    Venedig-Fallback, gemockter Netzwerkfehler- und 25-s-Timeout-Fallback, alles ohne JS-Fehler).
  - **Live-Update auf CT 113 (`10.120.1.241:8797`):** per veröffentlichtem GitHub-One-Liner
    `--update --id 113 --non-interactive` → **Exit 0**, Daten und `.env` erhalten, Build in 8,1 s
    (inkl. neuem Chunk `OpenCitiesStage-*.js`, ~90 KB / 36 KB gzip). `/health` =
    `{"status":"ok","app":"weltblick","version":"1.6.0"}`, `/api/meta` = 10 Shows / 89 Orte /
    `google3d_configured: false`; `/api/settings` weiterhin ohne Key
    (`{"google3d":{"configured":false,"key_hint":null}}`), `/sw.js` = `weltblick-shell-v1.6.0`,
    `/opencities/LICENSE`, `/opencities/DATA-LICENSE.md` und `/opencities/NOTICE.md` = `200`.
    **UI-Check live per SSH-Tunnel** (`http://localhost:18113`) → **327/327 grün** (inkl. echtem
    OpenCities-Datensatz Petra mit Credit, Venedig- und Fehler-/Timeout-Fallback, Google-3D-Fallback
    ohne Key, PWA/Offline, Modellen, Terrain, Admin und v1.5.0-Intervallen). **Reboot-Test:**
    `pct reboot 113` → Service nach 8 s wieder `active`, `onboot: 1`, `/health` 1.6.0. Für echte
    OpenCities-Szenen ist eine Internetverbindung zu `opencities.dev`/`maps.opencities.dev` nötig.

- **v1.5.0 (29.12.2026):** „Etwas länger“ + optionale echte 3D-Ansicht.
  - **Längere Verweildauer:** Wechsel-Intervall jetzt **5–900 s** (vorher 600), Schnellwahl
    15/30/45/60/90/120/180/300/600 s, neue Shows starten mit 45 s. Die Beispiel-Shows laufen
    länger: Weltreise/Städte/Geschichte/Küsten/Berge/Wahrzeichen 60 s, Naturwunder/Wüste/Wasser 55 s,
    Der ganze Planet 45 s (vorher 30–45 s). Bestehende Installationen werden per Migration v2→v3
    nur dann angehoben, wenn das Intervall noch dem alten Standard entspricht; eigene Intervalle
    bleiben unverändert.
  - **Google 3D (optional):** Dritter Kartenstil `google3d` mit Google Photorealistic 3D Tiles,
    gerendert über `3d-tiles-renderer` 0.5.5 + Three.js in einem lazy geladenen Chunk
    (`GoogleStage.jsx`, inkl. lokalem Draco-Decoder unter `/draco/`). Neues Key-Panel im
    Show-Editor (nur bei Google 3D sichtbar), neue Endpunkte `GET /api/settings`,
    `PUT`/`DELETE /api/settings/google3d`. Der Key wird serverseitig in der SQLite-`meta`-Tabelle
    gespeichert, in der Verwaltung nur maskiert als `…abcd` angezeigt und ausschließlich an
    `/api/show/<slug>` für Shows mit `style: "google3d"` ausgeliefert. Ohne Key oder bei
    Kachel-/Auth-Fehlern (HTTP 4xx, Timeout 25 s) blendet die Bühne aus und die Show läuft
    automatisch als Satellit weiter; Google-Attribution wird eingeblendet. Hinweis: Ein echter
    Google-Kachel-Durchlauf mit gültigem Key konnte hier mangels Key nicht live geprüft werden;
    Bühnen-Laden, Key-Übertragung in der Kachel-Anfrage und Fallback bei Fehlern sind per
    Playwright mit gemocktem/abgebrochenem Google-Request getestet.
  - **Tests:** pytest **23/23** (u. a. Settings-Maskierung, Key-Exposition nur für `google3d`,
    Intervallgrenzen 900, v2→v3-Migration), Mock-Harness **64/64**, Playwright **295/295** lokal
    (inkl. Google-3D-Fallback, Bühnen-Anfrage mit Test-Key, Key-Panel im Editor).
  - **Live-Update auf CT 113 (`10.120.1.241:8797`):** per veröffentlichtem GitHub-One-Liner
    `--update --id 113 --non-interactive` → **Exit 0**, Daten und `.env` erhalten, Build in 3 s.
    `/health` = `{"status":"ok","app":"weltblick","version":"1.5.0"}`, `/api/meta` = 10 Shows /
    89 Orte / `google3d_configured: false`; `/api/settings` liefert nur
    `{"google3d":{"configured":false,"key_hint":null}}` (kein Klartext-Key), `/api/show/weltreise`
    ohne `google3d`-Block; `/sw.js` = `weltblick-shell-v1.5.0`, `/draco/draco_decoder.wasm` und
    `/draco/draco_decoder.js` = `200`. Die bestehenden Beispiel-Shows wurden per v2→v3-Migration
    auf die längeren Intervalle angehoben (Weltreise/Städte/Geschichte/Küsten/Berge/Wahrzeichen 60 s,
    Naturwunder/Wüste/Wasser 55 s, Der ganze Planet 45 s). **UI-Check live per SSH-Tunnel**
    (`http://localhost:18113`) → **295/295 grün** (inkl. Google-3D-Fallback ohne Key, Test-Key-
    Kachelanfrage mit Abbruch-Fallback, Key-Panel im Editor, PWA/Offline, Modelle, Terrain, Admin).
    **Reboot-Test:** `pct reboot 113` → Service wieder `active`, `/health` 1.5.0. Ein echter
    Google-Kachel-Durchlauf mit gültigem Key bleibt mangels Key offen.

## Bekannte Stolpersteine

- **Erster Build braucht Internet:** apt, pip und npm laden im Container Pakete; die Show braucht
  danach Internet für Kacheln/Terrain. Ohne Internet zeigt die App eine klare Fehlermeldung.
- **Google-Maps-Kurzlinks:** `maps.app.goo.gl` wird serverseitig per Redirect aufgelöst (nur
  Google-Hosts). Wenn ein Link keine Koordinaten enthält oder Google eine Zustimmungsseite
  davorlegt, den vollständigen Link aus Google Maps kopieren
  (`https://www.google.com/maps/place/…/@48.8584,2.2945,17z`) oder Koordinaten eingeben.
- **Weltzeitzonen:** Die angezeigte „Ortszeit“ wird aus dem Längengrad geschätzt (≈) und ist keine
  exakte Zeitzone (keine Sommerzeit/Sonderzonen).
- **Kartenkacheln:** Esri-Satellit max. Zoom ~19; bei sehr hohen Zoomstufen können Details fehlen.
  Labels sind standardmäßig aus (ruhigeres Bild) und pro Show zuschaltbar.
- **3D-Karte:** Die OpenFreeMap-Vektorkacheln enden bei Zoom 14 und werden darüber überzoomt;
  die 3D-Karte zeigt Gebäude als vereinfachte Kubaturen (OpenStreetMap `render_height`/
  `render_min_height`), keine Fotomodelle. Für Bauwerke mit guter OSM-3D-Geometrie gibt es
  getunte Nahansichts-Presets (`models.js`); dort wird das Modell bei Zoom ~16 im Orbit gezeigt.
  Im Satellit-Stil bleibt das Luftbild frei von OSM-Kubaturen, außer die Show wechselt für die
  3D-Modell-Nahansicht bewusst auf die 3D-Karte. Der Schalter „3D-Gebäude & 3D-Modelle“ steuert
  beides global; ausgeschaltet bleibt es beim Satellit-Luftbild.
- **Google-Tiles:** Für Satellit/3D-Karte werden bewusst keine inoffiziellen Google-Kachel-Endpunkte
  genutzt (Lizenz/ToS); Standard ist Esri World Imagery. Der optionale Stil **Google 3D** nutzt
  ausschließlich die offizielle Google **Map Tiles API** (Photorealistic 3D Tiles) mit eigenem
  API-Key; siehe [Google 3D](#google-3d-optional). Eigene Kachel-URLs für Satellit/3D-Karte sind
  über die `VITE_*`-Variablen änderbar (siehe Technik).
- **PWA/Offline/Wake Lock im LAN:** siehe „Offline-Verhalten & PWA“ – volle Funktion nur mit
  HTTPS/localhost.
- **MapLibre-6-Upgrade (v1.3.0):** MapLibre GL JS 5.24 hatte mit aktivem 3D-Terrain in hohen
  Gebirgslagen (Machu Picchu, Matterhorn, Everest) beim Kamera-Orbit den Canvas schwarz werden
  lassen; MapLibre 6.23.1 behebt das. MapLibre 6 ist ESM-only und lädt seinen Worker separat –
  `ShowStage.jsx` setzt per `setWorkerUrl` die von Vite emittierte Worker-Datei ein
  (`maplibre-gl-worker-*.mjs`), sonst schlagen Vektorkacheln fehl.
- **Kuratierte 3D-Modelle:** Die Poly-Pizza-GLBs sind teils Low-Poly und bestehen aus hunderten
  Einzelmeshes (werden beim Laden je Material zusammengeführt, auf Einheitsgröße normalisiert);
  manche nutzen Vertex-Farben statt Texturen (z. B. Parthenon, Chichén Itzá, Rio-Diorama). Das
  Rio-Diorama zeigt die ganze Stadt; die Helden-/Detailansicht zoomt per Ziel-Offset auf die
  Christusstatue. Für Taj Mahal gab es auf Poly Pizza kein echtes Modell (nur ein generisches
  „Shrine“), deshalb wird das MIT-Projekt „Open Taj Mahal 3D“ prozedural eingebunden (Texturen
  werden beim ersten Laden generiert, ~5–10 s auf Software-WebGL). Nicht jedes Bauwerk hat ein
  überzeugendes freies Modell – dann bleibt die OSM-3D-Karte als Fallback. Die Modellbühne ist ein
  eigener JS-Chunk (~1 MB) und wird erst beim ersten Modell-Ort geladen; bei Software-WebGL
  (Headless/SwiftShader) greift automatisch ein reduziertes Qualitätsprofil. Attribution wird pro
  Ansicht umgeschaltet; Lizenz-/Quellenangaben in `public/models/CREDITS.md`.
- **Google Photorealistic 3D Tiles / Sketchfab:** Google 3D ist als **optionaler** Kartenstil
  eingebunden (eigener Chunk `GoogleStage`, `3d-tiles-renderer`, Map Tiles API mit eigenem Key).
  Es braucht ein Google-Cloud-Abrechnungskonto und einen Map-Tiles-API-Key; für
  EEA-Abrechnungskonten sind die Tiles seit 8. Juli 2025 nicht mehr verfügbar (HTTP 403) – dann
  greift automatisch der Satellit-Fallback. Ohne Key, bei gesperrtem/ungültigem Key oder offline
  bleibt es bei Satellit bzw. den lokalen 3D-Modellen und der OSM-3D-Karte. Der Key ist im Browser
  von Zuschauern einer `google3d`-Show sichtbar (clientseitige Kachel-Abrufe); deshalb unbedingt
  per HTTP-Referrer und Map-Tiles-API beschränken und Kostenlimits setzen. Sketchfab bietet
  passende CC-Modelle, Downloads erfordern aber Login/Token und werden hier nicht umgangen.
- **OpenCities 3D:** Deckt nur die in `opencitiesPlaces.js` geprüften 26 Orte ab; andere Orte
  nutzen den normalen Satellit-/3D-Kartenablauf. Die Szenen werden bei jedem Ortswechsel live
  von `opencities.dev`/`maps.opencities.dev` geladen (~1,5–12 MB, Online-Pflicht) und nicht vom
  Service Worker gecacht; bei Netzwerkfehlern oder nach 25 s Timeout blendet die Bühne aus und
  die Karte übernimmt. Ortsfremde Quellen werden über den `city.credit`-Hinweis automatisch
  mitgenannt; Avatare, Porträts und Musik von opencities.dev sind bewusst nicht eingebunden.
  Die OpenCities-Daten stehen unter ODbL 1.0 – Wer die Daten selbst weiterverbreitet oder
  verändert, muss Quellen nennen und Änderungen unter ODbL teilen; WeltBlick zeigt sie nur live
  an und verändert sie nicht.
- **OpenStreetMap-3D-Nahansicht (Fallback):** Die 3D-Nahansichten auf der 3D-Karte sind
  OpenStreetMap-Massivmodelle (Dächer, Kuppelstufen, Türme als Extrusionen), keine Fotogrammetrie;
  Details wie Ornamente fehlen. Die Presets in `app/frontend/src/show/models.js` wählen
  Zoom/Neigung/Blickwinkel je Bauwerk; Städte erhalten ein eigenes Stadtmodell-Preset. Ohne
  3D-Gebäude-Schalter bleibt es beim Satellit-Luftbild.
- **Kein Login:** Wer die URL erreicht, kann Orte und Shows bearbeiten. Nur im LAN betreiben.
- **Unprivileged LXC:** Funktioniert ohne GPU/PCI, `nesting=1,keyctl=1` sind gesetzt. Der
  Container braucht keine Kernel-Module.
- **Upgrade von PVE-Templates:** Der Installer wählt automatisch Debian 13 (Fallback 12) passend
  zur Host-Architektur (`amd64`/`arm64`).

## Lizenz

MIT – siehe [LICENSE](LICENSE). Der prozedurale Taj Mahal stammt aus
[Open Taj Mahal 3D](https://github.com/aryamthecodebreaker/open-taj-mahal-3d) von Aryam Goyal und
steht unter MIT (Volltext: `app/frontend/src/show/taj/LICENSE`). Die GLB-Modelle stehen unter
CC BY 3.0 bzw. CC0 1.0 – Urheber, Quellen und Lizenztexte sind in
[`app/frontend/public/models/CREDITS.md`](app/frontend/public/models/CREDITS.md) aufgeführt und
werden in der Show-Ansicht eingeblendet. Die optionale OpenCities-3D-Ansicht nutzt das Paket
`opencities` 0.2.1 unter der MIT-Lizenz (© 2026 William Zhu and OpenCities contributors,
Volltext und Hinweise unter [`app/frontend/public/opencities/`](app/frontend/public/opencities/));
die live geladenen Stadt- und Kartendaten stehen unter der ODbL 1.0 (© OpenStreetMap-Mitwirkende
und weitere Quellen je Ort) und werden mit dem vollständigen `city.credit`-Hinweis in der Show
genannt. Karten- und Terrain-Daten unterliegen den Lizenzen der jeweiligen Anbieter (Esri, Maxar,
Earthstar Geographics, OpenFreeMap/OpenMapTiles, OpenStreetMap/Nominatim, AWS/Mapzen Terrain
Tiles); die Attribution ist in der Show-Ansicht eingebunden.
