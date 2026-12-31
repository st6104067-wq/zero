// 獨立角色戰鬥方式模組（與關卡規則解耦）
// 負責：重量感滑順移動、角色原型模板、常規步槍、遠程壓制、舉盾減傷／閃光盾擊、餃子重擊爆發與 Hitstop

import { COLORS, DASH_CONFIG, PLAY_BOUNDS, RADIO_LINES, clamp, dist, pickRandom } from './config.js';
import { ACTIVE_PLAY_BOUNDS, moveCircleAlongWalls } from './map.js';

// 餃子「戰士體質」徒手戰鬥集中數值設定表（方案 A 雛形：三連重拳＋戰意硬骨＋霸體鐵肩衝撞）
export const JIAOZI_BRUISER_CONFIG = {
  maxHp: 175,

  // 被動「戰意硬骨（短暫減傷疊層）」：命中疊 1 層，每層 6%，上限 3 層 = 18%，持續 3.0s
  passiveDrPerStack: 0.06,
  passiveMaxStacks: 3,
  passiveDuration: 3.0,

  // 左鍵「徒手三連重拳」：16 → 16 → 28（總傷 60，穩定收掉 42 HP 小兵），1.1s 未接招重置回第 1 拳
  comboDamages: [16, 16, 28],
  comboCooldowns: [0.28, 0.28, 0.42],
  comboResetWindow: 1.1,
  comboReach: 64,
  comboHalfFov: 1.15,
  comboLungeDist: [0, 0, 0],
  comboKnockbacks: [140, 160, 420],
  comboFinisherHitstop: 0.055,

  // 空手 E 鍵「鐵肩衝撞」：6.5s 冷卻、衝刺 135px (~0.24s)、期間霸體免擊退 + 40% 減傷
  bashCooldown: 6.5,
  bashDistance: 135,
  bashDuration: 0.24,
  bashDamageReduction: 0.4,
  bashMinionDamage: 48,
  bashMinionKnockback: 560,
  bashBossDamage: 50,
  bashBossTauntDuration: 1.5,
  bashHitRadius: 34,
  bashAfterimageInterval: 0.045,
  bashHitstop: 0.06,
};

export function grantJiaoziBruiserStack(op) {
  if (!op || op.archetype !== 'jiaozi') return;
  op.bruiserDrStacks = Math.min(
    JIAOZI_BRUISER_CONFIG.passiveMaxStacks,
    (op.bruiserDrStacks || 0) + 1
  );
  op.bruiserDrTimer = JIAOZI_BRUISER_CONFIG.passiveDuration;
}

export function getJiaoziDamageReduction(op) {
  if (!op || op.archetype !== 'jiaozi') return 0;
  if ((op.shoulderBashTimer || 0) > 0) {
    return JIAOZI_BRUISER_CONFIG.bashDamageReduction;
  }
  const stacks = Math.max(0, Math.min(JIAOZI_BRUISER_CONFIG.passiveMaxStacks, op.bruiserDrStacks || 0));
  return stacks * JIAOZI_BRUISER_CONFIG.passiveDrPerStack;
}

// 磐石「重盾格擋」集中數值設定表（正面 ±65° 扇形截斷黑羽彈幕與正面受擊減傷）
export const PANSHI_SHIELD_CONFIG = {
  featherBlockHalfAngleDeg: 65,
  featherBlockHalfAngleRad: (65 * Math.PI) / 180,
  featherDamageReduction: 0.65,
  blockKnockbackMult: 0.35,
  blockSparkColor: '#C8A864',
  blockMetalColor: '#94A3B8',
  blockFeatherAshColors: ['#475569', '#64748B', '#334155'],
};

export function isPanshiWieldingHammer(op, world) {
  if (!op) return false;
  return Boolean(world?.isManualHammerWielder?.(op) || world?.isHammerHolderAI?.(op));
}

export function getShieldIncomingAngleDiff(op, incomingFromX, incomingFromY) {
  const len = Math.hypot(incomingFromX, incomingFromY);
  if (len < 1e-4) return Math.PI;
  const fromAngle = Math.atan2(incomingFromY, incomingFromX);
  const aim = op.aimAngle ?? 0;
  return Math.abs(Math.atan2(Math.sin(fromAngle - aim), Math.cos(fromAngle - aim)));
}

