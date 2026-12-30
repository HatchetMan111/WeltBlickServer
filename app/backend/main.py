"""WeltBlick – FastAPI-Backend.

Serves the JSON API, the built React frontend and the PWA assets.
"""

from __future__ import annotations

import mimetypes
import os
import re
import sqlite3
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Query, Response
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field, field_validator

import db
import geocode
from catalog import CATEGORIES, CATEGORY_KEYS

APP_VERSION = "1.6.1"
GOOGLE_KEY_META = "google_maps_api_key"
BASE_DIR = Path(__file__).resolve().parents[2]
FRONTEND_DIST = Path(os.environ.get("WELTBLICK_DIST", str(BASE_DIR / "app" / "frontend" / "dist")))


@asynccontextmanager
async def lifespan(_: FastAPI):
    db.init_db()
    yield


app = FastAPI(title="WeltBlick", version=APP_VERSION, lifespan=lifespan)
app.add_middleware(GZipMiddleware, minimum_size=1024)


# ── Modelle ──────────────────────────────────────────────────────────────────

class PlaceCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    country: str = Field(default="", max_length=80)
    category: str = "eigene"
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    zoom: float = Field(default=12.5, ge=2, le=19)
    pitch: float = Field(default=55, ge=0, le=78)
    bearing: float = Field(default=0, ge=-180, le=180)
    description: str = Field(default="", max_length=600)

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Name darf nicht leer sein.")
        return value

    @field_validator("country", "description")
    @classmethod
    def _strip(cls, value: str) -> str:
        return value.strip()

    @field_validator("category")
    @classmethod
    def _category(cls, value: str) -> str:
        return value if value in CATEGORY_KEYS else "eigene"


class PlaceUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    country: str | None = Field(default=None, max_length=80)
    category: str | None = None
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)
    zoom: float | None = Field(default=None, ge=2, le=19)
    pitch: float | None = Field(default=None, ge=0, le=78)
    bearing: float | None = Field(default=None, ge=-180, le=180)
    description: str | None = Field(default=None, max_length=600)

    @field_validator("name")
    @classmethod
    def _name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if not value:
            raise ValueError("Name darf nicht leer sein.")
        return value

    @field_validator("country", "description")
    @classmethod
    def _strip(cls, value: str | None) -> str | None:
        return value.strip() if isinstance(value, str) else value

    @field_validator("category")
    @classmethod
    def _category(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value if value in CATEGORY_KEYS else "eigene"


class FromUrlIn(BaseModel):
    url: str = Field(min_length=1, max_length=2000)


class ShowSettings(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=400)
    interval: int = Field(default=45, ge=5, le=900)
    transition: float = Field(default=2.0, ge=0.5, le=15)
    shuffle: bool = False
    motion: Literal["orbit", "zoom", "still"] = "orbit"
    effect: Literal["fade", "fly"] = "fade"
    terrain: bool = True
    labels: bool = False
    overlay: bool = True
    clock: bool = True
    perspectives: bool = True
    buildings: bool = True
    style: Literal["satellite", "3d", "google3d", "opencities3d"] = "satellite"
    place_ids: list[int] = Field(default_factory=list)

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Name darf nicht leer sein.")
        return value

    @field_validator("description")
    @classmethod
    def _strip(cls, value: str) -> str:
        return value.strip()


class ShowCreate(ShowSettings):
    pass


class ShowUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=400)
    interval: int | None = Field(default=None, ge=5, le=900)
    transition: float | None = Field(default=None, ge=0.5, le=15)
    shuffle: bool | None = None
    motion: Literal["orbit", "zoom", "still"] | None = None
    effect: Literal["fade", "fly"] | None = None
    terrain: bool | None = None
    labels: bool | None = None
    overlay: bool | None = None
    clock: bool | None = None
    perspectives: bool | None = None
    buildings: bool | None = None
    style: Literal["satellite", "3d", "google3d", "opencities3d"] | None = None
    place_ids: list[int] | None = None

    @field_validator("name")
    @classmethod
    def _name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if not value:
            raise ValueError("Name darf nicht leer sein.")
        return value

    @field_validator("description")
    @classmethod
    def _strip(cls, value: str | None) -> str | None:
        return value.strip() if isinstance(value, str) else value


