# WeltBlick – Kunstinstallation & Bildschirmschoner für Proxmox

![Vorschaubild der WeltBlick-Web-UI](docs/preview.png)

**WeltBlick** verwandelt jeden Bildschirm in ein Fenster zur Welt: Ausgewählte Orte werden als
ruhige Satellitenflüge mit 3D-Terrain, langsamer Kamerabewegung und weichem Wechsel angezeigt –
endlos, wie ein Kunstwerk oder Bildschirmschoner. Jeder Ort wird dabei aus **mehreren Perspektiven**
gezeigt (Weitwinkel → Heldenblick → Detail), damit man Landschaft und Bauwerk gut erkennt. Die Orte
stellst du aus einem kuratierten Katalog zusammen oder fügst eigene per Google-Maps-Link, Suche
oder Koordinaten hinzu. Pro Show legst du fest, **wie oft gewechselt wird** (5–600 Sekunden,
Standard 45 s), wie der Übergang aussieht und wie sich die Kamera bewegt.

Läuft als schlanker **LXC-Container** auf Proxmox VE (FastAPI + React/Vite + SQLite, eigener
systemd-Service, keine Docker-Abhängigkeit, keine Cloud, keine Google-API-Schlüssel).

| Show-Ansicht (Vollbild) | Mobil |
|---|---|
| ![Show-Seite mit 3D-Satellitenansicht](docs/preview-show.webp) | ![Mobile Dashboard](docs/preview-mobile.png) |

## Ein-Klick-Installation (Proxmox VE)

Auf dem Proxmox-Host als `root` ausführen:

```bash
bash -c "$(wget --no-cache --no-cookies -qLO - https://raw.githubusercontent.com/HatchetMan111/WeltBlick-Proxmox/main/install/weltblick.sh)"
```

Das Script fragt nach Container-ID, CPU, RAM, Disk, unprivileged, optional statischer IP und
Root-Passwort (oder alles per Umgebungsvariablen / `--non-interactive`). Es lädt das
Debian-13-Template (Arch-Filter), legt einen unprivilegierten LXC mit `onboot: 1` an, installiert
die Pakete, baut das Frontend, richtet die Python-venv ein, installiert den systemd-Service,
prüft den Health-Endpunkt und zeigt am Ende die URLs.

**Nicht-interaktiv** (z. B. für Automation):

```bash
CTID=123 CPU=2 RAM=2048 DISK=6 \
bash -c "$(wget --no-cache --no-cookies -qLO - https://raw.githubusercontent.com/HatchetMan111/WeltBlick-Proxmox/main/install/weltblick.sh)" -- --non-interactive
```

Nach der Installation:

- **Verwaltung:** `http://<CT-IP>:8797/` – Übersicht, Orte, Shows, Show-Editor
- **Show (Vollbild):** `http://<CT-IP>:8797/show/weltreise` (Standard-Show mit 14 Orten)
- **Zweite Beispiel-Show:** `http://<CT-IP>:8797/show/naturwunder`

## Was die App kann

- **Orte:** 89 kuratierte Orte in 8 Kategorien (Naturwunder, Berge & Vulkane, Küste & Inseln,
  Städte, Geschichte & Kultur, Architektur, Wasserfälle & Seen, Wüste & Eis) – alle mit
  Beschreibung, Zoom, Neigung und Blickrichtung.
- **Eigene Orte:** Google-Maps-Link einfügen (auch `maps.app.goo.gl`-Kurzlinks werden serverseitig
  aufgelöst), nach Orten suchen (OpenStreetMap/Nominatim) oder Koordinaten eingeben. Der
  Katalog lässt sich jederzeit über „Katalog wiederherstellen“ vervollständigen.
