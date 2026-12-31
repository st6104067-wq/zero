// 小隊編制與狀態管理（戰鬥方式委派至 character_combat.js，AI 行為委派至 character_ai.js）

import {
  RECON_OPERATIVES,
  TEAM2_OPERATIVES,
  RADIO_LINES,
  clamp,
  dist,
  pickRandom,
} from './config.js';
import { ACTIVE_PLAY_BOUNDS, EXTRACTION_POINT, resolveCircleWalls } from './map.js';
import {
  JIAOZI_BRUISER_CONFIG,
  applyIncomingDamage,
  executePrimaryAttack,
  executeSkill,
  triggerDash,
  updateDashStep,
  updateOperativeMotion,
  updateShoulderBashStep,
} from './character_combat.js';
import { computeOperativeAI } from './character_ai.js';

export class SquadManager {
  constructor() {
    this.phase = 1;
    this.operatives = [];
    this.activeIndex = 0;
    this.phase1KiaCount = 0;
    this.phase1EvacCount = 0;
    this.initPhase1();
  }

  _createOperative(cfg, idx, x, y, team) {
    const isJiaozi = cfg.archetype === 'jiaozi';
    const maxHp = isJiaozi ? JIAOZI_BRUISER_CONFIG.maxHp : cfg.maxHp;
    const skillCooldown = isJiaozi ? JIAOZI_BRUISER_CONFIG.bashCooldown : cfg.skillCooldown;
    const attackCooldown = isJiaozi ? JIAOZI_BRUISER_CONFIG.comboCooldowns[0] : cfg.attackCooldown;
    const skillName = isJiaozi ? '鐵肩衝撞' : cfg.skillName;
    return {
      ...cfg,
      maxHp,
      skillCooldown,
      attackCooldown,
      skillName,
      index: idx,
      team,
      x,
      y,
      vx: 0,
      vy: 0,
      moveVx: 0,
      moveVy: 0,
      aimAngle: 0,
      hp: maxHp,
      ammo: cfg.maxAmmo ?? null,
      maxAmmo: cfg.maxAmmo ?? null,
      reloadTimer: 0,
      sanity: 100, // 理智值 0..100（靠近異常體／受傷下降）
      status: 'alive', // 'alive' | 'downed_buffer' | 'evacuated' | 'extracted' | 'kia'
      extractTimer: 0, // 個人獨立撤離計時（滿 1.0s 僅撤離自己）
      downBufferTimer: 0,
      evadeTimer: 0,
      postStrikeRetreatTimer: 0,
      attackCd: 0,
      skillCd: 0,
      skillTimer: 0,
      dashCd: 0,
      dashTimer: 0,
      dashDx: 1,
      dashDy: 0,
      invulnTimer: 0,
      hurtTimer: 0,
      bashVisualTimer: 0,
      bashAngle: 0,
      bruiserComboStep: 0,
      bruiserComboTimer: 0,
      bruiserDrStacks: 0,
      bruiserDrTimer: 0,
      shoulderBashTimer: 0,
      shoulderBashDx: 1,
      shoulderBashDy: 0,
      shoulderBashHitIds: null,
      shoulderBashAfterimageTimer: 0,
      shoulderBashGrantedStack: false,
      captureTimer: 0,
      isCapturing: false,
      afterimageTimer: 0,
      aiStrafeDir: idx % 2 === 0 ? 1 : -1,
      aiStrafeTimer: 1.4,
    };
  }

  initPhase1() {
    this.phase = 1;
    this.phase1KiaCount = 0;
    this.phase1EvacCount = 0;
    // 一隊統一從建築「入口撤離區」進場
    const startPositions = [
      { x: EXTRACTION_POINT.x + 12, y: EXTRACTION_POINT.y }, // 鷹眼
      { x: EXTRACTION_POINT.x - 16, y: EXTRACTION_POINT.y - 34 }, // 夜梟
      { x: EXTRACTION_POINT.x - 16, y: EXTRACTION_POINT.y + 34 }, // 灰狼
    ];
    this.operatives = RECON_OPERATIVES.map((cfg, idx) =>
      this._createOperative(cfg, idx, startPositions[idx].x, startPositions[idx].y, 1)
    );
    this.activeIndex = 0;
  }

