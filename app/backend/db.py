"""SQLite-Schicht für WeltBlick: Schema, Seeding, CRUD-Helfer."""

from __future__ import annotations

import os
import re
import sqlite3
import unicodedata
from datetime import datetime, timezone
from pathlib import Path

from catalog import CATEGORY_KEYS, DEFAULT_SHOWS, DEFAULT_SHOWS_VERSION, PLACES

BASE_DIR = Path(__file__).resolve().parents[2]
DB_PATH = Path(os.environ.get("WELTBLICK_DB", str(BASE_DIR / "data" / "weltblick.db")))


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def connect() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH), timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


SCHEMA = """
CREATE TABLE IF NOT EXISTS places (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    slug        TEXT NOT NULL UNIQUE,
    name        TEXT NOT NULL,
    country     TEXT NOT NULL DEFAULT '',
    category    TEXT NOT NULL DEFAULT 'eigene',
    lat         REAL NOT NULL,
    lng         REAL NOT NULL,
    zoom        REAL NOT NULL DEFAULT 12.5,
    pitch       REAL NOT NULL DEFAULT 55,
    bearing     REAL NOT NULL DEFAULT 0,
    description TEXT NOT NULL DEFAULT '',
    source      TEXT NOT NULL DEFAULT 'custom',
    created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shows (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    slug        TEXT NOT NULL UNIQUE,
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    interval    INTEGER NOT NULL DEFAULT 20,
    transition  REAL NOT NULL DEFAULT 2.0,
    shuffle     INTEGER NOT NULL DEFAULT 0,
    motion      TEXT NOT NULL DEFAULT 'orbit',
    effect      TEXT NOT NULL DEFAULT 'fade',
    terrain     INTEGER NOT NULL DEFAULT 1,
    labels      INTEGER NOT NULL DEFAULT 0,
    overlay     INTEGER NOT NULL DEFAULT 1,
    clock       INTEGER NOT NULL DEFAULT 1,
    perspectives INTEGER NOT NULL DEFAULT 1,
    buildings   INTEGER NOT NULL DEFAULT 1,
    style       TEXT NOT NULL DEFAULT 'satellite',
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS show_places (
    show_id  INTEGER NOT NULL REFERENCES shows(id) ON DELETE CASCADE,
    place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    PRIMARY KEY (show_id, place_id)
);

CREATE INDEX IF NOT EXISTS idx_show_places_show ON show_places(show_id, position);
"""

UMLAUTS = {"ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss", "Ä": "ae", "Ö": "oe", "Ü": "ue"}

# Frühere Standard-Intervalle (v2) → neue, etwas längere Werte (v3).
DEFAULT_INTERVAL_UPGRADE_V2_V3 = {
    "weltreise": (45, 60),
    "naturwunder": (40, 55),
    "staedte-der-welt": (45, 60),
    "geschichte-entdecken": (45, 60),
    "kuesten-der-welt": (45, 60),
    "berge-und-vulkane": (45, 60),
    "wahrzeichen-der-welt": (45, 60),
    "wueste-und-eis": (40, 55),
    "wasserwelten": (40, 55),
    "ganzer-planet": (30, 45),
}


def slugify(value: str, fallback: str = "ort") -> str:
    value = "".join(UMLAUTS.get(ch, ch) for ch in value.strip())
    value = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode("ascii")
    value = re.sub(r"[^a-zA-Z0-9]+", "-", value).strip("-").lower()
    value = re.sub(r"-{2,}", "-", value)[:60].strip("-")
    return value or fallback


def init_db() -> None:
    conn = connect()
    try:
        conn.execute("PRAGMA journal_mode = WAL")
        conn.executescript(SCHEMA)
        # Migrationen: neue Spalten in bestehenden Datenbanken ergänzen
        columns = {r["name"] for r in conn.execute("PRAGMA table_info(shows)").fetchall()}
        if "perspectives" not in columns:
            conn.execute("ALTER TABLE shows ADD COLUMN perspectives INTEGER NOT NULL DEFAULT 1")
        if "buildings" not in columns:
            conn.execute("ALTER TABLE shows ADD COLUMN buildings INTEGER NOT NULL DEFAULT 1")
        if "style" not in columns:
            conn.execute("ALTER TABLE shows ADD COLUMN style TEXT NOT NULL DEFAULT 'satellite'")
        conn.commit()

        place_count = conn.execute("SELECT COUNT(*) AS c FROM places").fetchone()["c"]
        if place_count == 0:
            insert_catalog(conn)

        show_count = conn.execute("SELECT COUNT(*) AS c FROM shows").fetchone()["c"]
        shown_version = conn.execute(
            "SELECT value FROM meta WHERE key = 'default_shows_version'"
        ).fetchone()
        if show_count == 0:
            seed_default_shows(conn)
            set_meta(conn, "default_shows_version", DEFAULT_SHOWS_VERSION)
        elif not shown_version or shown_version["value"] != DEFAULT_SHOWS_VERSION:
            # Einmalige Ergänzung neuer Beispiel-Shows bei bestehenden Installationen
            seed_default_shows(conn, only_missing=True)
            if shown_version and shown_version["value"] == "v2":
                # v2 → v3: unveränderte Standard-Shows bekommen etwas mehr Zeit pro Ort.
                # Eigene Intervalle (vom Nutzer geändert) bleiben unangetastet.
                for slug, (old_interval, new_interval) in DEFAULT_INTERVAL_UPGRADE_V2_V3.items():
                    conn.execute(
                        "UPDATE shows SET interval = ?, updated_at = ? WHERE slug = ? AND interval = ?",
                        (new_interval, now_iso(), slug, old_interval),
                    )
            set_meta(conn, "default_shows_version", DEFAULT_SHOWS_VERSION)
        conn.commit()
    finally:
        conn.close()


