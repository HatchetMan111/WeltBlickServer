"""API- und Parser-Tests für WeltBlick (pytest, ohne Netz)."""
from __future__ import annotations

import json
import os
import re
import sys
import tempfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "app" / "backend"))

_TMP = Path(tempfile.mkdtemp(prefix="weltblick-test-"))
os.environ["WELTBLICK_DB"] = str(_TMP / "test.db")
os.environ["WELTBLICK_DIST"] = str(ROOT / "app" / "frontend" / "dist")

from fastapi.testclient import TestClient  # noqa: E402

import geocode  # noqa: E402
import main as app_main  # noqa: E402
from catalog import CATEGORIES, DEFAULT_SHOWS, PLACES  # noqa: E402


@pytest.fixture(scope="module")
def client():
    with TestClient(app_main.app) as test_client:
        yield test_client


def _place_by_slug(client, slug):
    places = client.get("/api/places").json()
    return next(p for p in places if p["slug"] == slug)


def test_health_and_meta(client):
    health = client.get("/health").json()
    assert health["status"] == "ok" and health["app"] == "weltblick"
    meta = client.get("/api/meta").json()
    assert meta["places"] == len(PLACES)
    assert meta["shows"] == len(DEFAULT_SHOWS)
    cats = client.get("/api/categories").json()
    assert len(cats) == len(CATEGORIES)
    assert sum(c["count"] for c in cats) == len(PLACES)


def test_places_catalog_and_filters(client):
    places = client.get("/api/places").json()
    assert len(places) == len(PLACES)
    assert all(p["source"] == "catalog" for p in places)

    hits = client.get("/api/places", params={"q": "eiffel"}).json()
    assert [p["slug"] for p in hits] == ["eiffelturm"]

    wasser = client.get("/api/places", params={"category": "wasser"}).json()
    assert len(wasser) == 5
    assert all(p["category"] == "wasser" for p in wasser)

    custom = client.get("/api/places", params={"source": "custom"}).json()
    assert custom == []


def test_place_crud_and_slug_uniqueness(client):
    payload = {
        "name": "Schloss Heidelberg",
        "country": "Deutschland",
        "category": "architektur",
        "lat": 49.4106,
        "lng": 8.7153,
        "zoom": 15.5,
        "pitch": 55,
        "bearing": 10,
        "description": "Renaissance-Schloss über der Altstadt am Neckar.",
    }
    first = client.post("/api/places", json=payload)
    assert first.status_code == 201
    place = first.json()
    assert place["slug"] == "schloss-heidelberg"
    assert place["source"] == "custom"

    second = client.post("/api/places", json=payload).json()
    assert second["slug"] == "schloss-heidelberg-2"

    patched = client.patch(f"/api/places/{place['id']}", json={"zoom": 16.2, "name": "Heidelberger Schloss"})
    assert patched.status_code == 200
    assert patched.json()["zoom"] == 16.2
    assert patched.json()["name"] == "Heidelberger Schloss"

    assert client.delete(f"/api/places/{place['id']}").status_code == 204
    assert client.delete(f"/api/places/{place['id']}").status_code == 404
    assert client.delete(f"/api/places/{second['id']}").status_code == 204


def test_place_validation(client):
    bad_lat = client.post("/api/places", json={"name": "X", "lat": 100, "lng": 0})
    assert bad_lat.status_code == 422
    bad_name = client.post("/api/places", json={"name": "", "lat": 10, "lng": 10})
    assert bad_name.status_code == 422
    bad_zoom = client.post("/api/places", json={"name": "X", "lat": 10, "lng": 10, "zoom": 25})
    assert bad_zoom.status_code == 422


def test_restore_catalog(client):
    place = _place_by_slug(client, "uluru")
    assert client.delete(f"/api/places/{place['id']}").status_code == 204
    res = client.post("/api/places/restore-catalog").json()
    assert res["added"] == 1
    assert res["catalog_total"] == len(PLACES)
    again = client.post("/api/places/restore-catalog").json()
    assert again["added"] == 0


