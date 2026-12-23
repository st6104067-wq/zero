import * as THREE from './vendor/three.module.js';

/**
 * 3D Fallen Angel skeletal rig & animation controller (v3 Gothic slender proportions).
 * Locked 3/4 top-down camera matching Stage 01 Sanctum blueprint aesthetic
 * (low saturation slate charcoal, muted dark crimson, subtle dark gold accents).
 */

export const ANIM_SPECS = {
  idle: { frames: 8, fps: 8, loop: true, label: '待機 Idle' },
  feather: { frames: 8, fps: 10, loop: false, label: '蓄勢黑羽 Feather' },
  sweep: { frames: 10, fps: 14, loop: false, mirrorable: true, label: '斜下揮翼斬 Sweep' },
  ripple: { frames: 8, fps: 10, loop: false, label: '理智波紋 Ripple' },
  interrupt: { frames: 6, fps: 12, loop: false, label: '破勢硬直 Interrupt' },
  amen: { frames: 10, fps: 10, loop: false, label: '白金收容 Amen' },
};

// Framed to accommodate the taller slender Gothic robe + sharp high-arched wings cleanly
export const CAMERA_CONFIG = {
  fov: 28,
  position: [0, 6.4, 11.2],
  target: [0, 1.32, 0.0],
};

function makeClothTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#252931';
  ctx.fillRect(0, 0, 256, 256);

  // Vertical gothic drapery folds
  for (let i = 0; i < 64; i++) {
    const x = i * 4;
    const v = 35 + Math.floor(Math.sin(i * 0.62) * 10 + Math.cos(i * 1.35) * 5);
    ctx.fillStyle = `rgb(${v}, ${v + 2}, ${v + 6})`;
    ctx.fillRect(x, 0, 4, 256);
  }
  for (let y = 0; y < 256; y += 3) {
    ctx.fillStyle = 'rgba(255,255,255,0.022)';
    ctx.fillRect(0, y, 256, 1);
  }
  // Weathered darkening toward tattered hem
  const grad = ctx.createLinearGradient(0, 130, 0, 256);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(7,9,13,0.62)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 130, 256, 126);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function makeMantleTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#292d37';
  ctx.fillRect(0, 0, 256, 128);

  for (let y = 0; y < 128; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? 'rgba(255,255,255,0.028)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(0, y, 256, 2);
  }

  // Subtle dark crimson trim + muted antique gold gothic scroll
  ctx.fillStyle = '#5a2024';
  ctx.fillRect(0, 110, 256, 10);
  ctx.fillStyle = '#3b1418';
  ctx.fillRect(0, 120, 256, 8);
  ctx.strokeStyle = 'rgba(154, 110, 58, 0.68)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  for (let x = 0; x <= 256; x += 32) {
    ctx.moveTo(x + 4, 107);
    ctx.bezierCurveTo(x + 12, 93, x + 20, 93, x + 28, 107);
  }
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function makeFeatherTexture(withCrimsonEdge = true, runeBand = false) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');

  // Slate-charcoal base with crisp highlights along rachis for dark-floor separation
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#1c1f27');
  grad.addColorStop(0.28, '#333946');
  grad.addColorStop(0.72, '#242933');
  grad.addColorStop(1.0, '#14171e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);

  const sideGrad = ctx.createLinearGradient(0, 0, 128, 0);
  sideGrad.addColorStop(0.0, 'rgba(6,8,12,0.72)');
  sideGrad.addColorStop(0.32, 'rgba(98,108,124,0.24)');
  sideGrad.addColorStop(0.50, 'rgba(148,158,176,0.42)');
  sideGrad.addColorStop(0.68, 'rgba(76,84,98,0.18)');
  sideGrad.addColorStop(1.0, 'rgba(6,8,12,0.72)');
  ctx.fillStyle = sideGrad;
  ctx.fillRect(0, 0, 128, 256);

  ctx.strokeStyle = 'rgba(224, 232, 245, 0.15)';
  ctx.lineWidth = 1.5;
  for (let y = 10; y < 252; y += 6) {
    ctx.beginPath();
    ctx.moveTo(64, y);
    ctx.lineTo(8, y + 20);
    ctx.moveTo(64, y);
    ctx.lineTo(120, y + 20);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(166, 176, 194, 0.6)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(64, 0);
  ctx.lineTo(64, 250);
  ctx.stroke();

  if (withCrimsonEdge) {
    const edgeGrad = ctx.createLinearGradient(0, 0, 0, 256);
    edgeGrad.addColorStop(0.0, 'rgba(110, 34, 38, 0.18)');
    edgeGrad.addColorStop(0.38, 'rgba(134, 42, 46, 0.88)');
    edgeGrad.addColorStop(0.84, 'rgba(98, 30, 34, 0.72)');
    edgeGrad.addColorStop(1.0, 'rgba(68, 22, 26, 0.12)');
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(0, 0, 10, 256);
    ctx.fillRect(118, 0, 10, 256);
  }

  if (runeBand) {
    ctx.strokeStyle = 'rgba(170, 66, 54, 0.82)';
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    ctx.arc(64, 92, 18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(178, 126, 62, 0.7)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(40, 120);
    ctx.lineTo(88, 120);
    ctx.moveTo(64, 64);
    ctx.lineTo(64, 126);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Razor-sharp, sleek tapered 3D feather blade extending along -Y.
 */
function createFeatherGeometry(length, width, curveBack = 0.06, curveSide = 0.0) {
  const segsY = 8;
  const segsX = 2;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let iy = 0; iy <= segsY; iy++) {
    const v = iy / segsY;
    const y = -v * length;
    // Sleek lance-like feather silhouette tapering cleanly to a needle point
    let profile = Math.sin(Math.pow(v, 0.54) * Math.PI);
    if (v > 0.52) {
      const tipT = (v - 0.52) / 0.48;
      profile *= Math.pow(1 - tipT, 1.35);
    }
    profile = v >= 0.99 ? 0.008 : Math.max(0.015, profile);
    const halfW = (width * 0.5) * profile;
    const sweepX = curveSide * Math.pow(v, 1.75);
    const archZ = -curveBack * Math.sin(v * Math.PI * 0.88);

    for (let ix = 0; ix <= segsX; ix++) {
      const u = ix / segsX;
      const localX = (u - 0.5) * 2 * halfW + sweepX;
      const ridgeZ = ix === 1 ? 0.026 * (1 - v * 0.7) : -0.014;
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

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Irregular tattered gothic cloth ribbon (asymmetric organic taper, not uniform triangles).
 */
function createTatterStripGeometry(width, length, curlZ = 0.08, seed = 0) {
  const segsY = 8;
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let iy = 0; iy <= segsY; iy++) {
    const v = iy / segsY;
    const y = -v * length;
    // Slight wavy flare then slender ragged taper to wispy point
    const organicWave = 1 + Math.sin(v * 7.5 + seed * 2.1) * 0.14;
    const w = Math.max(0.012, width * Math.pow(1 - v, 0.85) * organicWave);
    const z = curlZ * Math.sin(v * Math.PI * 0.92) + Math.cos(v * 4.2 + seed) * 0.025;
    const xDrift = Math.sin(v * 3.8 + seed * 1.7) * width * 0.28 + (seed % 2 === 0 ? 1 : -1) * v * v * 0.05;
    positions.push(-w * 0.5 + xDrift, y, z);
    positions.push(w * 0.5 + xDrift, y, z);
    uvs.push(0, 1 - v);
    uvs.push(1, 1 - v);
  }
  for (let iy = 0; iy < segsY; iy++) {
    const a = iy * 2;
    indices.push(a, a + 2, a + 1);
    indices.push(a + 1, a + 2, a + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/**
 * Razor-thin, needle-tipped crimson slash blade arc (not a thick flat ring).
 */
function createSlashCrescentGeometry(innerR = 1.52, outerR = 1.74, arc = Math.PI * 0.86) {
  const segs = 36;
  const positions = [];
  const indices = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const a = -arc * 0.5 + t * arc;
    // Sharp blade taper: needle-thin at both ends, crisp slim edge in center
    const taper = Math.pow(Math.sin(t * Math.PI), 1.65);
    const rOut = innerR + (outerR - innerR) * taper;
    positions.push(Math.cos(a) * innerR, Math.sin(a) * innerR, 0);
    positions.push(Math.cos(a) * rOut, Math.sin(a) * rOut, 0);
  }
  for (let i = 0; i < segs; i++) {
    const k = i * 2;
    indices.push(k, k + 1, k + 2);
    indices.push(k + 1, k + 3, k + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/**
 * Build one complete 3-joint articulated wing with sharp staggered Gothic feathers.
 * side = +1 for viewer-right, -1 for viewer-left.
 */
function buildWing(side, mats) {
  const wingBase = new THREE.Group();
  wingBase.position.set(side * 0.26, 0.44, -0.22);

  // Joint 1: Shoulder — sweeps steeply UP & OUT to form high arch peak
  const shoulder = new THREE.Group();
  wingBase.add(shoulder);

  const innerBone = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.088, 1.06, 6, 12),
    mats.featherCovert
  );
  innerBone.position.set(side * 0.42, 0.48, 0.02);
  innerBone.rotation.z = -side * 0.70;
  shoulder.add(innerBone);

  // Inner secondary feathers — sharper & staggered lengths
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    const stagger = (i % 2 === 0 ? 0.14 : -0.06);
    const len = 0.98 + t * 0.62 + stagger;
    const f = new THREE.Mesh(
      createFeatherGeometry(len, 0.22, 0.08, side * 0.06),
      i % 2 === 0 ? mats.featherDark : mats.featherCrimson
    );
    f.position.set(side * (0.12 + t * 0.72), 0.14 + t * 0.74, -0.04 - t * 0.02);
    f.rotation.z = side * (0.08 + t * 0.11);
    f.rotation.y = side * (-0.12);
    shoulder.add(f);
  }

  // Upper covert feathers on rising arch
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    const f = new THREE.Mesh(
      createFeatherGeometry(0.50 + t * 0.16, 0.20, 0.05, side * 0.03),
      mats.featherCovert
    );
    f.position.set(side * (0.10 + t * 0.68), 0.24 + t * 0.74, 0.06 + t * 0.006);
    f.rotation.z = side * (0.16 + t * 0.10);
    f.rotation.x = -0.10;
    shoulder.add(f);
  }

  // Joint 2: High Wrist Crest / Elbow
  const elbow = new THREE.Group();
  elbow.position.set(side * 0.82, 0.94, 0.02);
  shoulder.add(elbow);

  const elbowBone = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.08, 0.98, 6, 12),
    mats.featherCovert
  );
  elbowBone.position.set(side * 0.44, -0.22, -0.02);
  elbowBone.rotation.z = side * 1.12;
  elbow.add(elbowBone);

  // Subtle crimson/gold sigil covert on wrist peak
  const runeFeather = new THREE.Mesh(
    createFeatherGeometry(0.64, 0.25, 0.05, side * 0.05),
    mats.featherRune
  );
  runeFeather.position.set(side * 0.22, 0.06, 0.09);
  runeFeather.rotation.z = side * 0.38;
  runeFeather.rotation.x = -0.12;
  elbow.add(runeFeather);

  // Mid-wing upper covert fan
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    const f = new THREE.Mesh(
      createFeatherGeometry(0.56 + t * 0.20, 0.21, 0.06, side * 0.04),
      i === 1 ? mats.featherRune : mats.featherCovert
    );
    f.position.set(side * (0.04 + t * 0.76), 0.10 - t * 0.42, 0.065 - t * 0.01);
    f.rotation.z = side * (0.28 + t * 0.20);
    f.rotation.x = -0.08;
    elbow.add(f);
  }

  // Mid-wing long razor secondary blades (staggered)
  for (let i = 0; i < 8; i++) {
    const t = i / 7;
    const stagger = (i % 2 === 0 ? 0.16 : -0.08);
    const len = 1.52 + Math.sin(t * Math.PI * 0.9) * 0.50 + stagger;
    const f = new THREE.Mesh(
      createFeatherGeometry(len, 0.22, 0.10, side * 0.09),
      i % 2 === 0 ? mats.featherCrimson : mats.featherDark
    );
    f.position.set(side * (0.04 + t * 0.80), -0.02 - t * 0.42, -0.02 - t * 0.025);
    f.rotation.z = side * (0.16 + t * 0.22);
    f.rotation.y = side * (-0.10 - t * 0.06);
    elbow.add(f);
  }

  // Joint 3: Wing Tip / Outer Pinion — long sharp scythe-like primary feathers
  const tip = new THREE.Group();
  tip.position.set(side * 0.82, -0.44, -0.04);
  elbow.add(tip);

  for (let i = 0; i < 8; i++) {
    const t = i / 7;
    const stagger = (i % 2 === 1 ? 0.18 : -0.06);
    const len = 1.92 - t * 0.14 + Math.sin(t * Math.PI) * 0.26 + stagger;
    const f = new THREE.Mesh(
      createFeatherGeometry(len, 0.19 - t * 0.03, 0.12, side * (0.14 + t * 0.08)),
      i % 2 === 1 ? mats.featherCrimson : mats.featherDark
    );
    f.position.set(side * (t * 0.44), 0.06 - t * 0.36, 0.01 - t * 0.03);
    f.rotation.z = side * (0.26 + t * 0.36);
    f.rotation.y = side * (-0.10 - t * 0.10);
    tip.add(f);
  }

  for (let i = 0; i < 4; i++) {
    const t = i / 3;
    const f = new THREE.Mesh(
      createFeatherGeometry(0.82 - t * 0.12, 0.18, 0.06, side * 0.06),
      mats.featherCovert
    );
    f.position.set(side * (0.02 + t * 0.36), 0.14 - t * 0.28, 0.06 - t * 0.01);
    f.rotation.z = side * (0.34 + t * 0.22);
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
  renderer.toneMappingExposure = 1.18;

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(CAMERA_CONFIG.fov, width / height, 0.1, 100);
  camera.position.set(...CAMERA_CONFIG.position);
  camera.lookAt(...CAMERA_CONFIG.target);

  // Low-saturation lighting with ~15-20% boosted cool-gray Rim Light for dark church floor readability
  const hemiLight = new THREE.HemisphereLight(0x90a6c4, 0x261d21, 1.38);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xe2d2be, 2.10);
  keyLight.position.set(-3.0, 6.8, 5.5);
  scene.add(keyLight);

  // Boosted cool-gray rim light (+18%) for crisp feather & tattered cloak edge separation
  const rimLight = new THREE.DirectionalLight(0xa2c0de, 2.32);
  rimLight.position.set(3.8, 5.4, -3.4);
  scene.add(rimLight);

  const backFill = new THREE.DirectionalLight(0x8ba2be, 1.18);
  backFill.position.set(-3.9, 3.4, -4.2);
  scene.add(backFill);

  const crimsonFill = new THREE.PointLight(0x962c32, 0.95, 8.5);
  crimsonFill.position.set(0, 1.95, 1.65);
  scene.add(crimsonFill);

  const clothTex = makeClothTexture();
  const mantleTex = makeMantleTexture();
  const featherTexDark = makeFeatherTexture(false, false);
  const featherTexCrimson = makeFeatherTexture(true, false);
  const featherTexRune = makeFeatherTexture(true, true);

  const mats = {
    robe: new THREE.MeshStandardMaterial({
      map: clothTex,
      color: 0xffffff,
      roughness: 0.84,
      metalness: 0.12,
      side: THREE.DoubleSide,
    }),
    mantle: new THREE.MeshStandardMaterial({
      map: mantleTex,
      color: 0xffffff,
      roughness: 0.80,
      metalness: 0.14,
      side: THREE.DoubleSide,
    }),
    hoodVoid: new THREE.MeshBasicMaterial({
      color: 0x020203,
      side: THREE.DoubleSide,
    }),
    crimsonTrim: new THREE.MeshStandardMaterial({
      color: 0x6a2328,
      emissive: 0x22090b,
      roughness: 0.56,
      metalness: 0.24,
    }),
    halo: new THREE.MeshStandardMaterial({
      color: 0x6c1d22,
      emissive: 0x5c181d,
      emissiveIntensity: 0.52,
      roughness: 0.48,
      metalness: 0.3,
    }),
    eye: new THREE.MeshBasicMaterial({
      color: 0xc83232,
    }),
    featherDark: new THREE.MeshStandardMaterial({
      map: featherTexDark,
      color: 0xffffff,
      roughness: 0.64,
      metalness: 0.22,
      side: THREE.DoubleSide,
    }),
    featherCrimson: new THREE.MeshStandardMaterial({
      map: featherTexCrimson,
      color: 0xffffff,
      roughness: 0.62,
      metalness: 0.24,
      side: THREE.DoubleSide,
    }),
    featherCovert: new THREE.MeshStandardMaterial({
      map: featherTexDark,
      color: 0xe2e8f4,
      roughness: 0.58,
      metalness: 0.24,
      side: THREE.DoubleSide,
    }),
    featherRune: new THREE.MeshStandardMaterial({
      map: featherTexRune,
      color: 0xffffff,
      roughness: 0.56,
      metalness: 0.24,
      side: THREE.DoubleSide,
    }),
    slashTrail: new THREE.MeshBasicMaterial({
      color: 0x9c262e,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  };

  // --- Root Skeleton (Tall, slender Gothic Reaper proportions) ---
  const angelRoot = new THREE.Group();
  scene.add(angelRoot);

  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 1.56, 0);
  angelRoot.add(torsoPivot);

  // Elongated slender fluted lower robe (~1.55x longer downward)
  const skirtPoints = [
    new THREE.Vector2(0.05, -1.52),
    new THREE.Vector2(0.16, -1.28),
    new THREE.Vector2(0.28, -0.92),
    new THREE.Vector2(0.38, -0.48),
    new THREE.Vector2(0.40, -0.10),
    new THREE.Vector2(0.34, 0.28),
    new THREE.Vector2(0.28, 0.64),
  ];
  const lowerRobe = new THREE.Mesh(
    new THREE.LatheGeometry(skirtPoints, 20),
    mats.robe
  );
  lowerRobe.scale.set(0.92, 1.0, 0.78);
  torsoPivot.add(lowerRobe);

  // Multi-layered, irregular staggered tattered gothic cloth strips (no symmetric sawtooth)
  const stripDefs = [
    { x: -0.32, y: -0.22, z: 0.16, w: 0.20, l: 1.18, rz: -0.16, curl: 0.10, seed: 1 },
    { x: -0.18, y: -0.26, z: 0.25, w: 0.22, l: 1.48, rz: -0.05, curl: 0.12, seed: 2 },
    { x: -0.02, y: -0.24, z: 0.27, w: 0.19, l: 1.32, rz: 0.02, curl: 0.09, seed: 3 },
    { x: 0.13, y: -0.28, z: 0.24, w: 0.24, l: 1.56, rz: 0.07, curl: 0.13, seed: 4 },
    { x: 0.29, y: -0.20, z: 0.15, w: 0.18, l: 1.08, rz: 0.18, curl: 0.08, seed: 5 },
    // Outer ragged side shreds
    { x: -0.38, y: -0.12, z: -0.02, w: 0.22, l: 1.24, rz: -0.24, curl: -0.06, seed: 6 },
    { x: 0.37, y: -0.15, z: -0.04, w: 0.20, l: 1.36, rz: 0.22, curl: -0.07, seed: 7 },
    // Inner shadowed layer & long trailing back shreds
    { x: -0.10, y: -0.32, z: -0.22, w: 0.28, l: 1.42, rz: -0.08, curl: -0.12, seed: 8 },
    { x: 0.16, y: -0.30, z: -0.24, w: 0.26, l: 1.28, rz: 0.09, curl: -0.10, seed: 9 },
    { x: 0.0, y: -0.26, z: -0.28, w: 0.32, l: 1.52, rz: 0.01, curl: -0.14, seed: 10 },
  ];
  for (const s of stripDefs) {
    const mesh = new THREE.Mesh(
      createTatterStripGeometry(s.w, s.l, s.curl, s.seed),
      mats.robe
    );
    mesh.position.set(s.x, s.y, s.z);
    mesh.rotation.z = s.rz;
    torsoPivot.add(mesh);
  }

  // Slender waist sash belt
  const belt = new THREE.Mesh(
    new THREE.TorusGeometry(0.35, 0.028, 8, 22),
    mats.crimsonTrim
  );
  belt.rotation.x = Math.PI / 2;
  belt.scale.set(0.95, 0.80, 1.0);
  belt.position.set(0, -0.02, 0.02);
  torsoPivot.add(belt);

  // Chest / Mantle pivot
  const chestPivot = new THREE.Group();
  chestPivot.position.set(0, 0.14, 0);
  torsoPivot.add(chestPivot);

  // Narrower, steeper Gothic shoulder mantle
  const mantlePts = [
    new THREE.Vector2(0.58, -0.02),
    new THREE.Vector2(0.52, 0.26),
    new THREE.Vector2(0.36, 0.50),
    new THREE.Vector2(0.22, 0.66),
  ];
  const mantle = new THREE.Mesh(
    new THREE.LatheGeometry(mantlePts, 22),
    mats.mantle
  );
  mantle.scale.set(0.98, 1.0, 0.74);
  chestPivot.add(mantle);

  // Natural narrow draped tattered cloak sleeves (NO protruding cylindrical cuffs)
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.36, 0.34, 0.06);
  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.36, 0.34, 0.06);
  chestPivot.add(leftArmPivot, rightArmPivot);

  for (const [arm, side] of [[leftArmPivot, -1], [rightArmPivot, 1]]) {
    // Primary narrow cloak drape hanging closely along robe silhouette
    const drapeOuter = new THREE.Mesh(
      createTatterStripGeometry(0.24, 1.04, 0.10, side > 0 ? 11 : 12),
      mats.robe
    );
    drapeOuter.position.set(side * 0.06, 0.04, 0.08);
    drapeOuter.rotation.z = side * 0.14;
    drapeOuter.rotation.y = side * -0.35;
    arm.add(drapeOuter);

    // Secondary shorter inner tattered shroud strip blending into mantle
    const drapeInner = new THREE.Mesh(
      createTatterStripGeometry(0.18, 0.78, 0.14, side > 0 ? 13 : 14),
      mats.mantle
    );
    drapeInner.position.set(side * 0.02, 0.08, 0.14);
    drapeInner.rotation.z = side * 0.06;
    drapeInner.rotation.y = side * -0.18;
    arm.add(drapeInner);
  }

  // Slender front gothic stole lapels
  for (const side of [-1, 1]) {
    const lapel = new THREE.Mesh(
      createTatterStripGeometry(0.16, 1.02, 0.12, side > 0 ? 15 : 16),
      mats.mantle
    );
    lapel.position.set(side * 0.21, 0.42, 0.28);
    lapel.rotation.z = side * 0.10;
    lapel.rotation.y = side * -0.22;
    chestPivot.add(lapel);
  }

  // --- Pointed Gothic Head & Hood (shrunk ~22%, tapered crown, drooping slightly forward) ---
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.68, 0.05);
  chestPivot.add(headPivot);

  // Sculpted pointed Gothic cowl (replaces round sphere)
  const cowlPts = [
    new THREE.Vector2(0.32, -0.14),
    new THREE.Vector2(0.33, 0.02),
    new THREE.Vector2(0.28, 0.20),
    new THREE.Vector2(0.19, 0.36),
    new THREE.Vector2(0.08, 0.48),
    new THREE.Vector2(0.01, 0.56),
  ];
  const hoodOuter = new THREE.Mesh(
    new THREE.LatheGeometry(cowlPts, 18),
    mats.robe
  );
  hoodOuter.scale.set(0.88, 1.0, 1.04);
  hoodOuter.rotation.x = 0.14; // tilts pointed crown slightly forward
  headPivot.add(hoodOuter);

  // Pointed overhanging front brow lip to cast deep shadow over eyes
  const hoodBrow = new THREE.Mesh(
    new THREE.ConeGeometry(0.22, 0.34, 12),
    mats.robe
  );
  hoodBrow.position.set(0, 0.28, 0.12);
  hoodBrow.rotation.x = 0.85;
  hoodBrow.scale.set(1.05, 1.0, 0.65);
  headPivot.add(hoodBrow);

  // Subtle back tail of pointed cowl
  const hoodPeak = new THREE.Mesh(
    new THREE.ConeGeometry(0.20, 0.42, 12),
    mats.robe
  );
  hoodPeak.position.set(0, 0.22, -0.18);
  hoodPeak.rotation.x = -0.82;
  headPivot.add(hoodPeak);

  // Subtle dark crimson cowl rim border (narrower gothic arch)
  const hoodRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.275, 0.015, 8, 24, Math.PI * 1.12),
    mats.crimsonTrim
  );
  hoodRim.position.set(0, 0.06, 0.23);
  hoodRim.rotation.z = -Math.PI * 0.06;
  hoodRim.rotation.x = 0.22;
  hoodRim.scale.set(0.88, 1.18, 1.0);
  headPivot.add(hoodRim);

  // Pure pitch-black shadow void inside hood
  const faceVoid = new THREE.Mesh(
    new THREE.SphereGeometry(0.245, 14, 12),
    mats.hoodVoid
  );
  faceVoid.position.set(0, 0.02, 0.12);
  faceVoid.scale.set(0.84, 1.08, 0.88);
  headPivot.add(faceVoid);

  // Cold, razor-slit downward-slanted dark crimson eyes (zero round-dot look)
  const eyeShape = new THREE.Shape();
  eyeShape.moveTo(-0.088, 0.002);
  eyeShape.quadraticCurveTo(0.0, 0.020, 0.088, 0.004);
  eyeShape.quadraticCurveTo(0.0, -0.012, -0.088, 0.002);
  const eyeGeom = new THREE.ShapeGeometry(eyeShape);

  const leftEye = new THREE.Mesh(eyeGeom, mats.eye);
  leftEye.position.set(-0.088, 0.075, 0.355);
  leftEye.rotation.z = -0.26;
  leftEye.rotation.y = -0.16;
  const rightEye = new THREE.Mesh(eyeGeom, mats.eye);
  rightEye.position.set(0.088, 0.075, 0.355);
  rightEye.rotation.z = 0.26;
  rightEye.rotation.y = 0.16;
  headPivot.add(leftEye, rightEye);

  // Sleek thin dark crimson halo above pointed cowl
  const haloGroup = new THREE.Group();
  haloGroup.position.set(0, 0.66, -0.05);
  headPivot.add(haloGroup);

  const haloRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.48, 0.022, 10, 48),
    mats.halo
  );
  haloRing.rotation.x = Math.PI / 2 - 0.16;
  haloRing.scale.set(1.12, 0.88, 1.0);
  haloGroup.add(haloRing);

  // --- Articulated 3-Joint Sharp High-Arched Wings ---
  const leftWing = buildWing(-1, mats);
  const rightWing = buildWing(1, mats);
  chestPivot.add(leftWing.wingBase, rightWing.wingBase);

  // Razor-thin tapered crimson blade arc (only briefly visible mid-sweep)
  const slashArc = new THREE.Mesh(
    createSlashCrescentGeometry(1.52, 1.74, Math.PI * 0.86),
    mats.slashTrail
  );
  slashArc.position.set(0.10, 1.55, 1.05);
  slashArc.rotation.x = -0.32;
  scene.add(slashArc);

  function applyNeutralPose() {
    angelRoot.position.set(0, 0, 0);
    angelRoot.rotation.set(0, 0, 0);
    angelRoot.scale.set(1, 1, 1);

    torsoPivot.position.set(0, 1.56, 0);
    torsoPivot.rotation.set(0.05, 0, 0);
    chestPivot.rotation.set(0.04, 0, 0);
    headPivot.rotation.set(0.14, 0, 0);

    leftArmPivot.rotation.set(0.06, 0.0, -0.03);
    rightArmPivot.rotation.set(0.06, 0.0, 0.03);

    haloGroup.position.set(0, 0.66, -0.05);
    haloGroup.rotation.set(0, 0, 0);
    haloGroup.scale.setScalar(1);

    // Arched M-shaped wings swept slightly back (consistent with right-hand rule)
    leftWing.wingBase.rotation.set(0.0, -0.16, 0.0);
    leftWing.shoulder.rotation.set(0.06, 0.0, 0.02);
    leftWing.elbow.rotation.set(0.04, -0.04, 0.02);
    leftWing.tip.rotation.set(0.0, -0.04, 0.04);

    rightWing.wingBase.rotation.set(0.0, 0.16, 0.0);
    rightWing.shoulder.rotation.set(0.06, 0.0, -0.02);
    rightWing.elbow.rotation.set(0.04, 0.04, -0.02);
    rightWing.tip.rotation.set(0.0, 0.04, -0.04);

    mats.halo.color.setHex(0x6c1d22);
    mats.halo.emissiveIntensity = 0.52;
    mats.eye.color.setHex(0xc83232);
    mats.slashTrail.opacity = 0.0;
    crimsonFill.intensity = 0.95;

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
    const p = spec.loop ? frameIndex / N : (N > 1 ? frameIndex / (N - 1) : 0);

    if (animName === 'idle') {
      const w = p * Math.PI * 2;
      const breath = Math.sin(w);
      const wingLag = Math.sin(w - 0.55);
      const tipLag = Math.sin(w - 1.1);

      angelRoot.position.y = breath * 0.06;
      torsoPivot.rotation.x += breath * 0.024;
      headPivot.rotation.x += -breath * 0.025;
      haloGroup.position.y += Math.sin(w + 0.4) * 0.032;
      haloGroup.rotation.z = Math.sin(w * 0.5) * 0.025;

      leftWing.shoulder.rotation.z += breath * 0.048;
      rightWing.shoulder.rotation.z += -breath * 0.048;
      leftWing.elbow.rotation.z += wingLag * 0.048;
      rightWing.elbow.rotation.z += -wingLag * 0.048;
      leftWing.tip.rotation.z += tipLag * 0.055;
      rightWing.tip.rotation.z += -tipLag * 0.055;
    } else if (animName === 'feather') {
      const charge = sampleCurve([
        [0.0, 0.0],
        [0.32, 0.88],
        [0.64, 1.0],
        [0.84, 0.90],
        [1.0, 0.22],
      ], p);

      angelRoot.position.y = charge * 0.14;
      torsoPivot.rotation.x = 0.05 + charge * 0.14;
      chestPivot.rotation.x = 0.04 + charge * 0.08;
      headPivot.rotation.x = 0.14 - charge * 0.08;

      leftArmPivot.rotation.x = 0.06 - charge * 0.16;
      rightArmPivot.rotation.x = 0.06 - charge * 0.16;

      // Swept back behind the torso plane (-Z), slightly flared high
      leftWing.wingBase.rotation.y = -0.16 - charge * 0.52;
      leftWing.shoulder.rotation.z = 0.02 - charge * 0.14;
      leftWing.elbow.rotation.z = 0.02 - charge * 0.18;

      rightWing.wingBase.rotation.y = 0.16 + charge * 0.52;
      rightWing.shoulder.rotation.z = -0.02 + charge * 0.14;
      rightWing.elbow.rotation.z = -0.02 + charge * 0.18;

      haloGroup.position.y += charge * 0.05;
      mats.halo.emissiveIntensity = 0.52 + charge * 0.85;
      crimsonFill.intensity = 0.95 + charge * 0.85;
      mats.eye.color.setHex(0xc83232).lerp(new THREE.Color(0xec524a), charge);
    } else if (animName === 'sweep') {
      // TRUE 3D DIAGONAL WING SLASH (upper-right -> lower-left)
      const torsoYaw = sampleCurve([
        [0.0, 0.0],
        [0.24, 0.42],
        [0.40, -0.08],
        [0.58, -0.48],
        [0.76, -0.32],
        [1.0, 0.0],
      ], p);
      const chestYaw = sampleCurve([
        [0.0, 0.0],
        [0.24, 0.22],
        [0.38, -0.22],
        [0.56, -0.38],
        [0.76, -0.22],
        [1.0, 0.0],
      ], p);
      const torsoPitch = sampleCurve([
        [0.0, 0.05],
        [0.24, -0.16],
        [0.48, 0.20],
        [0.66, 0.28],
        [1.0, 0.05],
      ], p);
      const torsoRoll = sampleCurve([
        [0.0, 0.0],
        [0.24, -0.10],
        [0.56, 0.14],
        [1.0, 0.0],
      ], p);

      angelRoot.position.x = sampleCurve([
        [0.0, 0.0],
        [0.24, 0.14],
        [0.56, -0.16],
        [1.0, 0.0],
      ], p);
      angelRoot.position.y = sampleCurve([
        [0.0, 0.0],
        [0.24, 0.14],
        [0.56, -0.04],
        [1.0, 0.0],
      ], p);
      angelRoot.position.z = sampleCurve([
        [0.0, 0.0],
        [0.24, -0.14],
        [0.56, 0.24],
        [1.0, 0.0],
      ], p);

      torsoPivot.rotation.set(torsoPitch, torsoYaw, torsoRoll);
      chestPivot.rotation.set(0.04, chestYaw, torsoRoll * 0.4);
      headPivot.rotation.set(0.12 - torsoPitch * 0.35, -(torsoYaw + chestYaw) * 0.45, -torsoRoll * 0.45);

      // Right wing (viewer right, +X): pull BACK (+Y), then whip FORWARD (-Y) & diagonally DOWN across front
      const rwBaseYaw = sampleCurve([
        [0.0, 0.16],
        [0.26, 0.72],
        [0.40, 0.32],
        [0.56, -0.92],
        [0.68, -1.06],
        [0.84, -0.28],
        [1.0, 0.16],
      ], p);
      const rwBasePitch = sampleCurve([
        [0.0, 0.0],
        [0.26, -0.18],
        [0.54, 0.32],
        [0.68, 0.44],
        [1.0, 0.0],
      ], p);
      const rwShoulderZ = sampleCurve([
        [0.0, -0.02],
        [0.26, 0.22],
        [0.54, -0.34],
        [0.68, -0.42],
        [1.0, -0.02],
      ], p);
      const rwElbowZ = sampleCurve([
        [0.0, -0.02],
        [0.30, 0.26],
        [0.44, 0.34],
        [0.62, -0.22],
        [0.74, -0.28],
        [1.0, -0.02],
      ], p);
      const rwElbowYaw = sampleCurve([
        [0.0, 0.04],
        [0.30, 0.32],
        [0.44, 0.20],
        [0.62, -0.42],
        [0.74, -0.26],
        [1.0, 0.04],
      ], p);
      const rwTipZ = sampleCurve([
        [0.0, -0.04],
        [0.34, 0.24],
        [0.48, 0.32],
        [0.66, -0.24],
        [1.0, -0.04],
      ], p);

      rightWing.wingBase.rotation.set(rwBasePitch, rwBaseYaw, 0.0);
      rightWing.shoulder.rotation.set(0.06 + rwBasePitch * 0.2, 0.0, rwShoulderZ);
      rightWing.elbow.rotation.set(0.04, rwElbowYaw, rwElbowZ);
      rightWing.tip.rotation.set(0.0, rwElbowYaw * 0.45, rwTipZ);

      // Left wing counter-balances behind cleanly
      const lwCounter = sampleCurve([
        [0.0, 0.0],
        [0.24, 0.16],
        [0.56, -0.52],
        [1.0, 0.0],
      ], p);
      leftWing.wingBase.rotation.y = -0.16 + lwCounter * 0.46;
      leftWing.shoulder.rotation.z = 0.02 - lwCounter * 0.18;
      leftWing.elbow.rotation.z = 0.02 - lwCounter * 0.14;

      // Razor-thin crimson blade trace along diagonal upper-right -> lower-left sweep
      const slashAlpha = sampleCurve([
        [0.0, 0.0],
        [0.38, 0.0],
        [0.48, 0.50],
        [0.58, 0.56],
        [0.70, 0.14],
        [0.78, 0.0],
        [1.0, 0.0],
      ], p);
      mats.slashTrail.opacity = slashAlpha;
      const slashT = smoothstep(0.38, 0.72, p);
      slashArc.rotation.z = lerp(0.55, -1.85, slashT);
      slashArc.position.set(
        lerp(0.38, -0.26, slashT),
        lerp(1.88, 1.05, slashT),
        1.08
      );
      crimsonFill.intensity = 0.95 + slashAlpha * 1.4;
    } else if (animName === 'ripple') {
      const lift = sampleCurve([
        [0.0, 0.0],
        [0.34, 1.0],
        [0.74, 0.92],
        [1.0, 0.12],
      ], p);
      const pulse = Math.sin(p * Math.PI * 2);

      angelRoot.position.y = lift * 0.24;
      torsoPivot.rotation.x = 0.05 - lift * 0.10;
      headPivot.rotation.x = 0.14 - lift * 0.10;

      haloGroup.position.y += lift * 0.09;
      haloGroup.rotation.x = lift * 0.14;
      haloGroup.scale.setScalar(1.0 + lift * 0.12);

      const flare = sampleCurve([
        [0.0, 0.0],
        [0.24, -0.32],
        [0.60, 0.48],
        [1.0, 0.0],
      ], p);
      leftWing.shoulder.rotation.z = 0.02 + flare * 0.16;
      rightWing.shoulder.rotation.z = -0.02 - flare * 0.16;
      leftWing.elbow.rotation.z = 0.02 + flare * 0.14 + pulse * 0.04;
      rightWing.elbow.rotation.z = -0.02 - flare * 0.14 - pulse * 0.04;

      mats.halo.color.setHex(0x8c2428);
      mats.halo.emissiveIntensity = 0.52 + lift * 1.35;
      mats.eye.color.setHex(0xc83232).lerp(new THREE.Color(0xf86258), lift);
      crimsonFill.intensity = 0.95 + lift * 1.35;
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

      haloGroup.position.set(-0.08 * recoil, 0.62, -0.12);
      haloGroup.rotation.set(-0.26 * recoil, 0, 0.30 * recoil);

      leftWing.wingBase.rotation.y = -0.16 - recoil * 0.44;
      leftWing.shoulder.rotation.z = 0.02 + recoil * 0.22;
      leftWing.elbow.rotation.z = 0.02 - recoil * 0.18;

      rightWing.wingBase.rotation.y = 0.16 + recoil * 0.28;
      rightWing.shoulder.rotation.z = -0.02 - recoil * 0.10;
      rightWing.elbow.rotation.z = -0.02 + recoil * 0.26;

      mats.halo.emissiveIntensity = 0.25;
      mats.eye.color.setHex(0x9a2d30);
      crimsonFill.intensity = 0.55;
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
      torsoPivot.rotation.x = 0.05 + fold * 0.30;
      chestPivot.rotation.x = 0.04 + fold * 0.12;
      headPivot.rotation.x = 0.14 + fold * 0.26;

      haloGroup.position.y = 0.66 - fold * 0.22;
      haloGroup.rotation.x = fold * 0.20;
      mats.halo.emissiveIntensity = Math.max(0.04, 0.52 * (1 - fold * 0.92));
      mats.eye.color.setHex(0xc83232).lerp(new THREE.Color(0x9aa4b2), fold * 0.88);

      // Forward-wrapping shroud pose
      leftWing.wingBase.rotation.y = -0.16 + fold * 1.18;
      leftWing.shoulder.rotation.z = 0.02 + fold * 0.38;
      leftWing.elbow.rotation.z = 0.02 + fold * 0.22;

      rightWing.wingBase.rotation.y = 0.16 - fold * 1.18;
      rightWing.shoulder.rotation.z = -0.02 - fold * 0.38;
      rightWing.elbow.rotation.z = -0.02 - fold * 0.22;

      crimsonFill.intensity = 0.95 * (1 - fold);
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
    setPose,
    render,
    ANIM_SPECS,
  };
}