  initPhase2() {
    this.phase1KiaCount = this.kiaCount();
    this.phase1EvacCount = this.evacuatedCount();
    this.phase = 2;

    // 二隊統一從建築「入口」生成進場
    const spawnOffsets = [
      { dx: -14, dy: -36 }, // 1 雷鳴
      { dx: 20, dy: 0 }, // 2 磐石
      { dx: -14, dy: 36 }, // 3 餃子
    ];

    this.operatives = TEAM2_OPERATIVES.map((cfg, idx) => {
      const pos = {
        x: clamp(EXTRACTION_POINT.x + spawnOffsets[idx].dx, ACTIVE_PLAY_BOUNDS.minX + 26, ACTIVE_PLAY_BOUNDS.maxX - 26),
        y: clamp(EXTRACTION_POINT.y + spawnOffsets[idx].dy, ACTIVE_PLAY_BOUNDS.minY + 26, ACTIVE_PLAY_BOUNDS.maxY - 26),
      };
      resolveCircleWalls(pos, cfg.radius + 4);
      const op = this._createOperative(cfg, idx, pos.x, pos.y, 2);
      op.invulnTimer = 1.0;
      return op;
    });
    this.activeIndex = 0;
  }

  isOperativeInZone(op, zone) {
    if (!op || op.status !== 'alive') return false;
    return dist(op.x, op.y, zone.x, zone.y) <= zone.radius + op.radius * 0.6;
  }

  hasAliveInZone(zone) {
    return this.operatives.some((o) => this.isOperativeInZone(o, zone));
  }

  // 個人獨立成功撤離：只把該名隊員標記為 extracted 並移出場上，不連帶拖走其他人
  extractOperative(op, effects, audio) {
    if (!op || op.status !== 'alive') return false;
    op.status = 'extracted';
    op.extractTimer = 0;
    audio?.playSwitch();
    effects?.spawnPing(op.x, op.y, '#4ADE80', 58);
    effects?.spawnLabel(op.x, op.y - 10, `${op.name} 成功撤離！`, '#86EFAC', 1.3);

    if (op.index === this.activeIndex) {
      this.cycleActive(effects, audio);
    }
    return true;
  }

  // 是否有任何已成功撤離或重傷撤離的成員（判斷偵察是否成功帶回情報）
  extractedCount() {
    return this.operatives.filter((o) => o.status === 'extracted').length;
  }

  activeOnFieldCount() {
    return this.operatives.filter((o) => o.status === 'alive').length;
  }

  getRosterSnapshot() {
    return this.operatives.map((o) => ({
      team: o.team,
      id: o.id,
      name: o.name,
      role: o.role,
      color: o.color,
      status: o.status,
      x: o.x,
      y: o.y,
    }));
  }

  get active() {
    return this.operatives[this.activeIndex];
  }

  aliveDisplayCount() {
    return this.operatives.filter((o) => o.status !== 'kia').length;
  }

  operationalCount() {
    return this.operatives.filter((o) => o.status === 'alive').length;
  }

  kiaCount() {
    return this.operatives.filter((o) => o.status === 'kia').length;
  }

  evacuatedCount() {
    return this.operatives.filter((o) => o.status === 'evacuated').length;
  }

  allLost() {
    return this.operationalCount() === 0;
  }

  getById(id) {
    return this.operatives.find((o) => o.id === id) || null;
  }

  getJiaozi() {
    return this.getById('jiaozi');
  }

  getPanshi() {
    return this.getById('panshi');
  }

  switchTo(index, effects, audio) {
    if (index < 0 || index >= this.operatives.length) return false;
    const target = this.operatives[index];
    if (target.status !== 'alive' || index === this.activeIndex) return false;
    this.activeIndex = index;
    // 玩家接手立即清空 AI 反應計時與移開視線狀態，避免殘留干擾手動瞄準與移動
    target.aiHazardDelay = null;
    target.aiHazardElapsed = 0;
    target.aiLookAway = false;
    audio.playSwitch();
    effects.spawnPing(target.x, target.y, target.color, 44);
    return true;
  }

  cycleActive(effects, audio) {
    for (let step = 1; step <= this.operatives.length; step++) {
      const next = (this.activeIndex + step) % this.operatives.length;
      if (this.operatives[next].status === 'alive') {
        return this.switchTo(next, effects, audio);
      }
    }
    return false;
  }

  tryDash(op, dirX, dirY, world) {
    return triggerDash(op, dirX, dirY, world);
  }

  tryAttack(op, aimX, aimY, world) {
    return executePrimaryAttack(op, aimX, aimY, world);
  }

  trySkill(op, aimX, aimY, world) {
    return executeSkill(op, aimX, aimY, world);
  }

