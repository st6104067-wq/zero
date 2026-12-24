#!/usr/bin/env python3
"""
Headless WebGL baker for Stage 01 Boss Fallen Angel 3D sprite sheets.
Renders 6 animations from tools/fallen_angel_3d/bake.html via Playwright Chromium
and packs transparent RGBA horizontal sprite sheets + metadata.json into assets/fallen_angel_3d/.
Automatically uses assets/fallen_angel_3d/fallen_angel_v21_textured.glb when present,
or gracefully falls back to the procedural 3D model with 0 console errors.
"""
import argparse
import base64
import functools
import http.server
import io
import json
import socketserver
import threading
import urllib.parse
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parents[1]
OUT_DIR = REPO_ROOT / "assets" / "fallen_angel_3d"
EXTERNAL_GLB = OUT_DIR / "fallen_angel_v21_textured.glb"
FRAME_SIZE = 256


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


def decode_data_url(data_url: str) -> Image.Image:
    header, b64 = data_url.split(",", 1)
    raw = base64.b64decode(b64)
    return Image.open(io.BytesIO(raw)).convert("RGBA")


def resolve_model_param(model_arg: str | None) -> tuple[str, str | None]:
    """
    Resolve --model CLI argument into a bake.html `glb` query parameter.
    Default (None) preserves automatic lookup of assets/fallen_angel_3d/fallen_angel_v21_textured.glb.
    """
    if not model_arg:
        if EXTERNAL_GLB.exists():
            return "force", str(EXTERNAL_GLB.relative_to(REPO_ROOT))
        return "none", None

    if model_arg.lower() in ("none", "procedural"):
        return "none", None

    candidate = Path(model_arg)
    if not candidate.is_absolute():
        if (REPO_ROOT / candidate).exists():
            candidate = (REPO_ROOT / candidate).resolve()
        elif (OUT_DIR / candidate).exists():
            candidate = (OUT_DIR / candidate).resolve()
        else:
            candidate = (REPO_ROOT / candidate).resolve()

    if not candidate.exists():
        raise FileNotFoundError(f"Specified model not found: {candidate}")

    rel_to_repo = candidate.relative_to(REPO_ROOT).as_posix()
    # bake.html lives in tools/fallen_angel_3d/, so ../../ reaches REPO_ROOT
    return f"../../{rel_to_repo}", rel_to_repo


def parse_args():
    parser = argparse.ArgumentParser(description="Bake Fallen Angel 3D sprite sheets via headless Playwright WebGL.")
    parser.add_argument(
        "--model",
        default=None,
        help="Optional GLB path (relative to repo root or assets/fallen_angel_3d/) to override default fallen_angel_v21_textured.glb",
    )
    parser.add_argument(
        "--material",
        choices=["auto", "blueprint_clay", "original"],
        default="auto",
        help="Material mode for external GLB (auto applies blueprint clay PBR only to untextured meshes)",
    )
    return parser.parse_args()


