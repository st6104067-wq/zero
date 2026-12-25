// 獨立角色戰鬥方式模組（與關卡規則解耦）
// 負責：重量感滑順移動、角色原型模板、常規步槍、遠程壓制、舉盾減傷／閃光盾擊、餃子重擊爆發與 Hitstop

import { COLORS, DASH_CONFIG, PLAY_BOUNDS, RADIO_LINES, clamp, dist, pickRandom } from './config.js';
import { ACTIVE_PLAY_BOUNDS, moveCircleAlongWalls } from './map.js';

export const CHARACTER_ARCHETYPES = {
  // 一隊偵察兵（3 人共用模板）：常規步槍，對異常體無血量傷害但可微擊退並打斷前搖
  recon: {
    kind: 'recon',
    hasFirearm: true,
    hasSkill: false,
    canInterruptBossPounce: true,
    aiStyle: 'evade_extract',
  },
  // 二隊 1 號位・雷鳴：中遠距離壓制，控場目標雙倍傷害
  leiming: {
    kind: 'leiming',
    hasFirearm: true,
    hasSkill: true,
    bonusVsControlled: 2.0,
    aiStyle: 'ranged_kiter',
  },
  // 二隊 2 號位・磐石：純重盾前排，左鍵切換舉盾／收盾格擋正面攻擊，E 鍵破勢盾震打斷蓄力
  panshi: {
    kind: 'panshi',
    hasFirearm: false,
    hasSkill: true,
    hasShield: true,
    aiStyle: 'shield_guard',
  },
  // 二隊 3 號位・餃子：無火藥爆發處置手，4s 冷卻重擊突進，對眩暈／大硬直／低血量 2.3x 爆發＋Hitstop
  jiaozi: {
    kind: 'jiaozi',
    hasFirearm: false,
    hasSkill: true,
    aiStyle: 'calm_finisher',
  },
};

export function getArchetype(op) {
  return CHARACTER_ARCHETYPES[op.archetype] || CHARACTER_ARCHETYPES.recon;
}

// 重量感滑順移動（平滑加減速慣性＋分軸滑牆不卡死）
export function updateOperativeMotion(op, desiredX, desiredY, dt, speedMultiplier = 1.0) {
  const maxSpeed = op.speed * speedMultiplier;
  const targetVx = desiredX * maxSpeed;
  const targetVy = desiredY * maxSpeed;

  const accel = op.accel || 9.0;
  const blend = 1 - Math.exp(-accel * dt);
  op.moveVx = (op.moveVx || 0) + (targetVx - (op.moveVx || 0)) * blend;
  op.moveVy = (op.moveVy || 0) + (targetVy - (op.moveVy || 0)) * blend;

  const kbSpeed = Math.hypot(op.vx || 0, op.vy || 0);
  if (kbSpeed > 380) {
    const k = 380 / kbSpeed;
    op.vx *= k;
    op.vy *= k;
  }
  const stepX = (op.moveVx + op.vx) * dt;
  const stepY = (op.moveVy + op.vy) * dt;
  op.vx *= Math.pow(0.08, dt);
  op.vy *= Math.pow(0.08, dt);

  moveCircleAlongWalls(op, stepX, stepY, op.radius);
  op.x = clamp(op.x, ACTIVE_PLAY_BOUNDS.minX + op.radius, ACTIVE_PLAY_BOUNDS.maxX - op.radius);
  op.y = clamp(op.y, ACTIVE_PLAY_BOUNDS.minY + op.radius, ACTIVE_PLAY_BOUNDS.maxY - op.radius);
}

