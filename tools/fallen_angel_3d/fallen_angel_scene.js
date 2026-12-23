import * as THREE from './vendor/three.module.js';

/**
 * 3D Fallen Angel skeletal rig & animation controller (v4 — High-Res Painterly Textures,
 * Lush 3-Tier M-Arched Wings, Sculpted Gothic Mantle & Hood, Broad-Blade Diagonal Sweep).
 * Locked 3/4 top-down camera matching Stage 01 Sanctum low-saturation dark-gold blueprint spec.
 */

export const ANIM_SPECS = {
  idle: { frames: 16, fps: 14, loop: true, timingCurve: 'linear_sine', label: '待機 Idle' },
  feather: { frames: 16, fps: 18, loop: false, timingCurve: 'ease_in_out', label: '蓄勢黑羽 Feather' },
  sweep: {
    frames: 20,
    fps: 22,
    loop: false,
    mirrorable: true,
    timingCurve: 'nonlinear_anticipation_snap_easeout',
    label: '斜下揮翼斬 Sweep',
  },
  ripple: { frames: 16, fps: 16, loop: false, timingCurve: 'ease_in_out', label: '理智波紋 Ripple' },
  interrupt: { frames: 12, fps: 18, loop: false, timingCurve: 'impact_recoil', label: '破勢硬直 Interrupt' },
  amen: { frames: 16, fps: 14, loop: false, timingCurve: 'ease_out', label: '白金收容 Amen' },
};

/**
 * Non-linear sweep time remapping (rawP in [0, 1] -> logical pose p in [0, 1]):
 * - 0.00..0.42 (slow anticipation): maps slowly to 0.00..0.30 (蓄力慢)
 * - 0.42..0.68 (fast mid-slash snap): accelerates across 0.30..0.72 (揮斬中段加速)
 * - 0.68..1.00 (buffered recovery): eases smoothly across 0.72..1.00 (收尾緩衝)
 */
export function remapSweepProgress(rawP) {
  const x = Math.max(0, Math.min(1, rawP));
  if (x <= 0.42) {
    const u = x / 0.42;
    const eased = u * u * (3 - 2 * u);
    return 0.30 * eased;
  }
  if (x <= 0.68) {
    const u = (x - 0.42) / 0.26;
    // Steep mid-slash acceleration (fast whip through impact window)
    const snap = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    return 0.30 + 0.42 * (0.28 * u + 0.72 * snap);
  }
  const u = (x - 0.68) / 0.32;
  // Ease-out cubic recovery buffer
  const easeOut = 1 - Math.pow(1 - u, 3);
  return 0.72 + 0.28 * easeOut;
}

// Framed so wide majestic M-wings & sweeping diagonal slash fit cleanly inside 256x256
export const CAMERA_CONFIG = {
  fov: 28,
  position: [0, 6.2, 11.6],
  target: [0, 1.48, 0.0],
};

/**
 * 512x512 Painterly Charcoal-Slate Robe Cloth Texture (#2a262e ~ #3f3945)
 */