def test_google_url_parsing():
    pin = geocode.parse_coordinates(
        "https://www.google.com/maps/place/Eiffelturm/@48.8583701,2.2944813,17z/"
        "data=!3m1!4b1!4m6!3m5!1s0x47e66e2964e34e2d:0x8ddca9ee380ef7e0!8m2!3d48.8583736!4d2.2922926!16zL20vMDJfMjg"
    )
    assert pin == (48.8583736, 2.2922926)
    at = geocode.parse_coordinates("https://www.google.com/maps/@48.8584,2.2945,15z")
    assert at == (48.8584, 2.2945)
    q = geocode.parse_coordinates("https://maps.google.com/?q=48.8584,2.2945")
    assert q == (48.8584, 2.2945)
    plain = geocode.parse_coordinates("48.8584, 2.2945")
    assert plain == (48.8584, 2.2945)
    assert geocode.parse_coordinates("https://example.com/@95,200,10z") is None

    assert geocode.parse_place_name(
        "https://www.google.com/maps/place/Eiffelturm/@48.8584,2.2945,17z/data=!3m1"
    ) == "Eiffelturm"
    assert geocode.parse_place_name(
        "https://www.google.com/maps/place/Schloss+Neuschwanstein/@47.55,10.74,17z"
    ) == "Schloss Neuschwanstein"
    assert geocode.parse_place_name("https://www.google.com/maps/@48.8584,2.2945,15z") == ""

    assert geocode.is_allowed_host("https://maps.app.goo.gl/abc")
    assert geocode.is_allowed_host("https://www.google.de/maps/place/X")
    assert not geocode.is_allowed_host("https://example.com/maps")
    assert not geocode.is_allowed_host("http://127.0.0.1/")


def test_from_url_plain_coordinates(client, monkeypatch):
    async def fake_reverse(lat, lng):
        return {"name": "Eiffelturm", "country": "Frankreich", "display_name": "Eiffelturm, Paris"}

    monkeypatch.setattr(geocode, "_nominatim_reverse", fake_reverse)
    resp = client.post("/api/places/from-url", json={"url": "48.8584, 2.2945"})
    assert resp.status_code == 200
    data = resp.json()
    assert data["name"] == "Eiffelturm"
    assert data["country"] == "Frankreich"
    assert data["lat"] == 48.8584 and data["lng"] == 2.2945
    assert data["category"] == "eigene"


def test_from_url_full_link_without_network(client, monkeypatch):
    async def fake_reverse(lat, lng):
        return None

    monkeypatch.setattr(geocode, "_nominatim_reverse", fake_reverse)
    url = (
        "https://www.google.com/maps/place/Eiffelturm/@48.8583701,2.2944813,17z/"
        "data=!4m6!3m5!1s0x0!8m2!3d48.8583736!4d2.2922926!16z"
    )
    resp = client.post("/api/places/from-url", json={"url": url})
    assert resp.status_code == 200
    data = resp.json()
    assert data["name"] == "Eiffelturm"
    assert abs(data["lat"] - 48.8583736) < 1e-6
    assert abs(data["lng"] - 2.2922926) < 1e-6


def test_from_url_rejects_other_hosts(client):
    bad = client.post("/api/places/from-url", json={"url": "https://example.com/maps/place/X/@48.8,2.3,15z"})
    assert bad.status_code == 400
    text = client.post("/api/places/from-url", json={"url": "einfach nur text"})
    assert text.status_code == 400
    empty = client.post("/api/places/from-url", json={"url": ""})
    assert empty.status_code == 422


def test_geocode_merges_local_and_remote(client, monkeypatch):
    async def fake_search(q, limit=6):
        return [{
            "name": "Heidelberg",
            "country": "Deutschland",
            "display_name": "Heidelberg, Baden-Württemberg, Deutschland",
            "lat": 49.4094,
            "lng": 8.6947,
            "zoom": 13.0, "pitch": 55.0, "bearing": 0.0,
            "category": "eigene", "description": "", "source": "osm",
        }]

    monkeypatch.setattr(geocode, "search_nominatim", fake_search)
    res = client.get("/api/geocode", params={"q": "Heidelberg"}).json()
    names = [r["name"] for r in res["results"]]
    assert "Heidelberg" in names
    sources = {r["source_label"] for r in res["results"]}
    assert "OpenStreetMap" in sources
    assert res["remote_error"] is False