export function triggerDash(op, dirX, dirY, world) {
  if (op.status !== 'alive' || op.dashCd > 0 || op.dashTimer > 0) return false;
  if (op.isCapturing) {
    op.isCapturing = false;
    op.captureTimer = 0;
  }

  let dx = dirX;
  let dy = dirY;
  const len = Math.hypot(dx, dy);
  if (len < 0.1) {
    dx = Math.cos(op.aimAngle);
    dy = Math.sin(op.aimAngle);
  } else {
    dx /= len;
    dy /= len;
  }

  op.dashDx = dx;
  op.dashDy = dy;
  op.dashTimer = DASH_CONFIG.duration;
  op.dashCd = DASH_CONFIG.cooldown;
  op.invulnTimer = Math.max(op.invulnTimer, DASH_CONFIG.invulnDuration);
  op.afterimageTimer = 0;
  world.audio.playDash();
  world.effects.spawnPing(op.x, op.y, op.color, 34);
  return true;
}

export function updateDashStep(op, dt, world) {
  op.dashTimer = Math.max(0, op.dashTimer - dt);
  moveCircleAlongWalls(op, op.dashDx * DASH_CONFIG.speed * dt, op.dashDy * DASH_CONFIG.speed * dt, op.radius);
  op.x = clamp(op.x, ACTIVE_PLAY_BOUNDS.minX + op.radius * 0.4, ACTIVE_PLAY_BOUNDS.maxX - op.radius * 0.4);
  op.y = clamp(op.y, ACTIVE_PLAY_BOUNDS.minY + op.radius * 0.4, ACTIVE_PLAY_BOUNDS.maxY - op.radius * 0.4);

  op.afterimageTimer -= dt;
  if (op.afterimageTimer <= 0) {
    op.afterimageTimer = DASH_CONFIG.afterimageInterval;
    world.effects.spawnAfterimage(op.x, op.y, op.color);
  }
}