- **Shows:** Mehrere Playlists aus Orten; pro Show einstellbar:
  - **Wechsel-Intervall** 5–600 s (Schieberegler + Schnellwahl 15/30/45/60/90/120 s;
    Standard 45 s bei „Weltreise“, 40 s bei „Naturwunder“)
  - **Mehrere Perspektiven pro Ort:** Weitwinkel (Kontext) → Heldenblick (3D) → Detail (nah);
    bei Intervallen unter 14 s oder bei „Ruhig“ bleibt es bei einer Perspektive
  - **Wechsel-Effekt:** Überblenden (kurz dunkel) oder Flug (Kamera fliegt sichtbar)
  - **Übergangsdauer** 0,5–10 s
  - **Kamerabewegung:** Orbit, Sanfter Zoom oder Ruhig
  - **Zufällige Reihenfolge** (mit Reshuffle nach jeder Runde)
  - **3D-Terrain**, Karten-Labels, Titel/Beschreibung (Overlay), Ortszeit
  - Reihenfolge der Orte (hoch/runter), Duplizieren, Löschen
- **Show-Seite (Vollbild/Stream):** Satellit + 3D-Terrain über MapLibre, langsame Kamera mit
  mehreren Blickwinkeln pro Ort, großer Titel + lesbare Beschreibung, Fortschrittsbalken,
  Ortszeit, Tastatur- und Touch-Steuerung, Wake Lock (Bildschirm bleibt wach, wo der Browser es
  erlaubt).
- **Live-Änderungen:** Die Show-Seite pollt alle 8 s; Intervall-, Orts- und Design-Änderungen
  greifen ohne Neuladen (der aktuelle Ort bleibt erhalten).