def test_show_crud_order_and_public(client):
    places = client.get("/api/places").json()
    chosen = [p["id"] for p in places[:3]]
    created = client.post("/api/shows", json={
        "name": "Test Reise",
        "description": "Nur ein Test",
        "interval": 25,
        "transition": 2.5,
        "shuffle": True,
        "motion": "zoom",
        "effect": "fly",
        "terrain": False,
        "labels": True,
        "overlay": True,
        "clock": False,
        "perspectives": False,
        "buildings": False,
        "style": "3d",
        "place_ids": chosen,
    })
    assert created.status_code == 201
    show = created.json()
    assert show["slug"] == "test-reise"
    assert show["place_ids"] == chosen
    assert show["shuffle"] is True and show["terrain"] is False
    assert show["perspectives"] is False
    assert show["buildings"] is False
    assert show["style"] == "3d"
    show_id = show["id"]

    patched = client.patch(f"/api/shows/{show_id}", json={
        "interval": 40, "perspectives": True, "buildings": True, "style": "satellite",
        "place_ids": list(reversed(chosen)),
    }).json()
    assert patched["interval"] == 40
    assert patched["perspectives"] is True
    assert patched["buildings"] is True
    assert patched["style"] == "satellite"
    assert patched["place_ids"] == list(reversed(chosen))

    detail = client.get(f"/api/shows/{show_id}").json()
    assert [p["id"] for p in detail["places"]] == list(reversed(chosen))

    public = client.get("/api/show/test-reise").json()
    assert public["show"]["name"] == "Test Reise"
    assert public["show"]["interval"] == 40
    assert public["show"]["perspectives"] is True
    assert public["show"]["buildings"] is True
    assert public["show"]["style"] == "satellite"
    assert [p["id"] for p in public["places"]] == list(reversed(chosen))
    assert len(public["categories"]) == len(CATEGORIES)

    dup = client.post(f"/api/shows/{show_id}/duplicate")
    assert dup.status_code == 201
    assert dup.json()["slug"] == "test-reise-kopie"
    assert dup.json()["place_ids"] == list(reversed(chosen))

    assert client.delete(f"/api/shows/{dup.json()['id']}").status_code == 204
    assert client.delete(f"/api/shows/{show_id}").status_code == 204
    assert client.get("/api/show/test-reise").status_code == 404


def test_show_validation(client):
    place = client.get("/api/places").json()[0]
    assert client.post("/api/shows", json={"name": "X", "interval": 2}).status_code == 422
    assert client.post("/api/shows", json={"name": "X", "transition": 30}).status_code == 422
    assert client.post("/api/shows", json={"name": "X", "motion": "warp"}).status_code == 422
    assert client.post("/api/shows", json={"name": "X", "place_ids": [999999]}).status_code == 422
    assert client.post("/api/shows", json={"name": ""}).status_code == 422
    # Doppelte IDs werden still dedupliziert
    res = client.post("/api/shows", json={"name": "Dup", "place_ids": [place["id"], place["id"]]})
    assert res.status_code == 201
    assert res.json()["place_ids"] == [place["id"]]
    client.delete(f"/api/shows/{res.json()['id']}")


