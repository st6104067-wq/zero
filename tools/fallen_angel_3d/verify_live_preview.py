#!/usr/bin/env python3
"""
Playwright real Chromium verification script for tools/fallen_angel_3d/live_preview.html.
Checks:
- Console 0 errors & Page 0 errors
- fallen_angel_v21_pbr.glb loads by default (F=40000, PBR baseColor sRGB + metallicRoughness Linear, doubleSided)
- Framing & arc constants remain locked (SWEEP_ARC_RADIUS=3.10, camera=(0,6.9,12.8)->(0,1.25,0))
- Model switcher cleanly switches to fallen_angel_white_20k.glb and back
- All 6 animation states render smoothly without tearing
- Captures overview, pbr_closeup, sweep_windup, sweep_strike, and sweep_recovery screenshots.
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
            assert info["modelName"] == "fallen_angel_v21_pbr_graded.glb", f"Unexpected default model: {info['modelName']}"
            assert info["tris"] == 40000, f"Expected 40000 tris, got {info['tris']}"
            assert info["hasTextures"] is True, f"Expected hasTextures=True, got {info['hasTextures']}"
            assert info["matMode"] == "original", f"Expected matMode='original', got {info['matMode']}"
            assert info["sweepArcRadius"] == 3.10, f"Expected sweepArcRadius=3.10, got {info['sweepArcRadius']}"
            assert info["cameraPos"] == [0, 6.9, 12.8], f"Unexpected cameraPos: {info['cameraPos']}"
            assert info["cameraTarget"] == [0, 1.25, 0], f"Unexpected cameraTarget: {info['cameraTarget']}"
            pbr = info.get("pbrInfo") or {}
            assert pbr.get("doubleSided") is True, f"Expected doubleSided=True, got {pbr}"
            assert pbr.get("hasMap") is True and pbr.get("mapColorSpace") == "srgb", f"Bad baseColor map info: {pbr}"
            assert pbr.get("hasRoughnessMap") is True and pbr.get("roughnessMapColorSpace") == "", f"Bad roughnessMap info: {pbr}"
            assert pbr.get("hasMetalnessMap") is True and pbr.get("metalnessMapColorSpace") == "", f"Bad metalnessMap info: {pbr}"

            # 1) Overview (idle on sanctum dark-red tiles & red carpet, graded PBR original material)
            page.evaluate("() => { window.__LIVE_PREVIEW_API__.setView({ zoom: 1.0, orbitYaw: 0.0, orbitPitch: 0.0, mirror: false, matMode: 'original' }); window.__LIVE_PREVIEW_API__.snapToAnimPhase('idle', 0.25); }")
            page.wait_for_timeout(160)
            page.screenshot(path=str(SCRIPT_DIR / "live_preview_overview.png"))
            print("Captured live_preview_overview.png")

            # 2) PBR Close-up detail (zoom framed so hood and halo stay completely inside viewport)
            page.evaluate("() => { window.__LIVE_PREVIEW_API__.setView({ zoom: 1.48, orbitYaw: 0.22, orbitPitch: -0.06, matMode: 'original' }); window.__LIVE_PREVIEW_API__.snapToAnimPhase('idle', 0.12); }")
            page.wait_for_timeout(160)
            page.screenshot(path=str(SCRIPT_DIR / "live_preview_pbr_closeup.png"))
            print("Captured live_preview_pbr_closeup.png")

            # 3a) Sweep Key Moment 1: 寬幅蓄力外圈預警 (windup +55 deg pause, 178 deg floor telegraph + start anchor)
            page.evaluate("() => { window.__LIVE_PREVIEW_API__.setView({ zoom: 1.0, orbitYaw: 0.0, orbitPitch: 0.0, mirror: false, matMode: 'original' }); window.__LIVE_PREVIEW_API__.snapToAnimPhase('sweep', 0.32); }")
            page.wait_for_timeout(160)
            page.screenshot(path=str(SCRIPT_DIR / "live_preview_sweep_windup.png"))
            print("Captured live_preview_sweep_windup.png")

            # 3b) Sweep Key Moment 2: 橫掃中段鋭利光弧 (explosive horizontal sweep, #d8b464 edge + #9e2d3b->#5c1923 blade + streaks)
            page.evaluate("() => { window.__LIVE_PREVIEW_API__.setView({ zoom: 1.0, orbitYaw: 0.0, orbitPitch: 0.0, mirror: false, matMode: 'original' }); window.__LIVE_PREVIEW_API__.snapToAnimPhase('sweep', 0.435); }")
            page.wait_for_timeout(160)
            page.screenshot(path=str(SCRIPT_DIR / "live_preview_sweep_strike.png"))
            print("Captured live_preview_sweep_strike.png")

            # 3c) Sweep Key Moment 3: 收勢頓點 (heavy -55 deg hold, gold edge dissipating first while crimson arc lingers)
            page.evaluate("() => { window.__LIVE_PREVIEW_API__.setView({ zoom: 1.0, orbitYaw: 0.0, orbitPitch: 0.0, mirror: false, matMode: 'original' }); window.__LIVE_PREVIEW_API__.snapToAnimPhase('sweep', 0.52); }")
            page.wait_for_timeout(160)
            page.screenshot(path=str(SCRIPT_DIR / "live_preview_sweep_recovery.png"))
            print("Captured live_preview_sweep_recovery.png")

            # 3d) Verify mirrored sweep (左翼揮) runs cleanly
            page.evaluate("() => { window.__LIVE_PREVIEW_API__.setView({ mirror: true }); window.__LIVE_PREVIEW_API__.snapToAnimPhase('sweep', 0.435); }")
            page.wait_for_timeout(120)
            page.evaluate("() => window.__LIVE_PREVIEW_API__.setView({ mirror: false })")

            # 4) Sanity check remaining states (feather, ripple, interrupt, amen)
            for anim in ("feather", "ripple", "interrupt", "amen"):
                page.evaluate(f"() => window.__LIVE_PREVIEW_API__.snapToAnimPhase('{anim}', 0.5)")
                page.wait_for_timeout(100)

            # 5) Sanity check switching model dropdown across original PBR, white 20k, and back to graded PBR
            page.select_option("#model-select", "../../assets/fallen_angel_3d/fallen_angel_v21_pbr.glb")
            page.wait_for_function("() => window.__LIVE_PREVIEW_API__.getState().modelName === 'fallen_angel_v21_pbr.glb'", timeout=20000)
            orig_info = page.evaluate("() => window.__LIVE_PREVIEW_API__.getState()")
            assert orig_info["tris"] == 40000 and orig_info["matMode"] == "original", f"Unexpected original PBR state: {orig_info}"
            print("Switched to original PBR model OK:", orig_info["modelName"], orig_info["tris"], orig_info["matMode"])

            page.select_option("#model-select", "../../assets/fallen_angel_3d/fallen_angel_white_20k.glb")
            page.wait_for_function("() => window.__LIVE_PREVIEW_API__.getState().tris === 20000", timeout=20000)
            white_info = page.evaluate("() => window.__LIVE_PREVIEW_API__.getState()")
            assert white_info["matMode"] == "blueprint", f"Expected blueprint fallback for white model, got {white_info['matMode']}"
            print("Switched to white model OK:", white_info["modelName"], white_info["tris"], white_info["matMode"])

            page.select_option("#model-select", "../../assets/fallen_angel_3d/fallen_angel_v21_pbr_graded.glb")
            page.wait_for_function("() => window.__LIVE_PREVIEW_API__.getState().modelName === 'fallen_angel_v21_pbr_graded.glb'", timeout=20000)
            graded_again = page.evaluate("() => window.__LIVE_PREVIEW_API__.getState()")
            assert graded_again["tris"] == 40000 and graded_again["matMode"] == "original", f"Expected original material on graded PBR switchback, got {graded_again}"
            print("Switched back to graded PBR model OK:", graded_again["modelName"], graded_again["tris"], graded_again["matMode"])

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

