#!/usr/bin/env python3
"""UI-, PWA- und Funktionsprüfung für WeltBlick (Playwright, Chromium).

Aufruf:
    python3 harness/ui_check.py [--base http://127.0.0.1:8000] [--shots /tmp/weltblick-ui-shots]

Prüft:
  * Mobile (320–430 px) und Desktop (768–1920 px): kein horizontales Scrollen,
    keine Überläufer, Inputs ≥ 16 px, Touch-Ziele ≥ 40 px, Fokus sichtbar.
  * PWA: Manifest, Icons, Service Worker, Offline-Shell + klare Offline-Meldung.
  * Show-Seite: MapLibre-Canvas, Satellit + 3D-Terrain-Kacheln, Auto-Wechsel,
    Pause/Weiter, Weiter/Zurück, Overlay-Toggle, Tastatur.
  * Admin-Abläufe: Ort anlegen/bearbeiten/löschen, Show anlegen, Orte wählen,
    Intervall setzen, speichern, öffentliche Show prüfen, Show löschen.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import time
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

try:
    from PIL import Image, ImageStat
except ImportError:  # optionale Bildanalyse (Regressionstests für Terrain/3D-Modell)
    Image = ImageStat = None

CHROME_ARGS = [
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
]

MOBILE_WIDTHS = [320, 360, 375, 390, 414, 430]
DESKTOP_WIDTHS = [768, 1024, 1280, 1440, 1920]

passed = 0
failed = 0
failures: list[str] = []


def check(name: str, condition: bool, detail: str = "") -> bool:
    global passed, failed
    if condition:
        passed += 1
        print(f"PASS: {name}")
        return True
    failed += 1
    failures.append(f"{name} {detail}".strip())
    print(f"FAIL: {name}{(' – ' + detail) if detail else ''}")
    return False


def wait_settled(page, ms: int = 300):
    page.wait_for_timeout(ms)


def page_metrics(page) -> dict:
    return page.evaluate(
        """() => {
          const de = document.documentElement;
          const body = document.body;
          return {
            scrollWidth: de.scrollWidth,
            innerWidth: window.innerWidth,
            bodyScrollWidth: body.scrollWidth,
            overflowX: getComputedStyle(de).overflowX,
            bodyOverflowX: getComputedStyle(body).overflowX,
            overscrollX: getComputedStyle(de).overscrollBehaviorX,
            bodyOverscrollX: getComputedStyle(body).overscrollBehaviorX,
          };
        }"""
    )


def outlier_elements(page) -> list[dict]:
    return page.evaluate(
        """() => {
          const iw = window.innerWidth;
          const bad = [];
          for (const el of document.querySelectorAll('body *')) {
            const style = getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden' || style.position === 'fixed') continue;
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 && rect.height === 0) continue;
            if (rect.right > iw + 0.5 || rect.left < -0.5) {
              let p = el.parentElement, allowed = false;
              while (p && p !== document.body) {
                const ps = getComputedStyle(p);
                if (ps.overflowX === 'auto' || ps.overflowX === 'scroll' || ps.overflowX === 'hidden' || ps.overflowX === 'clip') {
                  allowed = true;
                  break;
                }
                p = p.parentElement;
              }
              if (!allowed) {
                bad.push({tag: el.tagName, cls: String(el.className).slice(0, 60), left: Math.round(rect.left), right: Math.round(rect.right)});
              }
            }
          }
          return bad.slice(0, 8);
        }"""
    )


def small_font_inputs(page) -> list[dict]:
    return page.evaluate(
        """() => {
          const bad = [];
          for (const el of document.querySelectorAll('input, select, textarea')) {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            const fs = parseFloat(getComputedStyle(el).fontSize);
            if (fs < 16) bad.push({tag: el.tagName, type: el.type, cls: String(el.className).slice(0, 50), fs});
          }
          return bad;
        }"""
    )


def small_touch_targets(page) -> list[dict]:
    return page.evaluate(
        """() => {
          const bad = [];
          for (const el of document.querySelectorAll('button, a, [role="switch"], [role="button"]')) {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            const style = getComputedStyle(el);
            if (style.visibility === 'hidden' || style.display === 'none') continue;
            if (r.width < 40 || r.height < 40) {
              bad.push({tag: el.tagName, cls: String(el.className).slice(0, 50), text: (el.innerText || '').slice(0, 24), w: Math.round(r.width), h: Math.round(r.height)});
            }
          }
          return bad.slice(0, 12);
        }"""
    )


def run_layout_checks(browser, base: str, shots: Path):
    routes = [("dashboard", "/"), ("orte", "/orte"), ("shows", "/shows"), ("editor", "/shows/1")]

    # Mobile
    for width in MOBILE_WIDTHS:
        ctx = browser.new_context(
            viewport={"width": width, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=3
        )
        page = ctx.new_page()
        console_errors: list[str] = []
        page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: console_errors.append(str(e)))
        for name, path in routes:
            page.goto(base + path, wait_until="networkidle")
            wait_settled(page, 250)
            m = page_metrics(page)
            check(f"mobile {width}px {name}: kein horizontales Scrollen",
                  m["scrollWidth"] <= m["innerWidth"] and m["bodyScrollWidth"] <= m["innerWidth"],
                  json.dumps(m))
            page.evaluate("window.scrollTo(200, 0)")
            check(f"mobile {width}px {name}: scrollX bleibt 0", page.evaluate("window.scrollX") == 0)
            if width in (320, 390):
                check(f"mobile {width}px {name}: overflow-x clip + overscroll none",
                      m["overflowX"] == "clip" and m["bodyOverflowX"] == "clip" and m["overscrollX"] == "none",
                      json.dumps(m))
            outliers = outlier_elements(page)
            check(f"mobile {width}px {name}: keine Überläufer", len(outliers) == 0, json.dumps(outliers, ensure_ascii=False))
            fonts = small_font_inputs(page)
            check(f"mobile {width}px {name}: Inputs ≥ 16px", len(fonts) == 0, json.dumps(fonts))
            targets = small_touch_targets(page)
            check(f"mobile {width}px {name}: Touch-Ziele ≥ 40px", len(targets) == 0, json.dumps(targets, ensure_ascii=False))
            if width in (320, 390):
                page.screenshot(path=str(shots / f"mobile-{width}-{name}.png"))
        check(f"mobile {width}px: keine JS/Konsolen-Fehler", len(console_errors) == 0, "; ".join(console_errors[:3]))
        # Modal auf Mobile
        page.goto(base + "/orte", wait_until="networkidle")
        page.get_by_role("button", name="Ort hinzufügen").first.click()
        wait_settled(page, 400)
        m = page_metrics(page)
        check(f"mobile {width}px modal: kein horizontales Scrollen", m["scrollWidth"] <= m["innerWidth"], json.dumps(m))
        fonts = small_font_inputs(page)
        check(f"mobile {width}px modal: Inputs ≥ 16px", len(fonts) == 0, json.dumps(fonts))
        if width in (320, 390):
            page.screenshot(path=str(shots / f"mobile-{width}-modal.png"))
        ctx.close()

    # Desktop / Tablet
    for width in DESKTOP_WIDTHS:
        ctx = browser.new_context(viewport={"width": width, "height": 900})
        page = ctx.new_page()
        console_errors = []
        page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: console_errors.append(str(e)))
        for name, path in routes:
            page.goto(base + path, wait_until="networkidle")
            wait_settled(page, 250)
            m = page_metrics(page)
            check(f"desktop {width}px {name}: kein horizontales Scrollen",
                  m["scrollWidth"] <= m["innerWidth"] and m["bodyScrollWidth"] <= m["innerWidth"],
                  json.dumps(m))
            outliers = outlier_elements(page)
            check(f"desktop {width}px {name}: keine Überläufer", len(outliers) == 0, json.dumps(outliers, ensure_ascii=False))
            if width in (1280, 1440, 1920):
                page.screenshot(path=str(shots / f"desktop-{width}-{name}.png"))
        # Fokus sichtbar (Tab-Navigation)
        page.goto(base + "/", wait_until="networkidle")
        page.keyboard.press("Tab")
        page.keyboard.press("Tab")
        page.keyboard.press("Tab")
        focus_ok = page.evaluate(
            """() => {
              const el = document.activeElement;
              if (!el || el === document.body) return {ok: false, why: 'kein Fokus'};
              const st = getComputedStyle(el);
              const visible = (st.outlineStyle !== 'none' && parseFloat(st.outlineWidth) > 0)
                || (st.boxShadow && st.boxShadow !== 'none');
              return {ok: visible, tag: el.tagName, cls: String(el.className), outline: st.outlineStyle + ' ' + st.outlineWidth};
            }"""
        )
        check(f"desktop {width}px: Fokus sichtbar", focus_ok["ok"], json.dumps(focus_ok))
        check(f"desktop {width}px: keine JS/Konsolen-Fehler", len(console_errors) == 0, "; ".join(console_errors[:3]))
        ctx.close()


def run_pwa_checks(browser, base: str):
    # HTTP-basierte PWA-Bausteine
    ctx = browser.new_context(viewport={"width": 1280, "height": 900})
    page = ctx.new_page()
    page.goto(base + "/", wait_until="networkidle")
    manifest = page.evaluate(
        """async () => {
          const link = document.querySelector('link[rel="manifest"]');
          if (!link) return {ok: false, why: 'kein Manifest-Link'};
          const resp = await fetch(link.href);
          const data = await resp.json();
          const icons = await Promise.all((data.icons || []).map(async (icon) => {
            const r = await fetch(icon.src);
            const blob = await r.blob();
            const url = URL.createObjectURL(blob);
            const img = new Image();
            await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
            return {src: icon.src, status: r.status, w: img.naturalWidth, h: img.naturalHeight, sizes: icon.sizes, purpose: icon.purpose || 'any'};
          }));
          return {
            ok: true, name: data.name, short_name: data.short_name, start_url: data.start_url,
            display: data.display, theme_color: data.theme_color, background_color: data.background_color,
            icons, status: resp.status,
          };
        }"""
    )
    check("PWA: Manifest-Link + fetch 200", manifest.get("ok") and manifest.get("status") == 200, json.dumps(manifest)[:300])
    check("PWA: Manifest-Pflichtfelder", bool(manifest.get("name") and manifest.get("short_name") and manifest.get("start_url")
          and manifest.get("display") == "standalone" and manifest.get("theme_color") and manifest.get("background_color")),
          json.dumps(manifest)[:300])
    icons = manifest.get("icons", [])
    check("PWA: Icons 192 + 512 + maskable", any(i["sizes"] == "192x192" for i in icons) and any(i["sizes"] == "512x512" and i["purpose"] != "maskable" for i in icons)
          and any(i["purpose"] == "maskable" and i["sizes"] == "512x512" for i in icons), json.dumps(icons))
    check("PWA: alle Icons laden mit korrekter Größe", bool(icons) and all(i["status"] == 200 and i["w"] > 0 and i["h"] > 0 for i in icons), json.dumps(icons))
    meta = page.evaluate(
        """() => {
          const vp = document.querySelector('meta[name="viewport"]')?.content || '';
          const apple = document.querySelector('link[rel="apple-touch-icon"]');
          return {
            viewport: vp, theme: !!document.querySelector('meta[name="theme-color"]'),
            appleCapable: !!document.querySelector('meta[name="apple-mobile-web-app-capable"]'),
            appleStatus: !!document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]'),
            appleTitle: !!document.querySelector('meta[name="apple-mobile-web-app-title"]'),
            appleIcon: apple ? apple.getAttribute('sizes') : null,
          };
        }"""
    )
    check("PWA: viewport-fit=cover + theme-color + Apple-Metas",
          "viewport-fit=cover" in meta["viewport"] and meta["theme"] and meta["appleCapable"] and meta["appleStatus"] and meta["appleTitle"] and meta["appleIcon"] == "180x180",
          json.dumps(meta))
    sw_resp = page.request.get(base + "/sw.js")
    check("PWA: /sw.js liefert 200 + JS + no-cache", sw_resp.status == 200 and "javascript" in sw_resp.headers.get("content-type", "")
          and "no-cache" in sw_resp.headers.get("cache-control", ""), f"{sw_resp.status}")
    ctx.close()

    # Service Worker + Offline brauchen einen Secure Context (localhost/HTTPS).
    # Eine Show auf einer LAN-IP (z. B. http://10.x:8797) kann das nicht leisten.
    host = (urlsplit(base).hostname or "").lower()
    if host not in ("localhost", "127.0.0.1", "::1"):
        print(f"SKIP: Service-Worker/Offline-Checks – {host} ist kein Secure Context (nur localhost/HTTPS).")
        return

    local_base = base.replace("127.0.0.1", "localhost") if host == "127.0.0.1" else base
    ctx = browser.new_context(viewport={"width": 1280, "height": 900})
    page = ctx.new_page()
    page.goto(local_base + "/", wait_until="networkidle")
    sw_ok = page.evaluate(
        """async () => {
          if (!('serviceWorker' in navigator)) return {ok: false, why: 'kein serviceWorker'};
          try {
            const reg = await Promise.race([
              navigator.serviceWorker.ready,
              new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 12000)),
            ]);
            return {ok: !!reg && !!reg.active, scope: reg?.scope};
          } catch (e) { return {ok: false, why: String(e)}; }
        }"""
    )
    check("PWA: Service Worker wird aktiv (localhost)", sw_ok.get("ok"), json.dumps(sw_ok))
    # clients.claim() übernimmt die Seite ohne Reload – zugleich der härtere Offline-Test:
    # Die gehashten JS/CSS-Chunks müssen schon beim SW-Install (aus index.html) gecacht sein.
    try:
        page.wait_for_function(
            "() => Boolean(navigator.serviceWorker && navigator.serviceWorker.controller)",
            timeout=5000,
        )
        controlled = True
    except Exception:
        controlled = page.evaluate("() => Boolean(navigator.serviceWorker && navigator.serviceWorker.controller)")
    check("PWA: Seite wird vom Service Worker kontrolliert (ohne Reload)", controlled)

    # Offline: / (Shell + Fehlermeldung), /orte (Shell + klare Meldung), /show (klare Meldung)
    ctx.set_offline(True)
    page.goto(local_base + "/orte", wait_until="domcontentloaded")
    page.wait_for_timeout(1600)
    offline_places = page.evaluate("() => ({ text: document.body.innerText, brand: !!document.querySelector('.brand') })")
    check("Offline: /orte zeigt App-Shell (kein weißer Bildschirm)", offline_places["brand"] and "WeltBlick" in offline_places["text"])
    check("Offline: /orte zeigt klare Offline-Meldung", "Keine Verbindung" in offline_places["text"], offline_places["text"][:160])

    page.goto(local_base + "/show/weltreise", wait_until="domcontentloaded")
    page.wait_for_timeout(1800)
    offline_show = page.evaluate("() => document.body.innerText")
    check("Offline: /show zeigt klare Meldung statt weißer Seite",
          "Keine Verbindung zur Show" in offline_show and "Erneut versuchen" in offline_show, offline_show[:160])

    ctx.set_offline(False)
    page.goto(local_base + "/", wait_until="networkidle")
    wait_settled(page, 400)
    back_text = page.evaluate("() => document.body.innerText")
    check("Offline → online: App lädt wieder normal", "Die Welt" in back_text or "WeltBlick" in back_text)
    ctx.close()


def run_show_checks(browser, base: str, shots: Path):
    ctx = browser.new_context(viewport={"width": 1440, "height": 900})
    page = ctx.new_page()
    errors: list[str] = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    tile_hosts = {"dem": 0, "sat": 0, "labels": 0, "vec": 0}

    def on_request(req):
        url = req.url
        if "elevation-tiles-prod" in url:
            tile_hosts["dem"] += 1
        elif "World_Imagery" in url:
            tile_hosts["sat"] += 1
        elif "World_Boundaries_and_Places" in url:
            tile_hosts["labels"] += 1
        elif "tiles.openfreemap.org/planet/" in url:
            tile_hosts["vec"] += 1

    page.on("request", on_request)
    page.goto(base + "/show/weltreise?interval=6", wait_until="domcontentloaded")
    page.wait_for_selector(".show-title", timeout=15000)
    page.wait_for_selector(".maplibregl-canvas", timeout=15000)
    wait_settled(page, 5500)

    title0 = page.locator(".show-title").inner_text()
    counter0 = page.locator(".show-counter").inner_text()
    check("Show: Karte (MapLibre-Canvas) sichtbar", page.locator(".maplibregl-canvas").is_visible())
    check("Show: Satellitenkacheln geladen", tile_hosts["sat"] > 0, str(tile_hosts))
    check("Show: 3D-Terrain-Kacheln geladen", tile_hosts["dem"] > 0, str(tile_hosts))
    check("Show: Satellit lädt keine Vektor-Kacheln", tile_hosts["vec"] == 0, str(tile_hosts))
    check("Show: Beschriftungs-Layer standardmäßig aus", tile_hosts["labels"] == 0, str(tile_hosts))
    check("Show: Show-Titel + Fortschritt sichtbar", bool(title0) and "/" in counter0, f"{title0} {counter0}")
    check("Show: Overlay zeigt Beschreibung", page.locator(".show-desc").count() > 0)
    check("Show: Fortschrittsbalken vorhanden", page.locator(".show-progress span").count() == 1)
    check("Show: Overlay-Titel groß + Beschreibung lesbar", page.locator(".show-title").evaluate("el => parseFloat(getComputedStyle(el).fontSize) >= 36"))
    page.screenshot(path=str(shots / "show-desktop.png"))

    # Auto-Wechsel nach Intervall (6 s)
    page.wait_for_function("(old) => document.querySelector('.show-counter')?.innerText !== old", arg=counter0, timeout=9000)
    counter1 = page.locator(".show-counter").inner_text()
    check("Show: automatischer Wechsel nach Intervall", counter1 != counter0, f"{counter0} → {counter1}")

    # Mausbewegung zeigt Steuerung
    page.mouse.move(720, 420)
    page.mouse.move(740, 430)
    wait_settled(page, 300)
    check("Show: Steuerung erscheint bei Mausbewegung", page.locator(".show-controls").evaluate("el => el.classList.contains('is-visible')"))

    # Pause (Leertaste)
    page.keyboard.press("Space")
    wait_settled(page, 500)
    check("Show: Leertaste pausiert", page.locator(".show-chip-paused").count() == 1)
    paused_title = page.locator(".show-title").inner_text()
    page.wait_for_timeout(6500)
    check("Show: pausiert → kein Wechsel", page.locator(".show-title").inner_text() == paused_title)
    # Weiter / Zurück noch während der Pause (kein Timer-Rennen)
    page.keyboard.press("ArrowRight")
    try:
        page.wait_for_function(
            "(old) => document.querySelector('.show-title')?.innerText !== old",
            arg=paused_title, timeout=4000,
        )
    except Exception:
        pass
    t_next = page.locator(".show-title").inner_text()
    check("Show: Pfeil rechts → nächster Ort", t_next != paused_title, f"{paused_title} → {t_next}")
    page.keyboard.press("ArrowLeft")
    try:
        page.wait_for_function(
            "(old) => document.querySelector('.show-title')?.innerText === old",
            arg=paused_title, timeout=4000,
        )
    except Exception:
        pass
    t_back = page.locator(".show-title").inner_text()
    check("Show: Pfeil links → vorheriger Ort", t_back == paused_title,
          f"erwartet {paused_title!r}, erhalten {t_back!r}, Zähler {page.locator('.show-counter').inner_text()!r}")

    # Pause beenden
    page.keyboard.press("Space")
    wait_settled(page, 400)
    check("Show: Leertaste setzt fort", page.locator(".show-chip-paused").count() == 0)

    # Overlay-Toggle
    page.keyboard.press("o")
    wait_settled(page, 200)
    check("Show: Taste O blendet Overlay aus", page.locator(".show-info").count() == 0)
    page.keyboard.press("o")
    wait_settled(page, 200)
    check("Show: Taste O blendet Overlay wieder ein", page.locator(".show-info").count() == 1)

    # Vollbild-Button vorhanden + klickbar (Klick wirft in Headless ggf. keinen Fehler)
    check("Show: Vollbild-Button vorhanden", page.locator(".show-ctrl[aria-label*='Vollbild']").count() == 1)
    page.mouse.move(700, 450)  # Steuerung einblenden (blendet nach 3,6 s automatisch aus)
    page.wait_for_selector(".show-controls.is-visible", timeout=5000)
    page.locator(".show-ctrl[aria-label*='Vollbild']").click()
    wait_settled(page, 500)
    page.keyboard.press("Escape")
    wait_settled(page, 200)
    check("Show: keine JS-Fehler", len(errors) == 0, "; ".join(errors[:3]))

    # Show ohne Orte / 404 → klare Meldung (API-Ebene anlegen ist nicht nötig: unbekannter Slug)
    page.goto(base + "/show/gibt-es-nicht", wait_until="domcontentloaded")
    try:
        page.wait_for_function(
            "() => { const t = document.body.innerText.toLowerCase();"
            " return t.includes('keine verbindung zur show') || t.includes('nicht gefunden'); }",
            timeout=12000,
        )
    except Exception:
        pass
    err_text = page.evaluate("() => document.body.innerText")
    check("Show: unbekannte Show zeigt Fehlermeldung", "Keine Verbindung zur Show" in err_text or "nicht gefunden" in err_text.lower(), err_text[:140])

    # Übergangsdauer: „Überblenden“ muss die Show-Einstellung berücksichtigen
    places = page.request.get(base + "/api/places").json()
    ids = [p["id"] for p in places if p["slug"] in ("grand-canyon", "uluru")]
    if len(ids) == 2:
        created = page.request.post(base + "/api/shows", data={
            "name": "UI Test Transition", "interval": 30, "transition": 0.5, "effect": "fade",
            "motion": "orbit", "perspectives": False, "style": "satellite", "terrain": False,
            "labels": False, "overlay": False, "clock": False, "buildings": True, "place_ids": ids,
        })
        temp_show = created.json() if created.ok else None
        if temp_show:
            try:
                def veil_durations():
                    page.evaluate("""() => {
                      window.__veilDurations = [];
                      const veil = document.querySelector('.show-veil');
                      new MutationObserver(() => {
                        const d = veil.style.transitionDuration;
                        if (d && d !== '0s') window.__veilDurations.push(d);
                      }).observe(veil, { attributes: true, attributeFilter: ['style'] });
                    }""")
                    page.keyboard.press("ArrowRight")
                    page.wait_for_timeout(700)
                    return page.evaluate("() => window.__veilDurations")

                page.goto(f"{base}/show/{temp_show['slug']}?place={ids[0]}&interval=30", wait_until="domcontentloaded")
                page.wait_for_selector(".show-counter", timeout=15000)
                page.wait_for_selector(".maplibregl-canvas", timeout=15000)
                page.wait_for_timeout(900)
                short_durs = veil_durations()
                check("Übergang: kurze Einstellung (0,5 s) verkürzt das Überblenden",
                      "0.18s" in short_durs, str(short_durs))

                page.request.patch(f"{base}/api/shows/{temp_show['id']}", data={"transition": 5})
                page.goto(f"{base}/show/{temp_show['slug']}?place={ids[0]}&interval=30", wait_until="domcontentloaded")
                page.wait_for_selector(".show-counter", timeout=15000)
                page.wait_for_selector(".maplibregl-canvas", timeout=15000)
                page.wait_for_timeout(900)
                long_durs = veil_durations()
                check("Übergang: lange Einstellung (5 s) verlängert das Überblenden",
                      "1s" in long_durs, str(long_durs))
            finally:
                page.request.delete(f"{base}/api/shows/{temp_show['id']}")
    ctx.close()


def run_show_3d_checks(browser, base: str, shots: Path):
    """3D-Karten-Stil: Vektor-Kacheln (OpenFreeMap), Gebäude, Labels und Attribution."""
    ctx = browser.new_context(viewport={"width": 1440, "height": 900})
    page = ctx.new_page()
    errors: list[str] = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    tile_stats = {"vec": 0, "pbf": 0, "fonts": 0, "sat": 0, "dem": 0}

    def on_request(req):
        url = req.url
        if "tiles.openfreemap.org/planet/" in url:
            tile_stats["vec"] += 1
            if ".pbf" in url:
                tile_stats["pbf"] += 1
        elif "tiles.openfreemap.org/fonts/" in url:
            tile_stats["fonts"] += 1
        elif "World_Imagery" in url:
            tile_stats["sat"] += 1
        elif "elevation-tiles-prod" in url:
            tile_stats["dem"] += 1

    page.on("request", on_request)
    page.goto(base + "/show/staedte-der-welt?interval=10", wait_until="domcontentloaded")
    page.wait_for_selector(".show-title", timeout=15000)
    page.wait_for_selector(".maplibregl-canvas", timeout=15000)
    wait_settled(page, 6000)

    check("Show 3D: Vektor-Kacheln (OpenFreeMap) geladen", tile_stats["pbf"] > 0, str(tile_stats))
    check("Show 3D: keine Satellitenkacheln im 3D-Stil", tile_stats["sat"] == 0, str(tile_stats))
    check("Show 3D: 3D-Terrain-Kacheln geladen", tile_stats["dem"] > 0, str(tile_stats))
    check("Show 3D: Ortsnamen-Schrift geladen", tile_stats["fonts"] > 0, str(tile_stats))
    attrib = page.locator(".show-attrib").inner_text()
    check("Show 3D: Attribution nennt OpenFreeMap + OpenStreetMap", "OpenFreeMap" in attrib and "OpenStreetMap" in attrib, attrib[:120])
    check("Show 3D: zeigt Ort aus der Städte-Show", bool(page.locator(".show-title").inner_text().strip()))
    page.screenshot(path=str(shots / "show-3d.png"))
    check("Show 3D: keine JS-Fehler", len(errors) == 0, "; ".join(errors[:3]))
    ctx.close()


def opencities_attrib_layout(page) -> dict:
    """Prüft, ob der OpenCities-Quellenhinweis im Bild bleibt und keine Bedienung überlappt."""
    return page.evaluate(
        """() => {
          const box = (selector) => {
            const el = document.querySelector(selector);
            if (!el) return null;
            const style = getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden') return null;
            const r = el.getBoundingClientRect();
            if (r.width <= 0 || r.height <= 0) return null;
            return {left: r.left, top: r.top, right: r.right, bottom: r.bottom};
          };
          const overlap = (a, b) => Boolean(
            a && b && a.left < b.right - 0.5 && b.left < a.right - 0.5
            && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5
          );
          const pill = box('.opencities-attrib');
          const others = {
            brand: box('.show-brand'),
            topRight: box('.show-top-right'),
            info: box('.show-info'),
            controls: box('.show-controls'),
            attrib: box('.show-attrib'),
          };
          const hits = [];
          for (const [name, b] of Object.entries(others)) {
            if (overlap(pill, b)) hits.push(name);
          }
          const inViewport = Boolean(
            pill && pill.left >= -0.5 && pill.top >= -0.5
            && pill.right <= innerWidth + 0.5 && pill.bottom <= innerHeight + 0.5
          );
          return {
            pill,
            inViewport,
            hits,
            attribControlsOverlap: overlap(others.attrib, others.controls),
          };
        }"""
    )


def brightness_ok(path, minimum=15.0):
    """Prüft, ob ein Screenshot nicht (fast) schwarz ist – Regressionsschutz für Terrain-Blankscreen."""
    if Image is None:
        return None
    im = Image.open(path).convert("RGB")
    return ImageStat.Stat(im).mean[0] >= minimum


def run_model_and_terrain_checks(browser, base: str, shots: Path):
    """Kuratierte 3D-Modelle (Taj Mahal prozedural, Eiffelturm als GLB) + Terrain-Stabilität (Machu Picchu)."""
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    page = ctx.new_page()
    errors: list[str] = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    stats = {"vec": 0, "pbf": 0, "sat": 0, "glb": 0, "glb_ok": 0}

    def on_request(req):
        url = req.url
        if "tiles.openfreemap.org/planet/" in url:
            stats["vec"] += 1
            if ".pbf" in url:
                stats["pbf"] += 1
        elif "World_Imagery" in url:
            stats["sat"] += 1
        elif "/models/" in url and url.endswith(".glb"):
            stats["glb"] += 1

    def on_response(resp):
        if "/models/" in resp.url and resp.url.endswith(".glb") and resp.status == 200:
            stats["glb_ok"] += 1

    page.on("request", on_request)
    page.on("response", on_response)
    places = page.request.get(base + "/api/places").json()
    taj = next((p for p in places if p["slug"] == "taj-mahal"), None)
    eiffel = next((p for p in places if p["slug"] == "eiffelturm"), None)
    machu = next((p for p in places if p["slug"] == "machu-picchu"), None)
    check("Modell: Taj Mahal im Katalog gefunden", taj is not None)

    if taj:
        page.goto(f"{base}/show/weltreise?place={taj['id']}&interval=30", wait_until="domcontentloaded")
        page.wait_for_selector(".show-title", timeout=15000)
        page.wait_for_selector(".maplibregl-canvas", timeout=15000)
        try:
            page.wait_for_selector(
                ".model-stage.is-visible[data-model-ready='1'][data-model-slug='taj-mahal']",
                timeout=45000,
            )
            ok = True
        except Exception:
            ok = False
        check("Modell: Taj-Mahal-Bühne wird sichtbar und ist bereit", ok)
        if ok:
            page.keyboard.press("Space")  # Ortswechsel-Timer anhalten (Kamera läuft weiter)
            try:
                page.wait_for_function(
                    "() => parseFloat(getComputedStyle(document.querySelector('.model-stage')).opacity) > 0.98",
                    timeout=30000,
                )
                fade_ok = True
            except Exception:
                fade_ok = False
            check("Modell: Taj-Mahal-Bühne vollständig eingeblendet (Opacity 1)", fade_ok)
            wait_settled(page, 800)
            title = page.locator(".show-title").inner_text()
            check("Modell: Taj Mahal bleibt der aktive Ort", title == "Taj Mahal", title)
            attrib = page.locator(".show-attrib").inner_text()
            check("Modell: Attribution nennt Taj-Mahal-Modell + MIT", "Taj Mahal" in attrib and "MIT" in attrib, attrib[:140])
            shot = shots / "show-model-taj.png"
            page.screenshot(path=str(shot))
            bright = brightness_ok(shot, 80.0)
            if bright is not None:
                check("Modell: Taj-Mahal-3D-Modell hell sichtbar (kein schwarzer Canvas)", bright)
        check("Modell: keine JS-Fehler (Taj)", len(errors) == 0, "; ".join(errors[:3]))

    # GLB-Weg: Eiffelturm als kuratiertes Modell (kurzes Intervall → direkt Modellbühne)
    if eiffel:
        errors.clear()
        stats["glb"] = stats["glb_ok"] = 0
        page.goto(f"{base}/show/wahrzeichen-der-welt?place={eiffel['id']}&interval=12", wait_until="domcontentloaded")
        page.wait_for_selector(".show-title", timeout=15000)
        try:
            page.wait_for_selector(
                ".model-stage.is-visible[data-model-ready='1'][data-model-slug='eiffelturm']",
                timeout=45000,
            )
            ok = True
        except Exception:
            ok = False
        check("Modell: Eiffelturm-GLB wird geladen und sichtbar", ok, f"glb={stats['glb']} ok={stats['glb_ok']}")
        check("Modell: Eiffelturm-GLB lokal ausgeliefert (HTTP 200)", stats["glb_ok"] > 0, str(stats))
        if ok:
            page.keyboard.press("Space")
            try:
                page.wait_for_function(
                    "() => parseFloat(getComputedStyle(document.querySelector('.model-stage')).opacity) > 0.98",
                    timeout=30000,
                )
                fade_ok = True
            except Exception:
                fade_ok = False
            check("Modell: Eiffelturm-Bühne vollständig eingeblendet (Opacity 1)", fade_ok)
            wait_settled(page, 800)
            title = page.locator(".show-title").inner_text()
            check("Modell: Eiffelturm bleibt der aktive Ort", title == "Eiffelturm", title)
            attrib = page.locator(".show-attrib").inner_text()
            check("Modell: GLB-Attribution nennt Urheber + CC BY 3.0", "Scott Marshall" in attrib and "CC BY 3.0" in attrib, attrib[:140])
            shot = shots / "show-model-eiffel.png"
            page.screenshot(path=str(shot))
            bright = brightness_ok(shot, 20.0)
            if bright is not None:
                check("Modell: Eiffelturm-3D-Modell sichtbar (kein schwarzer Canvas)", bright)
        check("Modell: keine JS-Fehler (GLB)", len(errors) == 0, "; ".join(errors[:3]))

    # Ortswechsel zwischen zwei kurzen Modell-Orten: Attribution muss auf das neue
    # Modell umschalten (nicht auf der Karten-Attribution hängen bleiben).
    bigben = next((p for p in places if p["slug"] == "big-ben"), None)
    if eiffel and bigben:
        created = page.request.post(base + "/api/shows", data={
            "name": "UI Test Modellwechsel", "interval": 12, "transition": 0.5, "effect": "fade",
            "motion": "orbit", "perspectives": True, "style": "satellite", "terrain": False,
            "labels": False, "overlay": True, "clock": False, "buildings": True,
            "place_ids": [eiffel["id"], bigben["id"]],
        })
        temp_show = created.json() if created.ok else None
        if temp_show:
            errors.clear()
            try:
                page.goto(f"{base}/show/{temp_show['slug']}?place={eiffel['id']}&interval=12", wait_until="domcontentloaded")
                page.wait_for_selector(".show-title", timeout=15000)
                page.wait_for_selector(
                    ".model-stage.is-visible[data-model-ready='1'][data-model-slug='eiffelturm']",
                    timeout=45000,
                )
                page.keyboard.press("ArrowRight")
                switched = True
                try:
                    page.wait_for_selector(
                        ".model-stage.is-visible[data-model-ready='1'][data-model-slug='big-ben']",
                        timeout=45000,
                    )
                except Exception:
                    switched = False
                check("Modell: Ortswechsel Eiffelturm → Big Ben zeigt neues Modell", switched)
                if switched:
                    attrib_next = page.locator(".show-attrib").inner_text()
                    check("Modell: Attribution wechselt mit zum neuen Modell",
                          "Daqian Dong" in attrib_next and "CC BY 3.0" in attrib_next, attrib_next[:140])
            finally:
                page.request.delete(f"{base}/api/shows/{temp_show['id']}")

    # Terrain-Regression: Machu Picchu darf im Orbit nicht schwarz werden (MapLibre-6-Fix)
    if machu:
        errors.clear()
        page.goto(f"{base}/show/geschichte-entdecken?place={machu['id']}&interval=30", wait_until="domcontentloaded")
        page.wait_for_selector(".show-title", timeout=15000)
        page.wait_for_selector(".maplibregl-canvas", timeout=15000)
        page.keyboard.press("Space")  # Ortswechsel-Timer anhalten; die Kamera läuft weiter
        time.sleep(11)
        shot = shots / "show-machu-orbit.png"
        page.screenshot(path=str(shot))
        bright = brightness_ok(shot, 15.0)
        if bright is not None:
            check("Terrain: Machu-Picchu-Orbit bleibt sichtbar (kein schwarzer Canvas)", bright)
        check("Terrain: Machu Picchu noch aktiv", page.locator(".show-title").inner_text() == "Machu Picchu", page.locator(".show-title").inner_text())
        check("Terrain: keine JS-Fehler", len(errors) == 0, "; ".join(errors[:3]))
    ctx.close()


def run_google3d_checks(browser, base: str, shots: Path):
    """Google-3D-Stil: sauberer Fallback ohne Key und bei Kachel-Fehlern (ohne echten Google-Key)."""
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    page = ctx.new_page()
    page_errors: list[str] = []
    page.on("pageerror", lambda e: page_errors.append(str(e)))

    # Ausgangszustand: kein Key
    page.request.delete(base + "/api/settings/google3d")
    places = page.request.get(base + "/api/places").json()
    venice = next((p for p in places if p["slug"] == "venedig"), places[0])
    show = None
    try:
        created = page.request.post(base + "/api/shows", data={
            "name": "UI Test Google3D", "interval": 45, "transition": 2, "effect": "fade",
            "motion": "orbit", "perspectives": False, "style": "google3d", "terrain": False,
            "labels": False, "overlay": True, "clock": False, "buildings": True,
            "place_ids": [venice["id"]],
        })
        check("Google 3D: Show mit Stil google3d anlegbar", created.ok, str(created.status))
        if not created.ok:
            return
        show = created.json()
        url = f"{base}/show/{show['slug']}?place={venice['id']}&interval=30"

        # Fallback ohne Key: Karte (Satellit) statt leerer 3D-Fläche
        page_errors.clear()
        page.goto(url, wait_until="domcontentloaded")
        page.wait_for_selector(".show-title", timeout=15000)
        page.wait_for_selector(".maplibregl-canvas", timeout=15000)
        page.keyboard.press("Space")
        wait_settled(page, 1500)
        check("Google 3D: ohne Key keine 3D-Bühne", page.locator(".google-stage").count() == 0)
        check("Google 3D: ohne Key keine Google-Attribution", page.locator(".google-attrib").count() == 0)
        attrib = page.locator(".show-attrib").inner_text()
        check("Google 3D: ohne Key greift Satellit-Fallback", "Satellit © Esri" in attrib, attrib[:140])
        check("Google 3D: Fallback ohne JS-Fehler", len(page_errors) == 0, "; ".join(page_errors[:3]))
        page.screenshot(path=str(shots / "show-google3d-fallback.png"))

        # Mit Key, aber nicht erreichbaren Google-Kacheln: Bühne versucht Laden,
        # fordert die Kacheln mit Key an und fällt dann sichtbar auf die Karte zurück.
        temp_key = "AIzaSyUITestKey_1234567890-wxyz"
        saved = page.request.put(base + "/api/settings/google3d", data={"api_key": temp_key})
        check("Google 3D: Test-Key wird angenommen", saved.ok, str(saved.status))
        tile_urls: list[str] = []
        ctx2 = browser.new_context(viewport={"width": 1280, "height": 800})
        page2 = ctx2.new_page()
        page2_errors: list[str] = []
        page2.on("pageerror", lambda e: page2_errors.append(str(e)))

        def on_request(req):
            if "tile.googleapis.com" in req.url:
                tile_urls.append(req.url)

        def abort_google(route):
            route.abort()

        page2.on("request", on_request)
        page2.add_init_script("""
          window.__googleStageSeen = false;
          setInterval(() => {
            const el = document.querySelector('.google-stage.is-visible');
            if (el && el.getAttribute('data-google-stage') === 'active') window.__googleStageSeen = true;
          }, 10);
        """)
        def abort_google_slow(route):
            time.sleep(0.35)
            route.abort()

        page2.route("https://tile.googleapis.com/**", abort_google_slow)
        try:
            page2.goto(url, wait_until="domcontentloaded")
            page2.wait_for_selector(".show-title", timeout=15000)
            page2.wait_for_selector(".google-stage", timeout=20000)
            try:
                page2.wait_for_function("() => window.__googleStageSeen === true", timeout=20000)
                stage_shown = True
            except Exception:
                stage_shown = False
            check("Google 3D: mit Key wird die Google-Bühne sichtbar geladen", stage_shown)
            check("Google 3D: Kachel-Anfrage enthält den API-Key",
                  any("key=" + temp_key in u for u in tile_urls), str(tile_urls[:2]))
            try:
                page2.wait_for_function(
                    "() => { const s = document.querySelector('.google-stage'); return !s || !s.classList.contains('is-visible'); }",
                    timeout=25000,
                )
                hidden = True
            except Exception:
                hidden = False
            check("Google 3D: Kachel-Fehler blendet die Bühne aus", hidden)
            wait_settled(page2, 1200)
            page2.keyboard.press("Space")
            attrib = page2.locator(".show-attrib").inner_text()
            check("Google 3D: nach Kachel-Fehler Satellit-Fallback aktiv", "Satellit © Esri" in attrib, attrib[:140])
            check("Google 3D: Google-Attribution nach Fallback entfernt", page2.locator(".google-attrib").count() == 0)
            check("Google 3D: Karten-Canvas bleibt sichtbar", page2.locator(".maplibregl-canvas").is_visible())
            check("Google 3D: Fehler-Fallback ohne JS-Fehler", len(page2_errors) == 0, "; ".join(page2_errors[:3]))
            page2.screenshot(path=str(shots / "show-google3d-error-fallback.png"))
        finally:
            ctx2.close()
    finally:
        page.request.delete(base + "/api/settings/google3d")
        if show:
            page.request.delete(base + f"/api/shows/{show['id']}")
        ctx.close()


def run_opencities3d_checks(browser, base: str, shots: Path):
    """OpenCities-3D-Stil: Editor, echte Szene (Petra), Fallbacks für ungemappte Orte, Fehler und Timeout."""
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    page = ctx.new_page()
    page_errors: list[str] = []
    page.on("pageerror", lambda e: page_errors.append(str(e)))

    places = page.request.get(base + "/api/places").json()
    petra = next((p for p in places if p["slug"] == "petra"), None)
    venice = next((p for p in places if p["slug"] == "venedig"), None)
    check("OpenCities 3D: Testorte Petra/Venedig vorhanden", bool(petra and venice))
    if not petra or not venice:
        ctx.close()
        return
    show = None
    try:
        created = page.request.post(base + "/api/shows", data={
            "name": "UI Test OpenCities3D", "interval": 45, "transition": 2, "effect": "fade",
            "motion": "orbit", "perspectives": False, "style": "opencities3d", "terrain": False,
            "labels": False, "overlay": True, "clock": False, "buildings": True,
            "place_ids": [petra["id"], venice["id"]],
        })
        check("OpenCities 3D: Show mit Stil opencities3d anlegbar", created.ok, str(created.status))
        if not created.ok:
            return
        show = created.json()
        url = f"{base}/show/{show['slug']}?place={petra['id']}&interval=120"

        # Editor: vierter Stil, Hinweis/Lizenzen, kein Key-Panel, speicherbar
        page.goto(f"{base}/shows/{show['id']}", wait_until="networkidle")
        page.wait_for_selector(".segmented", timeout=15000)
        oc_btn = page.get_by_role("button", name="OpenCities 3D", exact=True)
        check("OpenCities 3D: Stil im Editor wählbar", oc_btn.count() == 1)
        check("OpenCities 3D: Stil ist im Editor aktiv", oc_btn.get_attribute("aria-pressed") == "true")
        check("OpenCities 3D: kein Google-Key-Panel", page.locator(".google-access").count() == 0)
        info = page.locator(".opencities-info")
        info_text = info.inner_text() if info.count() else ""
        check("OpenCities 3D: Lizenz-/Attributionshinweis im Editor",
              info.count() == 1 and all(t in info_text for t in ("keinen API-Key", "ODbL", "MIT-Lizenz", "OpenStreetMap")),
              info_text[:200])
        hrefs = [a.get_attribute("href") or "" for a in info.locator("a").all()] if info.count() else []
        check("OpenCities 3D: Editor verlinkt OpenCities, Attribution und ODbL",
              any("opencities.dev" in h for h in hrefs)
              and any("ATTRIBUTION.md" in h for h in hrefs)
              and any("opendatacommons.org/licenses/odbl" in h for h in hrefs),
              str(hrefs))
        check("OpenCities 3D: ausgeblendete Karten-Optionen (Terrain/Gebäude/Labels)",
              page.locator("#show-terrain").count() == 0
              and page.locator("#show-buildings").count() == 0
              and page.locator("#show-labels").count() == 0)
        check("OpenCities 3D: Overlay- und Uhr-Schalter bleiben sichtbar",
              page.locator("#show-overlay").count() == 1 and page.locator("#show-clock").count() == 1)
        page.get_by_role("button", name="Satellit", exact=True).click()
        wait_settled(page, 200)
        check("OpenCities 3D: Hinweis verschwindet bei anderem Stil", page.locator(".opencities-info").count() == 0)
        check("OpenCities 3D: Karten-Optionen erscheinen bei Satellit wieder",
              page.locator("#show-terrain").count() == 1
              and page.locator("#show-buildings").count() == 1
              and page.locator("#show-labels").count() == 1)
        oc_btn.click()
        wait_settled(page, 200)
        check("OpenCities 3D: Hinweis erscheint nach Auswahl", page.locator(".opencities-info").count() == 1)
        check("OpenCities 3D: Karten-Optionen verschwinden bei OpenCities wieder",
              page.locator("#show-terrain").count() == 0
              and page.locator("#show-buildings").count() == 0
              and page.locator("#show-labels").count() == 0)
        page.get_by_role("button", name="30 s", exact=True).click()  # Änderung, damit Speichern aktiv wird
        page.locator(".editor-actions .btn-primary").click()
        page.wait_for_selector(".toast", timeout=10000)
        saved = next((s for s in page.request.get(base + "/api/shows").json() if s["id"] == show["id"]), {})
        check("OpenCities 3D: Stil wird gespeichert", saved.get("style") == "opencities3d", str(saved.get("style")))

        # Echte OpenCities-Szene (Petra) laden: Bühne, Canvas, sichtbare Attribution
        page_errors.clear()
        page.goto(url, wait_until="domcontentloaded")
        page.wait_for_selector(".show-title", timeout=15000)
        page.keyboard.press("Space")  # Ortswechsel-Timer pausieren
        loaded = True
        try:
            page.wait_for_selector(".opencities-stage", timeout=15000)
            page.wait_for_function(
                "() => { const s = document.querySelector('.opencities-stage');"
                " return s && s.getAttribute('data-opencities-ready') === '1'"
                " && (s.getAttribute('data-opencities-slug') || '').startsWith('jo/petra'); }",
                timeout=45000,
            )
        except Exception as exc:
            loaded = False
            state = page.evaluate(
                "() => { const s = document.querySelector('.opencities-stage');"
                " return s ? {ready: s.getAttribute('data-opencities-ready'),"
                " err: s.getAttribute('data-opencities-error'), cls: s.className} : null; }"
            )
            check("OpenCities 3D: realer Datensatz Petra wird geladen", False, f"{state} / {exc}")
        if loaded:
            check("OpenCities 3D: realer Datensatz Petra wird geladen", True)
        wait_settled(page, 1500)
        state = page.evaluate(
            "() => { const s = document.querySelector('.opencities-stage');"
            " return s ? {ready: s.getAttribute('data-opencities-ready'),"
            " state: s.getAttribute('data-opencities-stage'), cls: s.className} : null; }"
        )
        check("OpenCities 3D: Bühne sichtbar und bereit",
              bool(state and state.get("ready") == "1" and state.get("state") == "active"
                   and "is-visible" in state.get("cls", "")), str(state))
        check("OpenCities 3D: WebGL-Canvas sichtbar", page.locator(".opencities-stage canvas").is_visible())
        pill = page.locator(".opencities-attrib")
        credit = pill.inner_text() if pill.count() else ""
        check("OpenCities 3D: sichtbare Attribution (OpenCities, OSM, ODbL, Ort)",
              all(t in credit for t in ("OpenCities", "OpenStreetMap", "ODbL", "Petra landmarks")), credit[:240])
        attrib = page.locator(".show-attrib").inner_text()
        check("OpenCities 3D: Karten-Attribution nennt OpenCities und ODbL",
              "OpenCities 3D" in attrib and "ODbL" in attrib and "OpenStreetMap" in attrib, attrib[:180])
        shot = shots / "show-opencities3d-petra.png"
        page.screenshot(path=str(shot))
        bright = brightness_ok(shot, 15.0)
        if bright is not None:
            check("OpenCities 3D: Szene bleibt sichtbar (kein schwarzer Canvas)", bright)
        check("OpenCities 3D: echte Szene ohne JS-Fehler", len(page_errors) == 0, "; ".join(page_errors[:3]))

        # Quellenhinweis muss lesbar bleiben, ohne Titel oder Steuerung zu überlagern
        page.mouse.move(640, 400)
        wait_settled(page, 350)
        layout = opencities_attrib_layout(page)
        check("OpenCities 3D: Quellenhinweis überlagert Desktop-Bedienung nicht",
              layout["inViewport"] and not layout["hits"] and not layout["attribControlsOverlap"], str(layout))
        for label, vw, vh in (("Hochformat 390×844", 390, 844), ("Querformat 667×375", 667, 375), ("Querformat 844×390", 844, 390)):
            page.set_viewport_size({"width": vw, "height": vh})
            page.mouse.move(vw // 2, vh // 2)
            wait_settled(page, 350)
            layout = opencities_attrib_layout(page)
            check(f"OpenCities 3D: Quellenhinweis überlagert {label} keine Bedienung",
                  layout["inViewport"] and not layout["hits"] and not layout["attribControlsOverlap"], str(layout))
        page.set_viewport_size({"width": 1280, "height": 800})
        wait_settled(page, 250)

        # Ungemappter Ort (Venedig): Bühne aus, Satellit-Fallback, Attribution entfernt
        page.keyboard.press("ArrowRight")
        page.wait_for_function("() => document.querySelector('.show-title')?.innerText === 'Venedig'", timeout=15000)
        wait_settled(page, 1500)
        hidden = page.evaluate(
            "() => { const s = document.querySelector('.opencities-stage');"
            " return !s || !s.classList.contains('is-visible'); }"
        )
        check("OpenCities 3D: ungemappter Ort blendet Bühne aus", hidden)
        check("OpenCities 3D: ungemappter Ort entfernt OpenCities-Attribution", page.locator(".opencities-attrib").count() == 0)
        attrib = page.locator(".show-attrib").inner_text()
        check("OpenCities 3D: ungemappter Ort nutzt Satellit-Fallback", "Satellit © Esri" in attrib, attrib[:180])
        check("OpenCities 3D: Karten-Canvas bleibt sichtbar", page.locator(".maplibregl-canvas").is_visible())
        check("OpenCities 3D: ungemappter Ort ohne JS-Fehler", len(page_errors) == 0, "; ".join(page_errors[:3]))
        page.screenshot(path=str(shots / "show-opencities3d-unmapped-fallback.png"))
    finally:
        ctx.close()

    # Fehler-Fallback (gemockter Netzwerkfehler für den Petra-Datensatz)
    ctx_err = browser.new_context(viewport={"width": 1280, "height": 800})
    page_err = ctx_err.new_page()
    errs: list[str] = []
    page_err.on("pageerror", lambda e: errs.append(str(e)))
    try:
        page_err.route(
            re.compile(r"https://(opencities\.dev/places/jo/petra|maps\.opencities\.dev/jo/petra)/.*"),
            lambda route: route.abort(),
        )
        page_err.goto(url, wait_until="domcontentloaded")
        page_err.wait_for_selector(".show-title", timeout=15000)
        page_err.keyboard.press("Space")
        page_err.wait_for_selector(".opencities-stage", timeout=15000)
        try:
            page_err.wait_for_function(
                "() => { const s = document.querySelector('.opencities-stage');"
                " return s && !s.classList.contains('is-visible')"
                " && s.getAttribute('data-opencities-ready') !== '1'; }",
                timeout=15000,
            )
            hidden = True
        except Exception:
            hidden = False
        check("OpenCities 3D: Ladefehler blendet Bühne aus", hidden)
        wait_settled(page_err, 1400)
        check("OpenCities 3D: Ladefehler entfernt OpenCities-Attribution", page_err.locator(".opencities-attrib").count() == 0)
        attrib = page_err.locator(".show-attrib").inner_text()
        check("OpenCities 3D: Ladefehler fällt auf Satellit zurück", "Satellit © Esri" in attrib, attrib[:180])
        check("OpenCities 3D: Ladefehler lässt Karten-Canvas sichtbar", page_err.locator(".maplibregl-canvas").is_visible())
        check("OpenCities 3D: Ladefehler ohne JS-Fehler", len(errs) == 0, "; ".join(errs[:3]))
        page_err.screenshot(path=str(shots / "show-opencities3d-error-fallback.png"))
    finally:
        ctx_err.close()

    # Timeout-Fallback (verzögerte Anfrage, per Test-Hook verkürzter Timeout)
    ctx_to = browser.new_context(viewport={"width": 1280, "height": 800})
    page_to = ctx_to.new_page()
    errs_to: list[str] = []
    page_to.on("pageerror", lambda e: errs_to.append(str(e)))
    try:
        page_to.add_init_script("window.__WB_OPENCITIES_TIMEOUT_MS__ = 900;")

        def slow_abort(route):
            time.sleep(2.4)
            try:
                route.abort()
            except Exception:
                pass

        page_to.route(
            re.compile(r"https://(opencities\.dev/places/jo/petra|maps\.opencities\.dev/jo/petra)/.*"),
            slow_abort,
        )
        page_to.goto(url, wait_until="domcontentloaded")
        page_to.wait_for_selector(".show-title", timeout=15000)
        page_to.keyboard.press("Space")
        page_to.wait_for_selector(".opencities-stage", timeout=15000)
        try:
            page_to.wait_for_function(
                "() => { const s = document.querySelector('.opencities-stage');"
                " return s && !s.classList.contains('is-visible')"
                " && (s.getAttribute('data-opencities-error') || '').includes('rechtzeitig'); }",
                timeout=12000,
            )
            timed_out = True
        except Exception:
            timed_out = False
        check("OpenCities 3D: Timeout bricht das Laden ab", timed_out)
        wait_settled(page_to, 600)
        check("OpenCities 3D: Timeout entfernt OpenCities-Attribution", page_to.locator(".opencities-attrib").count() == 0)
        attrib = page_to.locator(".show-attrib").inner_text()
        check("OpenCities 3D: Timeout fällt auf Satellit zurück", "Satellit © Esri" in attrib, attrib[:180])
        check("OpenCities 3D: Timeout lässt Karten-Canvas sichtbar", page_to.locator(".maplibregl-canvas").is_visible())
        check("OpenCities 3D: Timeout ohne JS-Fehler", len(errs_to) == 0, "; ".join(errs_to[:3]))
        page_to.screenshot(path=str(shots / "show-opencities3d-timeout-fallback.png"))
    finally:
        ctx_to.close()

    # Aufräumen
    cleanup = browser.new_context()
    try:
        if show:
            cleanup.request.delete(base + f"/api/shows/{show['id']}")
    finally:
        cleanup.close()


def cleanup_leftovers(page, base: str):
    """Entfernt übrig gebliebene UI-Test-Objekte aus früheren Läufen."""
    try:
        places = page.request.get(base + "/api/places").json()
        for p in places:
            if p["name"].startswith("UI Testort"):
                page.request.delete(f"{base}/api/places/{p['id']}")
        shows = page.request.get(base + "/api/shows").json()
        for s in shows:
            if s["name"].startswith("UI Testshow"):
                page.request.delete(f"{base}/api/shows/{s['id']}")
    except Exception:
        pass


def run_admin_checks(browser, base: str):
    ctx = browser.new_context(viewport={"width": 1440, "height": 900})
    page = ctx.new_page()
    errors: list[str] = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    cleanup_leftovers(page, base)

    # ── Ort anlegen / bearbeiten / löschen ────────────────────────────────────
    page.goto(base + "/orte", wait_until="networkidle")
    page.get_by_role("button", name="Ort hinzufügen").first.click()
    page.wait_for_selector(".modal-panel")
    page.fill("#place-name", "UI Testort")
    page.fill("#place-country", "Testland")
    page.fill("#place-desc", "Ein Ort für den automatischen UI-Test.")
    page.fill("#place-lat", "49.41")
    page.fill("#place-lng", "8.71")
    page.fill("#place-zoom", "14.5")
    page.get_by_role("button", name="Ort speichern").click()
    page.wait_for_selector(".modal-panel", state="detached", timeout=10000)
    page.fill(".toolbar-search input", "UI Testort")
    wait_settled(page, 400)
    check("Admin: Ort anlegen funktioniert", page.locator(".place-card", has_text="UI Testort").count() == 1)

    # Bearbeiten
    page.get_by_role("button", name="UI Testort bearbeiten").click()
    page.wait_for_selector(".modal-panel")
    page.fill("#place-name", "UI Testort Neu")
    page.get_by_role("button", name="Änderungen speichern").click()
    page.wait_for_selector(".modal-panel", state="detached", timeout=10000)
    page.fill(".toolbar-search input", "UI Testort")
    wait_settled(page, 400)
    check("Admin: Ort bearbeiten funktioniert", page.locator(".place-card", has_text="UI Testort Neu").count() == 1)

    # Löschen
    page.get_by_role("button", name="UI Testort Neu entfernen").click()
    page.get_by_role("button", name="Ort entfernen").click()
    page.wait_for_selector(".modal-panel", state="detached", timeout=10000)
    wait_settled(page, 400)
    check("Admin: Ort löschen funktioniert", page.locator(".place-card", has_text="UI Testort").count() == 0)
    page.fill(".toolbar-search input", "")

    # Import-Feld: vollständiger Google-Maps-Link (Koordinaten direkt im Link, kein Netz nötig)
    page.get_by_role("button", name="Ort hinzufügen").first.click()
    page.wait_for_selector(".modal-panel")
    page.fill("#place-url", "https://www.google.com/maps/place/Eiffelturm/@48.8583701,2.2944813,17z/data=!4m6!3m5!1s0x0!8m2!3d48.8583736!4d2.2922926!16z")
    page.get_by_role("button", name="Einlesen").click()
    page.wait_for_function("() => document.querySelector('#place-name')?.value === 'Eiffelturm'", timeout=35000)
    lat_val = float(page.input_value("#place-lat"))
    check("Admin: Google-Maps-Link wird eingelesen", abs(lat_val - 48.8583736) < 0.001, str(lat_val))
    page.get_by_role("button", name="Abbrechen").click()
    page.wait_for_selector(".modal-panel", state="detached")

    # ── Show anlegen, Orte wählen, Intervall setzen, speichern ────────────────
    page.goto(base + "/shows", wait_until="networkidle")
    page.get_by_role("button", name="Neue Show").click()
    page.wait_for_selector(".modal-panel")
    page.fill("#new-show-name", "UI Testshow")
    page.get_by_role("button", name="Show anlegen").click()
    # SPA-Navigation per history.pushState: location.pathname direkt prüfen
    # (wait_for_url kann bei same-document-Navigationen hängen bleiben)
    page.wait_for_function("() => /^\\/shows\\/\\d+/.test(location.pathname)", timeout=20000)
    page.wait_for_selector(".playlist-empty", timeout=10000)

    add_buttons = page.locator(".picker-item button")
    add_buttons.nth(0).click()
    add_buttons.nth(0).click()  # nach dem ersten Hinzufügen rutscht der nächste an Position 0
    wait_settled(page, 300)
    check("Admin: Orte zur Show hinzugefügt", page.locator(".playlist-item").count() == 2)
    check("Admin: Perspektiven-Schalter vorhanden", page.locator("#show-perspectives").count() == 1)
    check("Admin: 3D-Gebäude-Schalter vorhanden", page.locator("#show-buildings").count() == 1)
    check("Admin: 3D-Gebäude-Schalter im Satellit-Stil aktiv", not page.locator("#show-buildings").is_disabled())
    check("Admin: 3D-Gebäude-Schalter ist standardmäßig an", page.locator("#show-buildings").get_attribute("aria-checked") == "true")
    page.get_by_role("button", name="3D-Karte", exact=True).click()
    wait_settled(page, 200)
    check("Admin: Kartenstil 3D-Karte wählbar", page.get_by_role("button", name="3D-Karte", exact=True).get_attribute("aria-pressed") == "true")

    # Optionaler Google-3D-Stil inkl. Key-Eingabe (nur Status, Key nie im Klartext)
    check("Admin: Google-3D-Zugang im Satellit/3D-Stil ausgeblendet", page.locator(".google-access").count() == 0)
    page.get_by_role("button", name="Google 3D", exact=True).click()
    wait_settled(page, 200)
    check("Admin: Kartenstil Google 3D wählbar", page.get_by_role("button", name="Google 3D", exact=True).get_attribute("aria-pressed") == "true")
    check("Admin: Key-Feld erscheint bei Google 3D", page.locator("#google-key").count() == 1)
    status = page.locator(".key-status").inner_text()
    check("Admin: ohne Key wird 'Kein Key gespeichert' angezeigt", "Kein Key gespeichert" in status, status)
    temp_key = "AIzaSyUITestKey_1234567890-abcd"
    page.fill("#google-key", temp_key)
    page.get_by_role("button", name="Key speichern", exact=True).click()
    page.wait_for_function("() => document.querySelector('.key-status')?.innerText.includes('Key gespeichert (')", timeout=10000)
    wait_settled(page, 200)
    status = page.locator(".key-status").inner_text()
    check("Admin: Key wird gespeichert und nur maskiert angezeigt",
          "…abcd" in status and temp_key not in status and temp_key not in page.content(), status)
    check("Admin: Key-Eingabefeld wird nach dem Speichern geleert", page.input_value("#google-key") == "")
    page.get_by_role("button", name="Entfernen", exact=True).click()
    page.wait_for_function("() => document.querySelector('.key-status')?.innerText.includes('Kein Key gespeichert')", timeout=10000)
    check("Admin: Key lässt sich wieder entfernen", "Kein Key gespeichert" in page.locator(".key-status").inner_text())
    page.get_by_role("button", name="3D-Karte", exact=True).click()
    wait_settled(page, 200)
    check("Admin: Google-3D-Panel verschwindet beim Zurückwechseln", page.locator(".google-access").count() == 0)
    page.get_by_role("button", name="30 s", exact=True).click()
    check("Admin: Intervall auf 30 s gesetzt", page.locator(".setting-value").first.inner_text().strip() == "30 s")
    page.locator(".editor-actions .btn-primary").click()
    page.wait_for_selector(".toast", timeout=10000)
    wait_settled(page, 500)
    check("Admin: Show speichern zeigt Bestätigung", "Gespeichert" in page.locator(".toast").inner_text())

    # Öffentliche Show prüfen
    show_data = page.request.get(base + "/api/show/ui-testshow").json()
    check("Admin: gespeicherte Show hat Intervall 30 + 2 Orte",
          show_data["show"]["interval"] == 30 and len(show_data["places"]) == 2,
          json.dumps({"interval": show_data["show"].get("interval"), "places": len(show_data.get("places", []))}))
    check("Admin: gespeicherte Show nutzt Kartenstil 3D-Karte", show_data["show"].get("style") == "3d", str(show_data["show"].get("style")))

    # Show-Seite der neuen Show lädt
    page.goto(base + "/show/ui-testshow?interval=5", wait_until="domcontentloaded")
    page.wait_for_selector(".show-title", timeout=12000)
    wait_settled(page, 1200)
    check("Admin: neue Show läuft auf der Show-Seite", page.locator(".show-counter").inner_text().endswith("/02"))

    # Aufräumen über die UI
    page.goto(base + "/shows", wait_until="networkidle")
    page.get_by_role("button", name="UI Testshow löschen").click()
    page.get_by_role("button", name="Show löschen", exact=True).click()
    page.wait_for_selector(".modal-panel", state="detached", timeout=10000)
    page.wait_for_function(
        "() => !Array.from(document.querySelectorAll('.show-row')).some(el => el.innerText.includes('UI Testshow'))",
        timeout=10000,
    )
    check("Admin: Show löschen funktioniert", page.locator(".show-row", has_text="UI Testshow").count() == 0)
    check("Admin: keine JS/Konsolen-Fehler", len(errors) == 0, "; ".join(errors[:3]))
    ctx.close()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="http://127.0.0.1:8000")
    parser.add_argument("--shots", default="/tmp/weltblick-ui-shots")
    parser.add_argument("--skip-layout", action="store_true")
    parser.add_argument("--skip-admin", action="store_true")
    args = parser.parse_args()
    base = args.base.rstrip("/")
    shots = Path(args.shots)
    shots.mkdir(parents=True, exist_ok=True)

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=CHROME_ARGS)
        try:
            if not args.skip_layout:
                print("\n── Layout: Mobile + Desktop ─────────────────────────────")
                run_layout_checks(browser, base, shots)
            print("\n── PWA + Offline ────────────────────────────────────────")
            run_pwa_checks(browser, base)
            print("\n── Show-Seite ───────────────────────────────────────────")
            run_show_checks(browser, base, shots)
            print("\n── Show-Seite: 3D-Karte ─────────────────────────────────")
            run_show_3d_checks(browser, base, shots)
            print("\n── 3D-Modell & Terrain-Stabilität ───────────────────────")
            run_model_and_terrain_checks(browser, base, shots)
            print("\n── Google 3D: Fallback ohne Key / bei Fehler ────────────")
            run_google3d_checks(browser, base, shots)
            print("\n── OpenCities 3D: Editor, Szene, Fallbacks ──────────────")
            run_opencities3d_checks(browser, base, shots)
            if not args.skip_admin:
                print("\n── Admin-Abläufe ────────────────────────────────────────")
                run_admin_checks(browser, base)
        finally:
            browser.close()

    print(f"\nERGEBNIS: {passed} bestanden, {failed} fehlgeschlagen")
    if failures:
        print("Fehlgeschlagen:")
        for item in failures:
            print(" -", item)
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