function makeRobeTexture512() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  // Base warm-charcoal slate
  const baseGrad = ctx.createLinearGradient(0, 0, 0, 512);
  baseGrad.addColorStop(0.0, '#3a343e');
  baseGrad.addColorStop(0.5, '#2d2831');
  baseGrad.addColorStop(1.0, '#1d1a20');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, 512, 512);

  // Soft vertical drapery folds with dark creases and #433c48 highlights
  for (let i = 0; i < 128; i++) {
    const x = i * 4;
    const fold = Math.sin(i * 0.42) * 0.55 + Math.cos(i * 0.95) * 0.35 + Math.sin(i * 0.18) * 0.25;
    const r = Math.round(44 + fold * 16);
    const g = Math.round(40 + fold * 14);
    const b = Math.round(48 + fold * 17);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(x, 0, 4, 512);
  }

  // Painterly charcoal brushstroke grain
  for (let i = 0; i < 420; i++) {
    const x = (i * 73) % 512;
    const y = (i * 131) % 512;
    const h = 36 + (i % 64);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(215, 206, 224, 0.032)' : 'rgba(8, 7, 10, 0.065)';
    ctx.fillRect(x, y, 2, h);
  }

  // Subtle dark crimson trim hem along lower edge
  const trimGrad = ctx.createLinearGradient(0, 476, 0, 512);
  trimGrad.addColorStop(0, 'rgba(125, 41, 48, 0)');
  trimGrad.addColorStop(0.45, 'rgba(125, 41, 48, 0.58)');
  trimGrad.addColorStop(1, 'rgba(54, 18, 22, 0.85)');
  ctx.fillStyle = trimGrad;
  ctx.fillRect(0, 476, 512, 36);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * 512x512 Draped Gothic Shoulder Mantle Texture with Dark Crimson Filigree (#7d2930)
 */
function makeMantleTexture512() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, 0, 512);
  bg.addColorStop(0.0, '#413b46');
  bg.addColorStop(0.55, '#312c36');
  bg.addColorStop(1.0, '#221e26');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 512);

  // Sculpted shoulder fold shading
  for (let i = 0; i < 128; i++) {
    const x = i * 4;
    const f = Math.sin(i * 0.36) * 14 + Math.cos(i * 0.78) * 7;
    ctx.fillStyle = `rgba(${Math.max(0, Math.round(62 + f))}, ${Math.max(0, Math.round(56 + f))}, ${Math.max(0, Math.round(68 + f))}, 0.35)`;
    ctx.fillRect(x, 0, 4, 512);
  }

  // Thick dark crimson border band at mantle hem
  ctx.fillStyle = '#6c2228';
  ctx.fillRect(0, 444, 512, 42);
  ctx.fillStyle = '#47151a';
  ctx.fillRect(0, 486, 512, 26);

  // Double crisp crimson-gold piping lines
  ctx.strokeStyle = '#92353d';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 444);
  ctx.lineTo(512, 444);
  ctx.moveTo(0, 484);
  ctx.lineTo(512, 484);
  ctx.stroke();

  // Baroque gothic vine scroll filigree along the mantle hem (matching fallen_angel.png!)
  ctx.strokeStyle = 'rgba(156, 56, 62, 0.88)';
  ctx.lineWidth = 4.2;
  for (let x = 0; x < 512; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x + 4, 434);
    ctx.bezierCurveTo(x + 18, 392, x + 46, 392, x + 60, 434);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x + 32, 412, 9, 0, Math.PI * 1.6);
    ctx.stroke();

    // Subtle muted dark-gold accent dots inside scroll
    ctx.fillStyle = 'rgba(176, 128, 68, 0.65)';
    ctx.beginPath();
    ctx.arc(x + 32, 412, 2.8, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * 512x512 High-Res Alpha-Cutout Painterly Feather Texture
 * Produces broad, lush, overlapping charcoal feathers with soft barb notches,
 * shadowed roots (3D tier contrast), #3b353e sheen, and #7d2930 dark crimson veins/edges.
 */
function makeFeatherTexture512(variant = 'primary') {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);

  const isCovert = variant === 'covert';
  const isRune = variant === 'rune';
  const withCrimson = variant === 'crimson' || variant === 'primary' || isRune;

  // Build organic broad feather silhouette path with subtle barb notches
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(256, 6); // root base
  if (isCovert) {
    // Broad rounded covert scale feather
    ctx.bezierCurveTo(380, 34, 456, 150, 444, 310);
    ctx.bezierCurveTo(432, 428, 340, 496, 256, 504);
    ctx.bezierCurveTo(172, 496, 80, 428, 68, 310);
    ctx.bezierCurveTo(56, 150, 132, 34, 256, 6);
  } else {
    // Broad lush flight feather with sleek pointed falcon tip (NO needle comb!)
    ctx.bezierCurveTo(368, 28, 446, 130, 434, 275);
    // Natural outer barb notch
    ctx.lineTo(390, 294);
    ctx.lineTo(426, 312);
    ctx.bezierCurveTo(408, 400, 332, 466, 256, 506);
    ctx.bezierCurveTo(180, 466, 104, 400, 86, 312);
    // Natural inner barb notch
    ctx.lineTo(122, 292);
    ctx.lineTo(78, 274);
    ctx.bezierCurveTo(66, 130, 144, 28, 256, 6);
  }
  ctx.closePath();
  ctx.clip();

  // Rich charcoal-slate vertical gradient (dark shadowed root -> #3b353e bright mid-sheen -> deep edge)
  const vGrad = ctx.createLinearGradient(0, 0, 0, 512);
  vGrad.addColorStop(0.0, '#131116');
  vGrad.addColorStop(0.22, '#242029');
  vGrad.addColorStop(0.52, isCovert ? '#423c48' : '#3a3440');
  vGrad.addColorStop(0.82, '#2b2630');
  vGrad.addColorStop(1.0, '#19161d');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, 512, 512);

  // Horizontal 3D ridge lighting across vane so overlapping feathers read individually
  const hGrad = ctx.createLinearGradient(64, 0, 448, 0);
  hGrad.addColorStop(0.0, 'rgba(10, 9, 13, 0.72)');
  hGrad.addColorStop(0.28, 'rgba(78, 72, 86, 0.25)');
  hGrad.addColorStop(0.47, 'rgba(138, 132, 148, 0.36)');
  hGrad.addColorStop(0.54, 'rgba(30, 27, 34, 0.42)');
  hGrad.addColorStop(0.75, 'rgba(92, 86, 102, 0.22)');
  hGrad.addColorStop(1.0, 'rgba(10, 9, 13, 0.75)');
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, 512, 512);

  // Fine painterly feather barb striations
  for (let y = 16; y < 504; y += 7) {
    const light = (y % 14 === 0);
    ctx.strokeStyle = light ? 'rgba(218, 214, 228, 0.14)' : 'rgba(12, 10, 15, 0.24)';
    ctx.lineWidth = light ? 2.0 : 2.6;
    ctx.beginPath();
    ctx.moveTo(256, y);
    ctx.lineTo(54, y + 72);
    ctx.moveTo(256, y);
    ctx.lineTo(458, y + 72);
    ctx.stroke();
  }

  // Subtle dark crimson inner veins & rim sheen (#7d2930)
  if (withCrimson) {
    const crGrad = ctx.createLinearGradient(0, 100, 0, 480);
    crGrad.addColorStop(0.0, 'rgba(125, 41, 48, 0.0)');
    crGrad.addColorStop(0.35, 'rgba(125, 41, 48, 0.48)');
    crGrad.addColorStop(0.78, 'rgba(125, 41, 48, 0.36)');
    crGrad.addColorStop(1.0, 'rgba(92, 28, 34, 0.05)');
    ctx.strokeStyle = crGrad;
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.moveTo(256, 60);
    ctx.lineTo(256, 480);
    ctx.stroke();

    // Subtle crimson edge highlight along outer vane
    ctx.strokeStyle = 'rgba(138, 44, 52, 0.62)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(418, 120);
    ctx.quadraticCurveTo(426, 310, 260, 496);
    ctx.moveTo(94, 120);
    ctx.quadraticCurveTo(86, 310, 252, 496);
    ctx.stroke();
  }

  // Central shaft (rachis) with crisp charcoal-silver ridge
  ctx.strokeStyle = 'rgba(178, 174, 188, 0.58)';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(256, 8);
  ctx.lineTo(256, 492);
  ctx.stroke();

  if (isRune) {
    // Signature dark-crimson & antique-gold wrist rune band from fallen_angel.png
    ctx.strokeStyle = 'rgba(166, 54, 58, 0.90)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(256, 220, 62, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(182, 132, 72, 0.78)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(156, 298);
    ctx.lineTo(356, 298);
    ctx.moveTo(256, 120);
    ctx.lineTo(256, 340);
    ctx.stroke();
  }

  // Crisp hand-drawn dark ink border inside clip for sharp 256x256 tier separation
  ctx.strokeStyle = 'rgba(7, 6, 9, 0.94)';
  ctx.lineWidth = 12;
  ctx.stroke();
  // Subtle cool-charcoal inner rim highlight just inside the ink border
  ctx.strokeStyle = 'rgba(136, 132, 150, 0.16)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Curved broad 3D feather card geometry (relies on 512x512 alpha cutout for organic feather silhouette).
 * Extends along -Y with subtle 3D camber so rim light catches each overlapping tier cleanly.
 */