def test_default_shows_exist(client):
    rows = client.get("/api/shows").json()
    shows = {s["slug"]: s for s in rows}
    assert len(shows) == len(DEFAULT_SHOWS) == 10
    assert shows["weltreise"]["place_count"] == 14
    assert shows["weltreise"]["interval"] == 60
    assert shows["weltreise"]["perspectives"] is True
    assert shows["weltreise"]["buildings"] is True
    assert shows["weltreise"]["style"] == "satellite"
    assert shows["naturwunder"]["place_count"] == 12
    assert shows["naturwunder"]["interval"] == 55
    assert shows["staedte-der-welt"]["place_count"] == 13
    assert shows["staedte-der-welt"]["style"] == "3d"
    assert shows["staedte-der-welt"]["labels"] is True
    assert shows["geschichte-entdecken"]["place_count"] == 16
    assert shows["kuesten-der-welt"]["place_count"] == 12
    assert shows["berge-und-vulkane"]["place_count"] == 17
    assert shows["wahrzeichen-der-welt"]["place_count"] == 13
    assert shows["wueste-und-eis"]["place_count"] == 8
    assert shows["wasserwelten"]["place_count"] == 6
    # Vorherige Tests löschen/restaurieren einen Katalogort (neue ID) → 1 Platz weniger möglich
    assert shows["ganzer-planet"]["place_count"] >= len(PLACES) - 1
    assert shows["ganzer-planet"]["shuffle"] is True
    assert shows["ganzer-planet"]["style"] == "satellite"
    assert shows["ganzer-planet"]["interval"] == 45
    # „Etwas länger“: Standard-Shows bleiben bei 45–60 s statt 30–45 s
    assert all(s["interval"] >= 45 for s in shows.values())
    assert max(s["interval"] for s in shows.values()) == 60


def test_legacy_db_migration(tmp_path):
    """Alte Datenbank (ohne perspectives/buildings/meta) wird sauber migriert."""
    import sqlite3

    import db as db_module

    legacy = tmp_path / "legacy.db"
    conn = sqlite3.connect(legacy)
    conn.executescript("""
        CREATE TABLE places (
            id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
            country TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT 'eigene',
            lat REAL NOT NULL, lng REAL NOT NULL, zoom REAL NOT NULL DEFAULT 12.5,
            pitch REAL NOT NULL DEFAULT 55, bearing REAL NOT NULL DEFAULT 0,
            description TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT 'custom',
            created_at TEXT NOT NULL
        );
        CREATE TABLE shows (
            id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '', interval INTEGER NOT NULL DEFAULT 20,
            transition REAL NOT NULL DEFAULT 2.0, shuffle INTEGER NOT NULL DEFAULT 0,
            motion TEXT NOT NULL DEFAULT 'orbit', effect TEXT NOT NULL DEFAULT 'fade',
            terrain INTEGER NOT NULL DEFAULT 1, labels INTEGER NOT NULL DEFAULT 0,
            overlay INTEGER NOT NULL DEFAULT 1, clock INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL, updated_at TEXT NOT NULL
        );
        CREATE TABLE show_places (
            show_id INTEGER NOT NULL, place_id INTEGER NOT NULL, position INTEGER NOT NULL,
            PRIMARY KEY (show_id, place_id)
        );
        INSERT INTO places (slug, name, lat, lng, created_at) VALUES ('testort', 'Testort', 1.0, 2.0, '2026-01-01');
        INSERT INTO shows (slug, name, interval, created_at, updated_at)
            VALUES ('weltreise', 'Weltreise', 20, '2026-01-01', '2026-01-01');
    """)
    conn.commit()
    conn.close()

    original = db_module.DB_PATH
    db_module.DB_PATH = legacy
    try:
        db_module.init_db()
        c = db_module.connect()
        cols = {r["name"] for r in c.execute("PRAGMA table_info(shows)")}
        assert "perspectives" in cols and "buildings" in cols and "style" in cols
        shows = {r["slug"]: dict(r) for r in c.execute("SELECT * FROM shows")}
        # bestehende Show bleibt unangetastet
        assert shows["weltreise"]["interval"] == 20
        assert shows["weltreise"]["perspectives"] == 1
        assert shows["weltreise"]["buildings"] == 1
        assert shows["weltreise"]["style"] == "satellite"
        # neue Default-Shows wurden einmalig ergänzt
        assert len(shows) == len(DEFAULT_SHOWS)
        assert "staedte-der-welt" in shows and "ganzer-planet" in shows
        assert shows["staedte-der-welt"]["style"] == "3d"
        # Katalog wurde nicht neu befüllt (Tabelle war nicht leer)
        assert c.execute("SELECT COUNT(*) AS c FROM places").fetchone()["c"] == 1
        c.close()
        # zweiter Lauf ist idempotent
        db_module.init_db()
        c = db_module.connect()
        assert c.execute("SELECT COUNT(*) AS c FROM shows").fetchone()["c"] == len(DEFAULT_SHOWS)
        c.close()
    finally:
        db_module.DB_PATH = original