class GoogleKeyIn(BaseModel):
    api_key: str = Field(min_length=8, max_length=200)

    @field_validator("api_key")
    @classmethod
    def _key(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("API-Key darf nicht leer sein.")
        if not re.fullmatch(r"[A-Za-z0-9_\-]+", value):
            raise ValueError("API-Key enthält ungültige Zeichen.")
        return value


class GeocodeOut(BaseModel):
    results: list[dict]
    remote_error: bool = False


# ── Helfer ───────────────────────────────────────────────────────────────────

def _open() -> sqlite3.Connection:
    return db.connect()


def _fetch_show_detail(conn: sqlite3.Connection, show_id: int) -> dict | None:
    row = conn.execute("SELECT * FROM shows WHERE id = ?", (show_id,)).fetchone()
    if not row:
        return None
    places = db.get_show_places(conn, show_id)
    data = db.row_to_show(row, place_count=len(places))
    data["place_ids"] = [p["id"] for p in places]
    data["places"] = places
    return data


def _mask_key(key: str | None) -> str | None:
    if not key:
        return None
    return f"…{key[-4:]}" if len(key) > 4 else "…"


def _google_settings(conn: sqlite3.Connection) -> dict:
    key = db.get_meta(conn, GOOGLE_KEY_META)
    return {"configured": bool(key), "key_hint": _mask_key(key)}


def _clean_place_ids(conn: sqlite3.Connection, place_ids: list[int]) -> list[int]:
    seen: set[int] = set()
    ordered: list[int] = []
    for pid in place_ids:
        if pid in seen:
            continue
        seen.add(pid)
        ordered.append(pid)
    if not ordered:
        return []
    placeholders = ",".join("?" for _ in ordered)
    found = {
        r["id"] for r in conn.execute(
            f"SELECT id FROM places WHERE id IN ({placeholders})", ordered
        ).fetchall()
    }
    missing = [pid for pid in ordered if pid not in found]
    if missing:
        raise HTTPException(status_code=422, detail=f"Unbekannte Orte: {missing}")
    return ordered


# ── Health / Meta ────────────────────────────────────────────────────────────

@app.get("/health")
def health() -> dict:
    return {"status": "ok", "app": "weltblick", "version": APP_VERSION}


@app.get("/api/health")
def api_health() -> dict:
    return health()


@app.get("/api/meta")
def meta() -> dict:
    conn = _open()
    try:
        places = conn.execute("SELECT COUNT(*) AS c FROM places").fetchone()["c"]
        shows = conn.execute("SELECT COUNT(*) AS c FROM shows").fetchone()["c"]
        google_key = db.get_meta(conn, GOOGLE_KEY_META)
    finally:
        conn.close()
    return {
        "app": "weltblick",
        "version": APP_VERSION,
        "places": places,
        "shows": shows,
        "google3d_configured": bool(google_key),
    }


# ── Einstellungen (optionaler Google-3D-Zugang) ──────────────────────────────

@app.get("/api/settings")
def get_settings() -> dict:
    conn = _open()
    try:
        return {"google3d": _google_settings(conn)}
    finally:
        conn.close()


@app.put("/api/settings/google3d")
def set_google_settings(payload: GoogleKeyIn) -> dict:
    conn = _open()
    try:
        db.set_meta(conn, GOOGLE_KEY_META, payload.api_key)
        conn.commit()
        return {"google3d": _google_settings(conn)}
    finally:
        conn.close()


@app.delete("/api/settings/google3d")
def delete_google_settings() -> dict:
    conn = _open()
    try:
        db.delete_meta(conn, GOOGLE_KEY_META)
        conn.commit()
        return {"google3d": _google_settings(conn)}
    finally:
        conn.close()


@app.get("/api/categories")
def categories() -> list[dict]:
    conn = _open()
    try:
        counts = {
            r["category"]: r["c"]
            for r in conn.execute("SELECT category, COUNT(*) AS c FROM places GROUP BY category").fetchall()
        }
    finally:
        conn.close()
    return [{**c, "count": counts.get(c["key"], 0)} for c in CATEGORIES]


# ── Orte ─────────────────────────────────────────────────────────────────────

@app.get("/api/places")
def list_places(
    q: str = Query(default="", max_length=120),
    category: str = Query(default=""),
    source: str = Query(default=""),
) -> list[dict]:
    clauses: list[str] = []
    params: list = []
    if q.strip():
        like = f"%{q.strip()}%"
        clauses.append("(name LIKE ? COLLATE NOCASE OR country LIKE ? COLLATE NOCASE OR description LIKE ? COLLATE NOCASE)")
        params += [like, like, like]
    if category:
        clauses.append("category = ?")
        params.append(category)
    if source in ("catalog", "custom"):
        clauses.append("source = ?")
        params.append(source)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    conn = _open()
    try:
        rows = conn.execute(f"SELECT * FROM places {where} ORDER BY name COLLATE NOCASE ASC", params).fetchall()
    finally:
        conn.close()
    return [db.row_to_place(r) for r in rows]


@app.post("/api/places", status_code=201)
def create_place(payload: PlaceCreate) -> dict:
    conn = _open()
    try:
        slug = db.unique_slug(conn, "places", db.slugify(payload.name))
        cur = conn.execute(
            """INSERT INTO places (slug, name, country, category, lat, lng, zoom, pitch, bearing,
                                   description, source, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'custom', ?)""",
            (
                slug, payload.name, payload.country, payload.category, payload.lat, payload.lng,
                payload.zoom, payload.pitch, payload.bearing, payload.description, db.now_iso(),
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM places WHERE id = ?", (cur.lastrowid,)).fetchone()
    finally:
        conn.close()
    return db.row_to_place(row)


@app.patch("/api/places/{place_id}")
def update_place(place_id: int, payload: PlaceUpdate) -> dict:
    changes = payload.model_dump(exclude_unset=True, exclude_none=True)
    conn = _open()
    try:
        if not conn.execute("SELECT 1 FROM places WHERE id = ?", (place_id,)).fetchone():
            raise HTTPException(status_code=404, detail="Ort nicht gefunden.")
        if changes:
            sets = ", ".join(f"{key} = ?" for key in changes)
            conn.execute(f"UPDATE places SET {sets} WHERE id = ?", [*changes.values(), place_id])
            conn.commit()
        row = conn.execute("SELECT * FROM places WHERE id = ?", (place_id,)).fetchone()
    finally:
        conn.close()
    return db.row_to_place(row)


@app.delete("/api/places/{place_id}", status_code=204)
def delete_place(place_id: int) -> Response:
    conn = _open()
    try:
        cur = conn.execute("DELETE FROM places WHERE id = ?", (place_id,))
        conn.commit()
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Ort nicht gefunden.")
    finally:
        conn.close()
    return Response(status_code=204)


@app.post("/api/places/restore-catalog")
def restore_catalog() -> dict:
    conn = _open()
    try:
        added = db.insert_catalog(conn)
        conn.commit()
        total = conn.execute("SELECT COUNT(*) AS c FROM places WHERE source = 'catalog'").fetchone()["c"]
    finally:
        conn.close()
    return {"added": added, "catalog_total": total}


@app.post("/api/places/from-url")
async def place_from_url(payload: FromUrlIn) -> dict:
    try:
        return await geocode.resolve_google_url(payload.url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/geocode", response_model=GeocodeOut)
async def geocode_search(q: str = Query(min_length=1, max_length=160)) -> GeocodeOut:
    term = q.strip()
    if not term:
        return GeocodeOut(results=[], remote_error=False)
    conn = _open()
    try:
        like = f"%{term}%"
        rows = conn.execute(
            """SELECT * FROM places
               WHERE name LIKE ? COLLATE NOCASE OR country LIKE ? COLLATE NOCASE
                  OR description LIKE ? COLLATE NOCASE
               ORDER BY (name LIKE ?) DESC, name COLLATE NOCASE ASC LIMIT 5""",
            (like, like, like, f"{term}%"),
        ).fetchall()
    finally:
        conn.close()
    local = []
    for row in rows:
        place = db.row_to_place(row)
        place["source_label"] = "Katalog"
        local.append(place)

    remote: list[dict] = []
    remote_error = False
    try:
        remote = await geocode.search_nominatim(term)
    except Exception:  # noqa: BLE001 – Nominatim ist optional
        remote_error = True

    # Doppelte Treffer (gleiche Koordinaten) vermeiden
    seen = {(round(p["lat"], 2), round(p["lng"], 2)) for p in local}
    results = list(local)
    for item in remote:
        key = (round(item["lat"], 2), round(item["lng"], 2))
        if key in seen:
            continue
        seen.add(key)
        item = {**item, "source_label": "OpenStreetMap"}
        results.append(item)
    return GeocodeOut(results=results[:12], remote_error=remote_error)


# ── Shows ────────────────────────────────────────────────────────────────────

@app.get("/api/shows")
def list_shows() -> list[dict]:
    conn = _open()
    try:
        rows = conn.execute(
            """SELECT s.*, (SELECT COUNT(*) FROM show_places sp WHERE sp.show_id = s.id) AS place_count
               FROM shows s ORDER BY s.name COLLATE NOCASE ASC"""
        ).fetchall()
    finally:
        conn.close()
    return [db.row_to_show(r, place_count=r["place_count"]) for r in rows]


@app.post("/api/shows", status_code=201)
def create_show(payload: ShowCreate) -> dict:
    conn = _open()
    try:
        place_ids = _clean_place_ids(conn, payload.place_ids)
        slug = db.unique_slug(conn, "shows", db.slugify(payload.name, "show"))
        stamp = db.now_iso()
        cur = conn.execute(
            """INSERT INTO shows (slug, name, description, interval, transition, shuffle, motion,
                                  effect, terrain, labels, overlay, clock, perspectives, buildings,
                                  style, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                slug, payload.name, payload.description, payload.interval, payload.transition,
                int(payload.shuffle), payload.motion, payload.effect, int(payload.terrain),
                int(payload.labels), int(payload.overlay), int(payload.clock),
                int(payload.perspectives), int(payload.buildings), payload.style, stamp, stamp,
            ),
        )
        show_id = cur.lastrowid
        for pos, pid in enumerate(place_ids):
            conn.execute(
                "INSERT INTO show_places (show_id, place_id, position) VALUES (?, ?, ?)",
                (show_id, pid, pos),
            )
        conn.commit()
        detail = _fetch_show_detail(conn, show_id)
    finally:
        conn.close()
    return detail


@app.get("/api/shows/{show_id}")
def get_show(show_id: int) -> dict:
    conn = _open()
    try:
        detail = _fetch_show_detail(conn, show_id)
    finally:
        conn.close()
    if not detail:
        raise HTTPException(status_code=404, detail="Show nicht gefunden.")
    return detail


@app.patch("/api/shows/{show_id}")
def update_show(show_id: int, payload: ShowUpdate) -> dict:
    changes = payload.model_dump(exclude_unset=True, exclude_none=True)
    place_ids = changes.pop("place_ids", None)
    for key in ("shuffle", "terrain", "labels", "overlay", "clock", "perspectives", "buildings"):
        if key in changes and changes[key] is not None:
            changes[key] = int(bool(changes[key]))
    conn = _open()
    try:
        if not conn.execute("SELECT 1 FROM shows WHERE id = ?", (show_id,)).fetchone():
            raise HTTPException(status_code=404, detail="Show nicht gefunden.")
        if place_ids is not None:
            clean = _clean_place_ids(conn, place_ids)
            conn.execute("DELETE FROM show_places WHERE show_id = ?", (show_id,))
            for pos, pid in enumerate(clean):
                conn.execute(
                    "INSERT INTO show_places (show_id, place_id, position) VALUES (?, ?, ?)",
                    (show_id, pid, pos),
                )
        if changes:
            sets = ", ".join(f"{key} = ?" for key in changes)
            conn.execute(
                f"UPDATE shows SET {sets}, updated_at = ? WHERE id = ?",
                [*changes.values(), db.now_iso(), show_id],
            )
        elif place_ids is not None:
            conn.execute("UPDATE shows SET updated_at = ? WHERE id = ?", (db.now_iso(), show_id))
        conn.commit()
        detail = _fetch_show_detail(conn, show_id)
    finally:
        conn.close()
    return detail


@app.post("/api/shows/{show_id}/duplicate", status_code=201)
def duplicate_show(show_id: int) -> dict:
    conn = _open()
    try:
        row = conn.execute("SELECT * FROM shows WHERE id = ?", (show_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Show nicht gefunden.")
        name = f"{row['name']} (Kopie)"[:120]
        slug = db.unique_slug(conn, "shows", db.slugify(name, "show"))
        stamp = db.now_iso()
        cur = conn.execute(
            """INSERT INTO shows (slug, name, description, interval, transition, shuffle, motion,
                                  effect, terrain, labels, overlay, clock, perspectives, buildings,
                                  style, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                slug, name, row["description"], row["interval"], row["transition"], row["shuffle"],
                row["motion"], row["effect"], row["terrain"], row["labels"], row["overlay"],
                row["clock"], row["perspectives"], row["buildings"], row["style"], stamp, stamp,
            ),
        )
        new_id = cur.lastrowid
        members = conn.execute(
            "SELECT place_id, position FROM show_places WHERE show_id = ? ORDER BY position", (show_id,)
        ).fetchall()
        for member in members:
            conn.execute(
                "INSERT INTO show_places (show_id, place_id, position) VALUES (?, ?, ?)",
                (new_id, member["place_id"], member["position"]),
            )
        conn.commit()
        detail = _fetch_show_detail(conn, new_id)
    finally:
        conn.close()
    return detail


@app.delete("/api/shows/{show_id}", status_code=204)
def delete_show(show_id: int) -> Response:
    conn = _open()
    try:
        cur = conn.execute("DELETE FROM shows WHERE id = ?", (show_id,))
        conn.commit()
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Show nicht gefunden.")
    finally:
        conn.close()
    return Response(status_code=204)


@app.get("/api/show/{slug}")
def public_show(slug: str) -> dict:
    conn = _open()
    try:
        row = conn.execute("SELECT * FROM shows WHERE slug = ?", (slug,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Show nicht gefunden.")
        places = db.get_show_places(conn, row["id"])
        show = db.row_to_show(row, place_count=len(places))
        google_key = db.get_meta(conn, GOOGLE_KEY_META) if show.get("style") == "google3d" else None
    finally:
        conn.close()
    payload = {
        "show": show,
        "places": places,
        "version": APP_VERSION,
        "server_time": db.now_iso(),
        "categories": CATEGORIES,
    }
    if show.get("style") == "google3d":
        # Der Key wird nur für Shows im Google-3D-Stil ausgeliefert, damit der
        # Browser die Kacheln direkt bei Google anfordern kann.
        payload["google3d"] = {"api_key": google_key or None}
    return payload


# ── Statische Dateien / PWA / SPA-Fallback ───────────────────────────────────

_NO_CACHE = {"Cache-Control": "no-cache, no-store, must-revalidate"}
_LONG_CACHE = {"Cache-Control": "public, max-age=31536000, immutable"}
_MEDIA_TYPES = {
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".glb": "model/gltf-binary",
}


def _dist_file(relative: str) -> Path | None:
    try:
        root = FRONTEND_DIST.resolve()
        target = (root / relative).resolve()
        target.relative_to(root)
    except (OSError, ValueError):
        return None
    return target if target.is_file() else None


def _serve(relative: str, headers: dict | None = None, status_code: int = 200) -> Response:
    target = _dist_file(relative)
    if target is None:
        raise HTTPException(status_code=404, detail="Datei nicht gefunden.")
    media = _MEDIA_TYPES.get(target.suffix.lower()) or mimetypes.guess_type(str(target))[0] or "application/octet-stream"
    return FileResponse(str(target), media_type=media, headers=headers, status_code=status_code)


@app.get("/manifest.webmanifest")
def manifest() -> Response:
    return _serve("manifest.webmanifest", _NO_CACHE)


@app.get("/sw.js")
def service_worker() -> Response:
    return _serve("sw.js", _NO_CACHE)


@app.get("/favicon.ico")
def favicon_ico() -> Response:
    target = _dist_file("favicon.ico")
    if target:
        return _serve("favicon.ico", {"Cache-Control": "public, max-age=86400"})
    return _serve("favicon.svg", {"Cache-Control": "public, max-age=86400"})


@app.get("/icons/{name}")
def icon(name: str) -> Response:
    return _serve(f"icons/{name}", {"Cache-Control": "public, max-age=86400"})


@app.get("/models/{name}")
def model_file(name: str) -> Response:
    return _serve(f"models/{name}", {"Cache-Control": "public, max-age=3600"})


@app.get("/assets/{name}")
def asset(name: str) -> Response:
    return _serve(f"assets/{name}", _LONG_CACHE)


@app.get("/{full_path:path}")
def spa(full_path: str) -> Response:
    if full_path.startswith("api/") or full_path == "api":
        return JSONResponse({"detail": "Not Found"}, status_code=404)
    if full_path:
        target = _dist_file(full_path)
        if target is not None:
            headers = _LONG_CACHE if full_path.startswith("assets/") else {"Cache-Control": "public, max-age=3600"}
            media = _MEDIA_TYPES.get(target.suffix.lower()) or mimetypes.guess_type(str(target))[0] or "application/octet-stream"
            return FileResponse(str(target), media_type=media, headers=headers)
        # Fehlende Dateien (z. B. /models/foo.glb) nicht als SPA-HTML ausliefern
        if Path(full_path).suffix:
            return JSONResponse({"detail": "Datei nicht gefunden."}, status_code=404)
    index = _dist_file("index.html")
    if index is None:
        return JSONResponse(
            {"detail": "Frontend noch nicht gebaut (npm run build fehlt).", "version": APP_VERSION},
            status_code=503,
        )
    return FileResponse(str(index), media_type="text/html; charset=utf-8", headers=_NO_CACHE)
