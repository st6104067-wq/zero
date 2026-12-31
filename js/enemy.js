// Part 1 + Part 2 敵人管理：
// - 無標記功能、無虛警：視野光錐一「看到」核心異常體立即暴露並啟動 15s 二隊支援倒數
// - 紅小怪活紅／死灰（一隊與二隊皆可擊殺）
// - 動態雙重結局：一隊陣亡 <= 1 → 情況 A（25%↓ 餃子按 E 活捉拿 S 或直接打死拿 A/B；逾 45s 狂暴）
//                 一隊陣亡 >= 2（含全滅）→ 情況 B（進場直接極度狂暴、鎖死活捉、強制擊斃）

import {
  ANOMALY_CONFIG,
  MINION_CONFIG,
  MINION_SPAWNS,
  PHASE1_CONFIG,
  SUSPECT_SPAWNS,
  COLORS,
  RADIO_LINES,
  clamp,
  dist,
  pickRandom,
} from './config.js';
import {
  ACTIVE_PLAY_BOUNDS,
  clampOutsideWalls,
  getSteerPoint,
  moveCircleAlongWalls,
  resolveCircleWalls,
  resolveCircleWallsWithHit,
  resolveCircleBarrier,
  segmentHitsWall,
  isVisibleToSquad,
} from './map.js';

export class EnemyManager {
  constructor() {
    this.phase = 1;
    this.targets = [];
    this.minions = [];
    this.supportTimer = PHASE1_CONFIG.supportDuration;
    this.supportActive = false;
    this.inVisionLock = false;
    this.interruptCount = 0;
    this.phase2Elapsed = 0;
    this.berserk = false;
    this.weakNoticeShown = false;
    this.minionsKilled = 0;
    this.reset();
  }

  reset() {
    this.phase = 1;
    const sp = SUSPECT_SPAWNS[Math.floor(Math.random() * SUSPECT_SPAWNS.length)];
    const safe = clampOutsideWalls(sp.x, sp.y, ANOMALY_CONFIG.radius + 4);

    // 場上僅有 1 隻真實核心異常體（看到立即暴露並啟動 15 秒倒數）
    this.targets = [
      {
        id: 1,
        isReal: true,
        exposed: false,
        cleared: false,
        dead: false,
        captured: false,
        x: safe.x,
        y: safe.y,
        kbVx: 0,
        kbVy: 0,
        patrolOriginX: safe.x,
        patrolOriginY: safe.y,
        patrolAngle: Math.random() * Math.PI * 2,
        aimAngle: Math.PI,
        radius: ANOMALY_CONFIG.radius,
        hp: ANOMALY_CONFIG.phase2MaxHp,
        maxHp: ANOMALY_CONFIG.phase2MaxHp,
        state: 'patrol', // 'patrol' | 'chase' | 'telegraph' | 'pouncing' | 'stunned' | 'captured_wait'
        stateTimer: 0,
        attackCd: 1.1,
        pounceDx: -1,
        pounceDy: 0,
        pounceTargetId: null,
        pounceHitIds: new Set(),
        hurtFlash: 0,
        stunTimer: 0,
        blindTimer: 0,
        pinnedTimer: 0,
        wallSlamArmedTimer: 0,
        pulseCd: 1.8,
      },
    ];

    // 存活紅小怪 / 死後純灰
    this.minions = MINION_SPAWNS.map((msp, idx) => {
      const msafe = clampOutsideWalls(msp.x, msp.y, MINION_CONFIG.radius + 4);
      return {
        id: idx + 1,
        x: msafe.x,
        y: msafe.y,
        kbVx: 0,
        kbVy: 0,
        radius: MINION_CONFIG.radius,
        hp: MINION_CONFIG.maxHp,
        maxHp: MINION_CONFIG.maxHp,
        dead: false,
        attackCd: 0.8 + Math.random() * 0.7,
        aimAngle: Math.PI,
        hurtFlash: 0,
      };
    });

    this.supportTimer = PHASE1_CONFIG.supportDuration;
    this.supportActive = false;
    this.inVisionLock = false;
    this.interruptCount = 0;
    this.phase2Elapsed = 0;
    this.berserk = false;
    this.weakNoticeShown = false;
    this.minionsKilled = 0;
  }

  get exposedAnomaly() {
    return this.targets.find((t) => t.isReal && t.exposed && !t.cleared && !t.dead && !t.captured) || null;
  }

  get boss() {
    return this.targets.find((t) => t.isReal && !t.cleared && !t.dead && !t.captured) || null;
  }

