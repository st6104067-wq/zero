// 獨立角色 AI 行為模組（與關卡規則完全解耦）
// - recon   ：保命撤離型（拉開距離、邊退邊點射掩護，優先跟隨玩家往入口撤離點移動）
// - leiming ：安全距離輸出型（中遠距游走，控場集中輸出，貼近自動後撤）
// - panshi  ：卡位保護型（站異常體與後排隊友之間舉盾，蓄力或近身自動閃光盾擊斷招）
// - jiaozi  ：冷靜待命型（平時磐石側後方待命，僅在眩暈／硬直或隊友 100px 內被逼近時出手，打完立刻拉開）

import { dist } from './config.js';
import { EXTRACTION_POINT, getSteerPoint, segmentHitsWall } from './map.js';
import { executePrimaryAttack, executeSkill, triggerDash } from './character_combat.js';

export function computeOperativeAI(op, dt, world) {
  op.aiStrafeTimer -= dt;
  if (op.aiStrafeTimer <= 0) {
    op.aiStrafeTimer = 1.5 + Math.random() * 1.1;
    op.aiStrafeDir *= -1;
  }

  // 共用：遇異常體撲擊前搖紅線優先側向滑步閃避
  const boss = world.getExposedBoss();
  if (boss && boss.state === 'telegraph' && op.archetype !== 'panshi') {
    const dodge = _checkPounceDodge(op, boss, world);
    if (dodge) return dodge;
  }

  switch (op.archetype) {
    case 'recon':
      return _reconRetreatAI(op, dt, world);
    case 'leiming':
      return _leimingRangedAI(op, dt, world);
    case 'panshi':
      return _panshiShieldGuardAI(op, dt, world);
    case 'jiaozi':
      return _jiaoziCalmFinisherAI(op, dt, world);
    default:
      return { x: 0, y: 0 };
  }
}