// 統一主要攻擊入口（與關卡規則解耦，透過 world 呼叫傷害介面）
export function executePrimaryAttack(op, aimX, aimY, world) {
  if (op.status !== 'alive' || op.attackCd > 0 || op.isCapturing) return false;

  const angle = Math.atan2(aimY - op.y, aimX - op.x);
  op.aimAngle = angle;

  // 一隊偵察兵 / 二隊雷鳴：遠程步槍（含彈藥與換彈、亮黃細彈道線與槍口閃光）
  if (op.archetype === 'recon' || op.archetype === 'leiming') {
    if (op.reloadTimer > 0) return false;
    const overdrive = op.archetype === 'leiming' && op.skillTimer > 0;
    if (op.maxAmmo && !overdrive) {
      if (op.ammo <= 0) {
        op.reloadTimer = op.reloadDuration || 1.3;
        return false;
      }
      op.ammo = Math.max(0, op.ammo - 1);
      if (op.ammo === 0) {
        op.reloadTimer = op.reloadDuration || 1.3;
      }
    }

    const san = op.sanity ?? 100;
    const fireRateMult = op.sanityImmune ? 1.0 : san < 20 ? 1.26 : san < 50 ? 1.12 : 1.0;
    op.attackCd = (overdrive ? op.overdriveCooldown : op.attackCooldown) * fireRateMult;
    const lowSanitySpread = !op.sanityImmune && san < 35 ? 0.12 : 0;
    const spread = (Math.random() - 0.5) * ((overdrive ? 0.08 : 0.04) + lowSanitySpread);
    const finalAngle = angle + spread;
    const isPistol = op.archetype === 'recon';
    const muzzleOffset = isPistol ? 22 : 26;
    const tracerLen = isPistol ? 105 : 145;
    const tracerWidth = isPistol ? 1.15 : 1.6;
    const muzzleX = op.x + Math.cos(finalAngle) * muzzleOffset;
    const muzzleY = op.y + Math.sin(finalAngle) * muzzleOffset;

    // 亮黃細彈道線＋槍口閃光（手槍略微細短以區分步槍）
    world.effects.spawnMuzzleFlash(muzzleX, muzzleY, finalAngle);
    world.effects.spawnTracer(
      muzzleX,
      muzzleY,
      muzzleX + Math.cos(finalAngle) * tracerLen,
      muzzleY + Math.sin(finalAngle) * tracerLen,
      '#FEF08A',
      tracerWidth
    );

    world.effects.spawnProjectile({
      x: muzzleX,
      y: muzzleY,
      vx: Math.cos(finalAngle) * op.projectileSpeed,
      vy: Math.sin(finalAngle) * op.projectileSpeed,
      radius: op.projectileRadius,
      damage: op.attackDamage,
      knockback: op.knockbackImpulse,
      ownerId: op.id,
      color: '#FEF08A',
      life: 1.6,
    });
    world.effects.spawnBurst(muzzleX, muzzleY, 2, '#FEF08A', 110, 2.5);
    world.audio.playShoot(overdrive);
    return true;
  }

  // 二隊磐石：左鍵單擊切換「舉盾／收盾」（無連續揮盾輸出、切角色仍保持當前狀態）
  if (op.archetype === 'panshi') {
    op.attackCd = op.attackCooldown;
    op.shieldRaised = !op.shieldRaised;
    if (op.shieldRaised) {
      world.audio.playShieldBlock();
    }
    return true;
  }

  // 二隊餃子：無火藥徒手重擊突進（4.0s 冷卻；對眩暈／大硬直／低血量目標 2.3x 爆發＋Hitstop＋震動）
  if (op.archetype === 'jiaozi') {
    op.attackCd = op.attackCooldown;
    op.postStrikeRetreatTimer = 1.9; // AI 打完立刻拉開等待冷卻
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);

    moveCircleAlongWalls(op, cosA * op.lungeDist, sinA * op.lungeDist, op.radius);
    op.x = clamp(op.x, ACTIVE_PLAY_BOUNDS.minX + op.radius, ACTIVE_PLAY_BOUNDS.maxX - op.radius);
    op.y = clamp(op.y, ACTIVE_PLAY_BOUNDS.minY + op.radius, ACTIVE_PLAY_BOUNDS.maxY - op.radius);
    world.effects.spawnAfterimage(op.x - cosA * 26, op.y - sinA * 26, COLORS.JIAOZI_ORANGE);
    world.effects.spawnMeleeSlash(op.x + cosA * 22, op.y + sinA * 22, angle, COLORS.JIAOZI_ORANGE);
    world.effects.spawnGroundCrack(op.x + cosA * 34, op.y + sinA * 34, 28);
    world.effects.spawnDustPuffs(op.x + cosA * 34, op.y + sinA * 34, 9);
    world.audio.playShieldBash();

    let hitAny = false;
    let triggeredBurst = false;

    for (const m of world.getMinions()) {
      const d = dist(op.x, op.y, m.x, m.y);
      if (d <= op.meleeReach + m.radius) {
        hitAny = true;
        m.kbVx += ((m.x - op.x) / Math.max(1, d)) * op.meleeKnockback;
        m.kbVy += ((m.y - op.y) / Math.max(1, d)) * op.meleeKnockback;
        world.damageMinion(m, op.attackDamage * 1.4);
      }
    }

    const boss = world.getBoss();
    if (boss) {
      const d = dist(op.x, op.y, boss.x, boss.y);
      if (d <= op.meleeReach + boss.radius + 6) {
        hitAny = true;
        const isStaggeredOrLow =
          boss.stunTimer > 0 ||
          boss.blindTimer > 0 ||
          boss.state === 'stunned' ||
          boss.hp / boss.maxHp <= op.burstHpThreshold;

        const finalDamage = isStaggeredOrLow
          ? Math.round(op.attackDamage * op.burstMultiplier)
          : op.attackDamage;

        boss.kbVx += ((boss.x - op.x) / Math.max(1, d)) * op.meleeKnockback * 0.92;
        boss.kbVy += ((boss.y - op.y) / Math.max(1, d)) * op.meleeKnockback * 0.92;
        boss.stunTimer = Math.max(boss.stunTimer, op.meleeStagger);
        if (boss.state === 'telegraph' || boss.state === 'pouncing') {
          boss.state = 'stunned';
          boss.stateTimer = 0;
          boss.pounceTargetId = null;
        }
        world.damageBoss(boss, finalDamage, op, { melee: true, burst: isStaggeredOrLow });

        if (isStaggeredOrLow) {
          triggeredBurst = true;
          world.effects.spawnLabel(boss.x, boss.y - 22, `爆發破除 ${finalDamage}！`, '#FDE047', 1.1);
          world.effects.spawnSquareDebris(boss.x, boss.y, angle, 22, 1.8, ['#FFFFFF', COLORS.JIAOZI_ORANGE, '#FDE047']);
          world.triggerHitstop(op.hitstopDuration);
          world.effects.addShake(11, 0.14);
          world.audio.playInterrupt();
        }
      }
    }

    if (world.hitAltarsInRange?.(op, aimX, aimY, op.meleeReach + 18, op.attackDamage * 1.35)) {
      hitAny = true;
    }

    if (hitAny && !triggeredBurst) {
      // 普通近戰不再震動畫面
      world.effects.spawnSquareDebris(op.x + cosA * 38, op.y + sinA * 38, angle, 12, 1.3, ['#FFFFFF', COLORS.JIAOZI_ORANGE]);
    }
    return true;
  }

  return false;
}