function createBroadFeatherGeometry(length, width, curveBack = 0.08, curveSide = 0.0) {
  const segsY = 6;
  const segsX = 2;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let iy = 0; iy <= segsY; iy++) {
    const v = iy / segsY;
    const y = -v * length;
    const sweepX = curveSide * v * v;
    const archZ = -curveBack * Math.sin(v * Math.PI * 0.9);

    for (let ix = 0; ix <= segsX; ix++) {
      const u = ix / segsX;
      const localX = (u - 0.5) * width + sweepX;
      // Gentle convex camber along central shaft
      const ridgeZ = ix === 1 ? 0.032 * (1 - v * 0.4) : -0.014;
      positions.push(localX, y, archZ + ridgeZ);
      uvs.push(u, 1 - v);
    }
  }

  for (let iy = 0; iy < segsY; iy++) {
    for (let ix = 0; ix < segsX; ix++) {
      const a = iy * (segsX + 1) + ix;
      const b = a + 1;
      const c = (iy + 1) * (segsX + 1) + ix;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/**
 * Flowing gothic tattered cloth drape (wide-to-narrow asymmetric organic ribbons, never comb spikes).
 */
function createRobeDrapeGeometry(width, length, curlZ = 0.10, sway = 0.08, seed = 0) {
  const segsY = 8;
  const segsX = 2;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let iy = 0; iy <= segsY; iy++) {
    const v = iy / segsY;
    const y = -v * length;
    // Keeps lush cloth width until v > 0.65, then tapers into an asymmetric gothic tatter
    let wFactor = 1.0 + Math.sin(v * Math.PI * 0.8) * 0.18;
    if (v > 0.62) {
      const t = (v - 0.62) / 0.38;
      wFactor *= Math.max(0.06, 1 - Math.pow(t, 1.35) * 0.94);
    }
    const w = width * wFactor;
    const z = curlZ * Math.sin(v * Math.PI * 0.85) + Math.cos(v * 3.8 + seed) * 0.03;
    const xDrift = sway * v * v + Math.sin(v * 4.0 + seed) * width * 0.12;

    for (let ix = 0; ix <= segsX; ix++) {
      const u = ix / segsX;
      const lx = (u - 0.5) * w + xDrift;
      const pleatZ = ix === 1 ? 0.035 * (1 - v * 0.5) : -0.015;
      positions.push(lx, y, z + pleatZ);
      uvs.push(u, 1 - v);
    }
  }

  for (let iy = 0; iy < segsY; iy++) {
    for (let ix = 0; ix < segsX; ix++) {
      const a = iy * (segsX + 1) + ix;
      const b = a + 1;
      const c = (iy + 1) * (segsX + 1) + ix;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/**
 * 256x64 razor-sharp dark crimson slash blade gradient texture:
 * crisp muted-crimson leading outer edge fading smoothly to transparent inner wake & tail.
 */
function makeSlashBladeTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 64);

  // Build pixel-exact 2D gradient: u = along arc (0=tail -> 1=leading tip), v = across blade (0=inner -> 1=outer razor)
  const img = ctx.createImageData(256, 64);
  const d = img.data;
  for (let y = 0; y < 64; y++) {
    const v = 1 - y / 63; // 0 = inner edge, 1 = outer razor edge
    const radial = Math.pow(v, 1.75);
    const core = Math.exp(-Math.pow((v - 0.86) / 0.14, 2));
    for (let x = 0; x < 256; x++) {
      const u = x / 255; // 0 = trailing tail, 1 = leading blade tip
      let along = 0;
      if (u < 0.82) {
        along = Math.pow(u / 0.82, 1.35);
      } else {
        along = Math.pow(1 - (u - 0.82) / 0.18, 0.7);
      }
      const alpha = Math.max(0, Math.min(1, radial * along * 1.35));
      const r = Math.round(162 + core * 78);
      const g = Math.round(36 + core * 54);
      const b = Math.round(42 + core * 40);
      const idx = (y * 256 + x) * 4;
      d[idx] = r;
      d[idx + 1] = g;
      d[idx + 2] = b;
      d[idx + 3] = Math.round(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Razor-thin, needle-tipped crimson slash blade arc with UVs hugging the outer wingtip sweep.
 */
function createSlashCrescentGeometry(innerR = 1.66, outerR = 2.02, arc = Math.PI * 0.88) {
  const segs = 44;
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const a = -arc * 0.5 + t * arc;
    const taper = Math.pow(Math.sin(t * Math.PI), 1.45);
    const rOut = innerR + (outerR - innerR) * taper;
    positions.push(Math.cos(a) * innerR, Math.sin(a) * innerR, 0);
    positions.push(Math.cos(a) * rOut, Math.sin(a) * rOut, 0);
    uvs.push(t, 0);
    uvs.push(t, 1);
  }
  for (let i = 0; i < segs; i++) {
    const k = i * 2;
    indices.push(k, k + 1, k + 2);
    indices.push(k + 1, k + 3, k + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/**
 * Build one lush, broad, 3-tier M-arched Angel Wing (NO comb gaps!).
 * Tier 1: Overlapping Coverts (覆羽) along high rising arch & wrist crest
 * Tier 2: Broad tightly-shingled Secondary Flight Feathers (次級飛羽)
 * Tier 3: Wide sweeping Primary Long Feathers (初級長羽) fanning outward & downward
 * side = +1 for viewer-right, -1 for viewer-left.
 */
function buildWing(side, mats) {
  const wingBase = new THREE.Group();
  wingBase.position.set(side * 0.34, 0.36, -0.24);

  // Joint 1: Shoulder — sweeps steeply UP & OUT to build the majestic M-arch peak
  const shoulder = new THREE.Group();
  wingBase.add(shoulder);

  // Subtle dark internal wing structure (hidden under overlapping coverts, no visible shiny tube)
  const innerRidge = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.06, 0.96, 6, 10),
    mats.robe
  );
  innerRidge.position.set(side * 0.42, 0.48, -0.02);
  innerRidge.rotation.z = -side * 0.68;
  shoulder.add(innerRidge);

  // Subtle crimson collar trim where wing meets shoulder mantle
  const wingCollar = new THREE.Mesh(
    new THREE.TorusGeometry(0.15, 0.022, 6, 16),
    mats.crimsonTrim
  );
  wingCollar.position.set(side * 0.14, 0.14, 0.05);
  wingCollar.rotation.y = side * 0.72;
  shoulder.add(wingCollar);

  // Inner Secondary Flight Feathers (Tier 2 — WIDE overlapping blades, 0 gaps)
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    const len = 1.08 + t * 0.56;
    const f = new THREE.Mesh(
      createBroadFeatherGeometry(len, 0.54, 0.10, side * 0.06),
      i % 2 === 0 ? mats.featherDark : mats.featherCrimson
    );
    f.position.set(side * (0.14 + t * 0.76), 0.16 + t * 0.78, -0.05 - t * 0.02);
    f.rotation.z = side * (0.14 + t * 0.10);
    f.rotation.y = side * (-0.08);
    shoulder.add(f);
  }

  // Inner Upper Coverts (Tier 1 — lush overlapping scales crowning the rising arch)
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const f = new THREE.Mesh(
      createBroadFeatherGeometry(0.62 + t * 0.18, 0.46, 0.06, side * 0.04),
      mats.featherCovert
    );
    f.position.set(side * (0.10 + t * 0.78), 0.28 + t * 0.76, 0.075 + t * 0.008);
    f.rotation.z = side * (0.22 + t * 0.12);
    f.rotation.x = -0.10;
    shoulder.add(f);
  }

  // Joint 2: High Wrist Crest / Elbow — broad outward arch curving gracefully down
  const elbow = new THREE.Group();
  elbow.position.set(side * 0.88, 0.98, 0.02);
  shoulder.add(elbow);

  // Subtle dark internal wrist core (hidden beneath layered coverts)
  const elbowRidge = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.055, 0.94, 6, 10),
    mats.robe
  );
  elbowRidge.position.set(side * 0.46, -0.22, -0.04);
  elbowRidge.rotation.z = side * 1.18;
  elbow.add(elbowRidge);

  // Signature crimson/gold rune covert plaque on wrist crest (matches fallen_angel.png)
  const runeFeather = new THREE.Mesh(
    createBroadFeatherGeometry(0.72, 0.48, 0.06, side * 0.06),
    mats.featherRune
  );
  runeFeather.position.set(side * 0.28, 0.04, 0.13);
  runeFeather.rotation.z = side * 0.44;
  runeFeather.rotation.x = -0.10;
  elbow.add(runeFeather);

  // Mid-wing Coverts (Tier 1 — dense shingled row)
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const f = new THREE.Mesh(
      createBroadFeatherGeometry(0.68 + t * 0.22, 0.46, 0.07, side * 0.05),
      i === 2 ? mats.featherRune : mats.featherCovert
    );
    f.position.set(side * (0.04 + t * 0.86), 0.10 - t * 0.38, 0.085 - t * 0.01);
    f.rotation.z = side * (0.30 + t * 0.22);
    f.rotation.x = -0.06;
    elbow.add(f);
  }

  // Mid-wing Secondary Flight Feathers (Tier 2 — wide overlapping lush curtain)
  for (let i = 0; i < 8; i++) {
    const t = i / 7;
    const len = 1.54 + Math.sin(t * Math.PI * 0.88) * 0.46;
    const f = new THREE.Mesh(
      createBroadFeatherGeometry(len, 0.50, 0.12, side * 0.10),
      i % 2 === 0 ? mats.featherCrimson : mats.featherDark
    );
    f.position.set(side * (0.04 + t * 0.90), -0.02 - t * 0.40, -0.02 - t * 0.02);
    f.rotation.z = side * (0.20 + t * 0.24);
    f.rotation.y = side * (-0.08 - t * 0.05);
    elbow.add(f);
  }

  // Joint 3: Wing Tip / Outer Pinion — wide sweeping Primary Long Feathers (Tier 3)
  const tip = new THREE.Group();
  tip.position.set(side * 0.92, -0.42, -0.04);
  elbow.add(tip);

  for (let i = 0; i < 8; i++) {
    const t = i / 7;
    const len = 2.02 - t * 0.16 + Math.sin(t * Math.PI) * 0.24;
    const f = new THREE.Mesh(
      createBroadFeatherGeometry(len, 0.44 - t * 0.06, 0.14, side * (0.16 + t * 0.10)),
      i % 2 === 1 ? mats.featherCrimson : mats.featherDark
    );
    f.position.set(side * (t * 0.56), 0.08 - t * 0.36, 0.01 - t * 0.03);
    f.rotation.z = side * (0.30 + t * 0.36);
    f.rotation.y = side * (-0.08 - t * 0.08);
    tip.add(f);
  }

  // Outer wingtip covert layer
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    const f = new THREE.Mesh(
      createBroadFeatherGeometry(0.92 - t * 0.14, 0.40, 0.07, side * 0.08),
      mats.featherCovert
    );
    f.position.set(side * (0.02 + t * 0.46), 0.16 - t * 0.28, 0.07 - t * 0.01);
    f.rotation.z = side * (0.36 + t * 0.24);
    tip.add(f);
  }

  return { wingBase, shoulder, elbow, tip, side };
}

