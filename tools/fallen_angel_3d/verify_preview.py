#!/usr/bin/env python3
"""
Browser verification script for tools/fallen_angel_3d/preview.html.
Checks Console 0 errors and captures verification screenshots on the dark church floor.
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
    url = f"http://127.0.0.1:{port}/tools/fallen_angel_3d/preview.html"
    console_errors = []
    page_errors = []

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True, args=["--no-sandbox"])
            page = browser.new_page(viewport={"width": 1340, "height": 840})
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            page.goto(url, wait_until="networkidle")
            page.wait_for_function("() => window.__PREVIEW_READY__ === true", timeout=15000)

            info = page.evaluate("() => window.__PREVIEW_API__.getInfo()")
            print("Loaded preview info:", info)

            # 1) Full overview with live stage on sweep mid-slash (F5)
            page.evaluate("() => window.__PREVIEW_API__.setState({ anim: 'sweep', frame: 5, mirror: false, playing: false, checker: false })")
            page.wait_for_timeout(120)
            overview_path = SCRIPT_DIR / "preview_overview.png"
            page.screenshot(path=str(overview_path), full_page=True)
            print(f"Captured {overview_path.relative_to(REPO_ROOT)}")

            # 2) Closeup of live stage on feather F5 (verifying fallen_angel_feather.png strictly below body)
            page.evaluate("() => window.__PREVIEW_API__.setState({ anim: 'feather', frame: 5, mirror: false, playing: false, checker: false })")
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

    print("Browser verification passed: Console 0 errors, Page 0 errors.")


if __name__ == "__main__":
    main()
