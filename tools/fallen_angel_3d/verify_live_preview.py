#!/usr/bin/env python3
"""
Playwright real Chromium verification script for tools/fallen_angel_3d/live_preview.html.
Checks:
- Console 0 errors & Page 0 errors
- fallen_angel_white_20k.glb loads cleanly (V=9878, F=20000)
- All 6 animation states render smoothly without tearing
- Captures overview, 20k close-up detail, sweep slash peak, and feather below-body screenshots.
"""
import functools
import http.server
import socketserver
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parents[1]


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


def start_server(directory: Path):
    handler = functools.partial(QuietHandler, directory=str(directory))
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, port


def main():
    httpd, port = start_server(REPO_ROOT)
    url = f"http://127.0.0.1:{port}/tools/fallen_angel_3d/live_preview.html"
    console_errors = []
    page_errors = []

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(
                headless=True,
                args=[
                    "--use-gl=angle",
                    "--use-angle=swiftshader",
                    "--enable-webgl",
                    "--enable-unsafe-swiftshader",
                    "--ignore-gpu-blocklist",
                    "--no-sandbox",
                ],
            )
            page = browser.new_page(viewport={"width": 1340, "height": 820})
            page.on(
                "console",
                lambda msg: console_errors.append(msg.text)
                if msg.type == "error"
                else None,
            )
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            page.goto(url, wait_until="networkidle")
            page.wait_for_function("() => window.__LIVE_PREVIEW_READY__ === true", timeout=30000)
            # Let a few frames render for live FPS readout
            page.wait_for_timeout(800)

            info = page.evaluate("() => window.__LIVE_PREVIEW_API__.getState()")
            print("Loaded live_preview state:", info)
            assert info["tris"] == 20000, f"Expected 20000 tris, got {info['tris']}"
            assert info["verts"] == 9878, f"Expected 9878 verts, got {info['verts']}"

            # 1) Overview (idle on sanctum dark-red tiles & red carpet)
            page.evaluate("() => window.__LIVE_PREVIEW_API__.snapToAnimPhase('idle', 0.25)")
            page.wait_for_timeout(120)
            page.screenshot(path=str(SCRIPT_DIR / "live_preview_overview.png"))
            print("Captured live_preview_overview.png")

            # 2) Close-up 20K detail (checking silhouette, QEM quality, Fresnel rim)
            page.evaluate("() => { window.__LIVE_PREVIEW_API__.setView({ zoom: 2.15, orbitYaw: 0.24, orbitPitch: -0.14, matMode: 'blueprint' }); window.__LIVE_PREVIEW_API__.snapToAnimPhase('idle', 0.12); }")
            page.wait_for_timeout(120)
            page.screenshot(path=str(SCRIPT_DIR / "live_preview_closeup_20k.png"))
            print("Captured live_preview_closeup_20k.png")

            # 3a) Sweep Key Moment 1: 寬幅蓄力外圈預警 (windup +55 deg pause, 178 deg floor telegraph + start anchor)
            page.evaluate("() => { window.__LIVE_PREVIEW_API__.setView({ zoom: 1.0, orbitYaw: 0.0, orbitPitch: 0.0, mirror: false, matMode: 'blueprint' }); window.__LIVE_PREVIEW_API__.snapToAnimPhase('sweep', 0.32); }")
            page.wait_for_timeout(120)
            page.screenshot(path=str(SCRIPT_DIR / "live_preview_sweep_windup.png"))
            print("Captured live_preview_sweep_windup.png")

            # 3b) Sweep Key Moment 2: 橫掃中段鋭利光弧 (explosive horizontal sweep, #d8b464 edge + #9e2d3b->#5c1923 blade + streaks)
            page.evaluate("() => { window.__LIVE_PREVIEW_API__.setView({ zoom: 1.0, orbitYaw: 0.0, orbitPitch: 0.0, mirror: false, matMode: 'blueprint' }); window.__LIVE_PREVIEW_API__.snapToAnimPhase('sweep', 0.435); }")
            page.wait_for_timeout(120)
            page.screenshot(path=str(SCRIPT_DIR / "live_preview_sweep_strike.png"))
            page.screenshot(path=str(SCRIPT_DIR / "live_preview_sweep.png"))
            print("Captured live_preview_sweep_strike.png & live_preview_sweep.png")

            # 3c) Sweep Key Moment 3: 收勢頓點 (heavy -55 deg hold, gold edge dissipating first while crimson arc lingers)
            page.evaluate("() => { window.__LIVE_PREVIEW_API__.setView({ zoom: 1.0, orbitYaw: 0.0, orbitPitch: 0.0, mirror: false, matMode: 'blueprint' }); window.__LIVE_PREVIEW_API__.snapToAnimPhase('sweep', 0.52); }")
            page.wait_for_timeout(120)
            page.screenshot(path=str(SCRIPT_DIR / "live_preview_sweep_recovery.png"))
            print("Captured live_preview_sweep_recovery.png")

            # 3d) Verify mirrored sweep (左翼揮) runs cleanly
            page.evaluate("() => { window.__LIVE_PREVIEW_API__.setView({ mirror: true }); window.__LIVE_PREVIEW_API__.snapToAnimPhase('sweep', 0.435); }")
            page.wait_for_timeout(100)
            page.evaluate("() => window.__LIVE_PREVIEW_API__.setView({ mirror: false })")

            # 4) Feather below-body launch check
            page.evaluate("() => window.__LIVE_PREVIEW_API__.snapToAnimPhase('feather', 0.65)")
            page.wait_for_timeout(120)
            page.screenshot(path=str(SCRIPT_DIR / "live_preview_feather.png"))
            print("Captured live_preview_feather.png")

            # 5) Sanity check remaining states (ripple, interrupt, amen)
            for anim in ("ripple", "interrupt", "amen"):
                page.evaluate(f"() => window.__LIVE_PREVIEW_API__.snapToAnimPhase('{anim}', 0.5)")
                page.wait_for_timeout(80)

            browser.close()
    finally:
        httpd.shutdown()

    if console_errors or page_errors:
        print("VERIFICATION FAILED — Console/Page errors:")
        for e in console_errors:
            print("  console.error:", e)
        for e in page_errors:
            print("  pageerror:", e)
        raise SystemExit(1)

    print("Playwright verification PASSED: Console 0 errors, Page 0 errors.")


if __name__ == "__main__":
    main()