def test_static_pwa_and_spa(client):
    index = client.get("/")
    assert index.status_code == 200
    assert "text/html" in index.headers["content-type"]
    assert "WeltBlick" in index.text

    manifest = client.get("/manifest.webmanifest")
    assert manifest.status_code == 200
    data = manifest.json()
    assert data["display"] == "standalone"
    assert data["name"] and data["short_name"]
    sizes = {i["sizes"] for i in data["icons"]}
    assert "192x192" in sizes and "512x512" in sizes
    assert any(i.get("purpose") == "maskable" for i in data["icons"])

    sw = client.get("/sw.js")
    assert sw.status_code == 200
    assert "weltblick-shell" in sw.text
    assert "no-cache" in sw.headers.get("cache-control", "")

    for path, ctype in [
        ("/icons/icon-192.png", "image/png"),
        ("/icons/icon-512.png", "image/png"),
        ("/icons/apple-touch-icon-180.png", "image/png"),
        ("/icons/favicon-32.png", "image/png"),
        ("/favicon.svg", "image/svg+xml"),
    ]:
        resp = client.get(path)
        assert resp.status_code == 200, path
        assert ctype in resp.headers["content-type"], path

    spa = client.get("/orte")
    assert spa.status_code == 200
    assert "text/html" in spa.headers["content-type"]
    assert "no-cache" in spa.headers.get("cache-control", "")

    missing_api = client.get("/api/gibt-es-nicht")
    assert missing_api.status_code == 404
    assert "application/json" in missing_api.headers["content-type"]


def test_whitespace_names_and_null_patch(client):
    """Nur-Leerzeichen-Namen werden abgelehnt; PATCH mit null erzeugt keinen 500er."""
    blank_place = client.post("/api/places", json={"name": "   ", "lat": 10, "lng": 10})
    assert blank_place.status_code == 422
    blank_show = client.post("/api/shows", json={"name": " \t "})
    assert blank_show.status_code == 422

    created = client.post("/api/places", json={"name": "Testort Grenzen", "lat": 49.0, "lng": 8.0})
    assert created.status_code == 201
    place = created.json()
    try:
        assert client.patch(f"/api/places/{place['id']}", json={"name": "   "}).status_code == 422
        patched = client.patch(f"/api/places/{place['id']}", json={"name": None, "country": None, "zoom": 16})
        assert patched.status_code == 200
        assert patched.json()["name"] == "Testort Grenzen"
        assert patched.json()["country"] == ""
        assert patched.json()["zoom"] == 16
    finally:
        client.delete(f"/api/places/{place['id']}")

    show = client.post("/api/shows", json={
        "name": "Grenzwert-Show", "interval": 600, "transition": 15,
    })
    assert show.status_code == 201
    data = show.json()
    assert data["interval"] == 600 and data["transition"] == 15
    try:
        assert client.patch(f"/api/shows/{data['id']}", json={"name": "   "}).status_code == 422
        patched = client.patch(f"/api/shows/{data['id']}", json={"name": None, "interval": None, "style": None})
        assert patched.status_code == 200
        assert patched.json()["name"] == "Grenzwert-Show"
        assert patched.json()["interval"] == 600
        assert patched.json()["style"] == "satellite"
    finally:
        assert client.delete(f"/api/shows/{data['id']}").status_code == 204


def test_model_files_and_missing_assets(client):
    """GLB-Modelle kommen mit richtigem MIME-Typ; fehlende Dateien liefern 404 statt SPA-HTML."""
    model = client.get("/models/eiffel-tower.glb")
    assert model.status_code == 200
    assert model.headers["content-type"].startswith("model/gltf-binary")
    assert len(model.content) > 100_000

    missing_model = client.get("/models/gibt-es-nicht.glb")
    assert missing_model.status_code == 404
    assert "application/json" in missing_model.headers["content-type"]
    assert "WeltBlick" not in missing_model.text

    missing_file = client.get("/robots.txt")
    assert missing_file.status_code == 404
    assert "application/json" in missing_file.headers["content-type"]

    # SPA-Routen (ohne Dateiendung) bleiben HTML
    spa = client.get("/show/weltreise")
    assert spa.status_code == 200
    assert "text/html" in spa.headers["content-type"]