export function createFallenAngelScene(canvas, options = {}) {
  const width = options.width || 256;
  const height = options.height || 256;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
    premultipliedAlpha: false,
  });
  renderer.setSize(width, height, false);
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.24;

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(CAMERA_CONFIG.fov, width / height, 0.1, 100);
  camera.position.set(...CAMERA_CONFIG.position);
  camera.lookAt(...CAMERA_CONFIG.target);

  // Low-saturation cool-gray 3-point studio lighting (key + rim + soft fill)
  // Guarantees every cloth fold, mantle filigree, and 3-tier feather reads clearly on dark church floor!
  const hemiLight = new THREE.HemisphereLight(0x9eb2cc, 0x2c2228, 1.55);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xe8dfd4, 2.35);
  keyLight.position.set(-2.8, 7.2, 5.8);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xa8c4e0, 2.55);
  rimLight.position.set(3.8, 5.6, -3.2);
  scene.add(rimLight);

  const softFill = new THREE.DirectionalLight(0x90a4be, 1.35);
  softFill.position.set(-4.0, 3.6, -3.8);
  scene.add(softFill);

  const crimsonFill = new THREE.PointLight(0x9c2f36, 0.85, 8.5);
  crimsonFill.position.set(0, 1.9, 1.8);
  scene.add(crimsonFill);

  // High-resolution 512x512 procedural painterly textures
  const robeTex = makeRobeTexture512();
  const mantleTex = makeMantleTexture512();
  const featherTexDark = makeFeatherTexture512('dark');
  const featherTexCrimson = makeFeatherTexture512('crimson');
  const featherTexCovert = makeFeatherTexture512('covert');
  const featherTexRune = makeFeatherTexture512('rune');

  const mats = {
    robe: new THREE.MeshStandardMaterial({
      map: robeTex,
      color: 0xffffff,
      roughness: 0.82,
      metalness: 0.10,
      side: THREE.DoubleSide,
    }),
    mantle: new THREE.MeshStandardMaterial({
      map: mantleTex,
      color: 0xffffff,
      roughness: 0.76,
      metalness: 0.14,
      side: THREE.DoubleSide,
    }),
    hoodVoid: new THREE.MeshBasicMaterial({
      color: 0x020203,
      side: THREE.DoubleSide,
    }),
    crimsonTrim: new THREE.MeshStandardMaterial({
      color: 0x7d2930,
      emissive: 0x2a0b0e,
      roughness: 0.54,
      metalness: 0.22,
    }),
    halo: new THREE.MeshStandardMaterial({
      color: 0x721e24,
      emissive: 0x5c171d,
      emissiveIntensity: 0.58,
      roughness: 0.46,
      metalness: 0.28,
    }),
    eye: new THREE.MeshBasicMaterial({
      color: 0xd43636,
    }),
    featherDark: new THREE.MeshStandardMaterial({
      map: featherTexDark,
      color: 0xffffff,
      alphaTest: 0.32,
      roughness: 0.66,
      metalness: 0.18,
      side: THREE.DoubleSide,
    }),
    featherCrimson: new THREE.MeshStandardMaterial({
      map: featherTexCrimson,
      color: 0xffffff,
      alphaTest: 0.32,
      roughness: 0.62,
      metalness: 0.20,
      side: THREE.DoubleSide,
    }),
    featherCovert: new THREE.MeshStandardMaterial({
      map: featherTexCovert,
      color: 0xffffff,
      alphaTest: 0.30,
      roughness: 0.58,
      metalness: 0.22,
      side: THREE.DoubleSide,
    }),
    featherRune: new THREE.MeshStandardMaterial({
      map: featherTexRune,
      color: 0xffffff,
      alphaTest: 0.30,
      roughness: 0.56,
      metalness: 0.24,
      side: THREE.DoubleSide,
    }),
    slashTrail: new THREE.MeshBasicMaterial({
      map: makeSlashBladeTexture(),
      color: 0xffffff,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  };

  // --- Helpers for Hand-Drawn Ink Silhouette & Sculpted Cloth Folds ---
  const inkOutlineMat = new THREE.MeshBasicMaterial({
    color: 0x09070c,
    side: THREE.BackSide,
  });
  const crimsonInkOutlineMat = new THREE.MeshBasicMaterial({
    color: 0x240c10,
    side: THREE.BackSide,
  });
  mats.inkOutline = inkOutlineMat;
  mats.crimsonInkOutline = crimsonInkOutlineMat;

  function addInkOutline(parentMesh, scaleX = 1.055, scaleY = 1.035, scaleZ = 1.055, mat = inkOutlineMat) {
    const hull = new THREE.Mesh(parentMesh.geometry, mat);
    hull.scale.set(scaleX, scaleY, scaleZ);
    parentMesh.add(hull);
    return hull;
  }

  function sculptClothFolds(geom, amp = 0.045, freq = 7, phase = 0.4) {
    const pos = geom.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const r = Math.hypot(x, z);
      if (r < 0.025) continue;
      const angle = Math.atan2(z, x);
      const fold = Math.sin(angle * freq + y * 1.4 + phase) * 0.65 + Math.cos(angle * (freq - 2) - y * 0.9) * 0.35;
      const factor = 1 + fold * amp;
      pos.setX(i, x * factor);
      pos.setZ(i, z * factor);
    }
    pos.needsUpdate = true;
    geom.computeVertexNormals();
    return geom;
  }

  // --- Root Skeleton ---
  const angelRoot = new THREE.Group();
  scene.add(angelRoot);

  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 1.50, 0);
  angelRoot.add(torsoPivot);

  // Flowing sculpted Gothic lower robe core with creased drapery folds
  const skirtPoints = [
    new THREE.Vector2(0.06, -1.42),
    new THREE.Vector2(0.22, -1.16),
    new THREE.Vector2(0.36, -0.78),
    new THREE.Vector2(0.45, -0.34),
    new THREE.Vector2(0.44, 0.04),
    new THREE.Vector2(0.38, 0.36),
    new THREE.Vector2(0.32, 0.64),
  ];
  const lowerRobeGeom = sculptClothFolds(new THREE.LatheGeometry(skirtPoints, 26), 0.075, 7, 0.3);
  const lowerRobe = new THREE.Mesh(lowerRobeGeom, mats.robe);
  lowerRobe.scale.set(0.98, 1.0, 0.80);
  addInkOutline(lowerRobe, 1.05, 1.02, 1.05);
  torsoPivot.add(lowerRobe);

  // Multi-layered staggered tattered cloak panels with varied heights & organic asymmetry
  const drapeDefs = [
    { x: -0.36, y: -0.02, z: 0.21, w: 0.36, l: 1.06, curl: 0.14, sway: -0.22, rz: -0.16, seed: 1 },
    { x: 0.35, y: -0.08, z: 0.22, w: 0.40, l: 1.38, curl: 0.15, sway: 0.20, rz: 0.15, seed: 2 },
    { x: -0.15, y: -0.14, z: 0.32, w: 0.32, l: 1.52, curl: 0.12, sway: -0.08, rz: -0.05, seed: 3 },
    { x: 0.12, y: -0.20, z: 0.31, w: 0.35, l: 1.24, curl: 0.13, sway: 0.10, rz: 0.06, seed: 4 },
    { x: -0.46, y: -0.06, z: -0.02, w: 0.38, l: 1.32, curl: -0.06, sway: -0.24, rz: -0.24, seed: 5 },
    { x: 0.46, y: -0.02, z: -0.03, w: 0.34, l: 1.04, curl: -0.06, sway: 0.24, rz: 0.22, seed: 6 },
    { x: -0.04, y: -0.16, z: -0.29, w: 0.50, l: 1.56, curl: -0.14, sway: -0.05, rz: -0.02, seed: 7 },
    { x: 0.24, y: -0.24, z: -0.24, w: 0.34, l: 1.18, curl: -0.11, sway: 0.12, rz: 0.08, seed: 8 },
  ];
  for (const d of drapeDefs) {
    const mesh = new THREE.Mesh(
      createRobeDrapeGeometry(d.w, d.l, d.curl, d.sway, d.seed),
      mats.robe
    );
    mesh.position.set(d.x, d.y, d.z);
    mesh.rotation.z = d.rz;
    torsoPivot.add(mesh);
  }

  // Crimson waist sash
  const belt = new THREE.Mesh(
    new THREE.TorusGeometry(0.41, 0.032, 8, 24),
    mats.crimsonTrim
  );
  belt.rotation.x = Math.PI / 2;
  belt.scale.set(1.0, 0.80, 1.0);
  belt.position.set(0, -0.04, 0.04);
  torsoPivot.add(belt);

  // Chest / Broad Shoulder Mantle pivot
  const chestPivot = new THREE.Group();
  chestPivot.position.set(0, 0.14, 0);
  torsoPivot.add(chestPivot);

  // Broad, creased Gothic shoulder mantle with dark crimson vine filigree & ink outline
  const mantlePts = [
    new THREE.Vector2(0.78, -0.06),
    new THREE.Vector2(0.71, 0.18),
    new THREE.Vector2(0.56, 0.40),
    new THREE.Vector2(0.40, 0.56),
    new THREE.Vector2(0.24, 0.68),
  ];
  const mantleGeom = sculptClothFolds(new THREE.LatheGeometry(mantlePts, 28), 0.055, 8, 0.7);
  const mantle = new THREE.Mesh(mantleGeom, mats.mantle);
  mantle.scale.set(1.06, 1.0, 0.78);
  addInkOutline(mantle, 1.045, 1.03, 1.055, crimsonInkOutlineMat);
  chestPivot.add(mantle);

  // Flowing Gothic front lapels with crimson trim (matching fallen_angel.png front V-drapes)
  for (const side of [-1, 1]) {
    const lapel = new THREE.Mesh(
      createRobeDrapeGeometry(0.28, 1.24, 0.18, side * 0.24, side > 0 ? 11 : 12),
      mats.mantle
    );
    lapel.position.set(side * 0.26, 0.44, 0.34);
    lapel.rotation.z = side * 0.14;
    lapel.rotation.y = side * -0.22;
    chestPivot.add(lapel);
  }

  // Layered draped cloak sleeves blending naturally into shoulder mantle (no cylindrical cuffs)
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.54, 0.32, 0.08);
  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.54, 0.32, 0.08);
  chestPivot.add(leftArmPivot, rightArmPivot);

  for (const [arm, side] of [[leftArmPivot, -1], [rightArmPivot, 1]]) {
    const outerDrape = new THREE.Mesh(
      createRobeDrapeGeometry(0.36, 0.96, 0.14, side * 0.10, side > 0 ? 13 : 14),
      mats.mantle
    );
    outerDrape.position.set(side * 0.06, 0.06, 0.08);
    outerDrape.rotation.z = side * 0.20;
    outerDrape.rotation.y = side * -0.32;
    arm.add(outerDrape);

    const innerDrape = new THREE.Mesh(
      createRobeDrapeGeometry(0.30, 0.84, 0.16, side * -0.06, side > 0 ? 15 : 16),
      mats.robe
    );
    innerDrape.position.set(side * 0.02, 0.02, 0.14);
    innerDrape.rotation.z = side * 0.08;
    innerDrape.rotation.y = side * -0.18;
    arm.add(innerDrape);
  }

  // --- Sculpted Thick Gothic Hood (creased cowl + ink outline, zero smooth sphere look) ---
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.64, 0.06);
  chestPivot.add(headPivot);

  const cowlPts = [
    new THREE.Vector2(0.39, -0.16),
    new THREE.Vector2(0.41, 0.02),
    new THREE.Vector2(0.35, 0.22),
    new THREE.Vector2(0.24, 0.42),
    new THREE.Vector2(0.11, 0.56),
    new THREE.Vector2(0.015, 0.66),
  ];
  const hoodGeom = sculptClothFolds(new THREE.LatheGeometry(cowlPts, 24), 0.065, 5, 0.2);
  const hoodOuter = new THREE.Mesh(hoodGeom, mats.robe);
  hoodOuter.scale.set(0.94, 1.0, 1.08);
  hoodOuter.rotation.x = 0.18;
  addInkOutline(hoodOuter, 1.07, 1.045, 1.07);
  headPivot.add(hoodOuter);

  // Thick forward brow peak & side cowl drapes
  const hoodBrow = new THREE.Mesh(
    new THREE.ConeGeometry(0.28, 0.44, 14),
    mats.robe
  );
  hoodBrow.position.set(0, 0.31, 0.16);
  hoodBrow.rotation.x = 0.88;
  hoodBrow.scale.set(1.04, 1.0, 0.66);
  addInkOutline(hoodBrow, 1.08, 1.05, 1.08);
  headPivot.add(hoodBrow);

  const hoodPeak = new THREE.Mesh(
    new THREE.ConeGeometry(0.24, 0.48, 12),
    mats.robe
  );
  hoodPeak.position.set(0, 0.25, -0.22);
  hoodPeak.rotation.x = -0.82;
  addInkOutline(hoodPeak, 1.08, 1.05, 1.08);
  headPivot.add(hoodPeak);

  // Crisp dark crimson inner cowl rim border
  const hoodRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.33, 0.020, 8, 26, Math.PI * 1.16),
    mats.crimsonTrim
  );
  hoodRim.position.set(0, 0.08, 0.29);
  hoodRim.rotation.z = -Math.PI * 0.08;
  hoodRim.rotation.x = 0.22;
  hoodRim.scale.set(0.92, 1.16, 1.0);
  headPivot.add(hoodRim);

  // Pure pitch-black shadow void inside cowl
  const faceVoid = new THREE.Mesh(
    new THREE.SphereGeometry(0.295, 16, 12),
    mats.hoodVoid
  );
  faceVoid.position.set(0, 0.04, 0.16);
  faceVoid.scale.set(0.86, 1.08, 0.90);
  headPivot.add(faceVoid);

  // Cold, razor-slit downward-slanted dark crimson eyes
  const eyeShape = new THREE.Shape();
  eyeShape.moveTo(-0.092, 0.002);
  eyeShape.quadraticCurveTo(0.0, 0.022, 0.092, 0.004);
  eyeShape.quadraticCurveTo(0.0, -0.013, -0.092, 0.002);
  const eyeGeom = new THREE.ShapeGeometry(eyeShape);

  const leftEye = new THREE.Mesh(eyeGeom, mats.eye);
  leftEye.position.set(-0.098, 0.08, 0.43);
  leftEye.rotation.z = -0.26;
  leftEye.rotation.y = -0.15;
  const rightEye = new THREE.Mesh(eyeGeom, mats.eye);
  rightEye.position.set(0.098, 0.08, 0.43);
  rightEye.rotation.z = 0.26;
  rightEye.rotation.y = 0.15;
  headPivot.add(leftEye, rightEye);

  // Floating dark crimson thin halo above pointed cowl
  const haloGroup = new THREE.Group();
  haloGroup.position.set(0, 0.72, -0.06);
  headPivot.add(haloGroup);

  const haloRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.56, 0.028, 10, 48),
    mats.halo
  );
  haloRing.rotation.x = Math.PI / 2 - 0.16;
  haloRing.scale.set(1.14, 0.88, 1.0);
  haloGroup.add(haloRing);

  // --- Articulated 3-Joint Broad M-Arched Wings ---
  const leftWing = buildWing(-1, mats);
  const rightWing = buildWing(1, mats);
  chestPivot.add(leftWing.wingBase, rightWing.wingBase);

  // Razor-thin crimson blade slash arc hugging the sweeping wingtip path
  const slashArc = new THREE.Mesh(
    createSlashCrescentGeometry(1.82, 2.04, Math.PI * 0.78),
    mats.slashTrail
  );
  slashArc.position.set(0.15, 1.45, 1.15);
  slashArc.rotation.x = -0.34;
  scene.add(slashArc);

  function applyNeutralPose() {
    angelRoot.position.set(0, 0, 0);
    angelRoot.rotation.set(0, 0, 0);
    angelRoot.scale.set(1, 1, 1);

    torsoPivot.position.set(0, 1.50, 0);
    torsoPivot.rotation.set(0.06, 0, 0);
    chestPivot.rotation.set(0.04, 0, 0);
    headPivot.rotation.set(0.14, 0, 0);

    leftArmPivot.rotation.set(0.06, 0.0, -0.04);
    rightArmPivot.rotation.set(0.06, 0.0, 0.04);

    haloGroup.position.set(0, 0.72, -0.06);
    haloGroup.rotation.set(0, 0, 0);
    haloGroup.scale.setScalar(1);

    // Wide majestic M-shaped open wings (consistent right-hand rule: -Y pulls -X wing back, +Y pulls +X wing back)
    leftWing.wingBase.rotation.set(0.0, -0.14, 0.0);
    leftWing.shoulder.rotation.set(0.05, 0.0, 0.02);
    leftWing.elbow.rotation.set(0.04, -0.04, 0.02);
    leftWing.tip.rotation.set(0.0, -0.04, 0.02);

    rightWing.wingBase.rotation.set(0.0, 0.14, 0.0);
    rightWing.shoulder.rotation.set(0.05, 0.0, -0.02);
    rightWing.elbow.rotation.set(0.04, 0.04, -0.02);
    rightWing.tip.rotation.set(0.0, 0.04, -0.02);

    mats.halo.color.setHex(0x721e24);
    mats.halo.emissiveIntensity = 0.58;
    mats.eye.color.setHex(0xd43636);
    mats.slashTrail.opacity = 0.0;
    crimsonFill.intensity = 0.85;

    for (const m of Object.values(mats)) {
      if (m !== mats.slashTrail) {
        m.transparent = false;
        m.opacity = 1.0;
      }
    }
  }

  function smoothstep(a, b, x) {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function sampleCurve(keys, t) {
    if (t <= keys[0][0]) return keys[0][1];
    if (t >= keys[keys.length - 1][0]) return keys[keys.length - 1][1];
    for (let i = 0; i < keys.length - 1; i++) {
      const [t0, v0] = keys[i];
      const [t1, v1] = keys[i + 1];
      if (t >= t0 && t <= t1) {
        return lerp(v0, v1, smoothstep(t0, t1, t));
      }
    }
    return keys[keys.length - 1][1];
  }

  function setPose(animName, frameIndex, totalFrames) {
    applyNeutralPose();
    const spec = ANIM_SPECS[animName] || ANIM_SPECS.idle;
    const N = totalFrames || spec.frames;
    const rawP = spec.loop ? frameIndex / N : (N > 1 ? frameIndex / (N - 1) : 0);
    const p = animName === 'sweep' ? remapSweepProgress(rawP) : rawP;

    if (animName === 'idle') {
      const w = p * Math.PI * 2;
      const breath = Math.sin(w);
      const wingLag = Math.sin(w - 0.55);
      const tipLag = Math.sin(w - 1.1);

      angelRoot.position.y = breath * 0.06;
      torsoPivot.rotation.x += breath * 0.022;
      headPivot.rotation.x += -breath * 0.024;
      haloGroup.position.y += Math.sin(w + 0.4) * 0.032;
      haloGroup.rotation.z = Math.sin(w * 0.5) * 0.024;

      leftWing.shoulder.rotation.z += breath * 0.045;
      rightWing.shoulder.rotation.z += -breath * 0.045;
      leftWing.elbow.rotation.z += wingLag * 0.045;
      rightWing.elbow.rotation.z += -wingLag * 0.045;
      leftWing.tip.rotation.z += tipLag * 0.05;
      rightWing.tip.rotation.z += -tipLag * 0.05;
    } else if (animName === 'feather') {
      // Pull wings cleanly back behind shoulder plane while keeping broad M-wing grandeur
      const charge = sampleCurve([
        [0.0, 0.0],
        [0.32, 0.88],
        [0.64, 1.0],
        [0.84, 0.90],
        [1.0, 0.22],
      ], p);

      angelRoot.position.y = charge * 0.14;
      torsoPivot.rotation.x = 0.06 + charge * 0.12;
      chestPivot.rotation.x = 0.04 + charge * 0.08;
      headPivot.rotation.x = 0.14 - charge * 0.08;

      leftWing.wingBase.rotation.y = -0.14 - charge * 0.44;
      leftWing.shoulder.rotation.z = 0.02 - charge * 0.12;
      leftWing.elbow.rotation.z = 0.02 - charge * 0.14;

      rightWing.wingBase.rotation.y = 0.14 + charge * 0.44;
      rightWing.shoulder.rotation.z = -0.02 + charge * 0.12;
      rightWing.elbow.rotation.z = -0.02 + charge * 0.14;

      haloGroup.position.y += charge * 0.05;
      mats.halo.emissiveIntensity = 0.58 + charge * 0.85;
      crimsonFill.intensity = 0.85 + charge * 0.85;
      mats.eye.color.setHex(0xd43636).lerp(new THREE.Color(0xf45c52), charge);
    } else if (animName === 'sweep') {
      // BROAD-BLADE 3D DIAGONAL WING SLASH (upper-right -> lower-left) — ZERO FOLDED UMBRELLA!
      // F0-F1 (p=0.00..0.11): Open M-wing stance
      // F2-F3 (p=0.22..0.33): Anti-arch wind-up; left wing opens WIDE (>=50°) to balance; right wing pulls high-back
      // F4-F6 (p=0.44..0.67): Left wing STAYS OPEN; right wing sweeps broadside forward-down-left with crimson arc
      // F7-F9 (p=0.78..1.00): Crisp recovery back to open stance

      const torsoYaw = sampleCurve([
        [0.0, 0.0],
        [0.11, 0.06],
        [0.26, 0.34],    // coil torso back-right
        [0.44, -0.16],   // torso leads forward-left FIRST
        [0.58, -0.44],   // strong cross-body twist while keeping wing plane broad
        [0.72, -0.34],
        [1.0, 0.0],
      ], p);
      const chestYaw = sampleCurve([
        [0.0, 0.0],
        [0.26, 0.18],
        [0.44, -0.22],
        [0.58, -0.28],
        [0.74, -0.18],
        [1.0, 0.0],
      ], p);
      const torsoPitch = sampleCurve([
        [0.0, 0.06],
        [0.26, -0.15],   // anti-arch back
        [0.52, 0.18],    // lean forward into cleave
        [0.68, 0.24],
        [1.0, 0.06],
      ], p);
      const torsoRoll = sampleCurve([
        [0.0, 0.0],
        [0.26, -0.10],
        [0.56, 0.14],
        [1.0, 0.0],
      ], p);

      angelRoot.position.x = sampleCurve([
        [0.0, 0.0],
        [0.26, 0.16],
        [0.58, -0.20],
        [1.0, 0.0],
      ], p);
      angelRoot.position.y = sampleCurve([
        [0.0, 0.0],
        [0.26, 0.14],
        [0.58, -0.04],
        [1.0, 0.0],
      ], p);
      angelRoot.position.z = sampleCurve([
        [0.0, 0.0],
        [0.26, -0.12],
        [0.58, 0.24],
        [1.0, 0.0],
      ], p);

      torsoPivot.rotation.set(torsoPitch, torsoYaw, torsoRoll);
      chestPivot.rotation.set(0.04, chestYaw, torsoRoll * 0.4);
      headPivot.rotation.set(0.12 - torsoPitch * 0.35, -(torsoYaw + chestYaw) * 0.60, -torsoRoll * 0.45);

      // NON-SLASHING LEFT WING (-X): counter-opens WIDE outward-left in world space despite torso twist!
      const lwSpread = sampleCurve([
        [0.0, 0.0],
        [0.11, 0.15],
        [0.26, 0.92],    // F2-F3: wide open counterbalance
        [0.56, 1.0],     // F4-F6: STAYS WIDE OPEN in world space!
        [0.74, 0.68],
        [1.0, 0.0],
      ], p);
      const lwCounterYaw = sampleCurve([
        [0.0, -0.14],
        [0.26, -0.34],   // flares back-left during coil
        [0.56, 0.32],    // counter-rotates against torsoYaw so left wing stays wide open to the left!
        [0.76, 0.10],
        [1.0, -0.14],
      ], p);
      leftWing.wingBase.rotation.set(-0.08 * lwSpread, lwCounterYaw, 0.0);
      leftWing.shoulder.rotation.set(0.05 - 0.18 * lwSpread, 0.0, 0.02 - lwSpread * 0.30);
      leftWing.elbow.rotation.set(0.04, -0.04, 0.02 - lwSpread * 0.18);
      leftWing.tip.rotation.set(0.0, -0.04, 0.02 - lwSpread * 0.10);

      // SLASHING RIGHT WING (+X): F5 sweeps broad diagonal front-center, F6 snaps across toward lower-left!
      const rwBaseYaw = sampleCurve([
        [0.0, 0.14],
        [0.11, 0.24],
        [0.28, 0.60],    // F2-F3: pulled high-back behind right shoulder line
        [0.44, -0.06],   // F4: wide sweeping mid-entry
        [0.56, -0.70],   // F5: broad open feather blade sweeping diagonally front-down
        [0.67, -1.24],   // F6: snaps all the way across front torso to lower-left!
        [0.82, -0.32],
        [1.0, 0.14],
      ], p);
      // Negative pitch tilts broad feathered wing surface UP toward 3/4 camera (zero umbrella!)
      const rwBasePitch = sampleCurve([
        [0.0, 0.0],
        [0.28, -0.24],
        [0.46, -0.36],
        [0.58, -0.34],
        [0.68, -0.24],
        [0.82, -0.10],
        [1.0, 0.0],
      ], p);
      const rwShoulderZ = sampleCurve([
        [0.0, -0.02],
        [0.28, 0.36],    // F2-F3: high upper-right wind-up
        [0.46, 0.06],    // F4: upper-front diagonal sweep
        [0.58, -0.32],   // F5: broad diagonal cleave down
        [0.68, -0.44],   // F6: lower-left follow-through
        [0.82, -0.16],
        [1.0, -0.02],
      ], p);
      // Positive elbowYaw opens outer primary feathers broadside toward camera as wing crosses front!
      const rwElbowYaw = sampleCurve([
        [0.0, 0.04],
        [0.28, 0.18],
        [0.46, 0.16],
        [0.58, 0.28],
        [0.68, 0.36],
        [0.80, 0.12],
        [1.0, 0.04],
      ], p);
      const rwElbowZ = sampleCurve([
        [0.0, -0.02],
        [0.30, 0.24],
        [0.46, 0.16],
        [0.62, -0.12],
        [1.0, -0.02],
      ], p);
      const rwTipZ = sampleCurve([
        [0.0, -0.02],
        [0.34, 0.22],
        [0.50, 0.14],
        [0.66, -0.12],
        [1.0, -0.02],
      ], p);

      rightWing.wingBase.rotation.set(rwBasePitch, rwBaseYaw, 0.0);
      rightWing.shoulder.rotation.set(0.05 + rwBasePitch * 0.36, 0.0, rwShoulderZ);
      rightWing.elbow.rotation.set(0.04, rwElbowYaw, rwElbowZ);
      rightWing.tip.rotation.set(0.0, rwElbowYaw * 0.35, rwTipZ);

      // Sharp gradient crimson blade arc tightly hugging wingtip path from upper-right -> lower-left
      const slashAlpha = sampleCurve([
        [0.0, 0.0],
        [0.36, 0.0],
        [0.46, 0.85],
        [0.58, 1.0],
        [0.69, 0.58],
        [0.78, 0.0],
        [1.0, 0.0],
      ], p);
      mats.slashTrail.opacity = slashAlpha;
      const slashT = smoothstep(0.38, 0.72, p);
      slashArc.rotation.z = lerp(0.40, -2.15, slashT);
      slashArc.position.set(
        lerp(0.24, -0.48, slashT),
        lerp(1.68, 0.94, slashT),
        1.32
      );
      crimsonFill.intensity = 0.85 + slashAlpha * 1.25;
    } else if (animName === 'ripple') {
      const lift = sampleCurve([
        [0.0, 0.0],
        [0.34, 1.0],
        [0.74, 0.92],
        [1.0, 0.12],
      ], p);
      const pulse = Math.sin(p * Math.PI * 2);

      angelRoot.position.y = lift * 0.24;
      torsoPivot.rotation.x = 0.06 - lift * 0.10;
      headPivot.rotation.x = 0.14 - lift * 0.10;

      haloGroup.position.y += lift * 0.09;
      haloGroup.rotation.x = lift * 0.14;
      haloGroup.scale.setScalar(1.0 + lift * 0.12);

      const flare = sampleCurve([
        [0.0, 0.0],
        [0.24, -0.26],
        [0.60, 0.42],
        [1.0, 0.0],
      ], p);
      leftWing.shoulder.rotation.z = 0.02 + flare * 0.16;
      rightWing.shoulder.rotation.z = -0.02 - flare * 0.16;
      leftWing.elbow.rotation.z = 0.02 + flare * 0.14 + pulse * 0.04;
      rightWing.elbow.rotation.z = -0.02 - flare * 0.14 - pulse * 0.04;

      mats.halo.color.setHex(0x96262c);
      mats.halo.emissiveIntensity = 0.58 + lift * 1.35;
      mats.eye.color.setHex(0xd43636).lerp(new THREE.Color(0xff6b5c), lift);
      crimsonFill.intensity = 0.85 + lift * 1.35;
    } else if (animName === 'interrupt') {
      const recoil = sampleCurve([
        [0.0, 0.25],
        [0.22, 1.0],
        [0.60, 0.80],
        [1.0, 0.52],
      ], p);
      const shake = Math.sin(p * Math.PI * 6) * 0.04 * (1 - p * 0.4);

      angelRoot.position.set(shake, -recoil * 0.06, -recoil * 0.30);
      torsoPivot.rotation.set(-recoil * 0.34, 0.14 * recoil, -0.13 * recoil);
      chestPivot.rotation.set(-recoil * 0.16, -0.08 * recoil, 0.06 * recoil);
      headPivot.rotation.set(-recoil * 0.32, 0.16 * recoil, 0.16 * recoil);

      haloGroup.position.set(-0.08 * recoil, 0.68, -0.12);
      haloGroup.rotation.set(-0.26 * recoil, 0, 0.30 * recoil);

      leftWing.wingBase.rotation.y = -0.14 - recoil * 0.40;
      leftWing.shoulder.rotation.z = 0.02 + recoil * 0.20;
      leftWing.elbow.rotation.z = 0.02 - recoil * 0.16;

      rightWing.wingBase.rotation.y = 0.14 + recoil * 0.26;
      rightWing.shoulder.rotation.z = -0.02 - recoil * 0.10;
      rightWing.elbow.rotation.z = -0.02 + recoil * 0.24;

      mats.halo.emissiveIntensity = 0.25;
      mats.eye.color.setHex(0x9a2d30);
      crimsonFill.intensity = 0.50;
    } else if (animName === 'amen') {
      const fold = sampleCurve([
        [0.0, 0.0],
        [0.45, 0.85],
        [0.75, 1.0],
        [1.0, 1.0],
      ], p);
      const fade = sampleCurve([
        [0.0, 1.0],
        [0.54, 1.0],
        [0.86, 0.48],
        [1.0, 0.15],
      ], p);

      angelRoot.position.y = -fold * 0.26;
      angelRoot.scale.setScalar(1.0 - fold * 0.14);
      torsoPivot.rotation.x = 0.06 + fold * 0.30;
      chestPivot.rotation.x = 0.04 + fold * 0.12;
      headPivot.rotation.x = 0.14 + fold * 0.26;

      haloGroup.position.y = 0.72 - fold * 0.22;
      haloGroup.rotation.x = fold * 0.20;
      mats.halo.emissiveIntensity = Math.max(0.04, 0.58 * (1 - fold * 0.92));
      mats.eye.color.setHex(0xd43636).lerp(new THREE.Color(0x9aa4b2), fold * 0.88);

      // Graceful forward-wrapping shroud fold
      leftWing.wingBase.rotation.y = -0.14 + fold * 1.08;
      leftWing.shoulder.rotation.z = 0.02 + fold * 0.34;
      leftWing.elbow.rotation.z = 0.02 + fold * 0.20;

      rightWing.wingBase.rotation.y = 0.14 - fold * 1.08;
      rightWing.shoulder.rotation.z = -0.02 - fold * 0.34;
      rightWing.elbow.rotation.z = -0.02 - fold * 0.20;

      crimsonFill.intensity = 0.85 * (1 - fold);
      if (fade < 0.999) {
        for (const m of Object.values(mats)) {
          if (m !== mats.slashTrail) {
            m.transparent = true;
            m.opacity = fade;
          }
        }
      }
    }
  }

  function render() {
    renderer.render(scene, camera);
  }

  setPose('idle', 0, ANIM_SPECS.idle.frames);
  render();

  return {
    scene,
    camera,
    renderer,
    angelRoot,
    slashArc,
    mats,
    crimsonFill,
    sampleCurve,
    setPose,
    render,
    ANIM_SPECS,
  };
}
