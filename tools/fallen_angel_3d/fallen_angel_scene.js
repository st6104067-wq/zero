import * as THREE from './vendor/three.module.js';

/**
 * 3D Fallen Angel skeletal rig & animation controller (v2 refined).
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

// Pulled back so entire high-arched wingspan & diagonal sweep fit cleanly with margin
export const CAMERA_CONFIG = {
  fov: 28,
  position: [0, 6.2, 10.6],
  target: [0, 1.45, 0.0],
};

function makeClothTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#2c3038';
  ctx.fillRect(0, 0, 256, 256);

  // Clear low-saturation cloth folds
  for (let i = 0; i < 64; i++) {
    const x = i * 4;
    const v = 40 + Math.floor(Math.sin(i * 0.55) * 10 + Math.cos(i * 1.15) * 5);
    ctx.fillStyle = `rgb(${v}, ${v + 2}, ${v + 6})`;
    ctx.fillRect(x, 0, 4, 256);
  }
  for (let y = 0; y < 256; y += 3) {
    ctx.fillStyle = 'rgba(255,255,255,0.025)';
    ctx.fillRect(0, y, 256, 1);
  }
  const grad = ctx.createLinearGradient(0, 150, 0, 256);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(10,12,16,0.52)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 150, 256, 106);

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
  ctx.fillStyle = '#2e323c';
  ctx.fillRect(0, 0, 256, 128);

  for (let y = 0; y < 128; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.07)';
    ctx.fillRect(0, y, 256, 2);
  }

  // Muted dark crimson hem + subtle dark gold filigree scroll
  ctx.fillStyle = '#5f2226';
  ctx.fillRect(0, 108, 256, 12);
  ctx.fillStyle = '#3f161a';
  ctx.fillRect(0, 120, 256, 8);
  ctx.strokeStyle = 'rgba(156, 108, 58, 0.72)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  for (let x = 0; x <= 256; x += 32) {
    ctx.moveTo(x + 4, 105);
    ctx.bezierCurveTo(x + 12, 90, x + 20, 90, x + 28, 105);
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

  // Rich slate-charcoal gradient so layered feathers read clearly against #0c1015
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#1e2128');
  grad.addColorStop(0.28, '#323742');
  grad.addColorStop(0.72, '#252932');
  grad.addColorStop(1.0, '#16181e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);

  // Side ridge shading to separate overlapping blades
  const sideGrad = ctx.createLinearGradient(0, 0, 128, 0);
  sideGrad.addColorStop(0.0, 'rgba(8,10,13,0.65)');
  sideGrad.addColorStop(0.32, 'rgba(92,99,114,0.22)');
  sideGrad.addColorStop(0.50, 'rgba(136,144,160,0.38)');
  sideGrad.addColorStop(0.68, 'rgba(72,78,92,0.16)');
  sideGrad.addColorStop(1.0, 'rgba(8,10,13,0.65)');
  ctx.fillStyle = sideGrad;
  ctx.fillRect(0, 0, 128, 256);

  // Angled barb lines
  ctx.strokeStyle = 'rgba(220, 228, 240, 0.14)';
  ctx.lineWidth = 1.6;
  for (let y = 10; y < 252; y += 6) {
    ctx.beginPath();
    ctx.moveTo(64, y);
    ctx.lineTo(8, y + 20);
    ctx.moveTo(64, y);
    ctx.lineTo(120, y + 20);
    ctx.stroke();
  }

  // Central shaft
  ctx.strokeStyle = 'rgba(155, 162, 178, 0.55)';
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(64, 0);
  ctx.lineTo(64, 248);
  ctx.stroke();

  if (withCrimsonEdge) {
    const edgeGrad = ctx.createLinearGradient(0, 0, 0, 256);
    edgeGrad.addColorStop(0.0, 'rgba(116, 36, 40, 0.2)');
    edgeGrad.addColorStop(0.35, 'rgba(136, 44, 46, 0.9)');
    edgeGrad.addColorStop(0.85, 'rgba(104, 34, 38, 0.72)');
    edgeGrad.addColorStop(1.0, 'rgba(74, 24, 28, 0.15)');
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(0, 0, 11, 256);
    ctx.fillRect(117, 0, 11, 256);
  }

  if (runeBand) {
    ctx.strokeStyle = 'rgba(176, 70, 56, 0.85)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(64, 92, 19, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(182, 128, 62, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(38, 120);
    ctx.lineTo(90, 120);
    ctx.moveTo(64, 62);
    ctx.lineTo(64, 128);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Curved, tapered 3D feather blade extending along -Y.
 */
