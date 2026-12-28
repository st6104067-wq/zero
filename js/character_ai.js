// 獨立角色 AI 行為模組（輕量 Utility AI，與關卡規則解耦）
// 設計原則：像可靠隊友而非外掛——略弱於玩家手動操作、有自然反應延遲、維持隊伍間距、不抽搐
// - recon   ：保命撤離型（拉開距離、邊退邊點射掩護，優先跟隨玩家往入口撤離點移動）
// - leiming ：遠程輸出型（站磐石斜後方／側面維持中遠距；絕不自動 SPACE 滑步躲紅圈，且對紅圈反應刻意偏慢）
// - panshi  ：純重盾前排（卡隊伍與 Boss 軸線並舉盾；蓄力且 E 就緒時短暫延遲靠近打斷；紅圈時 60% 舉盾慢移不一定躲掉）
// - jiaozi  ：近戰側翼型（母體植入體免疫精神，無視理智波紋權重；硬直／威脅窗口才爆發重擊，平時側翼游走並適時拉開紅圈）

import { dist } from './config.js';
import { EXTRACTION_POINT, getSteerPoint, segmentHitsWall } from './map.js';
import { JIAOZI_BRUISER_CONFIG, executePrimaryAttack, executeSkill, triggerDash } from './character_combat.js';

export const AI_TUNING = {
  // 開發用調參面板即時倍率（預設 1.0，不改變原有手感）
  reactionDelayScale: 1.0,
  fireCadenceScale: 1.0,
  // 一般決策／目標切換的自然反應延遲（秒）
  decisionMin: 0.35,
  decisionMax: 0.50,
  // 隊員間自然站位間距（px）
  spacingMin: 65,
  spacingIdeal: 76,
  spacingMax: 85,
  // 輸出節奏維持在玩家手動操作的 65%–75%
  fireCadenceMin: 0.65,
  fireCadenceMax: 0.75,
  // 角色轉向角速度上限（rad/s），避免瞬間 180° 鎖頭
  aimTurnRate: {
    recon: 6.0,
    leiming: 6.4,
    panshi: 4.8,
    jiaozi: 7.2,
  },
  // 地上暗紅圈 AOE 反應延遲（秒，對標 chargeTime ~1.3–1.5s）
  aoeReaction: {
    leiming: [0.80, 0.92], // 刻意偏慢：踩正中時 AI 來不及步行逃離，絕不自動滑步
    panshi: [0.52, 0.66],  // 緩慢評估橫移，舉盾移速 60% 不一定每次躲掉
    jiaozi: [0.42, 0.56],  // 略慢於玩家手動，但能適時拉開
    recon: [0.48, 0.62],
  },
  // 移動平滑阻尼係數（防止原地抽搐）
  moveSmoothing: 7.5,
  // 行為切換最小鎖定時間（防抖動）
  intentLockTime: 0.42,
};

function _randRange(min, max) {
  return min + Math.random() * (max - min);
}

function _ensureAiState(op) {
  const reactScale = Math.max(0.2, AI_TUNING.reactionDelayScale ?? 1.0);
  if (op.aiDecisionTimer === undefined) op.aiDecisionTimer = _randRange(0.15, AI_TUNING.decisionMax) * reactScale;
  if (op.aiFireTimer === undefined) op.aiFireTimer = _randRange(0.08, 0.28);
  if (op.aiIntent === undefined) op.aiIntent = 'keep_distance';
  if (op.aiIntentLock === undefined) op.aiIntentLock = 0;
  if (op.aiSmoothX === undefined) op.aiSmoothX = 0;
  if (op.aiSmoothY === undefined) op.aiSmoothY = 0;
  if (op.aiCachedTarget === undefined) op.aiCachedTarget = null;
  if (op.aiHazardDelay === undefined) op.aiHazardDelay = null;
  if (op.aiHazardElapsed === undefined) op.aiHazardElapsed = 0;
  if (op.aiLookAway === undefined) op.aiLookAway = false;
  if (op.aiInterruptTargetDelay === undefined) {
    op.aiInterruptTargetDelay = _randRange(0.38, 0.52) * reactScale;
  }
  if (op.aiInterruptDelay === undefined) op.aiInterruptDelay = 0;
  if (op.aiPounceReaction === undefined) op.aiPounceReaction = 0;
  if (op.aiPounceThreshold === undefined) {
    op.aiPounceThreshold = _randRange(0.32, 0.46) * reactScale;
  }
  if (op.aiRippleBiasX === undefined) op.aiRippleBiasX = 0;
  if (op.aiRippleBiasY === undefined) op.aiRippleBiasY = 0;
}

function _turnToward(op, targetAngle, maxRate, dt) {
  const cur = op.aimAngle ?? targetAngle;
  let diff = targetAngle - cur;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  const maxStep = maxRate * dt;
  if (Math.abs(diff) <= maxStep) {
    op.aimAngle = targetAngle;
  } else {
    op.aimAngle = cur + Math.sign(diff) * maxStep;
  }
}

function _normalizeVec(x, y) {
  const len = Math.hypot(x, y);
  if (len <= 0.001) return { x: 0, y: 0 };
  return { x: x / len, y: y / len };
}

function _awayFromZone(op, zone) {
  const dx = op.x - zone.x;
  const dy = op.y - zone.y;
  if (Math.hypot(dx, dy) > 0.5) return _normalizeVec(dx, dy);
  const ang = (op.aimAngle ?? 0) + Math.PI * 0.5 * (op.aiStrafeDir || 1);
  return { x: Math.cos(ang), y: Math.sin(ang) };
}

function _smoothMove(op, desiredX, desiredY, dt) {
  const alpha = Math.min(1, dt * AI_TUNING.moveSmoothing);
  op.aiSmoothX += (desiredX - op.aiSmoothX) * alpha;
  op.aiSmoothY += (desiredY - op.aiSmoothY) * alpha;
  const len = Math.hypot(op.aiSmoothX, op.aiSmoothY);
  if (len < 0.06) return { x: 0, y: 0 };
  if (len > 1) return { x: op.aiSmoothX / len, y: op.aiSmoothY / len };
  return { x: op.aiSmoothX, y: op.aiSmoothY };
}