  tryReload(op, world) {
    if (!op || op.status !== 'alive' || op.isCapturing) return false;
    if (world?.isManualHammerWielder?.(op) || world?.isHammerHolderAI?.(op)) return false;
    if (!op.maxAmmo || op.maxAmmo <= 0) return false;
    if ((op.reloadTimer || 0) > 0) return false;
    if ((op.ammo ?? op.maxAmmo) >= op.maxAmmo) return false;
    op.reloadTimer = op.reloadDuration || 1.3;
    return true;
  }

  damageOperative(op, baseDamage, world, knockX = 0, knockY = 0, opts = {}) {
    const isControlled = op.index === this.activeIndex;
    const result = applyIncomingDamage(op, baseDamage, isControlled, world, knockX, knockY, opts);
    if (result === 'downed' && op.index === this.activeIndex) {
      this.cycleActive(world.effects, world.audio);
    }
    return result !== false;
  }

  evacuateBuffered(effects, reasonText = '重傷撤離') {
    let count = 0;
    for (const op of this.operatives) {
      if (op.status === 'downed_buffer') {
        op.status = 'evacuated';
        op.downBufferTimer = 0;
        count += 1;
        effects.spawnPing(op.x, op.y, '#94A3B8', 56);
        effects.spawnLabel(op.x, op.y, reasonText, '#CBD5E1', 1.25);
      }
    }
    return count;
  }