def test_geocode_reports_remote_error(client, monkeypatch):
    async def boom(q, limit=6):
        raise RuntimeError("OpenStreetMap nicht erreichbar")

    monkeypatch.setattr(geocode, "search_nominatim", boom)
    res = client.get("/api/geocode", params={"q": "Eiffelturm"})
    assert res.status_code == 200
    data = res.json()
    assert data["remote_error"] is True
    assert any(r["name"] == "Eiffelturm" for r in data["results"])


def test_geocode_blank_query_returns_nothing(client):
    """Nur-Leerzeichen-Suche darf nicht den halben Katalog als Treffer liefern."""
    res = client.get("/api/geocode", params={"q": "   "})
    assert res.status_code == 200
    data = res.json()
    assert data["results"] == []
    assert data["remote_error"] is False


def test_google_settings_and_public_key_exposure(client):
    """Google-Key bleibt serverseitig maskiert und wird nur für google3d-Shows ausgeliefert."""
    places = client.get("/api/places").json()
    show_ids = []
    try:
        # Ausgangslage: Key entfernen
        assert client.delete("/api/settings/google3d").status_code == 200
        settings = client.get("/api/settings").json()
        assert settings["google3d"] == {"configured": False, "key_hint": None}
        assert client.get("/api/meta").json()["google3d_configured"] is False

        sat = client.post("/api/shows", json={
            "name": "Satellit Keytest", "style": "satellite", "place_ids": [places[0]["id"]],
        }).json()
        g3d = client.post("/api/shows", json={
            "name": "Google Keytest", "style": "google3d", "interval": 900,
            "place_ids": [places[0]["id"]],
        }).json()
        show_ids += [sat["id"], g3d["id"]]
        assert g3d["style"] == "google3d" and g3d["interval"] == 900

        # Ohne Key: google3d-Show liefert api_key=None, Satellit gar kein google3d-Feld
        pub_g = client.get("/api/show/google-keytest").json()
        assert pub_g["google3d"] == {"api_key": None}
        assert "google3d" not in client.get("/api/show/satellit-keytest").json()

        # ungültige Keys werden abgewiesen
        assert client.put("/api/settings/google3d", json={"api_key": ""}).status_code == 422
        assert client.put("/api/settings/google3d", json={"api_key": "kurz"}).status_code == 422
        assert client.put("/api/settings/google3d", json={"api_key": "AIza key mit leerzeichen"}).status_code == 422
        assert client.put("/api/settings/google3d", json={"api_key": "AIza<script>"}).status_code == 422

        key = "AIzaSyTestKey_1234567890-abcdef"
        saved = client.put("/api/settings/google3d", json={"api_key": f"  {key}  "})
        assert saved.status_code == 200
        data = saved.json()["google3d"]
        assert data["configured"] is True
        assert data["key_hint"] == "…cdef"
        assert key not in json.dumps(data)
        # Admin-Settings und Meta geben den Key niemals im Klartext preis
        settings = client.get("/api/settings").json()
        assert key not in json.dumps(settings)
        assert client.get("/api/meta").json()["google3d_configured"] is True

        # Öffentliche google3d-Show bekommt den Key, Satellit-Show nicht
        pub_g = client.get("/api/show/google-keytest").json()
        assert pub_g["google3d"]["api_key"] == key
        pub_s = client.get("/api/show/satellit-keytest").json()
        assert "google3d" not in pub_s
        assert key not in json.dumps(pub_s)
        assert key not in json.dumps(client.get("/api/shows").json())

        # Key entfernen → Show fällt sauber auf api_key=None zurück
        cleared = client.delete("/api/settings/google3d").json()["google3d"]
        assert cleared == {"configured": False, "key_hint": None}
        assert client.get("/api/show/google-keytest").json()["google3d"] == {"api_key": None}
    finally:
        for sid in show_ids:
            client.delete(f"/api/shows/{sid}")
        client.delete("/api/settings/google3d")