export function canPanshiBlockFeather(op, featherVx, featherVy, world) {
  if (!op || op.status !== 'alive') return false;
  if (op.id !== 'panshi' && op.archetype !== 'panshi') return false;
  if (!op.shieldRaised) return false;
  if (isPanshiWieldingHammer(op, world)) return false;
  const diff = getShieldIncomingAngleDiff(op, -featherVx, -featherVy);
  return diff <= PANSHI_SHIELD_CONFIG.featherBlockHalfAngleRad + 1e-6;
}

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
  // 二隊 3 號位・餃子：近戰戰士體質，空手三連重拳＋戰意硬骨疊層減傷＋霸體鐵肩衝撞
  jiaozi: {
    kind: 'jiaozi',
    hasFirearm: false,
    hasSkill: true,
    aiStyle: 'bruiser_brawler',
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

// 餃子空手 E 鍵「霸體鐵肩衝撞」逐幀推進（滑牆與 playBounds 約束、撞飛小兵、脫困 Boss 50 傷＋1.5s 嘲諷、絕不喚醒休眠 Boss／不傷祭壇）
export function updateShoulderBashStep(op, dt, world) {
  if ((op.shoulderBashTimer || 0) <= 0) return;
  const stepDt = Math.min(dt, op.shoulderBashTimer);
  op.shoulderBashTimer = Math.max(0, op.shoulderBashTimer - dt);

  const bashSpeed = JIAOZI_BRUISER_CONFIG.bashDistance / Math.max(0.05, JIAOZI_BRUISER_CONFIG.bashDuration);
  const dx = op.shoulderBashDx ?? Math.cos(op.aimAngle || 0);
  const dy = op.shoulderBashDy ?? Math.sin(op.aimAngle || 0);

  // 若撞到脫困 Boss 則停在 Boss 外緣，避免穿模重疊，同時完整保留 0.24s 霸體減傷窗口
  const boss = world.getBoss?.();
  const bossActive = Boolean(boss && !boss.dead && !boss.captured && !boss.dormant && !boss.invulnerable);
  let moveScale = 1.0;
  if (bossActive && op.shoulderBashHitIds?.has(boss)) {
    const dBoss = dist(op.x, op.y, boss.x, boss.y);
    if (dBoss <= op.radius + boss.radius + 8) {
      moveScale = 0;
    }
  }

  if (moveScale > 0 && stepDt > 0) {
    moveCircleAlongWalls(op, dx * bashSpeed * stepDt * moveScale, dy * bashSpeed * stepDt * moveScale, op.radius);
    op.x = clamp(op.x, ACTIVE_PLAY_BOUNDS.minX + op.radius, ACTIVE_PLAY_BOUNDS.maxX - op.radius);
    op.y = clamp(op.y, ACTIVE_PLAY_BOUNDS.minY + op.radius, ACTIVE_PLAY_BOUNDS.maxY - op.radius);
  }

  op.shoulderBashAfterimageTimer = (op.shoulderBashAfterimageTimer || 0) - dt;
  if (op.shoulderBashAfterimageTimer <= 0) {
    op.shoulderBashAfterimageTimer = JIAOZI_BRUISER_CONFIG.bashAfterimageInterval;
    world.effects.spawnAfterimage(op.x, op.y, '#A69060');
  }

  if (!op.shoulderBashHitIds) {
    op.shoulderBashHitIds = new Set();
  }

  const hitRadius = JIAOZI_BRUISER_CONFIG.bashHitRadius;

  // 1) 撞擊路徑上的小兵：48 傷＋強力擊退
  for (const m of world.getMinions()) {
    if (!m || m.dead || op.shoulderBashHitIds.has(m)) continue;
    const d = dist(op.x, op.y, m.x, m.y);
    if (d <= hitRadius + m.radius) {
      op.shoulderBashHitIds.add(m);
      const nx = dx * 0.72 + ((m.x - op.x) / Math.max(1, d)) * 0.28;
      const ny = dy * 0.72 + ((m.y - op.y) / Math.max(1, d)) * 0.28;
      const nLen = Math.max(0.001, Math.hypot(nx, ny));
      m.kbVx = (m.kbVx || 0) + (nx / nLen) * JIAOZI_BRUISER_CONFIG.bashMinionKnockback;
      m.kbVy = (m.kbVy || 0) + (ny / nLen) * JIAOZI_BRUISER_CONFIG.bashMinionKnockback;
      world.damageMinion(m, JIAOZI_BRUISER_CONFIG.bashMinionDamage);
      if (!op.shoulderBashGrantedStack) {
        op.shoulderBashGrantedStack = true;
        grantJiaoziBruiserStack(op);
      }
      world.audio.playShieldBash();
      world.effects.spawnMeleeSlash(op.x + dx * 16, op.y + dy * 16, Math.atan2(dy, dx), '#B89A5A', {
        radius: 28,
        lineWidth: 4.2,
        arcHalf: 0.78,
        duration: 0.16,
        secondaryColor: '#94A3B8',
      });
      world.effects.spawnDustPuffs(m.x, m.y, 4);
    }
  }

  // 2) 撞擊處於脫困戰的 Boss：50 傷＋1.5s 嘲諷／仇恨轉移（嚴禁對休眠態／祭壇護盾 Boss 生效或喚醒）
  if (bossActive && !op.shoulderBashHitIds.has(boss)) {
    const d = dist(op.x, op.y, boss.x, boss.y);
    if (d <= hitRadius + boss.radius + 6) {
      op.shoulderBashHitIds.add(boss);
      const nx = (boss.x - op.x) / Math.max(1, d);
      const ny = (boss.y - op.y) / Math.max(1, d);
      boss.kbVx = (boss.kbVx || 0) + nx * 210;
      boss.kbVy = (boss.kbVy || 0) + ny * 210;
      boss.tauntTargetId = op.id;
      boss.tauntTimer = Math.max(boss.tauntTimer || 0, JIAOZI_BRUISER_CONFIG.bashBossTauntDuration);
      boss.currentTargetId = op.id;
      world.damageBoss(boss, JIAOZI_BRUISER_CONFIG.bashBossDamage, op, { melee: true, shoulderBash: true });
      if (!op.shoulderBashGrantedStack) {
        op.shoulderBashGrantedStack = true;
        grantJiaoziBruiserStack(op);
      }
      world.triggerHitstop?.(JIAOZI_BRUISER_CONFIG.bashHitstop);
      world.audio.playShieldBash();
      world.effects.spawnMeleeSlash(op.x + dx * 18, op.y + dy * 18, Math.atan2(dy, dx), '#C8A048', {
        radius: 32,
        lineWidth: 5.0,
        arcHalf: 0.88,
        duration: 0.18,
        secondaryColor: '#94A3B8',
      });
      world.effects.spawnSquareDebris(boss.x, boss.y, Math.atan2(dy, dx), 8, 1.4, ['#94A3B8', '#C8A048']);
    }
  }

  if (op.shoulderBashTimer <= 0) {
    op.shoulderBashHitIds = null;
    op.shoulderBashGrantedStack = false;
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

  // 二隊磐石：左鍵單擊切換「舉盾／收盾」（無連續揮盾輸出、切角色仍保持當前狀態；持錘時禁用）
  if (op.archetype === 'panshi') {
    if (isPanshiWieldingHammer(op, world)) return false;
    op.attackCd = op.attackCooldown;
    op.shieldRaised = !op.shieldRaised;
    if (op.shieldRaised) {
      world.audio.playShieldBlock();
    }
    return true;
  }

  // 二隊餃子：空手徒手三連重拳（16 → 16 → 28，總傷 60；1.1s 未接招重置；命中疊戰意硬骨減傷；持錘禁用；對祭壇 0 傷；不喚醒休眠 Boss）
  if (op.archetype === 'jiaozi') {
    if (world.isManualHammerWielder?.(op) || world.isHammerHolderAI?.(op)) return false;
    if ((op.shoulderBashTimer || 0) > 0) return false;

    const cfg = JIAOZI_BRUISER_CONFIG;
    const step = (op.bruiserComboTimer > 0 ? (op.bruiserComboStep || 0) : 0) % cfg.comboDamages.length;
    const dmg = cfg.comboDamages[step];
    const cd = cfg.comboCooldowns[step];
    const lunge = cfg.comboLungeDist[step];
    const knockback = cfg.comboKnockbacks[step];
    const isFinisher = step === cfg.comboDamages.length - 1;

    op.attackCd = cd;
    op.attackCooldown = cd;
    op.bruiserComboStep = (step + 1) % cfg.comboDamages.length;
    op.bruiserComboTimer = isFinisher ? 0 : cfg.comboResetWindow;
    op.lastComboStep = step + 1;

    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);

    if (lunge > 0) {
      moveCircleAlongWalls(op, cosA * lunge, sinA * lunge, op.radius);
      op.x = clamp(op.x, ACTIVE_PLAY_BOUNDS.minX + op.radius, ACTIVE_PLAY_BOUNDS.maxX - op.radius);
      op.y = clamp(op.y, ACTIVE_PLAY_BOUNDS.minY + op.radius, ACTIVE_PLAY_BOUNDS.maxY - op.radius);
    }

    // 克制的低飽和暗金／鐵灰近戰拳風弧線
    const arcColor = isFinisher ? '#C8A048' : step === 1 ? '#B89A5A' : '#94A3B8';
    const secColor = isFinisher ? '#94A3B8' : '#64748B';
    world.effects.spawnMeleeSlash(op.x + cosA * 18, op.y + sinA * 18, angle, arcColor, {
      radius: isFinisher ? 32 : step === 1 ? 26 : 24,
      lineWidth: isFinisher ? 4.8 : step === 1 ? 3.6 : 3.0,
      arcHalf: isFinisher ? 0.92 : 0.72,
      duration: isFinisher ? 0.19 : 0.15,
      secondaryColor: secColor,
    });

    const reach = cfg.comboReach;
    const cosThresh = Math.cos(cfg.comboHalfFov);
    let hitAny = false;

    for (const m of world.getMinions()) {
      const d = dist(op.x, op.y, m.x, m.y);
      if (d <= reach + m.radius) {
        const dot = d < 0.01 ? 1 : ((m.x - op.x) * cosA + (m.y - op.y) * sinA) / d;
        if (dot >= cosThresh || d <= op.radius + m.radius + 10) {
          hitAny = true;
          const nx = d < 0.01 ? cosA : (m.x - op.x) / d;
          const ny = d < 0.01 ? sinA : (m.y - op.y) / d;
          m.kbVx = (m.kbVx || 0) + nx * knockback;
          m.kbVy = (m.kbVy || 0) + ny * knockback;
          world.damageMinion(m, dmg);
        }
      }
    }

    const boss = world.getBoss();
    if (boss && !boss.dead && !boss.captured && !boss.dormant && !boss.invulnerable) {
      const d = dist(op.x, op.y, boss.x, boss.y);
      if (d <= reach + boss.radius + 8) {
        const dot = d < 0.01 ? 1 : ((boss.x - op.x) * cosA + (boss.y - op.y) * sinA) / d;
        if (dot >= cosThresh || d <= op.radius + boss.radius + 12) {
          hitAny = true;
          if (isFinisher) {
            const nx = d < 0.01 ? cosA : (boss.x - op.x) / d;
            const ny = d < 0.01 ? sinA : (boss.y - op.y) / d;
            boss.kbVx = (boss.kbVx || 0) + nx * (knockback * 0.45);
            boss.kbVy = (boss.kbVy || 0) + ny * (knockback * 0.45);
          }
          world.damageBoss(boss, dmg, op, { melee: true, comboStep: step + 1 });
        }
      }
    }

    if (hitAny) {
      grantJiaoziBruiserStack(op);
      if (isFinisher) {
        world.triggerHitstop?.(cfg.comboFinisherHitstop);
        world.effects.spawnDustPuffs(op.x + cosA * 26, op.y + sinA * 26, 4);
        world.effects.spawnSquareDebris(op.x + cosA * 28, op.y + sinA * 28, angle, 7, 1.2, ['#94A3B8', '#C8A048']);
        world.audio.playShieldBash();
      } else {
        world.audio.playHit(false);
      }
    } else {
      world.audio.playDash();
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
    if (isPanshiWieldingHammer(op, world)) return false;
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
    if (boss && !boss.dead && !boss.captured && !boss.dormant && !boss.invulnerable) {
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

  // 餃子：持錘期間禁用；情況 A 下 <=25% 靠近按 E 進行 3 秒活捉收容；空手其餘情境施放「霸體鐵肩衝撞」（6.5s 冷卻）
  if (op.archetype === 'jiaozi') {
    if (world.isManualHammerWielder?.(op) || world.isHammerHolderAI?.(op)) return false;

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

    if (op.skillCd > 0 || (op.shoulderBashTimer || 0) > 0) return false;
    const cfg = JIAOZI_BRUISER_CONFIG;
    op.skillCooldown = cfg.bashCooldown;
    op.skillCd = cfg.bashCooldown;
    op.dashTimer = 0;
    op.shoulderBashDx = Math.cos(angle);
    op.shoulderBashDy = Math.sin(angle);
    op.shoulderBashTimer = cfg.bashDuration;
    op.shoulderBashHitIds = new Set();
    op.shoulderBashAfterimageTimer = 0;
    op.shoulderBashGrantedStack = false;
    op.vx = 0;
    op.vy = 0;

    world.audio.playDash();
    world.effects.spawnAfterimage(op.x, op.y, '#94A3B8');
    world.effects.spawnDustPuffs(op.x - op.shoulderBashDx * 10, op.y - op.shoulderBashDy * 10, 4);
    return true;
  }

  return false;
}

// 受傷計算：僅磐石主動舉盾時格擋正面攻擊（背面／側面與地上 AOE 全額吃傷）
export function applyIncomingDamage(op, baseDamage, isControlledByPlayer, world, knockX = 0, knockY = 0, opts = {}) {
  if (op.status !== 'alive' || op.invulnTimer > 0) return false;

  let dmg = baseDamage;
  let blocked = false;

  // 磐石必須非持錘且主動處於舉盾姿態才可格擋正面 ±65° 攻擊；地上 AOE 與側背攻擊不減傷
  const wieldingHammer = isPanshiWieldingHammer(op, world);
  if (
    op.archetype === 'panshi' &&
    op.shieldRaised &&
    !wieldingHammer &&
    !opts.unblockable &&
    !opts.isAoe &&
    Math.hypot(knockX, knockY) > 10
  ) {
    const diff = getShieldIncomingAngleDiff(op, -knockX, -knockY);
    if (diff <= PANSHI_SHIELD_CONFIG.featherBlockHalfAngleRad + 1e-6) {
      blocked = true;
      const reduction = opts.isFeather
        ? PANSHI_SHIELD_CONFIG.featherDamageReduction
        : (op.shieldBlockRatio ?? PANSHI_SHIELD_CONFIG.featherDamageReduction);
      dmg = Math.max(3, Math.round(dmg * (1 - reduction)));
      world.audio.playShieldBlock();
      if (!opts.isFeather) {
        world.effects.spawnBurst(op.x + Math.cos(op.aimAngle) * 20, op.y + Math.sin(op.aimAngle) * 20, 6, '#CBD5E1', 130, 2.8);
      }
    }
  }

  // 餃子：戰意硬骨疊層減傷（每層 6%，上限 3 層 = 18%）；鐵肩衝撞期間霸體（免疫擊退）＋ 40% 減傷
  const isJiaoziSuperArmor = op.archetype === 'jiaozi' && (op.shoulderBashTimer || 0) > 0;
  if (op.archetype === 'jiaozi') {
    const dr = getJiaoziDamageReduction(op);
    if (dr > 0) {
      dmg = Math.max(1, Math.round(dmg * (1 - dr)));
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
  if (!isJiaoziSuperArmor) {
    const kbMult = blocked ? PANSHI_SHIELD_CONFIG.blockKnockbackMult : 0.8;
    op.vx += knockX * kbMult;
    op.vy += knockY * kbMult;
    const newKb = Math.hypot(op.vx, op.vy);
    if (newKb > 380) {
      const k = 380 / newKb;
      op.vx *= k;
      op.vy *= k;
    }
  }

  if (op.isCapturing) {
    op.isCapturing = false;
    op.captureTimer = 0;
    world.effects.spawnLabel(op.x, op.y - 16, '收容中斷！', COLORS.ANOMALY_RED, 1.2);
    world.effects.spawnSpeech(op, pickRandom(RADIO_LINES.captureInterrupt), { duration: 2.0, force: true });
  }

  // 一般受擊不再震動畫面；黑羽正面格擋改由專屬暗金／鐵灰擋羽特效呈現
  if (!(blocked && opts.isFeather)) {
    world.effects.spawnBurst(op.x, op.y, 6, blocked ? '#94A3B8' : COLORS.ANOMALY_RED, 140, 3.8);
  }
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
