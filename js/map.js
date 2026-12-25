// 多隔間暗夜建築平面圖（Blueprint）、碰撞滑動、視線光錐與穿門尋路模組

export const WORLD_WIDTH = 1280;
export const WORLD_HEIGHT = 760;
export let ACTIVE_WORLD_WIDTH = WORLD_WIDTH;
export let ACTIVE_WORLD_HEIGHT = WORLD_HEIGHT;
export let ACTIVE_PLAY_BOUNDS = {
  minX: 46,
  maxX: WORLD_WIDTH - 46,
  minY: 46,
  maxY: WORLD_HEIGHT - 46,
};
export const EXTRACTION_POINT = { x: 108, y: 380, radius: 46 };

const DEFAULT_EXTRACTION_POINT = { x: 108, y: 380, radius: 46 };
const T = 14; // 雙層建築牆厚度

// 建築外牆與隔間牆體（中央貫通寬敞走廊 y: 268..492，所有出入口寬度 >= 116px）
export let WALLS = [
  // 外圍邊界牆
  { x: 24, y: 24, w: WORLD_WIDTH - 48, h: T }, // 上外牆
  { x: 24, y: WORLD_HEIGHT - 24 - T, w: WORLD_WIDTH - 48, h: T }, // 下外牆
  { x: 24, y: 24, w: T, h: WORLD_HEIGHT - 48 }, // 左外牆
  { x: WORLD_WIDTH - 24 - T, y: 24, w: T, h: WORLD_HEIGHT - 48 }, // 右外牆

  // 上排隔間垂直牆（分出：左上室 / 中上室 / 右上室）
  { x: 420, y: 24, w: T, h: 244 },
  { x: 846, y: 24, w: T, h: 244 },

  // 上排隔間橫向門牆（保留寬敞門口 x:180..308, 560..692, 976..1108）
  { x: 24, y: 254, w: 156, h: T },
  { x: 308, y: 254, w: 252, h: T },
  { x: 692, y: 254, w: 284, h: T },
  { x: 1108, y: 254, w: 148, h: T },

  // 下排隔間垂直牆（分出：左下室 / 右下大廳）
  { x: 560, y: 492, w: T, h: 244 },

  // 下排隔間橫向門牆（保留寬敞門口 x:220..356, 800..948）
  { x: 24, y: 492, w: 196, h: T },
  { x: 356, y: 492, w: 320, h: T }, // x: 356..676
  { x: 676, y: 492, w: 124, h: T }, // 延續至 x: 800
  { x: 948, y: 492, w: 308, h: T },

  // 中央走廊戰術低矮掩體柱（增加視線遮蔽與破門層次）
  { x: 632, y: 348, w: 16, h: 64 },
];

// 建築房間區域與地面標註（供平面圖渲染使用）
export let ROOMS = [
  { id: 'upper_left', label: 'A-01 // 辦公隔離區', x: 38, y: 38, w: 382, h: 216, tint: 'rgba(13, 19, 28, 0.55)', tile: 'grid' },
  { id: 'upper_mid', label: 'A-02 // 檔案室', x: 434, y: 38, w: 412, h: 216, tint: 'rgba(15, 22, 32, 0.48)', tile: 'stripe' },
  { id: 'upper_right', label: 'A-03 // 茶水監控區', x: 860, y: 38, w: 382, h: 216, tint: 'rgba(16, 20, 29, 0.56)', tile: 'grid' },
  { id: 'corridor', label: 'SECTOR-00 // 主幹走廊', x: 38, y: 268, w: 1204, h: 224, tint: 'rgba(22, 29, 39, 0.25)', tile: 'corridor' },
  { id: 'lower_left', label: 'B-01 // 準備區', x: 38, y: 506, w: 522, h: 216, tint: 'rgba(28, 22, 18, 0.42)', tile: 'wood' },
  { id: 'lower_right', label: 'B-02 // 高危收容廳', x: 574, y: 506, w: 668, h: 216, tint: 'rgba(18, 20, 30, 0.48)', tile: 'grid' },
];

// 門口座標（供 AI 導航與門檻燈線繪製）
export let DOORWAYS = [
  { x: 244, y: 261, w: 128, h: 14, orient: 'h', room: 'upper_left' },
  { x: 626, y: 261, w: 132, h: 14, orient: 'h', room: 'upper_mid' },
  { x: 1042, y: 261, w: 132, h: 14, orient: 'h', room: 'upper_right' },
  { x: 288, y: 499, w: 136, h: 14, orient: 'h', room: 'lower_left' },
  { x: 874, y: 499, w: 148, h: 14, orient: 'h', room: 'lower_right' },
];