  // 情況 A 可活捉收容判定（未狂暴 + 非無敵 + 血量 <= 25%；關卡專屬 Boss 若標記 disableManualCapture 則走擊破至 0 流程）
  canCapture(boss) {
    if (this.phase !== 2 || !boss || boss.dead || boss.captured || boss.invulnerable) return false;
    if (this.berserk || boss.disableManualCapture) return false;
    return boss.hp <= boss.maxHp * ANOMALY_CONFIG.capturableRatio;
  }

  _cancelPounce(t, nextCd = 0.85, nextState = 'chase') {
    if (!t) return;
    t.state = nextState;
    t.stateTimer = 0;
    t.pounceTargetId = null;
    t.pounceHitIds.clear();
    t.attackCd = Math.max(t.attackCd, nextCd);
  }

  _isValidPounceTarget(t, op, maxRange) {
    if (!op || op.status !== 'alive') return false;
    const d = dist(t.x, t.y, op.x, op.y);
    if (d > maxRange) return false;
    if (segmentHitsWall(t.x, t.y, op.x, op.y)) return false;

    const dx = op.x - t.x;
    const dy = op.y - t.y;
    const forward = dx * t.pounceDx + dy * t.pounceDy;
    if (forward <= 0) return false;

    const cosAngle = forward / Math.max(1, d);
    if (cosAngle < 0.84) return false;

    const lateral = Math.abs(dx * -t.pounceDy + dy * t.pounceDx);
    if (lateral > t.radius + op.radius + 36) return false;

    return true;
  }

  // 進入第二階段「二隊動態處置」
  startPhase2(phase1KiaCount, effects, audio) {
    this.phase = 2;
    this.phase2Elapsed = 0;
    this.weakNoticeShown = false;
    this.berserk = false;

    const boss = this.boss;
    if (boss) {
      boss.exposed = true;
      boss.state = 'chase';
      boss.stateTimer = 0;
      boss.pounceTargetId = null;
      boss.pounceHitIds.clear();
      boss.hp = ANOMALY_CONFIG.phase2MaxHp;
      boss.maxHp = ANOMALY_CONFIG.phase2MaxHp;
      boss.radius = 28;
      boss.attackCd = 1.4;
      boss.stunTimer = 0;
      boss.blindTimer = 0;
      boss.pinnedTimer = 0;
      boss.wallSlamArmedTimer = 0;
    }

    // 情況 B：一隊陣亡 >= 2 人（包含全滅）→ 目標進場直接極度狂暴、鎖死活捉功能
    if (phase1KiaCount >= 2) {
      this._triggerBerserk(effects, audio);
    } else {
      effects.showBanner(
        '第二階段 // 情況 A：目標尚可收容',
        '壓低至 25% 以下，切 3 號位「餃子」按 E 活捉（S 級）或直接擊斃（A/B 級）；限時 45s',
        3.2
      );
    }
  }

  _triggerBerserk(effects, audio) {
    if (this.berserk || this.boss?.disableManualCapture) return;
    this.berserk = true;
    audio.playTimeStopWarn();
    effects.addShake(11, 0.3);
    const boss = this.boss;
    if (boss) {
      effects.spawnPing(boss.x, boss.y, COLORS.ANOMALY_RED, 130);
    }
    effects.showBanner(
      '收容裝置過載失效！目標極度狂暴',
      '指揮部授權二隊直接擊斃（就地處決）— 活捉收容功能已鎖死！',
      4.0
    );
  }

  // 一隊與二隊皆可擊殺紅小怪，死後變純灰圓圈
  damageMinion(m, dmg, effects, audio) {
    if (m.dead) return;
    m.hp -= dmg;
    m.hurtFlash = 0.12;
    audio.playHit(false);
    effects.spawnBurst(m.x, m.y, 4, '#FCA5A5', 110, 3);
    if (m.hp <= 0) {
      m.dead = true;
      this.minionsKilled += 1;
      effects.spawnDeadMinion(m.x, m.y, m.radius);
      effects.spawnSquareDebris(m.x, m.y, Math.random() * Math.PI * 2, 10, Math.PI * 2, ['#9CA3AF', '#6B7280']);
      audio.playHit(true);
    }
  }

  // 看到（或打到）核心異常體立即暴露並啟動 15 秒二隊支援倒數
  _exposeAnomaly(target, squad, effects, audio) {
    if (target.exposed) return;
    target.exposed = true;
    target.state = 'chase';
    this.supportActive = true;
    this.supportTimer = PHASE1_CONFIG.supportDuration;
    this.inVisionLock = true;
    audio.playTimeStopWarn();
    // 一般擊中不震動畫面
    effects.spawnPing(target.x, target.y, COLORS.ANOMALY_RED, 104);
    effects.showBanner('發現核心異常體！', '至少 1 人退回「ENTRY / 撤離」停留 1 秒（或按 F）撤離！', 2.6);
  }