function _computeSquadSeparation(op, world, weight = 1.0) {
  const allies = world.getAliveOperatives?.() || [];
  let sx = 0;
  let sy = 0;
  for (const ally of allies) {
    if (!ally || ally === op) continue;
    const dx = op.x - ally.x;
    const dy = op.y - ally.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.5) {
      const ang = ((op.slot || 1) * 2.1) + (op.aiStrafeDir || 1) * 0.5;
      sx += Math.cos(ang) * 0.9;
      sy += Math.sin(ang) * 0.9;
    } else if (d < AI_TUNING.spacingMax) {
      // < 65px 強力推開；65–85px 柔性微調，避免全隊重疊吃 AOE
      const strength = d < AI_TUNING.spacingMin
        ? 0.65 + (AI_TUNING.spacingMin - d) / AI_TUNING.spacingMin * 0.95
        : (AI_TUNING.spacingMax - d) / (AI_TUNING.spacingMax - AI_TUNING.spacingMin) * 0.35;
      sx += (dx / d) * strength;
      sy += (dy / d) * strength;
    }
  }
  return { x: sx * weight, y: sy * weight };
}

function _blendWithSpacing(op, moveX, moveY, world, spacingWeight = 0.82) {
  const sep = _computeSquadSeparation(op, world, spacingWeight);
  const bx = moveX + sep.x;
  const by = moveY + sep.y;
  const len = Math.hypot(bx, by);
  if (len < 0.05) return { x: 0, y: 0 };
  if (len > 1) return { x: bx / len, y: by / len };
  return { x: bx, y: by };
}

function _getActiveAoeThreat(op, world, dt = 0, survivalCfg = null) {
  const zones = world.getHazardZones?.() || [];
  if (!zones.length) {
    op.aiHazardDelay = null;
    op.aiHazardElapsed = 0;
    return null;
  }

  let worst = null;
  let worstScore = -1;
  const safePad = survivalCfg ? op.radius * 0.7 + (survivalCfg.aoeSafeMargin ?? 16) : op.radius * 0.7 + 10;

  for (const z of zones) {
    const d = dist(op.x, op.y, z.x, z.y);
    const effectiveR = (z.radius || 68) + safePad;
    if (d <= effectiveR) {
      const progress = (z.elapsed || 0) / Math.max(0.1, z.chargeTime || 1.4);
      const urgency = progress * 1.4 + (1 - d / effectiveR) * 0.6;
      if (urgency > worstScore) {
        worstScore = urgency;
        worst = { zone: z, dist: d, effectiveR, elapsed: z.elapsed || 0, chargeTime: z.chargeTime || 1.4 };
      }
    }
  }

  if (!worst) {
    op.aiHazardDelay = null;
    op.aiHazardElapsed = 0;
    return null;
  }

  // 每位幹員每次踩進紅圈時給定一次獨立反應延遲（帶抖動）
  if (op.aiHazardDelay === null) {
    if (survivalCfg) {
      op.aiHazardDelay = _randRange(survivalCfg.aoeReactionMin ?? 0.25, survivalCfg.aoeReactionMax ?? 0.32);
      op.aiHazardElapsed = 0;
    } else {
      const [minR, maxR] = AI_TUNING.aoeReaction[op.archetype] || [0.48, 0.64];
      op.aiHazardDelay = _randRange(minR, maxR) * Math.max(0.2, AI_TUNING.reactionDelayScale ?? 1.0);
    }
  }

  if (survivalCfg) {
    op.aiHazardElapsed = (op.aiHazardElapsed || 0) + Math.max(0, dt);
    // 同時參考個人進入計時與紅圈本身経過時間，確保絕不在第 0 幀瞬間完美閃避
    const effectiveElapsed = Math.min(worst.elapsed, op.aiHazardElapsed);
    const reacted = effectiveElapsed >= op.aiHazardDelay;
    return { ...worst, reacted, reactionDelay: op.aiHazardDelay };
  }

  const reacted = worst.elapsed >= op.aiHazardDelay;
  return { ...worst, reacted, reactionDelay: op.aiHazardDelay };
}