// 通風口格柵與桌椅等純視覺平面裝飾
export const FLOOR_DECOR = [
  { kind: 'vent', x: 145, y: 432, w: 34, h: 30 },
  { kind: 'vent', x: 746, y: 66, w: 34, h: 30 },
  { kind: 'vent', x: 1126, y: 432, w: 34, h: 30 },
  { kind: 'desk', x: 96, y: 92, w: 94, h: 42 },
  { kind: 'desk', x: 486, y: 106, w: 110, h: 38 },
  { kind: 'desk', x: 1076, y: 94, w: 86, h: 48 },
  { kind: 'crate', x: 484, y: 316, w: 54, h: 34, rot: 0.24 },
  { kind: 'desk', x: 118, y: 586, w: 126, h: 44 },
  { kind: 'vent', x: 688, y: 564, w: 36, h: 30 },
];

// 頂部燈帶點陣座標
export const CEILING_LIGHTS = [
  // 上排走廊頂部暖白點陣
  { x: 120, y: 292, color: '#FDE68A' },
  { x: 244, y: 292, color: '#7DD3FC' },
  { x: 410, y: 292, color: '#FDE68A' },
  { x: 626, y: 292, color: '#7DD3FC' },
  { x: 830, y: 292, color: '#FDE68A' },
  { x: 1042, y: 292, color: '#7DD3FC' },
  { x: 1160, y: 292, color: '#FDE68A' },
  // 房間暗紅警報微燈
  { x: 90, y: 64, color: '#F87171' },
  { x: 468, y: 64, color: '#F87171' },
  { x: 896, y: 64, color: '#F87171' },
  { x: 1196, y: 680, color: '#F87171' },
];

// 圓形對 AABB 牆壁滑動碰撞，回傳是否發生撞牆
export function resolveCircleWallsWithHit(entity, radius) {
  let hit = false;
  for (let pass = 0; pass < 2; pass++) {
    for (const w of WALLS) {
      const closestX = Math.max(w.x, Math.min(entity.x, w.x + w.w));
      const closestY = Math.max(w.y, Math.min(entity.y, w.y + w.h));
      const dx = entity.x - closestX;
      const dy = entity.y - closestY;
      const distSq = dx * dx + dy * dy;

      if (distSq < radius * radius) {
        hit = true;
        if (distSq > 0.0001) {
          const d = Math.sqrt(distSq);
          const push = radius - d;
          entity.x += (dx / d) * push;
          entity.y += (dy / d) * push;
        } else {
          const left = Math.abs(entity.x - w.x);
          const right = Math.abs(w.x + w.w - entity.x);
          const top = Math.abs(entity.y - w.y);
          const bottom = Math.abs(w.y + w.h - entity.y);
          const minEdge = Math.min(left, right, top, bottom);
          if (minEdge === left) entity.x = w.x - radius;
          else if (minEdge === right) entity.x = w.x + w.w + radius;
          else if (minEdge === top) entity.y = w.y - radius;
          else entity.y = w.y + w.h + radius;
        }
      }
    }
  }
  return hit;
}

export function resolveCircleWalls(entity, radius) {
  resolveCircleWallsWithHit(entity, radius);
}

// 分段步進＋分軸滑動，確保高速擊退與滑步絕不穿過薄牆或彈出地圖外
export function moveCircleAlongWalls(entity, dx, dy, radius) {
  const distMove = Math.hypot(dx, dy);
  if (distMove < 0.0001) return;
  const maxStep = Math.max(4, Math.min(radius * 0.5, 6));
  const steps = Math.max(1, Math.ceil(distMove / maxStep));
  const stepX = dx / steps;
  const stepY = dy / steps;
  for (let i = 0; i < steps; i++) {
    if (Math.abs(stepX) > 0.0001) {
      entity.x += stepX;
      resolveCircleWallsWithHit(entity, radius);
    }
    if (Math.abs(stepY) > 0.0001) {
      entity.y += stepY;
      resolveCircleWallsWithHit(entity, radius);
    }
  }
}

// 圓形對「臨時電子封鎖線」線段的實體阻擋
export function resolveCircleBarrier(entity, radius, b) {
  const vx = b.x2 - b.x1;
  const vy = b.y2 - b.y1;
  const lenSq = Math.max(1e-6, vx * vx + vy * vy);
  const t = Math.max(0, Math.min(1, ((entity.x - b.x1) * vx + (entity.y - b.y1) * vy) / lenSq));
  const cx = b.x1 + t * vx;
  const cy = b.y1 + t * vy;
  const dx = entity.x - cx;
  const dy = entity.y - cy;
  const d = Math.hypot(dx, dy);
  const minDist = radius + 6;
  if (d < minDist) {
    if (d > 0.001) {
      const push = minDist - d;
      entity.x += (dx / d) * push;
      entity.y += (dy / d) * push;
    } else {
      const nx = -vy / Math.sqrt(lenSq);
      const ny = vx / Math.sqrt(lenSq);
      entity.x += nx * minDist;
      entity.y += ny * minDist;
    }
    return true;
  }
  return false;
}