  // 一隊步槍擊中核心異常體：不扣血顯示「無效」，可微幅擊退並打斷 0.7s 撲擊前搖
  onReconBulletHitBoss(target, bullet, squad, effects, audio) {
    if (!target.exposed) {
      this._exposeAnomaly(target, squad, effects, audio);
    }

    const len = Math.max(1, Math.hypot(bullet.vx, bullet.vy));
    const nx = bullet.vx / len;
    const ny = bullet.vy / len;
    target.kbVx += nx * bullet.knockback;
    target.kbVy += ny * bullet.knockback;
    target.hurtFlash = 0.12;
    effects.spawnBurst(bullet.x, bullet.y, 4, '#F8FAFC', 130, 2.8);

    if (target.state === 'telegraph') {
      this._cancelPounce(target, 1.25, 'stunned');
      target.stunTimer = ANOMALY_CONFIG.interruptStun;
      this.interruptCount += 1;
      audio.playInterrupt();
      effects.addShake(9, 0.12); // 打斷撲擊蓄力微震
      effects.spawnBreachBurst(target.x, target.y, Math.atan2(ny, nx), 14, 1.3);
      effects.spawnLabel(target.x, target.y - 10, '撲擊打斷！', COLORS.AMBER, 0.95);
      squad.evacuateBuffered(effects, '重傷撤離（已掩護）');
    } else {
      audio.playHit(false);
      effects.spawnLabel(target.x, target.y, '無效', '#CBD5E1', 0.6);
    }
  }

  // 二隊對 Boss 造成傷害（雷鳴對牽制／致盲／眩暈目標雙倍壓制；無敵祭壇護盾時阻擋）
  damageBoss(boss, baseDamage, attacker, effects, audio, opts = {}) {
    if (!boss || boss.dead || boss.captured) return;
    if (boss.invulnerable) {
      effects.spawnLabel(boss.x, boss.y - 34, '祭壇護盾（無敵）', '#FDA4AF', 0.72);
      audio.playShieldBlock();
      return;
    }

    let dmg = baseDamage;
    const controlled = boss.pinnedTimer > 0 || boss.blindTimer > 0 || boss.stunTimer > 0;
    let isDouble = false;
    if (attacker && attacker.id === 'leiming' && controlled) {
      dmg *= 2;
      isDouble = true;
    }

    boss.hp = Math.max(0, boss.hp - dmg);
    boss.hurtFlash = 0.12;
    audio.playHit(Boolean(opts.heavy || opts.melee || isDouble));

    if (isDouble) {
      effects.spawnLabel(boss.x, boss.y - 34, `2x 壓制 ${Math.round(dmg)}`, '#FEF08A', 0.72);
    } else if (opts.melee) {
      effects.spawnLabel(boss.x, boss.y - 30, `重擊 ${Math.round(dmg)}`, '#FDBA74', 0.72);
    }

    if (
      !this.berserk &&
      !boss.disableManualCapture &&
      !this.weakNoticeShown &&
      boss.hp > 0 &&
      boss.hp <= boss.maxHp * ANOMALY_CONFIG.capturableRatio
    ) {
      this.weakNoticeShown = true;
      audio.playRadarPing();
      effects.spawnPing(boss.x, boss.y, COLORS.JIAOZI_ORANGE, 110);
      effects.showBanner('目標進入虛弱狀態！', '切 3 號位「餃子」靠近按 E 進行 3 秒活捉（S 級）或直接擊斃', 3.4);
    }

    if (boss.hp <= 0) {
      boss.dead = true;
      effects.spawnSquareDebris(boss.x, boss.y, 0, 28, Math.PI * 2, ['#FFFFFF', COLORS.ANOMALY_RED, '#FDE047']);
      effects.addShake(12, 0.28);
      audio.playHit(true);
      if (this.onMissionComplete) {
        this.onMissionComplete(this.berserk ? 'killed_berserk' : 'killed_sample_lost');
      }
    }
  }

  completeCapture(boss, effects, audio) {
    if (!boss || boss.dead || boss.captured) return;
    boss.captured = true;
    audio.playSealSuccess();
    effects.spawnSquareDebris(boss.x, boss.y, 0, 30, Math.PI * 2, ['#FFFFFF', COLORS.JIAOZI_ORANGE, '#FDE047']);
    effects.spawnPing(boss.x, boss.y, COLORS.JIAOZI_ORANGE, 140);
    if (this.onMissionComplete) {
      this.onMissionComplete('captured');
    }
  }