// 測試爆裂物／手榴彈（G 鍵）：範圍炸中紅小怪會受傷；若炸中祭壇則觸發「充能 +30%」！
export function triggerTestExplosive(op, aimX, aimY, world) {
  if (!op || op.status !== 'alive') return false;
  const maxThrow = 220;
  const d = dist(op.x, op.y, aimX, aimY);
  const ratio = d > maxThrow ? maxThrow / Math.max(1, d) : 1;
  const tx = op.x + (aimX - op.x) * ratio;
  const ty = op.y + (aimY - op.y) * ratio;
  const radius = 84;

  world.audio.playInterrupt();
  // 試爆不震動畫面
  world.effects.spawnPing(tx, ty, '#F97316', radius);
  world.effects.spawnDustPuffs(tx, ty, 12);
  world.effects.spawnSquareDebris(tx, ty, 0, 20, Math.PI * 2, ['#F97316', '#FDE047', '#FFFFFF']);

  // 若當前關卡對爆裂物有反應（例如祭壇充能 +30%），則交由關卡攔截
  const chargedAltar = world.triggerExplosiveAt?.(tx, ty, radius);
  if (!chargedAltar) {
    for (const m of world.getMinions()) {
      if (dist(tx, ty, m.x, m.y) <= radius + m.radius) {
        world.damageMinion(m, 45);
      }
    }
  }
  return true;
}

