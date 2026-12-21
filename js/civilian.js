// 場內普通人／人質管理（藍色圓圈標記：會驚慌躲避異常與槍戰、影響恐懼度、不吃我方傷害）

import { PLAY_BOUNDS, clamp, dist } from './config.js';
import { clampOutsideWalls, resolveCircleWalls } from './map.js';

const CIVILIAN_SPAWNS = [
  { x: 168, y: 150, label: '平民' },
  { x: 312, y: 168, label: '人質' },
  { x: 545, y: 156, label: '平民' },
  { x: 942, y: 164, label: '人質' },
  { x: 246, y: 618, label: '平民' },
  { x: 422, y: 604, label: '平民' },
  { x: 760, y: 626, label: '人質' },
];

export class CivilianManager {
  constructor() {
    this.civilians = [];
    this.reset();
  }

  reset() {
    this.civilians = CIVILIAN_SPAWNS.map((sp, i) => {
      const safe = clampOutsideWalls(sp.x, sp.y, 16);
      return {
        id: i + 1,
        label: sp.label,
        x: safe.x,
        y: safe.y,
        vx: 0,
        vy: 0,
        radius: 13,
        angle: Math.random() * Math.PI * 2,
        wanderTimer: 0.6 + Math.random() * 2.0,
        wanderAngle: Math.random() * Math.PI * 2,
        panic: 0, // 0..1
        bobPhase: Math.random() * Math.PI * 2,
      };
    });
  }

  count() {
    return this.civilians.length;
  }

  averagePanic() {
    if (this.civilians.length === 0) return 0;
    const sum = this.civilians.reduce((acc, c) => acc + c.panic, 0);
    return sum / this.civilians.length;
  }

  update(dt, squad, enemies, effects) {
    for (const c of this.civilians) {
      let fleeX = 0;
      let fleeY = 0;
      let threatLevel = 0;

      // 遠離紅圈小兵與 Boss
      for (const e of enemies) {
        if (e.dead || e.captured) continue;
        const d = dist(c.x, c.y, e.x, e.y);
        const senseRange = e.isBoss ? 300 : e.alerted ? 245 : 145;
        if (d < senseRange) {
          const w = (1 - d / senseRange) * (e.isBoss ? 1.5 : e.alerted ? 1.2 : 0.6);
          fleeX += ((c.x - e.x) / Math.max(1, d)) * w;
          fleeY += ((c.y - e.y) / Math.max(1, d)) * w;
          threatLevel = Math.max(threatLevel, w);
        }
      }

      // 遠離時停預警／啟動領域
      for (const z of effects.timeStopZones) {
        const d = dist(c.x, c.y, z.x, z.y);
        if (d < z.radius + 75) {
          fleeX += ((c.x - z.x) / Math.max(1, d)) * 1.6;
          fleeY += ((c.y - z.y) / Math.max(1, d)) * 1.6;
          threatLevel = 1;
        }
      }

      // 若有幹員在附近則逐漸冷靜安撫
      const allyNear = squad.operatives.some((op) => !op.down && dist(op.x, op.y, c.x, c.y) < 105);
      if (threatLevel > 0.1) {
        c.panic = Math.min(1, c.panic + dt * (0.65 + threatLevel * 0.6));
      } else {
        c.panic = Math.max(0, c.panic - dt * (allyNear ? 0.52 : 0.2));
      }

      let mx = 0;
      let my = 0;
      let spd = 34;

      if (Math.hypot(fleeX, fleeY) > 0.08) {
        const len = Math.hypot(fleeX, fleeY);
        mx = fleeX / len;
        my = fleeY / len;
        spd = 112;
        c.angle = Math.atan2(my, mx);
      } else {
        c.wanderTimer -= dt;
        if (c.wanderTimer <= 0) {
          c.wanderTimer = 1.6 + Math.random() * 2.4;
          c.wanderAngle = Math.random() * Math.PI * 2;
        }
        mx = Math.cos(c.wanderAngle) * 0.65;
        my = Math.sin(c.wanderAngle) * 0.65;
        c.angle = c.wanderAngle;
      }

      c.x += mx * spd * dt;
      c.y += my * spd * dt;
      c.bobPhase += dt * (c.panic > 0.35 ? 10 : 3.5);

      c.x = clamp(c.x, PLAY_BOUNDS.minX + c.radius, PLAY_BOUNDS.maxX - c.radius);
      c.y = clamp(c.y, PLAY_BOUNDS.minY + c.radius, PLAY_BOUNDS.maxY - c.radius);
      resolveCircleWalls(c, c.radius);
    }
  }
}