function _pickSafeAoeEscapeDir(op, zone, boss, survivalCfg) {
  const baseAway = _awayFromZone(op, zone);
  const pb = survivalCfg?.playBounds || null;
  const bossAvoidDist = survivalCfg?.bossMinAvoidDist ?? 135;
  const baseAng = Math.atan2(baseAway.y, baseAway.x);
  const offsets = [0, 0.55, -0.55, 1.05, -1.05, 1.55, -1.55, 2.1, -2.1];
  const probeDist = 54;
  const wallPad = (op.radius || 14) + 18;

  let bestDir = baseAway;
  let bestScore = -Infinity;

  for (const off of offsets) {
    const ang = baseAng + off;
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    const nx = op.x + dx * probeDist;
    const ny = op.y + dy * probeDist;

    let score = 1.0 - Math.abs(off) * 0.18;

    // 必須盡量遠離紅圈中心
    const nextZoneDist = dist(nx, ny, zone.x, zone.y);
    const curZoneDist = dist(op.x, op.y, zone.x, zone.y);
    if (nextZoneDist < curZoneDist + 6) {
      score -= 1.4;
    }

    // 遵守 playBounds 邊界，不往牆外或貼牆角落衝
    if (pb) {
      if (nx < pb.minX + wallPad || nx > pb.maxX - wallPad || ny < pb.minY + wallPad || ny > pb.maxY - wallPad) {
        score -= 2.8;
      }
    }

    // 盡量避免往 Boss 近戰距離（< 135px）內衝
    if (boss && !boss.dead && !boss.captured) {
      const nextBossDist = dist(nx, ny, boss.x, boss.y);
      if (nextBossDist < bossAvoidDist) {
        score -= 1.8 * (1 - nextBossDist / bossAvoidDist) + 0.6;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestDir = { x: dx, y: dy };
    }
  }

  return bestDir;
}

function _getSanityRippleScore(op, world) {
  // 餃子具有母體植入體完全免疫精神攻擊 → 無視理智波紋躲避權重
  if (op.archetype === 'jiaozi' || op.sanityImmune) {
    return { score: 0, dx: 0, dy: 0 };
  }
  const ripples = world.getSanityRipples?.() || [];
  if (!ripples.length) return { score: 0, dx: 0, dy: 0 };

  let bestScore = 0;
  let awayX = 0;
  let awayY = 0;
  for (const rp of ripples) {
    const d = dist(op.x, op.y, rp.x, rp.y);
    const margin = d - rp.radius;
    if (margin > -18 && margin < 140) {
      const s = 0.22 * (1 - Math.max(0, margin) / 140);
      if (s > bestScore) {
        bestScore = s;
        const n = _normalizeVec(op.x - rp.x, op.y - rp.y);
        awayX = n.x;
        awayY = n.y;
      }
    }
  }
  return { score: bestScore, dx: awayX, dy: awayY };
}

function _pickBestUtilityIntent(op, scores) {
  let bestKey = op.aiIntent;
  let bestVal = scores[op.aiIntent] ?? -Infinity;

  // 給當前狀態一點滯後慣性，防止相近分數來回跳變抽搐
  const currentBonus = op.aiIntentLock > 0 ? 0.28 : 0.12;
  bestVal += currentBonus;

  for (const [key, rawVal] of Object.entries(scores)) {
    const val = rawVal ?? 0;
    if (val > bestVal) {
      bestVal = val;
      bestKey = key;
    }
  }

  if (bestKey !== op.aiIntent) {
    op.aiIntent = bestKey;
    op.aiIntentLock = AI_TUNING.intentLockTime + _randRange(0, 0.18);
  }
  return op.aiIntent;
}

function _canAiFireRifle(op, dt, baseCooldown, mult = 1.0) {
  op.aiFireTimer = Math.max(0, op.aiFireTimer - dt);
  if (op.aiFireTimer > 0) return false;
  const cadence = _randRange(AI_TUNING.fireCadenceMin, AI_TUNING.fireCadenceMax) * mult * Math.max(0.2, AI_TUNING.fireCadenceScale ?? 1.0);
  const interval = (baseCooldown || 0.165) / Math.max(0.2, cadence);
  op.aiFireTimer = interval * _randRange(0.92, 1.12);
  return true;
}

function _steerToward(op, tx, ty) {
  const steer = getSteerPoint(op.x, op.y, tx, ty);
  const d = dist(op.x, op.y, steer.x, steer.y);
  if (d <= 4) return { x: 0, y: 0, dist: d };
  return { x: (steer.x - op.x) / d, y: (steer.y - op.y) / d, dist: d };
}

function _findNearestVisibleMinion(op, world, maxRange = 300) {
  let best = null;
  let bestD = Infinity;
  for (const m of world.getMinions()) {
    const d = dist(op.x, op.y, m.x, m.y);
    if (d < maxRange && d < bestD && !segmentHitsWall(op.x, op.y, m.x, m.y)) {
      bestD = d;
      best = m;
    }
  }
  return best;
}

function _getBossChargeState(boss, world) {
  if (!boss) return false;
  return Boolean(
    boss.state === 'telegraph' ||
    boss.state === 'pouncing' ||
    world.isBossCharging?.()
  );
}

function _checkPounceDodge(op, boss, dt, world) {
  // 僅針對「異常體撲擊前搖紅線」，絕不對地上暗紅圈 AOE 觸發 SPACE 滑步
  const dx = boss.pounceDx;
  const dy = boss.pounceDy;
  const relX = op.x - boss.x;
  const relY = op.y - boss.y;
  const proj = relX * dx + relY * dy;
  const perp = relX * -dy + relY * dx;
  if (proj > -10 && proj < 300 && Math.abs(perp) < 70) {
    op.aiPounceReaction += dt;
    if (op.aiPounceReaction < op.aiPounceThreshold) {
      return null;
    }
    const side = perp >= 0 ? 1 : -1;
    const sx = -dy * side;
    const sy = dx * side;
    if (op.dashCd <= 0) triggerDash(op, sx, sy, world);
    _turnToward(op, Math.atan2(boss.y - op.y, boss.x - op.x), AI_TUNING.aimTurnRate[op.archetype] || 6.0, dt);
    return { x: sx, y: sy };
  }
  op.aiPounceReaction = 0;
  return null;
}

export function computeOperativeAI(op, dt, world) {
  _ensureAiState(op);

  // 統一規則：只要任一 AI 隊員持有大錘（jiaozi / leiming / panshi），立即跳過其原本的槍戰／側翼／舉盾保護／閃避 AI
  // 避免兩套 AI 搶控制權或疊加速度；交接／掉落後自動恢復各自 AI
  if (world.isHammerHolderAI?.(op)) {
    op.shieldRaised = false;
    op.aiIntent = 'hammer_advance';
    op.aiSmoothX = 0;
    op.aiSmoothY = 0;
    op.aiPounceReaction = 0;
    op.aiHazardDelay = null;
    op.aiHazardElapsed = 0;
    op.aiLookAway = false;
    return { x: 0, y: 0 };
  }

  op.aiStrafeTimer -= dt;
  if (op.aiStrafeTimer <= 0) {
    op.aiStrafeTimer = _randRange(1.55, 2.75);
    op.aiStrafeDir *= -1;
  }
  op.aiIntentLock = Math.max(0, op.aiIntentLock - dt);
  op.aiDecisionTimer = Math.max(0, op.aiDecisionTimer - dt);

  // 共用：遇異常體撲擊前搖紅線，帶短暫反應延遲側向滑步（磐石硬扛不閃避）
  const boss = world.getExposedBoss();
  if (boss && boss.state === 'telegraph' && op.archetype !== 'panshi') {
    const dodge = _checkPounceDodge(op, boss, dt, world);
    if (dodge) return _smoothMove(op, dodge.x, dodge.y, dt);
  } else {
    op.aiPounceReaction = 0;
  }

  let desired = { x: 0, y: 0 };
  switch (op.archetype) {
    case 'recon':
      desired = _reconRetreatAI(op, dt, world);
      break;
    case 'leiming':
      desired = _leimingRangedAI(op, dt, world);
      break;
    case 'panshi':
      desired = _panshiShieldGuardAI(op, dt, world);
      break;
    case 'jiaozi':
      desired = _jiaoziFlankFinisherAI(op, dt, world);
      break;
    default:
      desired = { x: 0, y: 0 };
  }

  return _smoothMove(op, desired.x, desired.y, dt);
}

// 1. 一隊偵察兵（保命撤離型）
const RECON_PATROL_WAYPOINTS = [
  { x: 430, y: 318 },
  { x: 450, y: 442 },
  { x: 244, y: 185 },
  { x: 636, y: 185 },
  { x: 288, y: 558 },
  { x: 850, y: 380 },
];

function _reconRetreatAI(op, dt, world) {
  const activeOp = world.getActiveOperative();
  const boss = world.getExposedBoss();
  const nearMinion = _findNearestVisibleMinion(op, world, 330);
  const turnRate = AI_TUNING.aimTurnRate.recon;

  const shouldExtract = Boolean(boss || world.hasContactedAnomaly?.());
  if (!shouldExtract) {
    if (nearMinion) {
      _turnToward(op, Math.atan2(nearMinion.y - op.y, nearMinion.x - op.x), turnRate, dt);
      if (_canAiFireRifle(op, dt, op.attackCooldown, 0.92)) {
        executePrimaryAttack(op, nearMinion.x, nearMinion.y, world);
      }
      const md = Math.max(1, dist(op.x, op.y, nearMinion.x, nearMinion.y));
      let mx = 0;
      let my = 0;
      if (md < 185) {
        mx = (op.x - nearMinion.x) / md;
        my = (op.y - nearMinion.y) / md;
      } else {
        const nx = (nearMinion.x - op.x) / md;
        const ny = (nearMinion.y - op.y) / md;
        mx = -ny * 0.55 * op.aiStrafeDir;
        my = nx * 0.55 * op.aiStrafeDir;
      }
      return _blendWithSpacing(op, mx, my, world, 0.65);
    }

    const playerStillAtEntry = activeOp && dist(activeOp.x, activeOp.y, EXTRACTION_POINT.x, EXTRACTION_POINT.y) < 115;
    let targetPt;
    if (playerStillAtEntry || !activeOp || activeOp === op) {
      const waypoints = world.getReconWaypoints?.() || RECON_PATROL_WAYPOINTS;
      if (op.reconWaypointIdx === undefined) {
        op.reconWaypointIdx = op.index % waypoints.length;
      }
      targetPt = waypoints[op.reconWaypointIdx % waypoints.length];
      if (dist(op.x, op.y, targetPt.x, targetPt.y) < 38) {
        op.reconWaypointIdx = (op.reconWaypointIdx + 1) % waypoints.length;
        targetPt = waypoints[op.reconWaypointIdx];
      }
    } else {
      const sideSign = op.index % 2 === 0 ? -1 : 1;
      const wingAngle = activeOp.aimAngle + sideSign * 1.15;
      const wingDist = 78 + (op.index === 2 ? 16 : 0);
      targetPt = {
        x: activeOp.x + Math.cos(wingAngle) * wingDist,
        y: activeOp.y + Math.sin(wingAngle) * wingDist,
      };
    }

    const st = _steerToward(op, targetPt.x, targetPt.y);
    if (st.dist > 12) {
      _turnToward(op, Math.atan2(st.y, st.x) + Math.sin(op.aiStrafeTimer * 2.2) * 0.22 * op.aiStrafeDir, turnRate, dt);
      return _blendWithSpacing(op, st.x, st.y, world, 0.65);
    }
    return { x: 0, y: 0 };
  }

  op.aiIntent = 'extract';
  const dExit = dist(op.x, op.y, EXTRACTION_POINT.x, EXTRACTION_POINT.y);
  const dBoss = boss ? Math.max(1, dist(op.x, op.y, boss.x, boss.y)) : Infinity;
  const hasLosBoss = boss ? !segmentHitsWall(op.x, op.y, boss.x, boss.y) : false;

  if (dExit <= EXTRACTION_POINT.radius - 8) {
    return { x: 0, y: 0 };
  }

  const st = _steerToward(op, EXTRACTION_POINT.x, EXTRACTION_POINT.y);
  let mx = st.x;
  let my = st.y;
  if (boss && (dBoss < 210 || op.evadeTimer > 0)) {
    mx = mx * 0.72 + ((op.x - boss.x) / dBoss) * 0.65;
    my = my * 0.72 + ((op.y - boss.y) / dBoss) * 0.65;
  }
  const n = _normalizeVec(mx, my);

  if (boss && hasLosBoss) {
    _turnToward(op, Math.atan2(boss.y - op.y, boss.x - op.x), turnRate, dt);
    const mult = boss.state === 'telegraph' ? 1.1 : 0.85;
    if (_canAiFireRifle(op, dt, op.attackCooldown, mult)) {
      executePrimaryAttack(op, boss.x, boss.y, world);
    }
  } else {
    // 撤離途中優先朝向撤離路線移動，避免回頭直視教堂北端而理智歸零失控
    if (n.x !== 0 || n.y !== 0) {
      _turnToward(op, Math.atan2(n.y, n.x), turnRate, dt);
    }
    if (nearMinion && dist(op.x, op.y, nearMinion.x, nearMinion.y) < 180) {
      if (_canAiFireRifle(op, dt, op.attackCooldown, 0.9)) {
        executePrimaryAttack(op, nearMinion.x, nearMinion.y, world);
      }
    }
  }

  return _blendWithSpacing(op, n.x, n.y, world, 0.22);
}

// 2. 雷鳴（遠程輸出・刻意保留紅圈弱點）
//    - 安全中遠距輸出，盡量站磐石斜後方或側面
//    - 絕不自動使用 SPACE 滑步躲地上暗紅圈
//    - 紅圈反應刻意偏慢（0.80–0.92s 後才步行嘗試拉開），踩正中時需玩家切到 1 才能救
function _leimingRangedAI(op, dt, world) {
  const boss = world.getBoss();
  const altarTarget = world.getAltarTarget?.(op);
  const panshi = world.getOperativeById?.('panshi');
  const turnRate = AI_TUNING.aimTurnRate.leiming;
  // 僅 Stage 01 脫困戰非操控且非持錘時返回設定；其他關卡與持錘時為 null，維持原邏輯
  const survivalCfg = world.getLeimingSurvivalConfig?.(op) || null;

  // 自然反應延遲更新目標選擇（避免每幀瞬切目標）
  if (op.aiDecisionTimer <= 0 || !op.aiCachedTarget || op.aiCachedTarget.dead || op.aiCachedTarget.destroyed) {
    op.aiDecisionTimer = _randRange(AI_TUNING.decisionMin, AI_TUNING.decisionMax) * Math.max(0.2, AI_TUNING.reactionDelayScale ?? 1.0);
    const nearMinion = _findNearestVisibleMinion(op, world, 310);
    op.aiCachedTarget = nearMinion || (boss && !boss.invulnerable ? boss : altarTarget || boss);
  }

  const target = op.aiCachedTarget;
  if (!target) return { x: 0, y: 0 };

  // 低理智轉頭保命（帶遲滯區間：< 35 進入、>= 60 解除；期間完全停火）
  if (survivalCfg) {
    const san = op.sanity ?? 100;
    const enterSan = survivalCfg.lookAwayEnterSanity ?? 35;
    const exitSan = survivalCfg.lookAwayExitSanity ?? 60;
    if (!op.aiLookAway && san < enterSan) {
      op.aiLookAway = true;
    } else if (op.aiLookAway && san >= exitSan) {
      op.aiLookAway = false;
    }
  } else {
    op.aiLookAway = false;
  }

  const isLookingAway = Boolean(survivalCfg && op.aiLookAway);
  const holdFireOnBoss = Boolean(boss && (world.canCaptureBoss(boss) || boss.invulnerable));
  const d = Math.max(1, dist(op.x, op.y, target.x, target.y));
  const hasLos = !segmentHitsWall(op.x, op.y, target.x, target.y);

  // 轉向：低理智時轉離 Boss 脫離直視夾角；否則正常緩慢瞄準目標
  if (isLookingAway) {
    const gazeRef = boss && !boss.captured ? boss : target;
    const awayAng = Math.atan2(op.y - gazeRef.y, op.x - gazeRef.x);
    _turnToward(op, awayAng, turnRate, dt);
  } else {
    _turnToward(op, Math.atan2(target.y - op.y, target.x - op.x), turnRate, dt);
  }

  // Utility 評分：evade_aoe / cover_ally / keep_distance / dps_chase
  const aoeThreat = _getActiveAoeThreat(op, world, dt, survivalCfg);
  const ripple = _getSanityRippleScore(op, world);
  const panshiAlive = panshi && panshi.status === 'alive' && panshi !== op;

  const scores = {
    evade_aoe: aoeThreat && aoeThreat.reacted ? 1.65 : 0, // 反應延遲前權重為 0，禁止第 0 幀瞬間閃避
    cover_ally: panshiAlive && d > 210 && d < 420 ? 0.68 : 0.15,
    keep_distance: d < 230 ? 1.15 : d > 365 ? 0.52 : 0.62,
    dps_chase: !hasLos ? 0.95 : d > 345 ? 0.78 : 0.56,
  };
  const intent = _pickBestUtilityIntent(op, scores);

  // 防掛機規則：處於低理智轉頭狀態期間暫停開槍與技能
  if (!isLookingAway) {
    const isControlled = Boolean(boss && (boss.stunTimer > 0 || boss.blindTimer > 0 || boss.pinnedTimer > 0));
    if (hasLos && !(target === boss && holdFireOnBoss) && target !== altarTarget) {
      if (isControlled && op.skillCd <= 0 && op.aiIntentLock <= 0.25) {
        executeSkill(op, target.x, target.y, world);
      }
      const baseCd = op.skillTimer > 0 ? op.overdriveCooldown : op.attackCooldown;
      const cadenceMult = isControlled ? 1.06 : 0.96;
      if (_canAiFireRifle(op, dt, baseCd, cadenceMult)) {
        executePrimaryAttack(op, target.x, target.y, world);
      }
    } else if (hasLos && target !== boss && target !== altarTarget) {
      if (_canAiFireRifle(op, dt, op.attackCooldown, 0.9)) {
        executePrimaryAttack(op, target.x, target.y, world);
      }
    }
  }

  let mx = 0;
  let my = 0;
  const nx = (target.x - op.x) / d;
  const ny = (target.y - op.y) / d;

  if (intent === 'evade_aoe' && aoeThreat && aoeThreat.reacted) {
    // 僅步行拉開，絕不呼叫 triggerDash；Stage 01 避開 playBounds 牆邊與 Boss 近戰範圍
    const away = survivalCfg
      ? _pickSafeAoeEscapeDir(op, aoeThreat.zone, boss, survivalCfg)
      : _awayFromZone(op, aoeThreat.zone);
    mx = away.x;
    my = away.y;
    return _blendWithSpacing(op, mx, my, world, survivalCfg ? 0.2 : 0.35);
  }

  if (isLookingAway) {
    const gazeRef = boss && !boss.captured ? boss : target;
    const dg = Math.max(1, dist(op.x, op.y, gazeRef.x, gazeRef.y));
    const backX = (op.x - gazeRef.x) / dg;
    const backY = (op.y - gazeRef.y) / dg;
    if (dg < 260) {
      mx = backX * 0.72 + -backY * 0.35 * op.aiStrafeDir;
      my = backY * 0.72 + backX * 0.35 * op.aiStrafeDir;
    } else {
      mx = -backY * 0.32 * op.aiStrafeDir;
      my = backX * 0.32 * op.aiStrafeDir;
    }
    const nAway = _normalizeVec(mx, my);
    return _blendWithSpacing(op, nAway.x, nAway.y, world, 0.65);
  }

  if (!hasLos) {
    const st = _steerToward(op, target.x, target.y);
    return _blendWithSpacing(op, st.x, st.y, world, 0.6);
  }

  if (intent === 'keep_distance' && d < 230) {
    mx = -nx * 1.05 + -ny * 0.45 * op.aiStrafeDir;
    my = -ny * 1.05 + nx * 0.45 * op.aiStrafeDir;
  } else if (intent === 'cover_ally' && panshiAlive) {
    // 站磐石斜後方或側面（距離約 82–108px），保持安全射角
    const angBossToPanshi = Math.atan2(panshi.y - target.y, panshi.x - target.x);
    const flankOffset = op.aiStrafeDir * 0.62;
    const desiredX = panshi.x + Math.cos(angBossToPanshi + flankOffset) * 92;
    const desiredY = panshi.y + Math.sin(angBossToPanshi + flankOffset) * 92;
    const st = _steerToward(op, desiredX, desiredY);
    if (st.dist > 20) {
      mx = st.x * 0.85;
      my = st.y * 0.85;
    } else {
      mx = -ny * 0.35 * op.aiStrafeDir;
      my = nx * 0.35 * op.aiStrafeDir;
    }
  } else {
    if (d > 345) {
      mx += nx * 0.72;
      my += ny * 0.72;
    }
    mx += -ny * 0.58 * op.aiStrafeDir;
    my += nx * 0.58 * op.aiStrafeDir;
  }

  // 理智波紋輕微警戒偏移（不蓋過紅圈與核心站位）
  if (ripple.score > 0.01) {
    mx += ripple.dx * ripple.score;
    my += ripple.dy * ripple.score;
  }

  const n = _normalizeVec(mx, my);
  return _blendWithSpacing(op, n.x, n.y, world, 0.82);
}

// 通用「蓄力中隊友」查詢（相容大錘蓄力與未來其他角色 isCharging / chargeTimer 狀態）
function _isAllyCharging(ally, world) {
  if (!ally || ally.status !== 'alive') return false;
  if (world?.isOperativeCharging?.(ally)) return true;
  return Boolean(ally.isCharging || (ally.chargeTimer || 0) > 0);
}

function _findThreatNearAlly(ally, world) {
  const minions = world.getMinions?.() || [];
  let nearestMinion = null;
  let nearestMinionDist = Infinity;
  for (const m of minions) {
    if (!m || m.dead) continue;
    const d = dist(ally.x, ally.y, m.x, m.y);
    if (d < nearestMinionDist) {
      nearestMinionDist = d;
      nearestMinion = m;
    }
  }
  const boss = world.getBoss?.();
  const bossThreat = boss && !boss.dead && !boss.captured && !boss.dormant && !boss.invulnerable ? boss : null;
  const bossDist = bossThreat ? dist(ally.x, ally.y, bossThreat.x, bossThreat.y) : Infinity;

  // 優先防禦追擊蓄力者的小兵（若距離合理 <= 520px），其次為已脫困的 Boss
  if (nearestMinion && nearestMinionDist <= 520) {
    return { threat: nearestMinion, dist: nearestMinionDist };
  }
  if (bossThreat) {
    return { threat: bossThreat, dist: bossDist };
  }
  if (nearestMinion) {
    return { threat: nearestMinion, dist: nearestMinionDist };
  }
  return { threat: null, dist: Infinity };
}

function _findChargingAllyToGuard(panshi, world) {
  const allies = world.getAliveOperatives?.() || [];
  let best = null;
  for (const ally of allies) {
    if (!ally || ally === panshi || !_isAllyCharging(ally, world)) continue;
    const { threat, dist: threatDist } = _findThreatNearAlly(ally, world);
    const hpRatio = ally.hp / Math.max(1, ally.maxHp);
    if (!best) {
      best = { ally, threat, threatDist, hpRatio };
    } else if (
      threatDist < best.threatDist - 10 ||
      (Math.abs(threatDist - best.threatDist) <= 10 && hpRatio < best.hpRatio)
    ) {
      best = { ally, threat, threatDist, hpRatio };
    }
  }
  return best;
}

function _findNearestIncomingFeather(op, world) {
  const feathers = world.getIncomingFeathers?.() || [];
  let best = null;
  let bestDist = Infinity;
  for (const f of feathers) {
    if (!f) continue;
    const vx = f.vx || 0;
    const vy = f.vy || 0;
    const spd = Math.hypot(vx, vy);
    if (spd < 10) continue;
    const dx = op.x - f.x;
    const dy = op.y - f.y;
    const d = Math.hypot(dx, dy);
    if (d > 520) continue;
    const approachCos = (vx * dx + vy * dy) / (spd * Math.max(1, d));
    if (approachCos < 0.45) continue;
    if (d < bestDist) {
      bestDist = d;
      best = f;
    }
  }
  return best;
}

// 3. 磐石（純重盾前排）
//    - 最高優先：若場上有其他存活隊友正在蓄力（如大錘蓄力），立即移動至「蓄力者與最近威脅之間」舉盾掩護
//    - 維持隊伍與 Boss 之間的正面軸線，適中距離主動舉盾朝向脫困 Boss 或最近朝自己飛來的黑羽
//    - Boss 蓄力／前搖且 E 技「破勢盾震」就緒時，帶短暫延遲嘗試靠近並施放打斷
//    - 紅圈時緩慢評估橫移避難，但舉盾移速只有 60%，不一定每次躲掉
function _panshiShieldGuardAI(op, dt, world) {
  // 若磐石本人自己正由大錘 AI／手動持錘接管或正在蓄力，不與大錘／蓄力邏輯衝突
  if (world.isHammerHolderAI?.(op) || world.isManualHammerWielder?.(op) || _isAllyCharging(op, world)) {
    return { x: 0, y: 0 };
  }

  const turnRate = AI_TUNING.aimTurnRate.panshi;
  const incomingFeather = _findNearestIncomingFeather(op, world);

  // === 最高優先：掩護蓄力中的隊友（覆蓋一般巡邏／跟隨／其他非蓄力隊友） ===
  const guardTask = _findChargingAllyToGuard(op, world);
  if (guardTask) {
    const { ally, threat, threatDist } = guardTask;
    op.aiIntent = 'guard_charging_ally';
    let guardX;
    let guardY;
    let faceAngle;

    if (threat) {
      const tx = (threat.x - ally.x) / Math.max(1, threatDist);
      const ty = (threat.y - ally.y) / Math.max(1, threatDist);
      // 與蓄力者保持 36–54px 安全保護間距（不擠開或卡住蓄力者）
      const guardDist = Math.max(36, Math.min(54, Math.min(44, threatDist * 0.55)));
      guardX = ally.x + tx * guardDist;
      guardY = ally.y + ty * guardDist;
      faceAngle = Math.atan2(threat.y - op.y, threat.x - op.x);
    } else {
      const ang = ally.aimAngle ?? -Math.PI / 2;
      guardX = ally.x + Math.cos(ang) * 44;
      guardY = ally.y + Math.sin(ang) * 44;
      faceAngle = ang;
    }

    if (incomingFeather) {
      faceAngle = Math.atan2(-incomingFeather.vy, -incomingFeather.vx);
      _turnToward(op, faceAngle, turnRate * 2.2, dt);
    } else {
      _turnToward(op, faceAngle, turnRate * 1.4, dt);
    }
    op.shieldRaised = true;

    // 若磐石 → guardPos 直線穿過蓄力隊友碰撞半徑，先沿外圓切線繞側邊一拍，再切進正面保護位
    let steerX = guardX;
    let steerY = guardY;
    const segX = guardX - op.x;
    const segY = guardY - op.y;
    const segLenSq = segX * segX + segY * segY;
    if (segLenSq > 1) {
      const tProj = Math.max(0, Math.min(1, ((ally.x - op.x) * segX + (ally.y - op.y) * segY) / segLenSq));
      const nearX = op.x + segX * tProj;
      const nearY = op.y + segY * tProj;
      const dToAlly = Math.hypot(nearX - ally.x, nearY - ally.y);
      const clearR = (op.radius || 15) + (ally.radius || 14) + 12;
      if (dToAlly < clearR) {
        const toOpX = op.x - ally.x;
        const toOpY = op.y - ally.y;
        const toOpLen = Math.max(1, Math.hypot(toOpX, toOpY));
        const ux = toOpX / toOpLen;
        const uy = toOpY / toOpLen;
        const tan1X = -uy;
        const tan1Y = ux;
        const tan2X = uy;
        const tan2Y = -ux;
        const side1D = dist(ally.x + tan1X * clearR, ally.y + tan1Y * clearR, guardX, guardY);
        const side2D = dist(ally.x + tan2X * clearR, ally.y + tan2Y * clearR, guardX, guardY);
        let chosenX;
        let chosenY;
        if (Math.abs(side1D - side2D) < 2) {
          const sign = (op.aiStrafeDir || 1) >= 0 ? 1 : -1;
          chosenX = tan1X * sign;
          chosenY = tan1Y * sign;
        } else if (side1D < side2D) {
          chosenX = tan1X;
          chosenY = tan1Y;
        } else {
          chosenX = tan2X;
          chosenY = tan2Y;
        }
        const orbitR = clearR + 10;
        steerX = ally.x + (ux * 0.25 + chosenX * 0.97) * orbitR;
        steerY = ally.y + (uy * 0.25 + chosenY * 0.97) * orbitR;
      }
    }

    const st = _steerToward(op, steerX, steerY);
    if (st.dist > 10) {
      return { x: st.x, y: st.y };
    }
    return { x: 0, y: 0 };
  }

  const boss = world.getBoss();
  const bossFreedActive = Boolean(boss && !boss.invulnerable && !boss.dead && !boss.captured);
  const altarTarget = world.getAltarTarget?.(op);
  const jiaozi = world.getOperativeById?.('jiaozi');
  const leiming = world.getOperativeById?.('leiming');
  const activeOp = world.getActiveOperative?.();

  const vip = jiaozi && jiaozi.isCapturing
    ? jiaozi
    : leiming && leiming.status === 'alive' && leiming !== op
    ? leiming
    : activeOp || op;

  // 自然決策節奏更新目標（脫困 Boss 存活時優先鎖定 Boss，避免側身對小兵吃滿黑羽）
  if (
    bossFreedActive ||
    op.aiDecisionTimer <= 0 ||
    !op.aiCachedTarget ||
    op.aiCachedTarget.dead ||
    op.aiCachedTarget.destroyed
  ) {
    op.aiDecisionTimer = _randRange(AI_TUNING.decisionMin, AI_TUNING.decisionMax) * Math.max(0.2, AI_TUNING.reactionDelayScale ?? 1.0);
    op.aiCachedTarget = (bossFreedActive ? boss : altarTarget) || _findNearestVisibleMinion(op, world, 280) || boss;
  }

  const target = (bossFreedActive ? boss : op.aiCachedTarget) || boss;
  if (!target) return { x: 0, y: 0 };

  const dTarget = Math.max(1, dist(op.x, op.y, target.x, target.y));
  const hasLos = !segmentHitsWall(op.x, op.y, target.x, target.y);
  const isCharging = target === boss && _getBossChargeState(boss, world);

  // 舉盾朝向：若有朝自己飛來的黑羽，立即正面對準黑羽來向；否則面對脫困 Boss／目標
  if (incomingFeather) {
    const featherFace = Math.atan2(-incomingFeather.vy, -incomingFeather.vx);
    _turnToward(op, featherFace, turnRate * 2.2, dt);
  } else {
    const faceRate = op.shieldRaised || isCharging || bossFreedActive ? turnRate * 1.45 : turnRate;
    _turnToward(op, Math.atan2(target.y - op.y, target.x - op.x), faceRate, dt);
  }

  const aoeThreat = _getActiveAoeThreat(op, world);
  const ripple = _getSanityRippleScore(op, world);
  const rng = op.pulseRange ?? 140;

  // Utility 評分：support_interrupt / evade_aoe / cover_ally / keep_distance
  const canTryInterrupt = isCharging && op.skillCd <= 0 && hasLos && dTarget <= rng + 100;
  const scores = {
    support_interrupt: canTryInterrupt ? 1.45 : 0,
    evade_aoe: aoeThreat && aoeThreat.reacted ? 1.25 : 0,
    cover_ally: 0.92,
    keep_distance: dTarget < 64 ? 0.85 : 0.40,
  };
  const intent = _pickBestUtilityIntent(op, scores);

  // 蓄力打斷邏輯（延續 0ab9c15 略弱於玩家的延遲反應）
  if (canTryInterrupt) {
    if (dTarget <= rng + boss.radius - 10) {
      op.aiInterruptDelay += dt;
      if (op.aiInterruptDelay >= op.aiInterruptTargetDelay) {
        op.aiInterruptDelay = 0;
        op.aiInterruptTargetDelay = _randRange(0.38, 0.52) * Math.max(0.2, AI_TUNING.reactionDelayScale ?? 1.0);
        executeSkill(op, boss.x, boss.y, world);
      }
    } else if (intent === 'support_interrupt') {
      op.shieldRaised = Boolean(incomingFeather);
      const st = _steerToward(op, boss.x, boss.y);
      return _blendWithSpacing(op, st.x, st.y, world, 0.4);
    }
  } else {
    op.aiInterruptDelay = 0;
  }

  // 紅圈緩慢評估橫移（舉盾時 60% 移速，刻意不收盾、不滑步，因此不一定每次都能躲掉）
  if (intent === 'evade_aoe' && aoeThreat && aoeThreat.reacted) {
    op.shieldRaised = Boolean(incomingFeather) || (hasLos && (isCharging || dTarget <= 260));
    const away = _awayFromZone(op, aoeThreat.zone);
    // 帶輕微側向成分維持正面盾線
    const lx = -away.y * 0.25 * op.aiStrafeDir;
    const ly = away.x * 0.25 * op.aiStrafeDir;
    const n = _normalizeVec(away.x + lx, away.y + ly);
    return _blendWithSpacing(op, n.x, n.y, world, 0.35);
  }

  // 計算「隊伍 VIP 與 Boss 之間」正面卡位點
  const vDist = Math.max(1, dist(target.x, target.y, vip.x, vip.y));
  let guardX = target.x - ((target.x - vip.x) / vDist) * 86;
  let guardY = target.y - ((target.y - vip.y) / vDist) * 86;
  if (jiaozi && jiaozi.isCapturing) {
    guardX = jiaozi.x + (target.x - jiaozi.x) * 0.45;
    guardY = jiaozi.y + (target.y - jiaozi.y) * 0.45;
  }

  const st = _steerToward(op, guardX, guardY);
  const shouldRaise = Boolean(incomingFeather) || (hasLos && (isCharging || bossFreedActive || dTarget <= 250 || st.dist <= 46));
  op.shieldRaised = shouldRaise;

  let mx = 0;
  let my = 0;
  if (st.dist > 18) {
    mx = st.x;
    my = st.y;
  } else if (dTarget < 64) {
    const away = _normalizeVec(op.x - target.x, op.y - target.y);
    mx = away.x * 0.5;
    my = away.y * 0.5;
  }

  if (ripple.score > 0.01) {
    mx += ripple.dx * ripple.score * 0.5;
    my += ripple.dy * ripple.score * 0.5;
  }

  const n = _normalizeVec(mx, my);
  return _blendWithSpacing(op, n.x, n.y, world, 0.72);
}

// 4. 餃子（近戰戰士體質・免疫精神）
//    - 若持有大錘（isHammerHolderAI 為真），立即跳過戰士 AI，禁止雙 AI 疊加速度
//    - 空手時在近戰範圍內使用三連重拳清怪；小兵逼近隊友或脫困 Boss 位於衝撞距離且 E 就緒時，主動施放鐵肩衝撞解圍
//    - 完全無視理智波紋躲避權重（母體植入體免疫精神攻擊）；絕不空手攻擊 Stage 01 祭壇或休眠 Boss
function _jiaoziFlankFinisherAI(op, dt, world) {
  // 若目前正由關卡的破城大錘 AI 接管移動與蓄力，或正在鐵肩衝撞中，避免重複疊加移動速度
  if (world.isHammerHolderAI?.(op) || (op.shoulderBashTimer || 0) > 0) {
    return { x: 0, y: 0 };
  }

  const cfg = JIAOZI_BRUISER_CONFIG;
  const boss = world.getBoss();
  const bossFreed = Boolean(
    boss && !boss.dead && !boss.captured && !boss.dormant && !boss.invulnerable && !world.canCaptureBoss(boss)
  );
  const panshi = world.getOperativeById?.('panshi');
  const activeOp = world.getActiveOperative?.();
  const aliveAllies = (world.getAliveOperatives?.() || []).filter((a) => a && a !== op);
  const turnRate = AI_TUNING.aimTurnRate.jiaozi;

  const aoeThreat = _getActiveAoeThreat(op, world);
  // 餃子完全免疫精神 → 明確忽略理智波紋躲避權重

  // 尋找逼近隊友的小兵（解圍優先）與最近可視小兵
  const minions = world.getMinions?.() || [];
  let peelMinion = null;
  let peelBestD = Infinity;
  let nearestMinion = null;
  let nearestMinionD = Infinity;
  for (const m of minions) {
    if (!m || m.dead) continue;
    const dSelf = dist(op.x, op.y, m.x, m.y);
    if (dSelf < 320 && !segmentHitsWall(op.x, op.y, m.x, m.y)) {
      if (dSelf < nearestMinionD) {
        nearestMinionD = dSelf;
        nearestMinion = m;
      }
      const threateningAlly = aliveAllies.some((ally) => dist(ally.x, ally.y, m.x, m.y) <= 130);
      if (threateningAlly && dSelf < peelBestD) {
        peelBestD = dSelf;
        peelMinion = m;
      }
    }
  }

  const targetMinion = peelMinion || nearestMinion;
  const dMinion = targetMinion ? dist(op.x, op.y, targetMinion.x, targetMinion.y) : Infinity;
  const dBoss = bossFreed ? dist(op.x, op.y, boss.x, boss.y) : Infinity;
  const hasBossLos = bossFreed ? !segmentHitsWall(op.x, op.y, boss.x, boss.y) : false;

  // 紅圈時適時拉開（仍略慢於玩家手動反應）
  if (aoeThreat && aoeThreat.reacted) {
    const away = _awayFromZone(op, aoeThreat.zone);
    if (bossFreed) _turnToward(op, Math.atan2(boss.y - op.y, boss.x - op.x), turnRate, dt);
    return _blendWithSpacing(op, away.x, away.y, world, 0.45);
  }

  // 1) 小兵逼近隊友且 E 冷卻就緒 → 主動施放鐵肩衝撞解圍
  const bashMaxRange = cfg.bashDistance + 24;
  if (peelMinion && op.skillCd <= 0 && peelBestD <= bashMaxRange + (peelMinion.radius || 12)) {
    _turnToward(op, Math.atan2(peelMinion.y - op.y, peelMinion.x - op.x), turnRate * 1.4, dt);
    if (executeSkill(op, peelMinion.x, peelMinion.y, world)) {
      return { x: 0, y: 0 };
    }
  }

  // 2) 空手近戰清怪：範圍內施放三連重拳，否則主動貼近清怪
  if (targetMinion && (peelMinion || dMinion <= 230 || !bossFreed)) {
    _turnToward(op, Math.atan2(targetMinion.y - op.y, targetMinion.x - op.x), turnRate * 1.2, dt);
    const punchRange = cfg.comboReach + (targetMinion.radius || 12) + 6;
    if (dMinion <= punchRange) {
      if (op.attackCd <= 0) {
        executePrimaryAttack(op, targetMinion.x, targetMinion.y, world);
      }
      return { x: 0, y: 0 };
    }
    const st = _steerToward(op, targetMinion.x, targetMinion.y);
    return _blendWithSpacing(op, st.x, st.y, world, 0.45);
  }

  // 3) 脫困 Boss 戰：衝撞距離且 E 就緒時主動鐵肩衝撞嘲諷掩護隊友；近戰範圍內打三連重拳
  if (bossFreed) {
    _turnToward(op, Math.atan2(boss.y - op.y, boss.x - op.x), turnRate * 1.15, dt);
    if (
      op.skillCd <= 0 &&
      hasBossLos &&
      dBoss >= 50 &&
      dBoss <= cfg.bashDistance + boss.radius + 22
    ) {
      if (executeSkill(op, boss.x, boss.y, world)) {
        return { x: 0, y: 0 };
      }
    }
    const bossPunchRange = cfg.comboReach + boss.radius + 8;
    if (dBoss <= bossPunchRange && hasBossLos) {
      if (op.attackCd <= 0) {
        executePrimaryAttack(op, boss.x, boss.y, world);
      }
      return _blendWithSpacing(op, 0, 0, world, 0.35);
    }
    const st = _steerToward(op, boss.x, boss.y);
    return _blendWithSpacing(op, st.x, st.y, world, 0.55);
  }

  // 4) 無小兵且 Boss 尚未脫困（空手護衛狀態）：跟隨隊伍側翼掩護，不碰祭壇
  const anchor = panshi && panshi.status === 'alive' ? panshi : activeOp || op;
  const sideAngle = (anchor.aimAngle ?? -Math.PI / 2) + Math.PI * 0.5 * (op.aiStrafeDir || 1);
  const flankX = anchor.x + Math.cos(sideAngle) * AI_TUNING.spacingIdeal;
  const flankY = anchor.y + Math.sin(sideAngle) * AI_TUNING.spacingIdeal;
  _turnToward(op, anchor.aimAngle ?? -Math.PI / 2, turnRate, dt);

  const st = _steerToward(op, flankX, flankY);
  if (st.dist > 18) {
    return _blendWithSpacing(op, st.x, st.y, world, 0.8);
  }
  return _blendWithSpacing(op, 0, 0, world, 0.8);
}