def test_interval_bounds_and_google_style_validation(client):
    place = client.get("/api/places").json()[0]
    assert client.post("/api/shows", json={"name": "Zu lang", "interval": 901, "place_ids": [place["id"]]}).status_code == 422
    assert client.post("/api/shows", json={"name": "Zu kurz", "interval": 4, "place_ids": [place["id"]]}).status_code == 422
    assert client.post("/api/shows", json={"name": "Bad Style", "style": "vr", "place_ids": [place["id"]]}).status_code == 422
    created = client.post("/api/shows", json={
        "name": "Google Stil", "style": "google3d", "interval": 900, "place_ids": [place["id"]],
    })
    assert created.status_code == 201
    sid = created.json()["id"]
    try:
        patched = client.patch(f"/api/shows/{sid}", json={"style": "3d", "interval": 600}).json()
        assert patched["style"] == "3d" and patched["interval"] == 600
        assert client.patch(f"/api/shows/{sid}", json={"style": "google3d"}).json()["style"] == "google3d"
    finally:
        client.delete(f"/api/shows/{sid}")


def test_opencities_style_validation_without_key(client):
    """OpenCities-3D ist ein eigener Stil ohne Key und ohne google3d-Feld."""
    place = client.get("/api/places").json()[0]
    assert client.post("/api/shows", json={
        "name": "OpenCities kaputt", "style": "opencities", "place_ids": [place["id"]],
    }).status_code == 422
    created = client.post("/api/shows", json={
        "name": "OpenCities Stil", "style": "opencities3d", "interval": 600, "place_ids": [place["id"]],
    })
    assert created.status_code == 201
    show = created.json()
    assert show["style"] == "opencities3d"
    sid = show["id"]
    try:
        assert client.patch(f"/api/shows/{sid}", json={"style": "opencities3d"}).json()["style"] == "opencities3d"
        pub = client.get(f"/api/show/{show['slug']}").json()
        assert pub["show"]["style"] == "opencities3d"
        assert "google3d" not in pub
        assert pub["version"] == "1.6.0"
        assert client.patch(f"/api/shows/{sid}", json={"style": "satellit"}).status_code == 422
    finally:
        client.delete(f"/api/shows/{sid}")


def test_v2_default_shows_upgrade_intervals(tmp_path):
    """v2 → v3: unveränderte Standard-Intervalle werden länger, eigene Intervalle bleiben."""
    import sqlite3

    import db as db_module

    db_file = tmp_path / "upgrade.db"
    original = db_module.DB_PATH
    db_module.DB_PATH = db_file
    try:
        db_module.init_db()
        conn = db_module.connect()
        # Zustand einer v2-Installation nachstellen: alte Intervalle + v2-Marker
        conn.execute("UPDATE shows SET interval = 45 WHERE slug IN ('weltreise', 'berge-und-vulkane')")
        conn.execute("UPDATE shows SET interval = 50 WHERE slug = 'naturwunder'")  # vom Nutzer geändert
        db_module.set_meta(conn, "default_shows_version", "v2")
        conn.commit()
        conn.close()

        db_module.init_db()
        conn = db_module.connect()
        vals = {r["slug"]: r["interval"] for r in conn.execute("SELECT slug, interval FROM shows")}
        assert vals["weltreise"] == 60
        assert vals["berge-und-vulkane"] == 60
        assert vals["naturwunder"] == 50  # eigene Einstellung bleibt erhalten
        assert vals["ganzer-planet"] == 45
        assert db_module.get_meta(conn, "default_shows_version") == "v3"
        conn.close()
    finally:
        db_module.DB_PATH = original


def test_version_consistency():
    """APP_VERSION, package.json, Service-Worker-Cache und Installer bleiben synchron."""
    root = Path(__file__).resolve().parents[1]
    version = app_main.APP_VERSION
    package = json.loads((root / "app" / "frontend" / "package.json").read_text())
    sw = (root / "app" / "frontend" / "public" / "sw.js").read_text()
    installer = (root / "install" / "weltblick.sh").read_text()
    assert package["version"] == version
    assert f"weltblick-shell-v{version}" in sw
    match = re.search(r'^APP_VERSION="([^"]+)"', installer, re.M)
    assert match and match.group(1) == version