function createFeatherGeometry(length, width, curveBack = 0.06, curveSide = 0.0) {
  const segsY = 7;
  const segsX = 2;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let iy = 0; iy <= segsY; iy++) {
    const v = iy / segsY;
    const y = -v * length;
    let profile = Math.sin(Math.pow(v, 0.62) * Math.PI);
    profile = Math.max(0.08, profile);
    if (v > 0.82) profile *= 1 - ((v - 0.82) / 0.18) * 0.78;
    const halfW = (width * 0.5) * profile;
    const sweepX = curveSide * v * v;
    const archZ = -curveBack * Math.sin(v * Math.PI * 0.88);

    for (let ix = 0; ix <= segsX; ix++) {
      const u = ix / segsX;
      const localX = (u - 0.5) * 2 * halfW + sweepX;
      const ridgeZ = ix === 1 ? 0.028 * (1 - v * 0.5) : -0.015;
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
 * Curved tattered robe hem strip.
 */
function createTatterStripGeometry(width, length, curlZ = 0.08) {
  const segsY = 6;
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let iy = 0; iy <= segsY; iy++) {
    const v = iy / segsY;
    const y = -v * length;
    const w = width * (1 - v * 0.9);
    const z = curlZ * Math.sin(v * Math.PI * 0.9);
    const xJitter = Math.sin(v * 5.0) * width * 0.08;
    positions.push(-w * 0.5 + xJitter, y, z);
    positions.push(w * 0.5 + xJitter, y, z);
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
 * Tapered crescent slash smear mesh (much cleaner than a flat ring cutout).
 */
function createSlashCrescentGeometry(innerR = 1.1, outerR = 2.05, arc = Math.PI * 0.82) {
  const segs = 28;
  const positions = [];
  const indices = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const a = -arc * 0.5 + t * arc;
    // Taper thickness to 0 at both ends
    const taper = Math.sin(t * Math.PI);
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
 * Build one complete 3-joint articulated wing with iconic high-arched Fallen Angel silhouette.
 * side = +1 for viewer-right, -1 for viewer-left.
 */
function buildWing(side, mats) {
  const wingBase = new THREE.Group();
  wingBase.position.set(side * 0.30, 0.38, -0.22);

  // Joint 1: Shoulder — sweeps steeply UP & OUT to form high arch peak
  const shoulder = new THREE.Group();
  wingBase.add(shoulder);

  const innerBone = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.105, 1.05, 6, 12),
    mats.featherCovert
  );
  innerBone.position.set(side * 0.42, 0.46, 0.02);
  innerBone.rotation.z = -side * 0.72;
  shoulder.add(innerBone);

  // Shoulder mantle collar trim
  const shoulderCollar = new THREE.Mesh(
    new THREE.TorusGeometry(0.13, 0.022, 6, 14),
    mats.crimsonTrim
  );
  shoulderCollar.position.set(side * 0.16, 0.12, 0.04);
  shoulderCollar.rotation.y = side * 0.7;
  shoulder.add(shoulderCollar);

  // Inner secondary feathers hanging straight down from rising inner arm
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    const len = 0.88 + t * 0.56;
    const f = new THREE.Mesh(
      createFeatherGeometry(len, 0.27, 0.08, side * 0.04),
      i % 2 === 0 ? mats.featherDark : mats.featherCrimson
    );
    f.position.set(side * (0.12 + t * 0.72), 0.12 + t * 0.72, -0.04 - t * 0.02);
    f.rotation.z = side * (0.08 + t * 0.10);
    f.rotation.y = side * (-0.12);
    shoulder.add(f);
  }

  // Upper covert feathers on rising arch
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    const f = new THREE.Mesh(
      createFeatherGeometry(0.46 + t * 0.14, 0.24, 0.05, side * 0.02),
      mats.featherCovert
    );
    f.position.set(side * (0.10 + t * 0.68), 0.22 + t * 0.72, 0.06 + t * 0.006);
    f.rotation.z = side * (0.16 + t * 0.10);
    f.rotation.x = -0.10;
    shoulder.add(f);
  }

  // Joint 2: High Wrist Crest / Elbow — curves OUTWARD & gracefully DOWN
  const elbow = new THREE.Group();
  elbow.position.set(side * 0.82, 0.90, 0.02);
  shoulder.add(elbow);

  // Leading-edge forearm crest arching gently downward
  const elbowBone = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.095, 0.98, 6, 12),
    mats.featherCovert
  );
  elbowBone.position.set(side * 0.44, -0.22, -0.02);
  elbowBone.rotation.z = side * 1.12;
  elbow.add(elbowBone);

  // Signature crimson/gold rune covert on wrist peak
  const runeFeather = new THREE.Mesh(
    createFeatherGeometry(0.62, 0.31, 0.05, side * 0.04),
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
      createFeatherGeometry(0.52 + t * 0.18, 0.26, 0.06, side * 0.03),
      i === 1 ? mats.featherRune : mats.featherCovert
    );
    f.position.set(side * (0.04 + t * 0.76), 0.10 - t * 0.42, 0.065 - t * 0.01);
    f.rotation.z = side * (0.28 + t * 0.20);
    f.rotation.x = -0.08;
    elbow.add(f);
  }

  // Mid-wing long secondary blades sweeping down toward the lower-side silhouette
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const len = 1.38 + Math.sin(t * Math.PI * 0.9) * 0.46;
    const f = new THREE.Mesh(
      createFeatherGeometry(len, 0.28, 0.10, side * 0.06),
      i % 2 === 0 ? mats.featherCrimson : mats.featherDark
    );
    f.position.set(side * (0.04 + t * 0.80), -0.02 - t * 0.42, -0.02 - t * 0.025);
    f.rotation.z = side * (0.18 + t * 0.20);
    f.rotation.y = side * (-0.10 - t * 0.06);
    elbow.add(f);
  }

  // Joint 3: Wing Tip / Outer Pinion — drops dramatically downward into sharp feathers
  const tip = new THREE.Group();
  tip.position.set(side * 0.82, -0.44, -0.04);
  elbow.add(tip);

  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const len = 1.72 - t * 0.12 + Math.sin(t * Math.PI) * 0.22;
    const f = new THREE.Mesh(
      createFeatherGeometry(len, 0.24 - t * 0.03, 0.12, side * (0.10 + t * 0.06)),
      i % 2 === 1 ? mats.featherCrimson : mats.featherDark
    );
    f.position.set(side * (t * 0.44), 0.06 - t * 0.36, 0.01 - t * 0.03);
    f.rotation.z = side * (0.28 + t * 0.34);
    f.rotation.y = side * (-0.10 - t * 0.10);
    tip.add(f);
  }

  for (let i = 0; i < 4; i++) {
    const t = i / 3;
    const f = new THREE.Mesh(
      createFeatherGeometry(0.76 - t * 0.12, 0.22, 0.06, side * 0.05),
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

  // Balanced low-saturation lighting so charcoal feathers separate cleanly from #0c1015 floor
  const hemiLight = new THREE.HemisphereLight(0x889cb8, 0x2a2024, 1.35);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xe5d4be, 2.15);
  keyLight.position.set(-3.0, 6.8, 5.5);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x8fb2d4, 1.95);
  rimLight.position.set(3.6, 5.2, -3.2);
  scene.add(rimLight);

  const backFill = new THREE.DirectionalLight(0x7c8ea8, 0.95);
  backFill.position.set(-3.8, 3.0, -4.0);
  scene.add(backFill);

  const crimsonFill = new THREE.PointLight(0x9a2f34, 1.05, 8.5);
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
      roughness: 0.86,
      metalness: 0.1,
      side: THREE.DoubleSide,
    }),
    mantle: new THREE.MeshStandardMaterial({
      map: mantleTex,
      color: 0xffffff,
      roughness: 0.82,
      metalness: 0.12,
      side: THREE.DoubleSide,
    }),
    hoodVoid: new THREE.MeshBasicMaterial({
      color: 0x050507,
      side: THREE.DoubleSide,
    }),
    crimsonTrim: new THREE.MeshStandardMaterial({
      color: 0x6f262a,
      emissive: 0x260b0d,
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
      color: 0xd93f3b,
    }),
    featherDark: new THREE.MeshStandardMaterial({
      map: featherTexDark,
      color: 0xffffff,
      roughness: 0.68,
      metalness: 0.18,
      side: THREE.DoubleSide,
    }),
    featherCrimson: new THREE.MeshStandardMaterial({
      map: featherTexCrimson,
      color: 0xffffff,
      roughness: 0.64,
      metalness: 0.2,
      side: THREE.DoubleSide,
    }),
    featherCovert: new THREE.MeshStandardMaterial({
      map: featherTexDark,
      color: 0xdde3ee,
      roughness: 0.6,
      metalness: 0.22,
      side: THREE.DoubleSide,
    }),
    featherRune: new THREE.MeshStandardMaterial({
      map: featherTexRune,
      color: 0xffffff,
      roughness: 0.58,
      metalness: 0.24,
      side: THREE.DoubleSide,
    }),
    slashTrail: new THREE.MeshBasicMaterial({
      color: 0x8f2c32,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  };

  // --- Root Skeleton ---
  const angelRoot = new THREE.Group();
  scene.add(angelRoot);

  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 1.32, 0);
  angelRoot.add(torsoPivot);

  // Lower fluted robe body
  const skirtPoints = [
    new THREE.Vector2(0.06, -0.96),
    new THREE.Vector2(0.24, -0.80),
    new THREE.Vector2(0.42, -0.52),
    new THREE.Vector2(0.50, -0.18),
    new THREE.Vector2(0.44, 0.22),
    new THREE.Vector2(0.36, 0.56),
  ];
  const lowerRobe = new THREE.Mesh(
    new THREE.LatheGeometry(skirtPoints, 18),
    mats.robe
  );
  lowerRobe.scale.set(1.06, 1.0, 0.86);
  torsoPivot.add(lowerRobe);

  // Tattered hem strips
  const stripDefs = [
    { x: -0.34, y: -0.30, z: 0.22, w: 0.26, l: 0.84, rz: -0.22, curl: 0.12 },
    { x: -0.14, y: -0.34, z: 0.30, w: 0.24, l: 0.94, rz: -0.06, curl: 0.10 },
    { x: 0.08, y: -0.36, z: 0.31, w: 0.26, l: 1.02, rz: 0.05, curl: 0.11 },
    { x: 0.28, y: -0.30, z: 0.24, w: 0.25, l: 0.86, rz: 0.20, curl: 0.12 },
    { x: -0.44, y: -0.22, z: -0.04, w: 0.28, l: 0.78, rz: -0.32, curl: -0.08 },
    { x: 0.44, y: -0.22, z: -0.04, w: 0.28, l: 0.78, rz: 0.32, curl: -0.08 },
    { x: 0.0, y: -0.28, z: -0.30, w: 0.44, l: 0.88, rz: 0.0, curl: -0.12 },
  ];
  for (const s of stripDefs) {
    const mesh = new THREE.Mesh(
      createTatterStripGeometry(s.w, s.l, s.curl),
      mats.robe
    );
    mesh.position.set(s.x, s.y, s.z);
    mesh.rotation.z = s.rz;
    torsoPivot.add(mesh);
  }

  // Waist sash belt
  const belt = new THREE.Mesh(
    new THREE.TorusGeometry(0.42, 0.04, 8, 22),
    mats.crimsonTrim
  );
  belt.rotation.x = Math.PI / 2;
  belt.scale.set(1.06, 0.86, 1.0);
  belt.position.set(0, -0.02, 0.02);
  torsoPivot.add(belt);

  // Chest / Mantle pivot
  const chestPivot = new THREE.Group();
  chestPivot.position.set(0, 0.12, 0);
  torsoPivot.add(chestPivot);

  const mantlePts = [
    new THREE.Vector2(0.72, 0.04),
    new THREE.Vector2(0.64, 0.28),
    new THREE.Vector2(0.45, 0.50),
    new THREE.Vector2(0.28, 0.62),
  ];
  const mantle = new THREE.Mesh(
    new THREE.LatheGeometry(mantlePts, 22),
    mats.mantle
  );
  mantle.scale.set(1.06, 1.0, 0.78);
  chestPivot.add(mantle);

  // Wide draped sleeves
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.46, 0.34, 0.08);
  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.46, 0.34, 0.08);
  chestPivot.add(leftArmPivot, rightArmPivot);

  for (const [arm, side] of [[leftArmPivot, -1], [rightArmPivot, 1]]) {
    const sleeve = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.74, 12, 1, true),
      mats.robe
    );
    sleeve.position.set(side * 0.14, -0.22, 0.12);
    sleeve.rotation.z = side * 0.48;
    sleeve.rotation.x = 0.28;
    sleeve.rotation.y = side * -0.15;
    arm.add(sleeve);

    const cuff = new THREE.Mesh(
      new THREE.TorusGeometry(0.23, 0.02, 6, 16),
      mats.crimsonTrim
    );
    cuff.position.set(side * 0.29, -0.52, 0.22);
    cuff.rotation.x = Math.PI / 2 + 0.28;
    cuff.rotation.y = side * 0.48;
    arm.add(cuff);
  }

  // Front scarf lapels
  for (const side of [-1, 1]) {
    const lapel = new THREE.Mesh(
      createTatterStripGeometry(0.21, 0.80, 0.16),
      mats.mantle
    );
    lapel.position.set(side * 0.28, 0.36, 0.35);
    lapel.rotation.z = side * 0.16;
    lapel.rotation.y = side * -0.24;
    chestPivot.add(lapel);
  }

  // --- Head & Hood ---
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.62, 0.06);
  chestPivot.add(headPivot);

  const hoodOuter = new THREE.Mesh(
    new THREE.SphereGeometry(0.43, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.68),
    mats.robe
  );
  hoodOuter.scale.set(0.96, 1.24, 1.06);
  hoodOuter.rotation.x = -0.30;
  headPivot.add(hoodOuter);

  const hoodPeak = new THREE.Mesh(
    new THREE.ConeGeometry(0.32, 0.54, 12),
    mats.robe
  );
  hoodPeak.position.set(0, 0.22, -0.22);
  hoodPeak.rotation.x = -0.95;
  headPivot.add(hoodPeak);

  // Subtle dark crimson cowl rim border
  const hoodRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.355, 0.02, 8, 24, Math.PI * 1.15),
    mats.crimsonTrim
  );
  hoodRim.position.set(0, 0.07, 0.28);
  hoodRim.rotation.z = -Math.PI * 0.075;
  hoodRim.rotation.x = 0.20;
  hoodRim.scale.set(0.96, 1.14, 1.0);
  headPivot.add(hoodRim);

  // Deep black void inside hood
  const faceVoid = new THREE.Mesh(
    new THREE.SphereGeometry(0.31, 14, 12),
    mats.hoodVoid
  );
  faceVoid.position.set(0, 0.02, 0.16);
  faceVoid.scale.set(0.88, 1.04, 0.85);
  headPivot.add(faceVoid);

  // Clearly legible dark crimson eyes inside hood cavity
  const eyeShape = new THREE.Shape();
  eyeShape.moveTo(-0.095, 0.0);
  eyeShape.quadraticCurveTo(0.0, 0.048, 0.095, 0.014);
  eyeShape.quadraticCurveTo(0.0, -0.028, -0.095, 0.0);
  const eyeGeom = new THREE.ShapeGeometry(eyeShape);

  const leftEye = new THREE.Mesh(eyeGeom, mats.eye);
  leftEye.position.set(-0.115, 0.09, 0.45);
  leftEye.rotation.z = -0.22;
  leftEye.rotation.y = -0.14;
  const rightEye = new THREE.Mesh(eyeGeom, mats.eye);
  rightEye.position.set(0.115, 0.09, 0.45);
  rightEye.rotation.z = 0.22;
  rightEye.rotation.y = 0.14;
  headPivot.add(leftEye, rightEye);

  // Floating dark crimson thin halo (muted so it never overpowers the silhouette)
  const haloGroup = new THREE.Group();
  haloGroup.position.set(0, 0.66, -0.06);
  headPivot.add(haloGroup);

  const haloRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.55, 0.028, 10, 48),
    mats.halo
  );
  haloRing.rotation.x = Math.PI / 2 - 0.16;
  haloRing.scale.set(1.12, 0.90, 1.0);
  haloGroup.add(haloRing);

  // --- Articulated 3-Joint High-Arched Wings ---
  const leftWing = buildWing(-1, mats);
  const rightWing = buildWing(1, mats);
  chestPivot.add(leftWing.wingBase, rightWing.wingBase);

  // Tapered crescent slash smear (only briefly visible mid-sweep)
  const slashArc = new THREE.Mesh(
    createSlashCrescentGeometry(1.15, 1.88, Math.PI * 0.78),
    mats.slashTrail
  );
  slashArc.position.set(0.15, 1.55, 0.95);
  slashArc.rotation.x = -0.28;
  scene.add(slashArc);

  function applyNeutralPose() {
    angelRoot.position.set(0, 0, 0);
    angelRoot.rotation.set(0, 0, 0);
    angelRoot.scale.set(1, 1, 1);

    torsoPivot.position.set(0, 1.32, 0);
    torsoPivot.rotation.set(0.06, 0, 0);
    chestPivot.rotation.set(0.04, 0, 0);
    headPivot.rotation.set(0.12, 0, 0);

    leftArmPivot.rotation.set(0.08, 0.0, -0.04);
    rightArmPivot.rotation.set(0.08, 0.0, 0.04);

    haloGroup.position.set(0, 0.66, -0.06);
    haloGroup.rotation.set(0, 0, 0);
    haloGroup.scale.setScalar(1);

    // Arched M-shaped wings framing body cleanly inside 256x256
    leftWing.wingBase.rotation.set(0.0, 0.16, 0.0);
    leftWing.shoulder.rotation.set(0.06, 0.0, 0.02);
    leftWing.elbow.rotation.set(0.04, -0.04, 0.02);
    leftWing.tip.rotation.set(0.0, -0.04, 0.04);

    rightWing.wingBase.rotation.set(0.0, -0.16, 0.0);
    rightWing.shoulder.rotation.set(0.06, 0.0, -0.02);
    rightWing.elbow.rotation.set(0.04, 0.04, -0.02);
    rightWing.tip.rotation.set(0.0, 0.04, -0.04);

    mats.halo.color.setHex(0x6c1d22);
    mats.halo.emissiveIntensity = 0.52;
    mats.eye.color.setHex(0xd93f3b);
    mats.slashTrail.opacity = 0.0;
    crimsonFill.intensity = 1.05;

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
      torsoPivot.rotation.x += breath * 0.025;
      headPivot.rotation.x += -breath * 0.028;
      haloGroup.position.y += Math.sin(w + 0.4) * 0.035;
      haloGroup.rotation.z = Math.sin(w * 0.5) * 0.028;

      leftWing.shoulder.rotation.z += breath * 0.05;
      rightWing.shoulder.rotation.z += -breath * 0.05;
      leftWing.elbow.rotation.z += wingLag * 0.05;
      rightWing.elbow.rotation.z += -wingLag * 0.05;
      leftWing.tip.rotation.z += tipLag * 0.06;
      rightWing.tip.rotation.z += -tipLag * 0.06;
    } else if (animName === 'feather') {
      // Pull both wings BACK & UP behind shoulders to telegraph charging;
      // the giant feather sprite renders strictly BELOW the angel body.
      const charge = sampleCurve([
        [0.0, 0.0],
        [0.32, 0.88],
        [0.64, 1.0],
        [0.84, 0.90],
        [1.0, 0.22],
      ], p);

      angelRoot.position.y = charge * 0.14;
      torsoPivot.rotation.x = 0.06 + charge * 0.14;
      chestPivot.rotation.x = 0.04 + charge * 0.08;
      headPivot.rotation.x = 0.12 - charge * 0.08;

      leftArmPivot.rotation.x = 0.08 - charge * 0.18;
      rightArmPivot.rotation.x = 0.08 - charge * 0.18;

      // Swept back behind the torso plane (-Z), slightly flared high
      // Right-hand rule: +X wing moves toward -Z with +rotation.y; -X wing moves toward -Z with -rotation.y
      leftWing.wingBase.rotation.y = -0.16 - charge * 0.52;
      leftWing.shoulder.rotation.z = 0.02 - charge * 0.14;
      leftWing.elbow.rotation.z = 0.02 - charge * 0.18;

      rightWing.wingBase.rotation.y = 0.16 + charge * 0.52;
      rightWing.shoulder.rotation.z = -0.02 + charge * 0.14;
      rightWing.elbow.rotation.z = -0.02 + charge * 0.18;

      haloGroup.position.y += charge * 0.05;
      mats.halo.emissiveIntensity = 0.52 + charge * 0.85;
      crimsonFill.intensity = 1.05 + charge * 0.85;
      mats.eye.color.setHex(0xd93f3b).lerp(new THREE.Color(0xf45d52), charge);
    } else if (animName === 'sweep') {
      // TRUE 3D DIAGONAL WING SLASH (upper-right -> lower-left)
      // Right-hand rule: for +X right wing, +Y pulls BACK (-Z), -Y drives FORWARD (+Z) across front!
      const torsoYaw = sampleCurve([
        [0.0, 0.0],
        [0.24, 0.42],    // coil torso back-right (+X turns toward -Z)
        [0.40, -0.08],   // torso leads forward-left FIRST
        [0.58, -0.48],   // drives into diagonal slash
        [0.76, -0.32],
        [1.0, 0.0],
      ], p);
      const chestYaw = sampleCurve([
        [0.0, 0.0],
        [0.24, 0.22],
        [0.38, -0.22],   // chest snaps ahead of wing (whip lead)
        [0.56, -0.38],
        [0.76, -0.22],
        [1.0, 0.0],
      ], p);
      const torsoPitch = sampleCurve([
        [0.0, 0.06],
        [0.24, -0.16],   // arch back
        [0.48, 0.20],    // lunge forward-down
        [0.66, 0.28],
        [1.0, 0.06],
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
      headPivot.rotation.set(0.10 - torsoPitch * 0.35, -(torsoYaw + chestYaw) * 0.45, -torsoRoll * 0.45);

      // Right wing (viewer right, +X): pull BACK (+Y), then whip FORWARD (-Y) & diagonally DOWN across front
      const rwBaseYaw = sampleCurve([
        [0.0, 0.16],
        [0.26, 0.72],    // pulled cleanly behind right shoulder line
        [0.40, 0.32],    // lags behind torso twist!
        [0.56, -0.92],   // whips FORWARD across front torso (true 3D occlusion!)
        [0.68, -1.06],   // deep follow-through across left chest/robe
        [0.84, -0.28],
        [1.0, 0.16],
      ], p);
      const rwBasePitch = sampleCurve([
        [0.0, 0.0],
        [0.26, -0.18],   // lifted upper-right
        [0.54, 0.32],    // diagonal downward drive
        [0.68, 0.44],
        [1.0, 0.0],
      ], p);
      const rwShoulderZ = sampleCurve([
        [0.0, -0.02],
        [0.26, 0.22],    // flared high upper-right
        [0.54, -0.34],   // swept diagonally downward
        [0.68, -0.42],
        [1.0, -0.02],
      ], p);
      const rwElbowZ = sampleCurve([
        [0.0, -0.02],
        [0.30, 0.26],    // delayed trailing lag bend
        [0.44, 0.34],
        [0.62, -0.22],   // cracks downward-left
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

      // Left wing counter-balances behind cleanly (-Y moves -X wing toward -Z)
      const lwCounter = sampleCurve([
        [0.0, 0.0],
        [0.24, 0.16],
        [0.56, -0.52],
        [1.0, 0.0],
      ], p);
      leftWing.wingBase.rotation.y = -0.16 + lwCounter * 0.46;
      leftWing.shoulder.rotation.z = 0.02 - lwCounter * 0.18;
      leftWing.elbow.rotation.z = 0.02 - lwCounter * 0.14;

      // Subtle crimson rim illumination during active slash (no detached flat ring)
      const slashGlow = sampleCurve([
        [0.0, 0.0],
        [0.36, 0.0],
        [0.54, 1.0],
        [0.74, 0.2],
        [0.86, 0.0],
        [1.0, 0.0],
      ], p);
      mats.slashTrail.opacity = 0.0;
      crimsonFill.intensity = 1.05 + slashGlow * 1.45;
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
      headPivot.rotation.x = 0.12 - lift * 0.10;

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
      mats.eye.color.setHex(0xd93f3b).lerp(new THREE.Color(0xff6b5c), lift);
      crimsonFill.intensity = 1.05 + lift * 1.35;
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

      // Wings thrown back asymmetrically
      leftWing.wingBase.rotation.y = -0.16 - recoil * 0.44;
      leftWing.shoulder.rotation.z = 0.02 + recoil * 0.22;
      leftWing.elbow.rotation.z = 0.02 - recoil * 0.18;

      rightWing.wingBase.rotation.y = 0.16 + recoil * 0.28;
      rightWing.shoulder.rotation.z = -0.02 - recoil * 0.10;
      rightWing.elbow.rotation.z = -0.02 + recoil * 0.26;

      mats.halo.emissiveIntensity = 0.25;
      mats.eye.color.setHex(0xa83438);
      crimsonFill.intensity = 0.55;
    } else if (animName === 'amen') {
      // Fold wings gracefully FORWARD & INWARD wrapping tightly like a shroud
      // Right-hand rule: +X wing moves FORWARD (+Z) with -Y; -X wing moves FORWARD (+Z) with +Y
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
      headPivot.rotation.x = 0.12 + fold * 0.26;

      haloGroup.position.y = 0.66 - fold * 0.22;
      haloGroup.rotation.x = fold * 0.20;
      mats.halo.emissiveIntensity = Math.max(0.04, 0.52 * (1 - fold * 0.92));
      mats.eye.color.setHex(0xd93f3b).lerp(new THREE.Color(0x9aa4b2), fold * 0.88);

      // Forward-wrapping shroud pose
      leftWing.wingBase.rotation.y = -0.16 + fold * 1.18;
      leftWing.shoulder.rotation.z = 0.02 + fold * 0.38;
      leftWing.elbow.rotation.z = 0.02 + fold * 0.22;

      rightWing.wingBase.rotation.y = 0.16 - fold * 1.18;
      rightWing.shoulder.rotation.z = -0.02 - fold * 0.38;
      rightWing.elbow.rotation.z = -0.02 - fold * 0.22;

      crimsonFill.intensity = 1.05 * (1 - fold);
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