// 統一 E 鍵技能入口
export function executeSkill(op, aimX, aimY, world) {
  if (op.status !== 'alive' || !getArchetype(op).hasSkill) return false;

  const angle = Math.atan2(aimY - op.y, aimX - op.x);
  op.aimAngle = angle;

  // 雷鳴：側翼超載
  if (op.archetype === 'leiming') {
    if (op.skillCd > 0) return false;
    op.skillCd = op.skillCooldown;
    op.skillTimer = op.skillDuration;
    world.audio.playSwitch();
    world.effects.spawnPing(op.x, op.y, COLORS.TEAM2_YELLOW, 58);
    world.effects.spawnLabel(op.x, op.y, '側翼超載！', '#FEF08A', 0.9);
    return true;
  }

  // 磐石：E 鍵破勢盾震（原地扇形打斷蓄力、0.1s 微頓幀、1.2s 短硬直、無位移無浮字）
  if (op.archetype === 'panshi') {
    if (op.skillCd > 0) return false;
    op.skillCd = op.skillCooldown;
    op.pulseVisualTimer = 0.34;
    op.pulseVisualMax = 0.34;
    op.pulseAngle = angle;
    op.pulseRange = op.pulseRange ?? 140;
    world.audio.playInterrupt();
    // 普通技能不再震動畫面
    world.effects.spawnRipple(op.x + Math.cos(angle) * 20, op.y + Math.sin(angle) * 20, {
      color: '#CBD5E1',
      maxRadius: op.pulseRange,
      duration: 0.34,
      count: 2,
      lineWidth: 1.6,
    });

    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const cosThresh = Math.cos((op.pulseHalfFov ?? 0.85) + 0.18);
    const rng = op.pulseRange ?? 140;
    const dmg = op.pulseDamage ?? 4;

    for (const m of world.getMinions()) {
      const d = dist(op.x, op.y, m.x, m.y);
      if (d <= rng + m.radius) {
        const dot = ((m.x - op.x) * cosA + (m.y - op.y) * sinA) / Math.max(1, d);
        if (dot >= cosThresh) {
          m.kbVx += ((m.x - op.x) / Math.max(1, d)) * (op.pulseKnockback ?? 260);
          m.kbVy += ((m.y - op.y) / Math.max(1, d)) * (op.pulseKnockback ?? 260);
          if (dmg > 0) world.damageMinion(m, dmg);
        }
      }
    }

    const boss = world.getBoss();
    if (boss) {
      const d = dist(op.x, op.y, boss.x, boss.y);
      if (d <= rng + boss.radius + 16) {
        const dot = ((boss.x - op.x) * cosA + (boss.y - op.y) * sinA) / Math.max(1, d);
        if (dot >= cosThresh || d < 78) {
          const nx = (boss.x - op.x) / Math.max(1, d);
          const ny = (boss.y - op.y) / Math.max(1, d);
          const stageCharging = Boolean(world.isBossCharging?.());
          const coreCharging = boss.state === 'telegraph' || boss.state === 'pouncing';
          if (stageCharging || coreCharging) {
            // 直接打斷蓄力／前搖、約 0.1s 微頓幀、1.2s 短暫硬直（無浮字）
            world.triggerHitstop?.(0.1);
            world.interruptBossCharge?.(boss);
            if (coreCharging) {
              boss.state = 'stunned';
              boss.stateTimer = 0;
              boss.pounceTargetId = null;
            }
            boss.stunTimer = Math.max(boss.stunTimer, op.pulseStunDuration ?? 1.2);
            // 打斷 Boss 蓄力／眩暈保留克制微震
            world.effects.addShake(10, 0.12);
            world.effects.spawnSquareDebris(boss.x, boss.y, Math.atan2(ny, nx), 16, 2.2, ['#E2E8F0', '#C8A864', '#9E2A3B']);
          } else {
            // 非蓄力目標：僅給小幅擊退拉開空間
            boss.kbVx += nx * (op.pulseKnockback ?? 260);
            boss.kbVy += ny * (op.pulseKnockback ?? 260);
          }
          if (dmg > 0) world.damageBoss(boss, dmg, op, {});
        }
      }
    }
    return true;
  }

  // 餃子：情況 A 下 <=25% 靠近按 E 進行 3 秒活捉收容鎖定；否則展開臨時電子封鎖線
  if (op.archetype === 'jiaozi') {
    const boss = world.getBoss();
    if (boss && world.canCaptureBoss(boss) && dist(op.x, op.y, boss.x, boss.y) <= op.captureRange + boss.radius) {
      op.isCapturing = true;
      op.captureTimer = 0;
      boss.state = 'captured_wait';
      world.audio.playSealThrow();
      world.effects.spawnPing(boss.x, boss.y, COLORS.JIAOZI_ORANGE, 92);
      world.effects.spawnSpeech(op, pickRandom(RADIO_LINES.captureStart), { duration: 2.2, force: true });
      return true;
    }

    if (op.skillCd > 0) return false;
    op.skillCd = op.skillCooldown;
    const bx = op.x + Math.cos(angle) * 58;
    const by = op.y + Math.sin(angle) * 58;
    world.effects.spawnBarrier(bx, by, angle, op.barrierLength, op.barrierDuration);
    world.effects.spawnPing(bx, by, COLORS.JIAOZI_ORANGE, 62);
    world.effects.spawnLabel(bx, by, '電子封鎖線', '#FDBA74', 1.0);
    world.audio.playSealThrow();
    return true;
  }

  return false;
}

