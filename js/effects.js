// 戰術特效、電子封鎖線光牆、灰屍圓標、閃光盾擊扇形、近戰弧光與無框浮字管理

import { COLORS } from './config.js';
import { pointInWall } from './map.js';

export class EffectsManager {
  constructor() {
    this.reset();
  }

  reset() {
    this.radarPings = [];
    this.rippleRings = []; // 1px 警戒與壓迫同心細線波紋環
    this.scorchMarks = []; // 破壞後焦黑殘骸
    this.scanWaves = [];
    this.flashCones = [];
    this.meleeSlashes = [];
    this.tracerLines = []; // 射擊亮黃細彈道線
    this.muzzleFlashes = []; // 槍口閃光
    this.groundCracks = []; // 近戰重擊地表裂痕
    this.dustPuffs = []; // 碎石煙塵
    this.barriers = [];
    this.deadMinions = [];
    this.floatingLabels = [];
    this.speechBubbles = [];
    this.afterimages = [];
    this.particles = [];
    this.breachDebris = [];
    this.projectiles = [];
    this.banner = null;
    this.redFlashAlpha = 0;
    this.shakeTime = 0;
    this.shakeIntensity = 0;
    this.bubbleCooldowns = new WeakMap();
  }

  spawnTracer(x1, y1, x2, y2, color = '#FEF08A', width = 1.6) {
    this.tracerLines.push({ x1, y1, x2, y2, color, width, life: 0.13, maxLife: 0.13 });
  }