function _checkPounceDodge(op, boss, world) {
  const dx = boss.pounceDx;
  const dy = boss.pounceDy;
  const relX = op.x - boss.x;
  const relY = op.y - boss.y;
  const proj = relX * dx + relY * dy;
  const perp = relX * -dy + relY * dx;
  if (proj > -10 && proj < 300 && Math.abs(perp) < 70) {
    const side = perp >= 0 ? 1 : -1;
    const sx = -dy * side;
    const sy = dx * side;
    if (op.dashCd <= 0) triggerDash(op, sx, sy, world);
    op.aimAngle = Math.atan2(boss.y - op.y, boss.x - op.x);
    return { x: sx, y: sy };
  }
  return null;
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

// 1. 一隊偵察兵（保命撤離型）：
//    - 尚未發現異常體：主動戰術推進／偵察鄰近隔間，遇紅小怪邊退邊點射交戰（絕不開局發呆）
//    - 發現異常體後：自動拉開距離、邊退邊點射掩護，並撤回入口撤離區完成各自 1 秒撤離
const RECON_PATROL_WAYPOINTS = [
  { x: 430, y: 318 }, // 1 號副位：中央走廊北側前探
  { x: 450, y: 442 }, // 2 號副位：中央走廊南側前探
  { x: 244, y: 185 }, // A-01 門口偵察
  { x: 636, y: 185 }, // A-02 門口偵察
  { x: 288, y: 558 }, // B-01 門口偵察
  { x: 850, y: 380 }, // 東側走廊
];

function _reconRetreatAI(op, dt, world) {
  const activeOp = world.getActiveOperative();
  const boss = world.getExposedBoss();
  const nearMinion = _findNearestVisibleMinion(op, world, 330);

  if (!boss) {
    // 若視線內有紅小怪，邊拉開安全距離邊射擊交戰
    if (nearMinion) {
      op.aimAngle = Math.atan2(nearMinion.y - op.y, nearMinion.x - op.x);
      if (Math.random() < dt * 5.2) executePrimaryAttack(op, nearMinion.x, nearMinion.y, world);
      const md = Math.max(1, dist(op.x, op.y, nearMinion.x, nearMinion.y));
      if (md < 185) {
        return { x: (op.x - nearMinion.x) / md, y: (op.y - nearMinion.y) / md };
      }
      const nx = (nearMinion.x - op.x) / md;
      const ny = (nearMinion.y - op.y) / md;
      return { x: -ny * 0.55 * op.aiStrafeDir, y: nx * 0.55 * op.aiStrafeDir };
    }

    // 決定偵察目標：若玩家還在入口附近，AI 主動沿走廊向前探索並進入鄰近隔間；若玩家已在推進，則以楔形側翼跟進
    const playerStillAtEntry = activeOp && dist(activeOp.x, activeOp.y, EXTRACTION_POINT.x, EXTRACTION_POINT.y) < 115;
    let targetPt;

    if (playerStillAtEntry || !activeOp || activeOp === op) {
      const waypoints = world.getReconWaypoints?.() || RECON_PATROL_WAYPOINTS;
      if (!op.reconWaypointIdx && op.reconWaypointIdx !== 0) {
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

    const steer = getSteerPoint(op.x, op.y, targetPt.x, targetPt.y);
    const sd = Math.max(1, dist(op.x, op.y, steer.x, steer.y));
    const mx = (steer.x - op.x) / sd;
    const my = (steer.y - op.y) / sd;
    // 移動時保持警戒朝向推進方向，微幅左右掃視
    op.aimAngle = Math.atan2(my, mx) + Math.sin(op.aiStrafeTimer * 2.2) * 0.25 * op.aiStrafeDir;
    return sd > 12 ? { x: mx, y: my } : { x: 0, y: 0 };
  }

  // 已發現異常體：撤回左側入口撤離區並停留在圈內完成個人獨立 1 秒撤離
  const dExit = dist(op.x, op.y, EXTRACTION_POINT.x, EXTRACTION_POINT.y);
  const dBoss = Math.max(1, dist(op.x, op.y, boss.x, boss.y));
  const hasLosBoss = !segmentHitsWall(op.x, op.y, boss.x, boss.y);

  // 邊退邊點射掩護（優先瞄準異常體前搖或靠近紅小怪）
  if (hasLosBoss) {
    op.aimAngle = Math.atan2(boss.y - op.y, boss.x - op.x);
    const shootRate = boss.state === 'telegraph' ? 7.5 : 3.4;
    if (Math.random() < dt * shootRate) {
      executePrimaryAttack(op, boss.x, boss.y, world);
    }
  } else if (nearMinion) {
    op.aimAngle = Math.atan2(nearMinion.y - op.y, nearMinion.x - op.x);
    if (Math.random() < dt * 4.8) executePrimaryAttack(op, nearMinion.x, nearMinion.y, world);
  }

  // 已經到達入口撤離區內 → 停下警戒並累積個人 1.0s 撤離計時
  if (dExit <= EXTRACTION_POINT.radius - 10) {
    return { x: 0, y: 0 };
  }

  const steer = getSteerPoint(op.x, op.y, EXTRACTION_POINT.x, EXTRACTION_POINT.y);
  const sd = Math.max(1, dist(op.x, op.y, steer.x, steer.y));
  let mx = (steer.x - op.x) / sd;
  let my = (steer.y - op.y) / sd;

  // 若異常體貼近 < 210px，兼顧反向拉開躲避
  if (dBoss < 210 || op.evadeTimer > 0) {
    mx = mx * 0.72 + ((op.x - boss.x) / dBoss) * 0.65;
    my = my * 0.72 + ((op.y - boss.y) / dBoss) * 0.65;
  }

  const len = Math.hypot(mx, my);
  return len > 0.05 ? { x: mx / len, y: my / len } : { x: 0, y: 0 };
}

// 2. 雷鳴（安全距離輸出型）：維持中遠距游走，控場集中輸出，貼近自動後撤
function _leimingRangedAI(op, dt, world) {
  // 若關卡要求先破壞祭壇（墮天使無敵），二隊 AI 優先掩護隊伍向目前祭壇推進
  const boss = world.getBoss();
  const altarTarget = world.getAltarTarget?.(op);
  const nearMinion = _findNearestVisibleMinion(op, world, 310);
  const holdFireOnBoss = Boolean(boss && (world.canCaptureBoss(boss) || boss.invulnerable));
  const target = nearMinion || (boss && !boss.invulnerable ? boss : altarTarget || boss);
  if (!target) return { x: 0, y: 0 };

  const d = Math.max(1, dist(op.x, op.y, target.x, target.y));
  const hasLos = !segmentHitsWall(op.x, op.y, target.x, target.y);
  op.aimAngle = Math.atan2(target.y - op.y, target.x - op.x);

  if (!hasLos) {
    const steer = getSteerPoint(op.x, op.y, target.x, target.y);
    const sd = Math.max(1, dist(op.x, op.y, steer.x, steer.y));
    return { x: (steer.x - op.x) / sd, y: (steer.y - op.y) / sd };
  }

  const nx = (target.x - op.x) / d;
  const ny = (target.y - op.y) / d;
  let mx = 0;
  let my = 0;

  // 貼近（< 225px）自動後撤拉開安全距離
  if (d < 225) {
    mx -= nx * 1.1;
    my -= ny * 1.1;
  } else if (d > 345) {
    mx += nx * 0.7;
    my += ny * 0.7;
  }
  mx += -ny * 0.65 * op.aiStrafeDir;
  my += nx * 0.65 * op.aiStrafeDir;

  // 目標眩暈／控場時集中火力輸出並可開啟超載
  const isControlled = Boolean(boss && (boss.stunTimer > 0 || boss.blindTimer > 0 || boss.pinnedTimer > 0));
  if (!(target === boss && holdFireOnBoss) && target !== altarTarget) {
    if (isControlled && op.skillCd <= 0) {
      executeSkill(op, target.x, target.y, world);
    }
    const fireProb = isControlled ? 9.5 : 5.2;
    if (Math.random() < dt * fireProb) {
      executePrimaryAttack(op, target.x, target.y, world);
    }
  } else if (nearMinion && Math.random() < dt * 4.5) {
    executePrimaryAttack(op, nearMinion.x, nearMinion.y, world);
  }

  const len = Math.hypot(mx, my);
  return len > 0.01 ? { x: mx / len, y: my / len } : { x: 0, y: 0 };
}

// 3. 磐石（純重盾前排）：視距離切換舉盾站在隊伍與 Boss 之間，Boss 蓄力且 E 就緒時偶爾接近打斷
function _panshiShieldGuardAI(op, dt, world) {
  const boss = world.getBoss();
  const altarTarget = world.getAltarTarget?.(op);
  const jiaozi = world.getOperativeById('jiaozi');
  const leiming = world.getOperativeById('leiming');
  const activeOp = world.getActiveOperative();

  // 優先保護正在收容讀條的餃子，其次保護雷鳴或主控
  const vip = jiaozi && jiaozi.isCapturing
    ? jiaozi
    : leiming && leiming.status === 'alive' && leiming !== op
    ? leiming
    : activeOp;

  const target = (boss && !boss.invulnerable ? boss : altarTarget) || _findNearestVisibleMinion(op, world, 280) || boss;
  if (!target) return { x: 0, y: 0 };

  const dTarget = Math.max(1, dist(op.x, op.y, target.x, target.y));
  op.aimAngle = Math.atan2(target.y - op.y, target.x - op.x);

  const isCharging =
    target === boss && (boss.state === 'telegraph' || boss.state === 'pouncing' || Boolean(world.isBossCharging?.()));

  // Boss 蓄力且 E 技就緒、無隔牆阻擋時偶爾嘗試打斷（反應略慢於玩家）
  if (isCharging && op.skillCd <= 0 && !segmentHitsWall(op.x, op.y, boss.x, boss.y)) {
    const rng = op.pulseRange ?? 140;
    if (dTarget <= rng + boss.radius - 10) {
      op.aiInterruptDelay = (op.aiInterruptDelay || 0) + dt;
      if (op.aiInterruptDelay >= 0.38) {
        op.aiInterruptDelay = 0;
        executeSkill(op, boss.x, boss.y, world);
      }
    } else if (dTarget <= rng + 90) {
      op.shieldRaised = false;
      const steerC = getSteerPoint(op.x, op.y, boss.x, boss.y);
      const cd = Math.max(1, dist(op.x, op.y, steerC.x, steerC.y));
      return { x: (steerC.x - op.x) / cd, y: (steerC.y - op.y) / cd };
    }
  } else {
    op.aiInterruptDelay = 0;
  }

  // 站在「異常體與後排隊友」之間的卡位座標
  const vDist = Math.max(1, dist(target.x, target.y, vip.x, vip.y));
  let guardX = target.x - ((target.x - vip.x) / vDist) * 78;
  let guardY = target.y - ((target.y - vip.y) / vDist) * 78;
  if (jiaozi && jiaozi.isCapturing) {
    guardX = jiaozi.x + (target.x - jiaozi.x) * 0.45;
    guardY = jiaozi.y + (target.y - jiaozi.y) * 0.45;
  }

  const steer = getSteerPoint(op.x, op.y, guardX, guardY);
  const gd = dist(op.x, op.y, steer.x, steer.y);

  // 距離過遠需快速補位時暫收盾，進入威脅範圍或 Boss 蓄力時主動舉盾（不連續近戰揮砍）
  const shouldRaise = isCharging || dTarget <= 230 || gd <= 42;
  op.shieldRaised = shouldRaise && !segmentHitsWall(op.x, op.y, target.x, target.y);

  if (gd > 16) {
    return { x: (steer.x - op.x) / gd, y: (steer.y - op.y) / gd };
  }
  return { x: 0, y: 0 };
}

// 4. 餃子（冷靜待命型）：嚴禁無腦貼臉追打！
//    平時在磐石側後方游走待命；僅在「眩暈／大硬直」或「異常體逼近隊友至 100px 內」時出手，打完立刻拉開
function _jiaoziCalmFinisherAI(op, dt, world) {
  const boss = world.getBoss();
  const panshi = world.getOperativeById('panshi');
  const activeOp = world.getActiveOperative();

  // 打完重擊後的強制拉開期
  if (op.postStrikeRetreatTimer > 0 && boss) {
    const d = Math.max(1, dist(op.x, op.y, boss.x, boss.y));
    op.aimAngle = Math.atan2(boss.y - op.y, boss.x - op.x);
    return { x: (op.x - boss.x) / d, y: (op.y - boss.y) / d };
  }

  // 判斷是否滿足出手窗口：1) 祭壇尚未倒下且在場內（砸祭壇 I/II/III）；2) 眩暈／大硬直／致盲；3) 異常體逼近任一隊友至 105px 內
  const altarTarget = world.getAltarTarget?.(op);
  if (altarTarget && op.attackCd <= 0 && boss?.invulnerable) {
    const ad = dist(op.x, op.y, altarTarget.x, altarTarget.y);
    op.aimAngle = Math.atan2(altarTarget.y - op.y, altarTarget.x - op.x);
    if (ad <= op.meleeReach + altarTarget.radius + 14 && !segmentHitsWall(op.x, op.y, altarTarget.x, altarTarget.y)) {
      executePrimaryAttack(op, altarTarget.x, altarTarget.y, world);
      return { x: 0, y: 0 };
    }
  }

  let shouldStrike = false;
  if (boss && !boss.invulnerable && op.attackCd <= 0 && !world.canCaptureBoss(boss)) {
    const bigWindow = boss.stunTimer > 0 || boss.blindTimer > 0 || boss.state === 'stunned';
    const threateningAlly = world.getAliveOperatives().some(
      (ally) => ally !== op && dist(ally.x, ally.y, boss.x, boss.y) <= 105
    );
    shouldStrike = bigWindow || threateningAlly;
  }

  if (shouldStrike && boss) {
    const d = dist(op.x, op.y, boss.x, boss.y);
    op.aimAngle = Math.atan2(boss.y - op.y, boss.x - op.x);
    if (d <= op.lungeDist + op.meleeReach + 10 && !segmentHitsWall(op.x, op.y, boss.x, boss.y)) {
      executePrimaryAttack(op, boss.x, boss.y, world);
      return { x: 0, y: 0 };
    }
    const steer = getSteerPoint(op.x, op.y, boss.x, boss.y);
    const sd = Math.max(1, dist(op.x, op.y, steer.x, steer.y));
    return { x: (steer.x - op.x) / sd, y: (steer.y - op.y) / sd };
  }

  // 平時冷靜待命：停在磐石側後方（若磐石陣亡則在主控側後方）
  const anchor = panshi && panshi.status === 'alive' ? panshi : activeOp;
  const sideAngle = anchor.aimAngle + Math.PI + op.aiStrafeDir * 0.72;
  const waitX = anchor.x + Math.cos(sideAngle) * 76;
  const waitY = anchor.y + Math.sin(sideAngle) * 76;
  const steer = getSteerPoint(op.x, op.y, waitX, waitY);
  const wd = dist(op.x, op.y, steer.x, steer.y);

  if (boss) op.aimAngle = Math.atan2(boss.y - op.y, boss.x - op.x);
  else op.aimAngle = anchor.aimAngle;

  if (wd > 18) {
    return { x: (steer.x - op.x) / wd, y: (steer.y - op.y) / wd };
  }
  return { x: 0, y: 0 };
}