// 受傷計算：僅磐石主動舉盾時格擋正面攻擊（背面／側面與地上 AOE 全額吃傷）
export function applyIncomingDamage(op, baseDamage, isControlledByPlayer, world, knockX = 0, knockY = 0, opts = {}) {
  if (op.status !== 'alive' || op.invulnTimer > 0) return false;

  let dmg = baseDamage;
  let blocked = false;

  // 磐石必須主動處於舉盾姿態才可格擋正面攻擊；地上 AOE 與側背攻擊不減傷
  if (
    op.archetype === 'panshi' &&
    op.shieldRaised &&
    !opts.unblockable &&
    !opts.isAoe &&
    Math.hypot(knockX, knockY) > 10
  ) {
    const fromAngle = Math.atan2(-knockY, -knockX);
    const diff = Math.abs(Math.atan2(Math.sin(fromAngle - op.aimAngle), Math.cos(fromAngle - op.aimAngle)));
    if (diff < 1.15) {
      blocked = true;
      dmg = Math.max(3, Math.round(dmg * (1 - op.shieldBlockRatio)));
      world.audio.playShieldBlock();
      world.effects.spawnBurst(op.x + Math.cos(op.aimAngle) * 20, op.y + Math.sin(op.aimAngle) * 20, 6, '#CBD5E1', 130, 2.8);
    }
  }

  const isPhase1AI = op.archetype === 'recon' && !isControlledByPlayer;
  if (isPhase1AI) {
    dmg = Math.round(dmg * 0.5);
    op.invulnTimer = op.aiInvulnDuration;
    op.evadeTimer = op.aiEvadeDuration;
  } else {
    op.invulnTimer = 0.7;
  }

  op.hp = Math.max(0, op.hp - dmg);
  if (!op.sanityImmune && !op.lockSanityRegen) {
    op.sanity = Math.max(0, (op.sanity ?? 100) - Math.max(10, Math.round(dmg * 0.65)));
  }
  op.hurtTimer = 0.34;
  op.vx += knockX * (blocked ? 0.35 : 0.8);
  op.vy += knockY * (blocked ? 0.35 : 0.8);
  const newKb = Math.hypot(op.vx, op.vy);
  if (newKb > 380) {
    const k = 380 / newKb;
    op.vx *= k;
    op.vy *= k;
  }

  if (op.isCapturing) {
    op.isCapturing = false;
    op.captureTimer = 0;
    world.effects.spawnLabel(op.x, op.y - 16, '收容中斷！', COLORS.ANOMALY_RED, 1.2);
    world.effects.spawnSpeech(op, pickRandom(RADIO_LINES.captureInterrupt), { duration: 2.0, force: true });
  }

  // 一般受擊不再震動畫面
  world.effects.spawnBurst(op.x, op.y, 6, blocked ? '#94A3B8' : COLORS.ANOMALY_RED, 140, 3.8);
  world.audio.playHit(!blocked);

  if (op.hp <= 0) {
    op.hp = 0;
    if (op.downBufferDuration > 0) {
      op.status = 'downed_buffer';
      op.downBufferTimer = op.downBufferDuration;
      world.effects.spawnLabel(op.x, op.y, '倒地待援！', COLORS.AMBER, 1.1);
    } else {
      op.status = 'kia';
      op.shieldRaised = false;
      world.effects.spawnLabel(op.x, op.y, '陣亡 (KIA)', COLORS.ANOMALY_RED, 1.3);
    }
    return 'downed';
  }

  if (isPhase1AI) {
    world.effects.spawnLabel(op.x, op.y, `-${dmg} (掩護減半)`, '#FDE68A', 0.75);
  } else if (!blocked) {
    world.effects.spawnLabel(op.x, op.y, `-${dmg}`, '#FDA4AF', 0.65);
  }
  return 'hurt';
}
