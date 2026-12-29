"""Google-Maps-Links auflösen und Nominatim-Suche (OSM) mit Cache."""

from __future__ import annotations

import re
import time
from typing import Any
from urllib.parse import parse_qs, unquote, urljoin, urlsplit

import httpx

USER_AGENT = "WeltBlick/1.0 (self-hosted art installation; +https://github.com/HatchetMan111)"
NOMINATIM = "https://nominatim.openstreetmap.org"
TIMEOUT = httpx.Timeout(10.0, connect=5.0)

# Hosts, die als Google-Maps-Ziele akzeptiert und weiterverfolgt werden.
_GOOGLE_HOST = re.compile(r"^(?:(?:www|maps|consent)\.)?google\.[a-z]{2,3}(?:\.[a-z]{2})?$", re.I)
_SHORT_HOSTS = {"maps.app.goo.gl", "goo.gl"}

# Koordinaten-Muster in Google-Maps-URLs (in Prioritätsreihenfolge).
_PIN_RE = re.compile(r"!3d(-?\d{1,2}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)")
_AT_RE = re.compile(r"/@(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)")
_QUERY_RE = re.compile(r"[?&](?:q|ll|query|center|destination)=(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)")
_GEO_RE = re.compile(r"^geo:(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)")
_PLAIN_COORD_RE = re.compile(r"^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,;]\s*(-?\d{1,3}(?:\.\d+)?)\s*$")
_PLACE_NAME_RE = re.compile(r"/(?:maps/)?(?:place|search)/([^/@]+)")

_CACHE: dict[str, tuple[float, Any]] = {}
_CACHE_TTL = 3600.0


def _cache_get(key: str) -> Any | None:
    hit = _CACHE.get(key)
    if hit and time.time() - hit[0] < _CACHE_TTL:
        return hit[1]
    return None


def _cache_set(key: str, value: Any) -> None:
    if len(_CACHE) > 500:
        _CACHE.clear()
    _CACHE[key] = (time.time(), value)


def is_allowed_host(url: str) -> bool:
    try:
        host = (urlsplit(url).hostname or "").lower()
    except ValueError:
        return False
    if not host:
        return False
    return host in _SHORT_HOSTS or host in {"google.com", "maps.google.com"} or bool(_GOOGLE_HOST.match(host))


def is_short_host(url: str) -> bool:
    try:
        host = (urlsplit(url).hostname or "").lower()
    except ValueError:
        return False
    return host in _SHORT_HOSTS or host in {"goo.gl"}


def _valid_coords(lat: float, lng: float) -> bool:
    return -90.0 <= lat <= 90.0 and -180.0 <= lng <= 180.0 and not (lat == 0.0 and lng == 0.0)


def parse_coordinates(text: str) -> tuple[float, float] | None:
    """Findet Koordinaten in Google-Maps-URLs oder in reinen Koordinaten-Eingaben."""
    decoded = unquote(text)
    for pattern in (_PIN_RE, _AT_RE, _QUERY_RE, _GEO_RE):
        for match in pattern.finditer(decoded):
            lat, lng = float(match.group(1)), float(match.group(2))
            if _valid_coords(lat, lng):
                return lat, lng
    m = _PLAIN_COORD_RE.match(decoded)
    if m:
        lat, lng = float(m.group(1)), float(m.group(2))
        if _valid_coords(lat, lng):
            return lat, lng
    return None


def parse_place_name(url: str) -> str:
    """Liest den Ortsnamen aus einer Google-Maps-URL (falls vorhanden)."""
    m = _PLACE_NAME_RE.search(url)
    if not m:
        return ""
    raw = m.group(1)
    # data=-Teile abschneiden
    raw = raw.split("data=")[0]
    name = unquote(raw.replace("+", " ")).strip().strip(",")
    if not name or _PLAIN_COORD_RE.match(name):
        return ""
    # „Name, Straße 1“-Zusätze behutsam kürzen
    if len(name) > 90:
        name = name[:90].rsplit(" ", 1)[0].strip()
    return name


def _candidate(lat: float, lng: float, name: str = "", country: str = "", **extra: Any) -> dict:
    data = {
        "name": name or "Eigener Ort",
        "country": country,
        "category": "eigene",
        "lat": round(lat, 6),
        "lng": round(lng, 6),
        "zoom": 13.0,
        "pitch": 55.0,
        "bearing": 0.0,
        "description": "",
        "source": "custom",
    }
    data.update(extra)
    return data


async def _nominatim_reverse(lat: float, lng: float) -> dict | None:
    key = f"rev:{lat:.4f},{lng:.4f}"
    cached = _cache_get(key)
    if cached is not None:
        return cached
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT, headers={"User-Agent": USER_AGENT}) as client:
            resp = await client.get(
                f"{NOMINATIM}/reverse",
                params={"lat": lat, "lon": lng, "format": "jsonv2", "addressdetails": 1, "accept-language": "de"},
            )
            resp.raise_for_status()
            data = resp.json()
    except (httpx.HTTPError, ValueError):
        return None
    if not isinstance(data, dict) or data.get("error"):
        return None
    address = data.get("address") or {}
    country = address.get("country") or ""
    name = data.get("name") or ""
    if not name:
        display = (data.get("display_name") or "").split(",")[0].strip()
        name = display
    result = {"name": name, "country": country, "display_name": data.get("display_name") or ""}
    _cache_set(key, result)
    return result