  // 處理紅小怪更新（接收 world 物件以維持統一受傷介面）
  update(dt, _input, squad, effects, audio, onPhase1Complete, onMissionComplete, world = null) {
    this.onMissionComplete = onMissionComplete;
    const damageOp = (op, dmg, kx, ky) => {
      if (world) squad.damageOperative(op, dmg, world, kx, ky);
      else squad.damageOperative(op, dmg, { effects, audio }, kx, ky);
    };

    // 1. 紅小怪更新
    const panshi = this.phase === 2 ? squad.getPanshi?.() : null;
    const shieldActive = Boolean(panshi && panshi.status === 'alive' && panshi.shieldRaised);
    const SHIELD_BLOCK_RANGE = 68;
    const SHIELD_BLOCK_COS = Math.cos(Math.PI * 0.36); // 約 ±65° 正面扇形
    const SHIELD_SLOW_MULT = 0.28;
    const SHIELD_SLOW_DURATION = 0.22;
    const SHIELD_PUSH_SPEED = 78;
    const SHIELD_MAX_STEP_PUSH = 3.2;

    for (const m of this.minions) {
      if (m.dead) continue;
      m.hurtFlash = Math.max(0, m.hurtFlash - dt);
      m.attackCd = Math.max(0, m.attackCd - dt);
      m.shieldSlowTimer = Math.max(0, (m.shieldSlowTimer || 0) - dt);

      // 磐石舉盾正面扇形軟性阻擋：短暫減速＋沿盾牌外法線上限化輕推（分段碰撞，不穿牆／卡死）
      let shieldPushX = 0;
      let shieldPushY = 0;
      if (shieldActive) {
        const dx = m.x - panshi.x;
        const dy = m.y - panshi.y;
        const dP = Math.hypot(dx, dy);
        if (dP > 0.01 && dP <= SHIELD_BLOCK_RANGE + m.radius) {
          const sx = Math.cos(panshi.aimAngle);
          const sy = Math.sin(panshi.aimAngle);
          const dot = (dx / dP) * sx + (dy / dP) * sy;
          if (dot >= SHIELD_BLOCK_COS) {
            m.shieldSlowTimer = SHIELD_SLOW_DURATION;
            const minD = panshi.radius + m.radius;
            const falloff = clamp(1 - (dP - minD) / Math.max(1, SHIELD_BLOCK_RANGE + m.radius - minD), 0.25, 1.0);
            // 抑制朝盾牌內側衝撞的擊退分量，避免穿盾
            const kbDot = m.kbVx * sx + m.kbVy * sy;
            if (kbDot < 0) {
              m.kbVx -= sx * kbDot * 0.7;
              m.kbVy -= sy * kbDot * 0.7;
            }
            const pushDist = Math.min(SHIELD_MAX_STEP_PUSH, SHIELD_PUSH_SPEED * falloff * dt);
            shieldPushX = sx * pushDist;
            shieldPushY = sy * pushDist;
          }
        }
      }

      moveCircleAlongWalls(m, m.kbVx * dt, m.kbVy * dt, m.radius);
      m.kbVx *= 0.84;
      m.kbVy *= 0.84;

      const moveSpeed = m.shieldSlowTimer > 0 ? MINION_CONFIG.speed * SHIELD_SLOW_MULT : MINION_CONFIG.speed;
      const aliveOps = squad.operatives.filter((o) => o.status === 'alive');
      const priorityTarget = world?.getMinionPriorityTarget?.() || null;
      const MINION_INTERCEPT_RANGE = (MINION_CONFIG.attackRange || 42) + 36; // 近身攔路判定（約 78px）

      let targetOp = null;
      let bestD = Infinity;
      let hasPriority = false;

      // 先找任何近身攔路／貼臉的存活隊員（例如舉盾卡位的磐石），不受限於是否為持錘者
      let closeBlocker = null;
      let closeBlockerD = Infinity;
      for (const op of aliveOps) {
        const d = dist(m.x, m.y, op.x, op.y);
        if (d < closeBlockerD && !segmentHitsWall(m.x, m.y, op.x, op.y)) {
          closeBlockerD = d;
          closeBlocker = op;
        }
      }

      if (priorityTarget && priorityTarget.status === 'alive') {
        const dPriority = dist(m.x, m.y, priorityTarget.x, priorityTarget.y);
        hasPriority = true;
        // 近身出手優先打距離最近且攔路的隊員；否則大方向維持朝持大錘者推進
        if (closeBlocker && closeBlocker !== priorityTarget && closeBlockerD <= MINION_INTERCEPT_RANGE && closeBlockerD < dPriority) {
          targetOp = closeBlocker;
          bestD = closeBlockerD;
        } else {
          targetOp = priorityTarget;
          bestD = dPriority;
        }
        m.moveTargetId = priorityTarget.id;
      } else {
        for (const op of aliveOps) {
          const d = dist(m.x, m.y, op.x, op.y);
          if (d < bestD) {
            bestD = d;
            targetOp = op;
          }
        }
        m.moveTargetId = targetOp?.id || null;
      }
      m.currentTargetId = targetOp?.id || null;

      const aggroRange = hasPriority ? Math.max(MINION_CONFIG.aggroRange || 330, 520) : MINION_CONFIG.aggroRange || 330;
      if (targetOp && bestD < aggroRange) {
        const hasLos = !segmentHitsWall(m.x, m.y, targetOp.x, targetOp.y);
        if (hasLos) {
          m.aimAngle = Math.atan2(targetOp.y - m.y, targetOp.x - m.x);
          if (bestD > MINION_CONFIG.attackRange) {
            moveCircleAlongWalls(
              m,
              Math.cos(m.aimAngle) * moveSpeed * dt,
              Math.sin(m.aimAngle) * moveSpeed * dt,
              m.radius
            );
          } else if (bestD <= MINION_CONFIG.attackRange + 8 && m.attackCd <= 0) {
            m.attackCd = MINION_CONFIG.attackCooldown;
            damageOp(targetOp, MINION_CONFIG.attackDamage, Math.cos(m.aimAngle) * 140, Math.sin(m.aimAngle) * 140);
          }
        } else if (hasPriority && bestD > MINION_CONFIG.attackRange) {
          const steer = getSteerPoint(m.x, m.y, targetOp.x, targetOp.y);
          const sd = Math.max(1, dist(m.x, m.y, steer.x, steer.y));
          if (sd > 4) {
            m.aimAngle = Math.atan2(steer.y - m.y, steer.x - m.x);
            moveCircleAlongWalls(
              m,
              Math.cos(m.aimAngle) * moveSpeed * dt,
              Math.sin(m.aimAngle) * moveSpeed * dt,
              m.radius
            );
          }
        }
      }

      // 輕推頂開採兩段碰撞步進，確保不穿牆、不擠出室內邊界
      if (shieldPushX !== 0 || shieldPushY !== 0) {
        for (let s = 0; s < 2; s++) {
          moveCircleAlongWalls(m, shieldPushX * 0.5, shieldPushY * 0.5, m.radius);
        }
      }

      for (const b of effects.barriers) resolveCircleBarrier(m, m.radius, b);
      m.x = clamp(m.x, ACTIVE_PLAY_BOUNDS.minX + m.radius, ACTIVE_PLAY_BOUNDS.maxX - m.radius);
      m.y = clamp(m.y, ACTIVE_PLAY_BOUNDS.minY + m.radius, ACTIVE_PLAY_BOUNDS.maxY - m.radius);
      resolveCircleWalls(m, m.radius);
    }

    // 2. 第一階段：看到即暴露；撤離條件交由獨立流程狀態機 GameFlowStateMachine 判斷
    if (this.phase === 1) {
      const boss = this.boss;
      if (boss && !boss.exposed) {
        if (isVisibleToSquad(boss.x, boss.y, squad, 82)) {
          this._exposeAnomaly(boss, squad, effects, audio);
        }
      }
      const anomaly = this.exposedAnomaly;
      if (this.supportActive && anomaly) {
        this.inVisionLock = isVisibleToSquad(anomaly.x, anomaly.y, squad, 82);
        if (onPhase1Complete && this.inVisionLock) {
          this.supportTimer = Math.max(0, this.supportTimer - dt);
          if (this.supportTimer <= 0) {
            squad.evacuateBuffered(effects, '重傷撤離');
            onPhase1Complete();
            return;
          }
        }
      }
    } else {
      // 3. 第二階段：45 秒未拿下強制進入情況 B 狂暴（僅限支援活捉收容的關卡，如 Sector 00）
      this.phase2Elapsed += dt;
      if (!this.berserk && !this.boss?.disableManualCapture && this.phase2Elapsed >= ANOMALY_CONFIG.berserkTimeLimit) {
        this._triggerBerserk(effects, audio);
      }
    }

    // 4. 更新核心異常體
    for (const t of this.targets) {
      if (t.cleared || t.dead || t.captured) continue;

      t.hurtFlash = Math.max(0, t.hurtFlash - dt);
      t.stunTimer = Math.max(0, t.stunTimer - dt);
      t.blindTimer = Math.max(0, t.blindTimer - dt);
      t.pinnedTimer = Math.max(0, t.pinnedTimer - dt);
      t.wallSlamArmedTimer = Math.max(0, t.wallSlamArmedTimer - dt);

      t.x += t.kbVx * dt;
      t.y += t.kbVy * dt;
      t.kbVx *= 0.85;
      t.kbVy *= 0.85;

      const hitWall = resolveCircleWallsWithHit(t, t.radius);
      if (hitWall && t.wallSlamArmedTimer > 0) {
        t.wallSlamArmedTimer = 0;
        if (t.state === 'telegraph' || t.state === 'pouncing') {
          this._cancelPounce(t, 1.2, 'stunned');
        }
        t.stunTimer = Math.max(t.stunTimer, 2.8);
        t.pinnedTimer = Math.max(t.pinnedTimer, 2.8);
        t.kbVx = 0;
        t.kbVy = 0;
        audio.playInterrupt();
        effects.addShake(11, 0.22);
        effects.spawnSquareDebris(t.x, t.y, 0, 22, Math.PI * 2, ['#FFFFFF', '#FDE047']);
        effects.spawnLabel(t.x, t.y - 20, '撞牆眩暈 2.8s！', '#FEF08A', 1.2);
        if (this.phase === 2) {
          this.damageBoss(t, 35, squad.getPanshi(), effects, audio, { heavy: true });
        }
      }

      for (const b of effects.barriers) {
        if (resolveCircleBarrier(t, t.radius, b)) {
          t.kbVx *= -0.35;
          t.kbVy *= -0.35;
        }
      }

      if (this.phase === 2 && !t.isFallenAngel) {
        const panshi = squad.getPanshi();
        if (
          panshi &&
          panshi.status === 'alive' &&
          panshi.shieldRaised &&
          !world?.isManualHammerWielder?.(panshi) &&
          !world?.isHammerHolderAI?.(panshi)
        ) {
          const dP = dist(t.x, t.y, panshi.x, panshi.y);
          const minBlock = t.radius + panshi.radius + 14;
          if (dP < minBlock) {
            const nx = (t.x - panshi.x) / Math.max(1, dP);
            const ny = (t.y - panshi.y) / Math.max(1, dP);
            const dot = nx * Math.cos(panshi.aimAngle) + ny * Math.sin(panshi.aimAngle);
            if (dot > 0.05) {
              t.x = panshi.x + nx * minBlock;
              t.y = panshi.y + ny * minBlock;
              t.pinnedTimer = Math.max(t.pinnedTimer, 0.75);
              if (t.state === 'pouncing') {
                this._cancelPounce(t, 1.0, 'chase');
              }
              resolveCircleWalls(t, t.radius);
            }
          }
        }
      }

      if (!t.exposed || t.dormant) {
        if (t.dormant) {
          t.aimAngle = Math.PI / 2;
          continue;
        }
        t.patrolAngle += dt * 0.72;
        const px = t.patrolOriginX + Math.cos(t.patrolAngle) * 32;
        const py = t.patrolOriginY + Math.sin(t.patrolAngle * 1.3) * 20;
        t.aimAngle = Math.atan2(py - t.y, px - t.x);
        t.x += (px - t.x) * dt * 1.1;
        t.y += (py - t.y) * dt * 1.1;
        resolveCircleWalls(t, t.radius);
        continue;
      }

      const jiaozi = squad.getJiaozi();
      if (this.phase === 2 && jiaozi && jiaozi.isCapturing && !this.berserk) {
        if (t.state === 'telegraph' || t.state === 'pouncing') {
          this._cancelPounce(t, 1.0, 'captured_wait');
        }
        continue;
      }

      if (t.stunTimer > 0) {
        if (t.state === 'telegraph' || t.state === 'pouncing') {
          this._cancelPounce(t, 1.1, 'stunned');
        } else {
          t.state = 'stunned';
        }
        continue;
      }
      if (t.blindTimer > 0) {
        if (t.state === 'telegraph' || t.state === 'pouncing') {
          this._cancelPounce(t, 1.0, 'chase');
        }
        t.x += (Math.random() - 0.5) * 40 * dt;
        t.y += (Math.random() - 0.5) * 40 * dt;
        resolveCircleWalls(t, t.radius);
        continue;
      }

      if (t.tauntTimer > 0) {
        t.tauntTimer = Math.max(0, t.tauntTimer - dt);
        if (t.tauntTimer <= 0) {
          t.tauntTargetId = null;
        }
      }

      const aliveOps = squad.operatives.filter((o) => o.status === 'alive');
      if (aliveOps.length === 0) continue;

      const tauntedOp =
        this.phase === 2 && t.tauntTimer > 0 && t.tauntTargetId
          ? aliveOps.find((o) => o.id === t.tauntTargetId)
          : null;

      let targetOp = aliveOps[0];
      if (this.phase === 1) {
        targetOp = squad.active.status === 'alive' ? squad.active : aliveOps[0];
      } else if (tauntedOp) {
        targetOp = tauntedOp;
      } else if (t.preferDpsTarget) {
        const dpsTarget = aliveOps.find((o) => o.id === 'leiming');
        if (dpsTarget) {
          targetOp = dpsTarget;
        } else {
          let bestD = Infinity;
          for (const op of aliveOps) {
            const od = dist(t.x, t.y, op.x, op.y);
            if (od < bestD) {
              bestD = od;
              targetOp = op;
            }
          }
        }
      } else {
        let bestD = Infinity;
        for (const op of aliveOps) {
          const od = dist(t.x, t.y, op.x, op.y);
          if (od < bestD) {
            bestD = od;
            targetOp = op;
          }
        }
      }
      t.currentTargetId = targetOp?.id || null;

      const d = Math.max(1, dist(t.x, t.y, targetOp.x, targetOp.y));
      if (t.state !== 'telegraph' && t.state !== 'pouncing') {
        t.aimAngle = Math.atan2(targetOp.y - t.y, targetOp.x - t.x);
      } else {
        t.aimAngle = Math.atan2(t.pounceDy, t.pounceDx);
      }

      const moveSpd = this.phase === 1
        ? ANOMALY_CONFIG.chaseSpeed
        : this.berserk
        ? ANOMALY_CONFIG.phase2BerserkSpeed
        : ANOMALY_CONFIG.phase2ChaseSpeed;
      const pounceDmg = this.phase === 1
        ? ANOMALY_CONFIG.pounceDamage
        : this.berserk
        ? ANOMALY_CONFIG.phase2BerserkDamage
        : ANOMALY_CONFIG.phase2PounceDamage;
      const pounceCd = this.phase === 1
        ? ANOMALY_CONFIG.pounceCooldown
        : this.berserk
        ? ANOMALY_CONFIG.phase2BerserkPounceCd
        : ANOMALY_CONFIG.phase2PounceCd;

      if (t.state === 'telegraph') {
        t.stateTimer -= dt;
        if (t.stateTimer <= 0) {
          const lockedOp = squad.operatives.find((o) => o.id === t.pounceTargetId) || null;
          const validPounce =
            t.stunTimer <= 0 &&
            t.blindTimer <= 0 &&
            this._isValidPounceTarget(t, lockedOp, (ANOMALY_CONFIG.pounceTriggerRange || 325) + 30);

          if (!validPounce) {
            this._cancelPounce(t, 0.9, 'chase');
            effects.spawnLabel(t.x, t.y - 12, '撲擊取消', '#94A3B8', 0.65);
          } else {
            t.state = 'pouncing';
            t.stateTimer = ANOMALY_CONFIG.pounceDuration;
            t.pounceHitIds.clear();
            t.aimAngle = Math.atan2(t.pounceDy, t.pounceDx);
            audio.playDash();
          }
        }
        continue;
      }

      if (t.state === 'pouncing') {
        t.stateTimer -= dt;
        const speed = this.berserk ? ANOMALY_CONFIG.pounceSpeed * 1.18 : ANOMALY_CONFIG.pounceSpeed;
        const subSteps = 2;
        const stepDt = dt / subSteps;
        let stoppedByObstacle = false;

        for (let s = 0; s < subSteps; s++) {
          const prevX = t.x;
          const prevY = t.y;
          t.x += t.pounceDx * speed * stepDt;
          t.y += t.pounceDy * speed * stepDt;
          t.x = clamp(t.x, ACTIVE_PLAY_BOUNDS.minX + t.radius, ACTIVE_PLAY_BOUNDS.maxX - t.radius);
          t.y = clamp(t.y, ACTIVE_PLAY_BOUNDS.minY + t.radius, ACTIVE_PLAY_BOUNDS.maxY - t.radius);

          const pounceHitWall = resolveCircleWallsWithHit(t, t.radius);
          let pounceHitBarrier = false;
          for (const b of effects.barriers) {
            if (resolveCircleBarrier(t, t.radius, b)) {
              pounceHitBarrier = true;
            }
          }

          if (pounceHitWall || pounceHitBarrier) {
            stoppedByObstacle = true;
            effects.spawnBurst(t.x, t.y, 6, '#CBD5E1', 120, 2.5);
            this._cancelPounce(t, pounceCd, 'chase');
            break;
          }

          for (const op of aliveOps) {
            if (t.pounceHitIds.has(op.id)) continue;
            if (dist(t.x, t.y, op.x, op.y) <= t.radius + op.radius) {
              const alongForward = (op.x - prevX) * t.pounceDx + (op.y - prevY) * t.pounceDy;
              if (
                alongForward >= -op.radius * 0.35 &&
                !segmentHitsWall(t.x, t.y, op.x, op.y) &&
                !segmentHitsWall(prevX, prevY, op.x, op.y)
              ) {
                t.pounceHitIds.add(op.id);
                damageOp(op, pounceDmg, t.pounceDx * 260, t.pounceDy * 260);
              }
            }
          }
        }

        if (!stoppedByObstacle && t.stateTimer <= 0) {
          this._cancelPounce(t, pounceCd, 'chase');
        }
        continue;
      }

      const steer = getSteerPoint(t.x, t.y, targetOp.x, targetOp.y);
      const sd = Math.max(1, dist(t.x, t.y, steer.x, steer.y));
      const hasLosMove = !segmentHitsWall(t.x, t.y, targetOp.x, targetOp.y);
      const preferredRange = t.preferredEngageRange || 0;
      const minRange = t.engageMinRange || 0;
      if (preferredRange > 0 && hasLosMove) {
        if (d > preferredRange + 28) {
          t.x += ((steer.x - t.x) / sd) * moveSpd * dt;
          t.y += ((steer.y - t.y) / sd) * moveSpd * dt;
        } else if (d < minRange) {
          const awayX = (t.x - targetOp.x) / d;
          const awayY = (t.y - targetOp.y) / d;
          t.x += awayX * moveSpd * 0.72 * dt;
          t.y += awayY * moveSpd * 0.72 * dt;
        } else {
          t._hoverClock = (t._hoverClock || 0) + dt;
          const strafeDir = Math.sin(t._hoverClock * 1.1) >= 0 ? 1 : -1;
          const nx = (targetOp.x - t.x) / d;
          const ny = (targetOp.y - t.y) / d;
          t.x += -ny * strafeDir * moveSpd * 0.42 * dt;
          t.y += nx * strafeDir * moveSpd * 0.42 * dt;
        }
      } else {
        t.x += ((steer.x - t.x) / sd) * moveSpd * dt;
        t.y += ((steer.y - t.y) / sd) * moveSpd * dt;
      }

      t.attackCd -= dt;
      t.pulseCd = Math.max(0, (t.pulseCd ?? 1.8) - dt);
      const hasLos = !segmentHitsWall(t.x, t.y, targetOp.x, targetOp.y);

      // 第二階段近身血紅壓迫衝擊波（防止站樁硬打，且不穿牆傷人）
      if (this.phase === 2 && hasLos && t.pulseCd <= 0 && d <= (ANOMALY_CONFIG.pulseRange || 108)) {
        t.pulseCd = this.berserk ? ANOMALY_CONFIG.pulseBerserkCooldown || 1.4 : ANOMALY_CONFIG.pulseCooldown || 2.4;
        effects.spawnPing(t.x, t.y, COLORS.ANOMALY_RED, ANOMALY_CONFIG.pulseRange || 108);
        effects.spawnSquareDebris(t.x, t.y, 0, 14, Math.PI * 2, ['#F43F5E', '#FCA5A5']);
        // 一般撞擊不震動畫面
        audio.playTimeStopWarn();
        for (const op of aliveOps) {
          const od = dist(t.x, t.y, op.x, op.y);
          if (od <= (ANOMALY_CONFIG.pulseRange || 108) + op.radius * 0.4 && !segmentHitsWall(t.x, t.y, op.x, op.y)) {
            const nx = (op.x - t.x) / Math.max(1, od);
            const ny = (op.y - t.y) / Math.max(1, od);
            damageOp(op, this.berserk ? 36 : ANOMALY_CONFIG.pulseDamage || 28, nx * 240, ny * 240);
          }
        }
      }

      if (t.attackCd <= 0 && hasLos && d <= (ANOMALY_CONFIG.pounceTriggerRange || 325)) {
        t.state = 'telegraph';
        t.stateTimer = this.berserk ? ANOMALY_CONFIG.pounceTelegraph * 0.72 : ANOMALY_CONFIG.pounceTelegraph;
        t.pounceDx = (targetOp.x - t.x) / d;
        t.pounceDy = (targetOp.y - t.y) / d;
        t.pounceTargetId = targetOp.id;
        t.aimAngle = Math.atan2(t.pounceDy, t.pounceDx);
        audio.playRadarPing();
      }

      t.x = clamp(t.x, ACTIVE_PLAY_BOUNDS.minX + t.radius, ACTIVE_PLAY_BOUNDS.maxX - t.radius);
      t.y = clamp(t.y, ACTIVE_PLAY_BOUNDS.minY + t.radius, ACTIVE_PLAY_BOUNDS.maxY - t.radius);
      resolveCircleWalls(t, t.radius);
    }
  }
}
