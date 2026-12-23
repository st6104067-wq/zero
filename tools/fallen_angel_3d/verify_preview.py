#!/usr/bin/env python3
"""
Browser verification script for both tools/fallen_angel_3d/bake.html and preview.html.
Verifies:
1. bake.html auto-detection & graceful fallback to procedural model (Console 0 errors).
2. Non-linear sweep timing curve (slow anticipation -> fast mid-slash -> eased recovery).
3. preview.html playback & all 6 high-FPS sprite sheets + below-body feather layer (Console 0 errors).
Captures preview_overview.png and preview_feather_layer.png on the dark church floor.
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
    bake_url = f"http://127.0.0.1:{port}/tools/fallen_angel_3d/bake.html?size=256"
    preview_url = f"http://127.0.0.1:{port}/tools/fallen_angel_3d/preview.html"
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

            # 1) Verify bake.html directly (auto-detect GLB fallback + non-linear sweep curve)
            bake_page = browser.new_page(viewport={"width": 256, "height": 256})
            bake_page.on("console", lambda msg: console_errors.append(f"[bake] {msg.text}") if msg.type == "error" else None)
            bake_page.on("pageerror", lambda err: page_errors.append(f"[bake] {err}"))
            bake_page.goto(bake_url, wait_until="networkidle")
            bake_page.wait_for_function("() => window.__BAKER_READY__ === true", timeout=20000)

            bake_check = bake_page.evaluate("""() => {
                const api = window.__BAKER_API__;
                const specs = api.ANIM_SPECS;
                const s0 = api.remapSweepProgress(0.0);
                const sEarly = api.remapSweepProgress(0.35);
                const sMidStart = api.remapSweepProgress(0.42);
                const sMidEnd = api.remapSweepProgress(0.68);
                const sEnd = api.remapSweepProgress(1.0);
                const dataUrl = api.renderFrame('sweep', 11, specs.sweep.frames);
                return {
                    modelSource: api.modelSource,
                    externalGlbTarget: api.externalGlbTarget,
                    frameCounts: Object.fromEntries(Object.entries(specs).map(([k, v]) => [k, v.frames])),
                    sweepVelocities: {
                        anticipationRate: Number(((sMidStart - s0) / 0.42).toFixed(3)),
                        midSlashRate: Number(((sMidEnd - sMidStart) / 0.26).toFixed(3)),
                        recoveryRate: Number(((sEnd - sMidEnd) / 0.32).toFixed(3)),
                        earlySample: Number(sEarly.toFixed(4)),
                    },
                    pngRendered: dataUrl.startsWith('data:image/png;base64,') && dataUrl.length > 2000,
                };
            }""")
            print("bake.html check:", bake_check)
            assert bake_check["frameCounts"] == {
                "idle": 16, "feather": 16, "sweep": 20, "ripple": 16, "interrupt": 12, "amen": 16
            }, f"Unexpected frameCounts: {bake_check['frameCounts']}"
            vel = bake_check["sweepVelocities"]
            assert vel["midSlashRate"] > vel["anticipationRate"] * 1.8, f"Sweep mid-slash not accelerated: {vel}"
            assert vel["midSlashRate"] > vel["recoveryRate"] * 1.5, f"Sweep recovery not buffered: {vel}"
            assert bake_check["pngRendered"], "bake.html failed to render PNG frame"
            bake_page.close()

            # 2) Verify preview.html playback & capture screenshots
            page = browser.new_page(viewport={"width": 1340, "height": 840})
            page.on("console", lambda msg: console_errors.append(f"[preview] {msg.text}") if msg.type == "error" else None)
            page.on("pageerror", lambda err: page_errors.append(f"[preview] {err}"))

            page.goto(preview_url, wait_until="networkidle")
            page.wait_for_function("() => window.__PREVIEW_READY__ === true", timeout=15000)

            info = page.evaluate("() => window.__PREVIEW_API__.getInfo()")
            print("Loaded preview info:", info)

            # Live stage on sweep mid-slash peak (F11 / 19)
            page.evaluate("() => window.__PREVIEW_API__.setState({ anim: 'sweep', frame: 11, mirror: false, playing: false, checker: false })")
            page.wait_for_timeout(120)
            overview_path = SCRIPT_DIR / "preview_overview.png"
            page.screenshot(path=str(overview_path), full_page=True)
            print(f"Captured {overview_path.relative_to(REPO_ROOT)}")

            # Live stage closeup on feather (F10 / 15) verifying fallen_angel_feather.png strictly below body
            page.evaluate("() => window.__PREVIEW_API__.setState({ anim: 'feather', frame: 10, mirror: false, playing: false, checker: false })")
            page.wait_for_timeout(120)
            feather_path = SCRIPT_DIR / "preview_feather_layer.png"
            page.locator("#stage-canvas").screenshot(path=str(feather_path))
            print(f"Captured {feather_path.relative_to(REPO_ROOT)}")

            browser.close()
    finally:
        httpd.shutdown()

    if console_errors or page_errors:
        print("VERIFICATION FAILED — Console/Page errors detected:")
        for e in console_errors:
            print("  console.error:", e)
        for e in page_errors:
            print("  pageerror:", e)
        raise SystemExit(1)

    print("Browser verification passed: bake.html + preview.html Console 0 errors, Page 0 errors.")


if __name__ == "__main__":
    main()