- **PWA:** Manifest, Icons (192/512/maskable), Service Worker, App-Shell offline; im LAN-HTTP
  eingeschränkt (siehe Offline-Verhalten).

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
5–600), `?kiosk=1` (Tastatur-Hinweise ausblenden), `?place=<Orts-ID>` (mit einem bestimmten Ort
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
bash -c "$(wget --no-cache --no-cookies -qLO - https://raw.githubusercontent.com/HatchetMan111/WeltBlick-Proxmox/main/install/weltblick.sh)" -- --update

# Status (Container, Service, IP, Healthcheck)
bash -c "$(wget --no-cache --no-cookies -qLO - https://raw.githubusercontent.com/HatchetMan111/WeltBlick-Proxmox/main/install/weltblick.sh)" -- --status

# Entfernen (fragt nach; mit --yes ohne Rückfrage)
bash -c "$(wget --no-cache --no-cookies -qLO - https://raw.githubusercontent.com/HatchetMan111/WeltBlick-Proxmox/main/install/weltblick.sh)" -- --uninstall
```

`--update`/`--status`/`--uninstall` finden den Container automatisch über den Hostnamen
`weltblick` oder mit `--id <CTID>` / `CTID=<id>`. Weitere Optionen: `--force` (vorhandenen
WeltBlick-Container an derselben ID neu aufsetzen), `--debug` (Bash-Trace), `--non-interactive`,
`--yes`, `--port <Port>` (Default 8797).

**Daten & Backups:** Alles (SQLite-Datenbank mit Orten und Shows) liegt in `/opt/weltblick/data`.
`.env` liegt in `/opt/weltblick/.env` (Rechte 600, Dienstuser `weltblick`). Ein Update überschreibt
beides nicht. Für ein Backup reicht ein Proxmox-Snapshot des Containers oder `vzdump`.

## Offline-Verhalten & PWA

- **Online-only für Karten & Daten:** Satellitenkacheln (Esri), Terrain (AWS/Mapzen) und Ortsdaten
  kommen aus dem Netz; die App ist daher bewusst online-only.
- **App-Shell offline:** Der Service Worker cached die Shell (HTML/JS/CSS/Icons). Nach einem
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
WeltBlick-Proxmox/
├── install/weltblick.sh          # One-Liner-Installer (Host) inkl. Container-Setup
├── deploy/weltblick.service      # systemd-Unit (Quelle der Wahrheit, wird mitinstalliert)
├── app/backend/                  # FastAPI + SQLite
│   ├── main.py                   # API, Statik-Auslieferung, PWA-Routen, SPA-Fallback
│   ├── db.py                     # Schema, Seeding, Helfer
│   ├── catalog.py                # 89 kuratierte Orte, Kategorien, Beispiel-Shows
│   └── geocode.py                # Google-Maps-Link-Parser + Nominatim-Suche (Cache)
├── app/frontend/                 # React 19 + Vite 8 + MapLibre GL JS 5
│   ├── src/pages/                # Dashboard, Orte, Shows, Show-Editor, Show (Vollbild)
│   ├── src/show/ShowStage.jsx    # MapLibre: Esri-Satellit, Labels, 3D-Terrain, Kamera
│   └── public/                   # Manifest, Service Worker, Icons
├── harness/                      # Tests: test_api.py, ui_check.py, run.sh, verify_catalog.py
├── docs/                         # Vorschaubilder
└── LICENSE                       # MIT
```

- **Backend:** FastAPI (Python 3), SQLite (WAL), `httpx` für Nominatim/Google-Shortlink-Auflösung.
  Endpunkte u. a. `/health`, `/api/places`, `/api/places/from-url`, `/api/geocode`, `/api/shows`,
  `/api/show/<slug>`.
- **Frontend:** React 19, React Router, Vite 8, MapLibre GL JS 5. Keine UI-Bibliothek, kein
  Tracking, keine externen Fonts.
- **Karten:** Satellit © Esri, Maxar, Earthstar Geographics; Labels © Esri; Höhe: AWS Terrain
  Tiles / Mapzen (Terrarium). Attribution wird auf der Show-Seite eingeblendet. Kein Google-API-Key
  nötig; „Google-Maps-Places“ werden als Links/Koordinaten importiert. Eigene Kachel-URLs können
  beim Build über `VITE_IMAGERY_URL`, `VITE_LABELS_URL`, `VITE_DEM_URL` gesetzt werden.
- **Sicherheit:** Keine Authentifizierung – gedacht für das eigene LAN. Port 8797 nicht ins
  Internet freigeben. Der Google-Link-Import kontaktiert nur Google-Hosts (kein SSRF) und
  Nominatim wird nur auf Nutzeraktion angefragt.

## Tests & Verifikation

Alles ohne Proxmox lauffähig:

```bash
# Backend-/API-/Parser-Tests (14 Tests, ohne Netz)
.venv/bin/python -m pytest harness/test_api.py -q      # oder: pip install pytest

# Mock-PVE-Harness für den Installer (63 Checks, ohne Proxmox)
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
  Pause/Weiter, Pfeiltasten, Overlay-Toggle, Vollbild-Button) sowie Admin-Abläufe (Ort
  anlegen/bearbeiten/löschen, Google-Link-Import, Show anlegen, Orte wählen, Intervall setzen,
  speichern, öffentliche Show, löschen).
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
- **Veröffentlichter GitHub-One-Liner:** Test folgt nach Anlage des öffentlichen Repos
  (`HatchetMan111/WeltBlick-Proxmox`) und wird hier mit Datum/Commit/Exit-Code nachgetragen.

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
- **Google-Tiles:** Es werden bewusst keine inoffiziellen Google-Kachel-Endpunkte genutzt
  (Lizenz/ToS); Standard ist Esri World Imagery. Eigene Kachel-URLs sind änderbar (siehe Technik).
- **PWA/Offline/Wake Lock im LAN:** siehe „Offline-Verhalten & PWA“ – volle Funktion nur mit
  HTTPS/localhost.
- **Kein Login:** Wer die URL erreicht, kann Orte und Shows bearbeiten. Nur im LAN betreiben.
- **Unprivileged LXC:** Funktioniert ohne GPU/PCI, `nesting=1,keyctl=1` sind gesetzt. Der
  Container braucht keine Kernel-Module.
- **Upgrade von PVE-Templates:** Der Installer wählt automatisch Debian 13 (Fallback 12) passend
  zur Host-Architektur (`amd64`/`arm64`).

## Lizenz

MIT – siehe [LICENSE](LICENSE). Karten- und Terrain-Daten unterliegen den Lizenzen der jeweiligen
Anbieter (Esri, Maxar, Earthstar Geographics, OpenStreetMap/Nominatim, AWS/Mapzen Terrain Tiles);
die Attribution ist in der Show-Ansicht eingebunden.