def main():
    args = parse_args()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    httpd, port = start_server(REPO_ROOT)
    glb_flag, resolved_model_rel = resolve_model_param(args.model)
    query = urllib.parse.urlencode({"size": FRAME_SIZE, "glb": glb_flag, "mat": args.material})
    url = f"http://127.0.0.1:{port}/tools/fallen_angel_3d/bake.html?{query}"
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
            page = browser.new_page(viewport={"width": FRAME_SIZE, "height": FRAME_SIZE})
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            page.goto(url, wait_until="networkidle")
            page.wait_for_function("() => window.__BAKER_READY__ === true", timeout=60000)

            api_info = page.evaluate("""() => {
                const api = window.__BAKER_API__;
                const sweepN = api.ANIM_SPECS.sweep.frames;
                const sweepCurve = [];
                for (let i = 0; i < sweepN; i++) {
                    const rawP = sweepN > 1 ? i / (sweepN - 1) : 0;
                    sweepCurve.push(Number(api.remapSweepProgress(rawP).toFixed(4)));
                }
                return {
                    specs: api.ANIM_SPECS,
                    camera: api.CAMERA_CONFIG,
                    modelSource: api.modelSource,
                    loadedModelUrl: api.loadedModelUrl,
                    materialMode: api.materialMode,
                    externalGlbTarget: api.externalGlbTarget,
                    externalNormalization: api.externalNormalization,
                    sweepCurve,
                };
            }""")
            specs = api_info["specs"]
            camera_cfg = api_info["camera"]
            print(
                f"Baker modelSource: {api_info['modelSource']} "
                f"(loaded: {resolved_model_rel or 'procedural'}, "
                f"materialMode: {api_info['materialMode']}, "
                f"default target: {api_info['externalGlbTarget']})"
            )

            metadata = {
                "asset": "fallen_angel_3d",
                "generator": "tools/fallen_angel_3d/bake.py (Three.js + GLTFLoader + Playwright headless WebGL)",
                "modelSource": api_info["modelSource"],
                "loadedModel": resolved_model_rel or "procedural",
                "materialMode": api_info["materialMode"],
                "externalGlbTarget": api_info["externalGlbTarget"],
                "externalNormalization": api_info["externalNormalization"],
                "frameWidth": FRAME_SIZE,
                "frameHeight": FRAME_SIZE,
                "anchor": {"x": 0.5, "y": 0.56},
                "camera": camera_cfg,
                "featherTexture": "fallen_angel_feather.png",
                "featherLayerOrder": "below_body",
                "animations": {},
            }

            all_rows = []
            max_cols = max(s["frames"] for s in specs.values())

            for anim_name, spec in specs.items():
                n_frames = spec["frames"]
                sheet = Image.new("RGBA", (FRAME_SIZE * n_frames, FRAME_SIZE), (0, 0, 0, 0))
                row_imgs = []

                for i in range(n_frames):
                    data_url = page.evaluate(
                        "([a, idx, tot]) => window.__BAKER_API__.renderFrame(a, idx, tot)",
                        [anim_name, i, n_frames],
                    )
                    frame_img = decode_data_url(data_url)
                    sheet.paste(frame_img, (i * FRAME_SIZE, 0))
                    row_imgs.append(frame_img)

                sheet_path = OUT_DIR / f"{anim_name}.png"
                sheet.save(sheet_path)
                anim_meta = {
                    "sheet": f"{anim_name}.png",
                    "frames": n_frames,
                    "fps": spec["fps"],
                    "loop": bool(spec.get("loop", False)),
                    "mirrorable": bool(spec.get("mirrorable", False)),
                    "timingCurve": spec.get("timingCurve", "linear"),
                    "label": spec.get("label", anim_name),
                    "sheetWidth": sheet.width,
                    "sheetHeight": sheet.height,
                }
                if anim_name == "sweep":
                    anim_meta["curveSamples"] = api_info["sweepCurve"]
                metadata["animations"][anim_name] = anim_meta
                all_rows.append((anim_name, row_imgs))
                print(f"Baked {anim_name}: {n_frames} frames -> {sheet_path.relative_to(REPO_ROOT)}")

            browser.close()

        meta_path = OUT_DIR / "metadata.json"
        meta_path.write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"Wrote metadata: {meta_path.relative_to(REPO_ROOT)}")

        # Save dark-background contact sheet for quick visual inspection
        cell = 112
        contact = Image.new("RGBA", (cell * max_cols, cell * len(all_rows)), (14, 16, 22, 255))
        for r_idx, (anim_name, imgs) in enumerate(all_rows):
            for c_idx, img in enumerate(imgs):
                thumb = img.resize((cell, cell), Image.Resampling.LANCZOS)
                contact.alpha_composite(thumb, (c_idx * cell, r_idx * cell))
        contact_path = SCRIPT_DIR / "frames_contact.png"
        contact.save(contact_path)
        print(f"Wrote contact sheet: {contact_path.relative_to(REPO_ROOT)}")

    finally:
        httpd.shutdown()

    if page_errors or console_errors:
        print("ERRORS FOUND:")
        for e in page_errors:
            print("  pageerror:", e)
        for e in console_errors:
            print("  console.error:", e)
        raise SystemExit(1)

    print("Bake complete with 0 console/page errors.")


if __name__ == "__main__":
    main()