  spawnHitSparks(x, y, dirAngle = 0, count = 5, color = '#FEF08A') {
    for (let i = 0; i < count; i++) {
      const a = dirAngle + (Math.random() - 0.5) * 1.6;
      const spd = 110 + Math.random() * 140;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        color,
        size: 1.6 + Math.random() * 1.4,
        life: 0.12 + Math.random() * 0.1,
        maxLife: 0.22,
      });
    }
  }

  // 磐石正面舉盾截斷黑羽：低飽和暗金／鐵灰微火花＋羽毛消散粒子（不遮擋血條與角色輪廓）
  spawnShieldFeatherBlock(x, y, shieldAngle = 0, opts = {}) {
    const sparkColor = opts.sparkColor || '#C8A864';
    const metalColor = opts.metalColor || '#94A3B8';
    const ashColors = opts.ashColors || ['#475569', '#64748B', '#334155'];

    // 1) 盾面暗金／鐵灰微火花（向外扇形飛濺）
    for (let i = 0; i < 6; i++) {
      const a = shieldAngle + (Math.random() - 0.5) * 1.65;
      const spd = 85 + Math.random() * 115;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 4,
        y: y + (Math.random() - 0.5) * 4,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        color: i % 2 === 0 ? sparkColor : metalColor,
        size: 1.4 + Math.random() * 1.1,
        life: 0.14 + Math.random() * 0.1,
        maxLife: 0.24,
      });
    }

    // 2) 黑羽被截斷後的鐵灰細碎消散羽屑
    for (let i = 0; i < 5; i++) {
      const a = shieldAngle + (Math.random() - 0.5) * 2.1;
      const spd = 55 + Math.random() * 90;
      this.breachDebris.push({
        x: x + (Math.random() - 0.5) * 5,
        y: y + (Math.random() - 0.5) * 5,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        w: 3.2 + Math.random() * 2.4,
        h: 1.4 + Math.random() * 1.0,
        rot: shieldAngle + (Math.random() - 0.5) * 1.2,
        vrot: (Math.random() - 0.5) * 10,
        color: ashColors[i % ashColors.length],
        life: 0.2 + Math.random() * 0.14,
        maxLife: 0.34,
      });
    }

    // 3) 極細暗金／鐵灰盾緣微閃弧線
    if (opts.opX !== undefined && opts.opY !== undefined) {
      this.spawnMeleeSlash(opts.opX, opts.opY, shieldAngle, sparkColor, {
        secondaryColor: metalColor,
        radius: 22,
        lineWidth: 2.0,
        arcHalf: 0.78,
        duration: 0.12,
      });
    }
  }

  spawnRipple(x, y, { color = '#D4A848', maxRadius = 110, duration = 0.55, count = 2, lineWidth = 1.0 } = {}) {
    for (let i = 0; i < count; i++) {
      this.rippleRings.push({
        x,
        y,
        color,
        radius: 6,
        maxRadius: maxRadius + i * 18,
        delay: i * 0.08,
        life: duration,
        maxLife: duration,
        lineWidth,
      });
    }
  }

  spawnScorchMark(x, y, radius = 26) {
    if (this.scorchMarks.length > 16) this.scorchMarks.shift();
    this.scorchMarks.push({ x, y, radius, life: 20, maxLife: 20 });
  }

  triggerRedFlash(alpha = 0.16) {
    this.redFlashAlpha = Math.max(this.redFlashAlpha, alpha);
  }

  spawnMuzzleFlash(x, y, angle) {
    this.muzzleFlashes.push({ x, y, angle, life: 0.08, maxLife: 0.08 });
  }

  spawnGroundCrack(x, y, radius = 26) {
    if (this.groundCracks.length > 18) this.groundCracks.shift();
    const lines = [];
    const spokes = 6;
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const len = radius * (0.65 + Math.random() * 0.55);
      lines.push({
        midX: Math.cos(a + 0.16) * (len * 0.5),
        midY: Math.sin(a + 0.16) * (len * 0.5),
        endX: Math.cos(a) * len,
        endY: Math.sin(a) * len,
      });
    }
    this.groundCracks.push({ x, y, lines, life: 14, maxLife: 14 });
  }

  spawnDustPuffs(x, y, count = 8) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 28 + Math.random() * 76;
      this.dustPuffs.push({
        x: x + (Math.random() - 0.5) * 14,
        y: y + (Math.random() - 0.5) * 14,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        r: 7 + Math.random() * 10,
        life: 0.42 + Math.random() * 0.35,
        maxLife: 0.77,
      });
    }
  }

  addShake(intensity = 2, duration = 0.08) {
    // 整體震動大幅收斂：僅保留關鍵重擊／打斷蓄力的克制微震
    const scaled = Math.min(3.0, Math.max(0, intensity * 0.25));
    if (scaled < 0.35) return;
    this.shakeIntensity = Math.max(this.shakeIntensity, scaled);
    this.shakeTime = Math.max(this.shakeTime, Math.min(0.14, duration));
  }

  getShakeOffset() {
    if (this.shakeTime <= 0) return { x: 0, y: 0 };
    const mag = this.shakeIntensity;
    return {
      x: (Math.random() * 2 - 1) * mag,
      y: (Math.random() * 2 - 1) * mag,
    };
  }

  showBanner(text, subtext = '', duration = 2.4) {
    this.banner = { text, subtext, timer: duration, maxTimer: duration };
  }

  spawnPing(x, y, color = COLORS.SIGNAL_BLUE, maxRadius = 64) {
    this.radarPings.push({
      x,
      y,
      color,
      radius: 8,
      maxRadius,
      life: 0.45,
      maxLife: 0.45,
    });
  }

  spawnScanWave(x, y, angle, halfFov, maxRange) {
    this.scanWaves.push({
      x,
      y,
      angle,
      halfFov,
      radius: 18,
      maxRange,
      life: 0.34,
      maxLife: 0.34,
    });
  }

  spawnFlashCone(x, y, angle, halfFov, range) {
    this.flashCones.push({
      x,
      y,
      angle,
      halfFov,
      range,
      life: 0.28,
      maxLife: 0.28,
    });
  }

  spawnMeleeSlash(x, y, angle, color = COLORS.JIAOZI_ORANGE, opts = {}) {
    const duration = opts.duration ?? 0.22;
    this.meleeSlashes.push({
      x,
      y,
      angle,
      color,
      secondaryColor: opts.secondaryColor || null,
      radius: opts.radius ?? 34,
      lineWidth: opts.lineWidth ?? 7,
      arcHalf: opts.arcHalf ?? 0.95,
      life: duration,
      maxLife: duration,
    });
  }

  spawnBarrier(cx, cy, aimAngle, length = 132, duration = 6.5) {
    const perp = aimAngle + Math.PI / 2;
    const half = length / 2;
    this.barriers.push({
      x1: cx + Math.cos(perp) * half,
      y1: cy + Math.sin(perp) * half,
      x2: cx - Math.cos(perp) * half,
      y2: cy - Math.sin(perp) * half,
      life: duration,
      maxLife: duration,
    });
  }

  spawnDeadMinion(x, y, radius = 16) {
    this.deadMinions.push({ x, y, radius, life: 1.8, maxLife: 1.8, fadeStart: 0.7 });
    if (this.deadMinions.length > 20) this.deadMinions.shift();
  }

  spawnLabel(_x, _y, _text, _color = '#E2E8F0', _duration = 0.72) {
    // 已停用戰場畫布浮動跳字，狀態改由血條、充能環、光環與圖示傳達
    return;
  }

  // 方形碎片爆破粒子（閃光盾擊／撞牆眩暈／重擊）
  spawnSquareDebris(x, y, dirAngle = 0, count = 14, spread = 1.25, palette = ['#FFFFFF', '#FDE047']) {
    for (let i = 0; i < count; i++) {
      const a = dirAngle + (Math.random() - 0.5) * spread;
      const spd = 100 + Math.random() * 270;
      this.breachDebris.push({
        x: x + (Math.random() - 0.5) * 6,
        y: y + (Math.random() - 0.5) * 6,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        w: 4 + Math.random() * 7,
        h: 4 + Math.random() * 6,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 14,
        color: palette[Math.floor(Math.random() * palette.length)],
        life: 0.28 + Math.random() * 0.34,
        maxLife: 0.62,
      });
    }
  }

  spawnBreachBurst(x, y, dirAngle = 0, count = 12, spread = 1.15) {
    this.spawnSquareDebris(x, y, dirAngle, count, spread, ['#F8FAFC', '#BAE6FD']);
  }

  spawnSpeech(owner, text, { duration = 1.25, cooldown = 2.8, force = false } = {}) {
    if (!owner || !text) return;
    const now = performance.now() / 1000;
    const last = this.bubbleCooldowns.get(owner) || 0;
    if (!force && now - last < cooldown) return;

    this.bubbleCooldowns.set(owner, now);
    this.speechBubbles = this.speechBubbles.filter((b) => b.owner !== owner);
    if (this.speechBubbles.length >= 3) {
      this.speechBubbles.shift();
    }
    this.speechBubbles.push({
      owner,
      text,
      life: duration,
      maxLife: duration,
    });
  }

  spawnAfterimage(x, y, color) {
    this.afterimages.push({
      x,
      y,
      color,
      life: 0.2,
      maxLife: 0.2,
    });
  }

  spawnBurst(x, y, count = 6, color = COLORS.WHITE, speed = 160, size = 3.5) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = speed * (0.45 + Math.random() * 0.75);
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        color,
        size: size * (0.65 + Math.random() * 0.7),
        life: 0.18 + Math.random() * 0.2,
        maxLife: 0.38,
      });
    }
  }

  spawnProjectile(p) {
    this.projectiles.push({
      x: p.x,
      y: p.y,
      prevX: p.x,
      prevY: p.y,
      vx: p.vx,
      vy: p.vy,
      radius: p.radius || 4.5,
      damage: p.damage || 15,
      knockback: p.knockback || 90,
      ownerId: p.ownerId || null,
      color: p.color || '#E0F2FE',
      life: p.life || 1.6,
      angle: Math.atan2(p.vy, p.vx),
    });
  }

  update(dt, bounds) {
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      if (this.shakeTime === 0) this.shakeIntensity = 0;
    }

    if (this.redFlashAlpha > 0) {
      this.redFlashAlpha = Math.max(0, this.redFlashAlpha - dt * 0.72);
    }

    if (this.banner) {
      this.banner.timer -= dt;
      if (this.banner.timer <= 0) this.banner = null;
    }

    for (let i = this.rippleRings.length - 1; i >= 0; i--) {
      const rr = this.rippleRings[i];
      if (rr.delay > 0) {
        rr.delay -= dt;
        continue;
      }
      rr.life -= dt;
      const p = 1 - Math.max(0, rr.life) / rr.maxLife;
      rr.radius = 6 + (rr.maxRadius - 6) * (1 - Math.pow(1 - p, 2.2));
      if (rr.life <= 0) this.rippleRings.splice(i, 1);
    }

    for (let i = this.deadMinions.length - 1; i >= 0; i--) {
      const dm = this.deadMinions[i];
      if (dm.life !== undefined) {
        dm.life -= dt;
        if (dm.life <= 0) this.deadMinions.splice(i, 1);
      }
    }

    for (let i = this.scorchMarks.length - 1; i >= 0; i--) {
      this.scorchMarks[i].life -= dt;
      if (this.scorchMarks[i].life <= 0) this.scorchMarks.splice(i, 1);
    }

    for (let i = this.radarPings.length - 1; i >= 0; i--) {
      const rp = this.radarPings[i];
      rp.life -= dt;
      const p = 1 - rp.life / rp.maxLife;
      rp.radius = 8 + (rp.maxRadius - 8) * (1 - Math.pow(1 - p, 2));
      if (rp.life <= 0) this.radarPings.splice(i, 1);
    }

    for (let i = this.scanWaves.length - 1; i >= 0; i--) {
      const sw = this.scanWaves[i];
      sw.life -= dt;
      const p = 1 - sw.life / sw.maxLife;
      sw.radius = 20 + (sw.maxRange - 20) * (1 - Math.pow(1 - p, 2));
      if (sw.life <= 0) this.scanWaves.splice(i, 1);
    }

    for (let i = this.flashCones.length - 1; i >= 0; i--) {
      this.flashCones[i].life -= dt;
      if (this.flashCones[i].life <= 0) this.flashCones.splice(i, 1);
    }

    for (let i = this.meleeSlashes.length - 1; i >= 0; i--) {
      this.meleeSlashes[i].life -= dt;
      if (this.meleeSlashes[i].life <= 0) this.meleeSlashes.splice(i, 1);
    }

    for (let i = this.tracerLines.length - 1; i >= 0; i--) {
      this.tracerLines[i].life -= dt;
      if (this.tracerLines[i].life <= 0) this.tracerLines.splice(i, 1);
    }

    for (let i = this.muzzleFlashes.length - 1; i >= 0; i--) {
      this.muzzleFlashes[i].life -= dt;
      if (this.muzzleFlashes[i].life <= 0) this.muzzleFlashes.splice(i, 1);
    }

    for (let i = this.groundCracks.length - 1; i >= 0; i--) {
      this.groundCracks[i].life -= dt;
      if (this.groundCracks[i].life <= 0) this.groundCracks.splice(i, 1);
    }

    for (let i = this.dustPuffs.length - 1; i >= 0; i--) {
      const df = this.dustPuffs[i];
      df.life -= dt;
      df.x += df.vx * dt;
      df.y += df.vy * dt;
      df.vx *= 0.9;
      df.vy *= 0.9;
      df.r += dt * 16;
      if (df.life <= 0) this.dustPuffs.splice(i, 1);
    }

    for (let i = this.barriers.length - 1; i >= 0; i--) {
      this.barriers[i].life -= dt;
      if (this.barriers[i].life <= 0) this.barriers.splice(i, 1);
    }

    for (let i = this.floatingLabels.length - 1; i >= 0; i--) {
      const fl = this.floatingLabels[i];
      fl.life -= dt;
      fl.y += fl.vy * dt;
      fl.vy *= 0.92;
      if (fl.life <= 0) this.floatingLabels.splice(i, 1);
    }

    for (let i = this.speechBubbles.length - 1; i >= 0; i--) {
      this.speechBubbles[i].life -= dt;
      if (this.speechBubbles[i].life <= 0) this.speechBubbles.splice(i, 1);
    }

    for (let i = this.afterimages.length - 1; i >= 0; i--) {
      this.afterimages[i].life -= dt;
      if (this.afterimages[i].life <= 0) this.afterimages.splice(i, 1);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.88;
      p.vy *= 0.88;
      if (p.life <= 0) this.particles.splice(i, 1);
    }

    for (let i = this.breachDebris.length - 1; i >= 0; i--) {
      const d = this.breachDebris[i];
      d.life -= dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.vx *= 0.88;
      d.vy *= 0.88;
      d.rot += d.vrot * dt;
      if (d.life <= 0) this.breachDebris.splice(i, 1);
    }

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.prevX = p.x;
      p.prevY = p.y;
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (pointInWall(p.x, p.y, 1)) {
        this.spawnHitSparks(p.prevX, p.prevY, p.angle + Math.PI, 4, '#FEF08A');
        this.projectiles.splice(i, 1);
        continue;
      }

      if (
        p.life <= 0 ||
        p.x < bounds.minX - 24 ||
        p.x > bounds.maxX + 24 ||
        p.y < bounds.minY - 24 ||
        p.y > bounds.maxY + 24
      ) {
        this.projectiles.splice(i, 1);
      }
    }
  }
}