// 真實視線判定：目標是否位於至少一名存活幹員的視野光錐或極近身範圍內（且無牆遮擋）
export function isVisibleToSquad(x, y, squad, nearRadius = 74) {
  for (const op of squad.operatives) {
    if (op.status !== 'alive') continue;
    const dx = x - op.x;
    const dy = y - op.y;
    const d = Math.hypot(dx, dy);
    if (d > (op.fovRange || 340) + 18) continue;
    if (segmentHitsWall(op.x, op.y, x, y)) continue;
    if (d <= nearRadius) return true;
    const dot = (dx * Math.cos(op.aimAngle) + dy * Math.sin(op.aimAngle)) / Math.max(1, d);
    if (dot >= Math.cos((op.fovHalf || 0.56) + 0.05)) return true;
  }
  return false;
}

export function pointInWall(x, y, pad = 0) {
  for (const w of WALLS) {
    if (x >= w.x - pad && x <= w.x + w.w + pad && y >= w.y - pad && y <= w.y + w.h + pad) {
      return true;
    }
  }
  return false;
}

// 射線與 AABB 相交（Liang-Barsky 參數 t in [0, 1]）
function rayRectIntersectT(x1, y1, dx, dy, r) {
  let tmin = 0;
  let tmax = 1;

  if (Math.abs(dx) < 1e-8) {
    if (x1 < r.x || x1 > r.x + r.w) return null;
  } else {
    const inv = 1 / dx;
    let t1 = (r.x - x1) * inv;
    let t2 = (r.x + r.w - x1) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  if (Math.abs(dy) < 1e-8) {
    if (y1 < r.y || y1 > r.y + r.h) return null;
  } else {
    const inv = 1 / dy;
    let t1 = (r.y - y1) * inv;
    let t2 = (r.y + r.h - y1) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  return tmin >= 0 && tmin <= 1 ? tmin : null;
}

export function segmentHitsWall(x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  for (const w of WALLS) {
    const t = rayRectIntersectT(x1, y1, dx, dy, w);
    if (t !== null) return true;
  }
  return false;
}

// 計算被牆壁真實遮擋的扇形視野光錐（Cone of Vision）多邊形
export function castVisionPolygon(ox, oy, aimAngle, halfFov, maxDist, steps = 26) {
  const pts = [{ x: ox, y: oy }];
  for (let i = 0; i <= steps; i++) {
    const a = aimAngle - halfFov + (halfFov * 2 * i) / steps;
    const dx = Math.cos(a) * maxDist;
    const dy = Math.sin(a) * maxDist;
    let bestT = 1;
    for (const w of WALLS) {
      const t = rayRectIntersectT(ox, oy, dx, dy, w);
      if (t !== null && t < bestT) bestT = t;
    }
    pts.push({ x: ox + dx * bestT, y: oy + dy * bestT });
  }
  return pts;
}

let _defaultWalls = null;
let _defaultRooms = null;
let _defaultDoorways = null;
let _customGetZone = null;
let _customGetDoorForZone = null;

export function setActiveMap(spec = null) {
  if (!_defaultWalls) {
    _defaultWalls = WALLS.slice();
    _defaultRooms = ROOMS.slice();
    _defaultDoorways = DOORWAYS.slice();
  }
  if (!spec) {
    WALLS = _defaultWalls.slice();
    ROOMS = _defaultRooms.slice();
    DOORWAYS = _defaultDoorways.slice();
    ACTIVE_WORLD_WIDTH = WORLD_WIDTH;
    ACTIVE_WORLD_HEIGHT = WORLD_HEIGHT;
    ACTIVE_PLAY_BOUNDS = {
      minX: 46,
      maxX: WORLD_WIDTH - 46,
      minY: 46,
      maxY: WORLD_HEIGHT - 46,
    };
    Object.assign(EXTRACTION_POINT, DEFAULT_EXTRACTION_POINT);
    _customGetZone = null;
    _customGetDoorForZone = null;
    return;
  }
  WALLS = (spec.walls || _defaultWalls).slice();
  ROOMS = (spec.rooms || _defaultRooms).slice();
  DOORWAYS = (spec.doorways || _defaultDoorways).slice();
  ACTIVE_WORLD_WIDTH = spec.worldWidth || WORLD_WIDTH;
  ACTIVE_WORLD_HEIGHT = spec.worldHeight || WORLD_HEIGHT;
  ACTIVE_PLAY_BOUNDS = spec.playBounds
    ? { ...spec.playBounds }
    : {
        minX: 46,
        maxX: ACTIVE_WORLD_WIDTH - 46,
        minY: 46,
        maxY: ACTIVE_WORLD_HEIGHT - 46,
      };
  if (spec.extractionZone) {
    Object.assign(EXTRACTION_POINT, spec.extractionZone);
  }
  _customGetZone = typeof spec.getZone === 'function' ? spec.getZone : null;
  _customGetDoorForZone = typeof spec.getDoorForZone === 'function' ? spec.getDoorForZone : null;
}

export function resetDefaultMap() {
  setActiveMap(null);
}

function getZone(x, y) {
  if (_customGetZone) return _customGetZone(x, y);
  if (y < 260) {
    if (x < 427) return 'upper_left';
    if (x < 853) return 'upper_mid';
    return 'upper_right';
  }
  if (y > 498) {
    return x < 567 ? 'lower_left' : 'lower_right';
  }
  return 'corridor';
}

function getDoorForZone(zone) {
  if (_customGetDoorForZone) return _customGetDoorForZone(zone, DOORWAYS);
  return DOORWAYS.find((d) => d.room === zone) || null;
}

// 簡潔穿門導引：若直線被牆阻擋，先導向所屬隔間門口再穿過走廊前往目標
export function getSteerPoint(ax, ay, tx, ty) {
  if (!segmentHitsWall(ax, ay, tx, ty)) {
    return { x: tx, y: ty };
  }

  const fromZone = getZone(ax, ay);
  const toZone = getZone(tx, ty);

  // 若關卡自訂垂直／多區導航，依垂直相鄰門口順序推進（含撤離走廊與窄通道）
  if (_customGetZone && fromZone !== toZone) {
    const order = ['extraction', 'vestibule', 'corridor_choke', 'nave', 'prayer', 'sanctum'];
    const doorBetween = [
      'extraction_to_vestibule',
      'vestibule_to_choke',
      'choke_to_nave',
      'nave_to_prayer',
      'prayer_to_sanctum',
    ];
    const fi = order.indexOf(fromZone);
    const ti = order.indexOf(toZone);
    if (fi >= 0 && ti >= 0) {
      const goingNorth = ti > fi;
      const stepDoorName = goingNorth ? doorBetween[fi] : doorBetween[fi - 1];
      const door = DOORWAYS.find((d) => d.id === stepDoorName);
      if (door) {
        if (Math.abs(ax - door.x) > 28) {
          return { x: door.x, y: goingNorth ? door.y + 34 : door.y - 34 };
        }
        return { x: door.x, y: goingNorth ? door.y - 36 : door.y + 36 };
      }
    }
    if (fromZone === 'chapel_left' || fromZone === 'chapel_right') {
      const sideDoor = DOORWAYS.find((d) => d.room === fromZone);
      if (sideDoor) return { x: fromZone === 'chapel_left' ? sideDoor.x + 42 : sideDoor.x - 42, y: sideDoor.y };
    }
    if (toZone === 'chapel_left' || toZone === 'chapel_right') {
      const sideDoor = DOORWAYS.find((d) => d.room === toZone);
      if (sideDoor) return { x: toZone === 'chapel_left' ? sideDoor.x - 42 : sideDoor.x + 42, y: sideDoor.y };
    }
  }

  // 若自己在房間裡，先走去自己房間的門口並踏入走廊
  if (fromZone !== 'corridor' && fromZone !== toZone) {
    const door = getDoorForZone(fromZone);
    if (door) {
      const exitY = fromZone.startsWith('upper') ? door.y + 42 : door.y - 42;
      if (Math.abs(ax - door.x) > 30) {
        return { x: door.x, y: fromZone.startsWith('upper') ? door.y - 26 : door.y + 26 };
      }
      return { x: door.x, y: exitY };
    }
  }

  // 若目標在另一個房間裡，先走去目標房間的門口
  if (toZone !== 'corridor' && fromZone !== toZone) {
    const door = getDoorForZone(toZone);
    if (door) {
      const enterY = toZone.startsWith('upper') ? door.y + 36 : door.y - 36;
      if (Math.abs(ax - door.x) > 34) {
        return { x: door.x, y: enterY };
      }
      return { x: door.x, y: toZone.startsWith('upper') ? door.y - 30 : door.y + 30 };
    }
  }

  // 同區被中央柱子阻擋時繞上下通道
  const avoidY = ay < 380 ? 314 : 446;
  return { x: tx, y: avoidY };
}

// 確保位置不在牆壁內（供技能投擲與時停紅圈校正）
export function clampOutsideWalls(x, y, radius = 12) {
  const pt = {
    x: Math.max(46, Math.min(ACTIVE_WORLD_WIDTH - 46, x)),
    y: Math.max(46, Math.min(ACTIVE_WORLD_HEIGHT - 46, y)),
  };
  resolveCircleWalls(pt, radius);
  return pt;
}