async def search_nominatim(query: str, limit: int = 6) -> list[dict]:
    q = query.strip()
    if len(q) < 2:
        return []
    key = f"search:{q.lower()}:{limit}"
    cached = _cache_get(key)
    if cached is not None:
        return cached
    # Fehler absichtlich weiterreichen: der Endpunkt meldet remote_error,
    # damit die Verwaltung zwischen „kein Treffer“ und „OSM nicht erreichbar“ unterscheiden kann.
    async with httpx.AsyncClient(timeout=TIMEOUT, headers={"User-Agent": USER_AGENT}) as client:
        resp = await client.get(
            f"{NOMINATIM}/search",
            params={
                "q": q, "format": "jsonv2", "addressdetails": 1, "limit": limit,
                "accept-language": "de", "featuretype": "settlement,landmark",
            },
        )
        resp.raise_for_status()
        rows = resp.json()
    results: list[dict] = []
    if not isinstance(rows, list):
        return results
    for row in rows:
        try:
            lat, lng = float(row["lat"]), float(row["lon"])
        except (KeyError, TypeError, ValueError):
            continue
        if not _valid_coords(lat, lng):
            continue
        address = row.get("address") or {}
        name = row.get("name") or (row.get("display_name") or "").split(",")[0].strip()
        results.append({
            "name": name[:90],
            "country": address.get("country") or "",
            "display_name": row.get("display_name") or "",
            "lat": round(lat, 6),
            "lng": round(lng, 6),
            "zoom": 13.0,
            "pitch": 55.0,
            "bearing": 0.0,
            "category": "eigene",
            "description": "",
            "source": "osm",
        })
    _cache_set(key, results)
    return results


async def resolve_google_url(raw_url: str) -> dict:
    """Löst einen Google-Maps-Link (auch Kurzlink) zu einem Ortsvorschlag auf.

    Wirft ValueError mit einer verständlichen Meldung, wenn kein Link oder keine
    Koordinate erkennbar ist. Es werden nur Google-Hosts kontaktiert (kein SSRF).
    """
    text = (raw_url or "").strip()
    if not text:
        raise ValueError("Bitte einen Google-Maps-Link oder Koordinaten angeben.")

    # Reine Koordinateneingabe: „48.8584, 2.2945“
    plain = _PLAIN_COORD_RE.match(text)
    if plain:
        lat, lng = float(plain.group(1)), float(plain.group(2))
        if not _valid_coords(lat, lng):
            raise ValueError("Die Koordinaten liegen außerhalb der gültigen Bereiche.")
        geo = await _nominatim_reverse(lat, lng)
        return _candidate(lat, lng, name=(geo or {}).get("name", ""), country=(geo or {}).get("country", ""))

    if not re.match(r"^https?://", text, re.I):
        if re.match(r"^(?:www\.|maps\.)?google\.", text, re.I) or text.startswith(("maps.app.goo.gl/", "goo.gl/")):
            text = "https://" + text
        else:
            raise ValueError("Das ist kein Google-Maps-Link. Link aus Google Maps kopieren oder Koordinaten eingeben.")

    visited = [text]
    current = text
    if not is_allowed_host(current):
        raise ValueError("Nur Google-Maps-Links werden unterstützt.")

    headers = {
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36",
        "Accept-Language": "de-DE,de;q=0.9,en;q=0.7",
    }
    # Volle Links enthalten die Koordinaten meist direkt – dann keine Netzanfrage nötig.
    if parse_coordinates(text) is None:
        try:
            async with httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=False, headers=headers) as client:
                for _ in range(6):
                    if parse_coordinates(current) is not None:
                        break
                    if not is_allowed_host(current):
                        break
                    if not is_short_host(current) and "/maps" in urlspath(current):
                        break  # Ziel-URL erreicht, keine weitere Anfrage nötig
                    resp = await client.get(current)
                    location = resp.headers.get("location")
                    if not location:
                        break
                    current = urljoin(current, location)
                    visited.append(current)
        except httpx.HTTPError:
            # Netzproblem: falls die Kurz-URL schon Koordinaten enthielt, wird das unten geprüft.
            pass

    coords = None
    for url in visited:
        coords = parse_coordinates(url)
        if coords:
            break
    if not coords:
        raise ValueError(
            "Keine Koordinaten im Link gefunden. In Google Maps einen Ort öffnen, „Teilen“ → „Link kopieren“ "
            "und den vollständigen Link (z. B. https://www.google.com/maps/place/…/@48.8584,2.2945,17z) einfügen."
        )

    lat, lng = coords
    name = ""
    for url in reversed(visited):
        name = parse_place_name(url)
        if name:
            break
    geo = await _nominatim_reverse(lat, lng)
    if not name and geo:
        name = geo.get("name", "")
    country = (geo or {}).get("country", "")
    return _candidate(lat, lng, name=name, country=country)


def urlspath(url: str) -> str:
    try:
        return urlsplit(url).path or ""
    except ValueError:
        return ""