  update(dt, input, world) {
    for (const op of this.operatives) {
      op.attackCd = Math.max(0, op.attackCd - dt);
      op.skillCd = Math.max(0, op.skillCd - dt);
      op.skillTimer = Math.max(0, op.skillTimer - dt);
      op.dashCd = Math.max(0, op.dashCd - dt);
      op.invulnTimer = Math.max(0, op.invulnTimer - dt);
      op.hurtTimer = Math.max(0, op.hurtTimer - dt);
      op.evadeTimer = Math.max(0, op.evadeTimer - dt);
      op.postStrikeRetreatTimer = Math.max(0, op.postStrikeRetreatTimer - dt);
      op.bashVisualTimer = Math.max(0, op.bashVisualTimer - dt);
      op.pulseVisualTimer = Math.max(0, (op.pulseVisualTimer || 0) - dt);

      // 餃子戰士體質：三連拳重置計時（1.1s）與戰意硬骨減傷疊層（3.0s 脫戰歸零）
      if ((op.bruiserComboTimer || 0) > 0) {
        op.bruiserComboTimer = Math.max(0, op.bruiserComboTimer - dt);
        if (op.bruiserComboTimer <= 0) {
          op.bruiserComboStep = 0;
        }
      }
      if ((op.bruiserDrTimer || 0) > 0) {
        op.bruiserDrTimer = Math.max(0, op.bruiserDrTimer - dt);
        if (op.bruiserDrTimer <= 0) {
          op.bruiserDrStacks = 0;
        }
      }

      // 彈藥自動換彈與理智值動態變化（純數值狀態，UI 模組只讀渲染）
      if (op.reloadTimer > 0) {
        op.reloadTimer = Math.max(0, op.reloadTimer - dt);
        if (op.reloadTimer === 0 && op.maxAmmo) {
          op.ammo = op.maxAmmo;
        }
      }
      if (op.sanityImmune) {
        op.sanity = 100;
      } else if (!op.lockSanityRegen) {
        const bossNear = world.getExposedBoss();
        if (bossNear) {
          const db = dist(op.x, op.y, bossNear.x, bossNear.y);
          if (db < 295) {
            const pressure = db < 150 ? 19.0 : 11.0;
            op.sanity = Math.max(0, op.sanity - dt * pressure);
          } else {
            op.sanity = Math.min(100, op.sanity + dt * 1.4);
          }
        } else {
          op.sanity = Math.min(100, op.sanity + dt * 2.0);
        }
      }

      if (op.status === 'downed_buffer') {
        op.downBufferTimer -= dt;
        if (op.downBufferTimer <= 0) {
          op.status = 'kia';
          op.hp = 0;
          op.downBufferTimer = 0;
          world.effects.spawnLabel(op.x, op.y, '陣亡 (KIA)', '#F43F5E', 1.3);
        }
        continue;
      }

      if (op.status !== 'alive') continue;

      // 餃子 3 秒活捉收容鎖定讀條
      if (op.isCapturing) {
        const boss = world.getBoss();
        if (!boss || !world.canCaptureBoss(boss) || dist(op.x, op.y, boss.x, boss.y) > op.captureRange + boss.radius + 34) {
          op.isCapturing = false;
          op.captureTimer = 0;
          world.effects.spawnLabel(op.x, op.y, '距離過遠，收容中斷', '#F5B731', 1.0);
        } else {
          op.aimAngle = Math.atan2(boss.y - op.y, boss.x - op.x);
          op.captureTimer += dt;
          if (op.captureTimer >= op.captureDuration) {
            op.isCapturing = false;
            world.completeCapture(boss);
            return;
          }
          continue;
        }
      }

      if ((op.shoulderBashTimer || 0) > 0) {
        updateShoulderBashStep(op, dt, world);
      } else if (op.dashTimer > 0) {
        updateDashStep(op, dt, world);
      } else {
        let moveX = 0;
        let moveY = 0;

        if (op.index === this.activeIndex && !window.__ALL_AI_DEMO) {
          op.aiHazardDelay = null;
          op.aiHazardElapsed = 0;
          op.aiLookAway = false;
          if (input.keys.has('KeyW') || input.keys.has('ArrowUp')) moveY -= 1;
          if (input.keys.has('KeyS') || input.keys.has('ArrowDown')) moveY += 1;
          if (input.keys.has('KeyA') || input.keys.has('ArrowLeft')) moveX -= 1;
          if (input.keys.has('KeyD') || input.keys.has('ArrowRight')) moveX += 1;
          if (input.touchMove && (input.touchMove.x || input.touchMove.y)) {
            moveX += input.touchMove.x;
            moveY += input.touchMove.y;
          }

          const len = Math.hypot(moveX, moveY);
          if (len > 1) {
            moveX /= len;
            moveY /= len;
          }

          op.aimAngle = Math.atan2(input.mouseY - op.y, input.mouseX - op.x);

          if (
            input.mouseDown &&
            op.archetype !== 'panshi' &&
            !world.isManualHammerWielder?.(op) &&
            !world.isHammerHolderAI?.(op)
          ) {
            executePrimaryAttack(op, input.mouseX, input.mouseY, world);
          }
        } else {
          const aiMove = computeOperativeAI(op, dt, world);
          moveX = aiMove.x;
          moveY = aiMove.y;
        }

        const evadeMult = op.evadeTimer > 0 ? 1.48 : 1.0;
        const san = op.sanity ?? 100;
        const sanityMult = op.sanityImmune ? 1.0 : san < 20 ? 0.78 : san < 50 ? 0.9 : 1.0;
        const overMult = op.archetype === 'leiming' && op.skillTimer > 0 ? 1.24 : 1.0;
        const isWieldingHammer = world.isManualHammerWielder?.(op) || world.isHammerHolderAI?.(op);
        const shieldMult =
          op.archetype === 'panshi' && op.shieldRaised && !isWieldingHammer ? (op.shieldMoveMult ?? 0.6) : 1.0;
        updateOperativeMotion(op, moveX, moveY, dt, evadeMult * sanityMult * overMult * shieldMult);
      }
    }

    // 存活隊員柔和分離，確保不互相卡住
    for (let i = 0; i < this.operatives.length; i++) {
      for (let j = i + 1; j < this.operatives.length; j++) {
        const a = this.operatives[i];
        const b = this.operatives[j];
        if (a.status !== 'alive' || b.status !== 'alive') continue;
        const d = dist(a.x, a.y, b.x, b.y);
        const minD = a.radius + b.radius + 8;
        if (d > 0.01 && d < minD) {
          const push = (minD - d) * 0.5;
          const nx = (b.x - a.x) / d;
          const ny = (b.y - a.y) / d;
          a.x = clamp(a.x - nx * push, ACTIVE_PLAY_BOUNDS.minX, ACTIVE_PLAY_BOUNDS.maxX);
          a.y = clamp(a.y - ny * push, ACTIVE_PLAY_BOUNDS.minY, ACTIVE_PLAY_BOUNDS.maxY);
          b.x = clamp(b.x + nx * push, ACTIVE_PLAY_BOUNDS.minX, ACTIVE_PLAY_BOUNDS.maxX);
          b.y = clamp(b.y + ny * push, ACTIVE_PLAY_BOUNDS.minY, ACTIVE_PLAY_BOUNDS.maxY);
          resolveCircleWalls(a, a.radius);
          resolveCircleWalls(b, b.radius);
        }
      }
    }
  }
}