def insert_catalog(conn: sqlite3.Connection) -> int:
    added = 0
    stamp = now_iso()
    for place in PLACES:
        exists = conn.execute("SELECT 1 FROM places WHERE slug = ?", (place["slug"],)).fetchone()
        if exists:
            continue
        conn.execute(
            """INSERT INTO places (slug, name, country, category, lat, lng, zoom, pitch, bearing,
                                   description, source, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'catalog', ?)""",
            (
                place["slug"], place["name"], place["country"], place["category"],
                place["lat"], place["lng"], place["zoom"], place["pitch"],
                place["bearing"], place["description"], stamp,
            ),
        )
        added += 1
    return added


def set_meta(conn: sqlite3.Connection, key: str, value: str) -> None:
    conn.execute(
        "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (key, value),
    )


def get_meta(conn: sqlite3.Connection, key: str) -> str | None:
    row = conn.execute("SELECT value FROM meta WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else None


def delete_meta(conn: sqlite3.Connection, key: str) -> None:
    conn.execute("DELETE FROM meta WHERE key = ?", (key,))


def seed_default_shows(conn: sqlite3.Connection, only_missing: bool = False) -> None:
    stamp = now_iso()
    for show in DEFAULT_SHOWS:
        if only_missing and conn.execute("SELECT 1 FROM shows WHERE slug = ?", (show["slug"],)).fetchone():
            continue
        cur = conn.execute(
            """INSERT INTO shows (slug, name, description, interval, transition, shuffle,
                                  motion, effect, terrain, labels, overlay, clock, perspectives,
                                  buildings, style, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                show["slug"], show["name"], show["description"], show["interval"],
                show["transition"], show["shuffle"], show["motion"], show["effect"],
                show["terrain"], show["labels"], show["overlay"], show["clock"],
                show.get("perspectives", 1), show.get("buildings", 1),
                show.get("style", "satellite"), stamp, stamp,
            ),
        )
        show_id = cur.lastrowid
        for pos, slug in enumerate(show["places"]):
            row = conn.execute("SELECT id FROM places WHERE slug = ?", (slug,)).fetchone()
            if row:
                conn.execute(
                    "INSERT OR IGNORE INTO show_places (show_id, place_id, position) VALUES (?, ?, ?)",
                    (show_id, row["id"], pos),
                )


def unique_slug(conn: sqlite3.Connection, table: str, base: str) -> str:
    assert table in ("places", "shows")
    slug = base or "eintrag"
    candidate = slug
    n = 2
    while conn.execute(f"SELECT 1 FROM {table} WHERE slug = ?", (candidate,)).fetchone():
        candidate = f"{slug}-{n}"
        n += 1
    return candidate


def row_to_place(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "slug": row["slug"],
        "name": row["name"],
        "country": row["country"],
        "category": row["category"],
        "lat": row["lat"],
        "lng": row["lng"],
        "zoom": row["zoom"],
        "pitch": row["pitch"],
        "bearing": row["bearing"],
        "description": row["description"],
        "source": row["source"],
        "created_at": row["created_at"],
    }


def row_to_show(row: sqlite3.Row, place_count: int | None = None) -> dict:
    data = {
        "id": row["id"],
        "slug": row["slug"],
        "name": row["name"],
        "description": row["description"],
        "interval": row["interval"],
        "transition": row["transition"],
        "shuffle": bool(row["shuffle"]),
        "motion": row["motion"],
        "effect": row["effect"],
        "terrain": bool(row["terrain"]),
        "labels": bool(row["labels"]),
        "overlay": bool(row["overlay"]),
        "clock": bool(row["clock"]),
        "perspectives": bool(row["perspectives"]) if "perspectives" in row.keys() else True,
        "buildings": bool(row["buildings"]) if "buildings" in row.keys() else True,
        "style": row["style"] if "style" in row.keys() else "satellite",
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }
    if place_count is not None:
        data["place_count"] = place_count
    return data


def get_show_places(conn: sqlite3.Connection, show_id: int) -> list[dict]:
    rows = conn.execute(
        """SELECT p.* FROM show_places sp
           JOIN places p ON p.id = sp.place_id
           WHERE sp.show_id = ?
           ORDER BY sp.position ASC, p.id ASC""",
        (show_id,),
    ).fetchall()
    return [row_to_place(r) for r in rows]


def validate_category(category: str) -> str:
    return category if category in CATEGORY_KEYS else "eigene"
