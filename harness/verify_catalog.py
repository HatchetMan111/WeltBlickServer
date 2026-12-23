#!/usr/bin/env python3
"""Prüft die Katalog-Koordinaten grob gegen OpenStreetMap (Nominatim).

Aufruf:  python3 harness/verify_catalog.py [--limit N]
Nur ein Entwicklungswerkzeug – nicht Teil der Laufzeit.
"""
from __future__ import annotations

import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "app" / "backend"))

from catalog import PLACES  # noqa: E402


def fetch(url: str) -> list:
    req = urllib.request.Request(url, headers={"User-Agent": "WeltBlickCatalogCheck/1.0"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


def main() -> int:
    limit = len(PLACES)
    if "--limit" in sys.argv:
        limit = int(sys.argv[sys.argv.index("--limit") + 1])
    suspicious = []
    for i, place in enumerate(PLACES[:limit], 1):
        q = f"{place['name']}, {place['country']}" if place["country"] else place["name"]
        url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(
            {"q": q, "format": "jsonv2", "limit": 1, "accept-language": "de"}
        )
        try:
            rows = fetch(url)
        except Exception as exc:  # noqa: BLE001
            print(f"[{i:02d}] {place['name']}: Fehler {exc}")
            time.sleep(1.2)
            continue
        time.sleep(1.2)
        if not rows:
            print(f"[{i:02d}] {place['name']}: kein Treffer")
            suspicious.append(place["slug"])
            continue
        lat, lon = float(rows[0]["lat"]), float(rows[0]["lon"])
        dlat = (place["lat"] - lat) * 111.0
        dlng = (place["lng"] - lon) * 111.0 * max(0.2, abs(__import__("math").cos(__import__("math").radians(place["lat"]))))
        dist = (dlat**2 + dlng**2) ** 0.5
        flag = "" if dist < 25 else "  <-- PRÜFEN"
        if dist >= 25:
            suspicious.append(place["slug"])
        print(f"[{i:02d}] {place['name']}: {dist:.1f} km Abweichung (OSM {lat:.4f},{lon:.4f}){flag}")
    print("\nVerdächtig:", ", ".join(suspicious) or "keine")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
