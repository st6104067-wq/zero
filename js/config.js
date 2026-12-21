// 《零號現場處置員》設定與數值常數（偏慢、有戰術推進重量感節奏）

export const WORLD_WIDTH = 1280;
export const WORLD_HEIGHT = 760;

export const PLAY_BOUNDS = {
  minX: 46,
  maxX: WORLD_WIDTH - 46,
  minY: 46,
  maxY: WORLD_HEIGHT - 46,
};

export const COLORS = {
  INK: '#06090F',
  BG_DEEP: '#0B0F15',
  WALL_CORE: '#0B121B',
  WALL_GLOW: '#4E7A9B',
  WALL_LINE_OUTER: '#6C8EA8',
  WALL_LINE_INNER: '#B8CAD8',
  TACTICAL_GOLD: '#C8A048',
  WHITE: '#E2E8F0',
  RECON_BLUE: '#C8963E', // 一隊偵察組統一低飽和琥珀金
  TEAM1_AMBER: '#C8963E',
  TEAM2_YELLOW: '#C8963E', // 二隊 1 號位・雷鳴（低飽和琥珀金）
  TEAM2_SHIELD_BLUE: '#5B8FB9', // 二隊 2 號位・盤石（冷灰藍）
  JIAOZI_ORANGE: '#B84A4A', // 二隊 3 號位・餃子（暗磚紅）
  REPORT_ORANGE: '#C96D3B', // 第三階段結算報告暗橘主題
  SUSPECT_GRAY: '#94A3B8', // 未知目標／死亡小怪灰色
  MINION_RED: '#B84242', // 存活小怪統一暗紅
  MINION_DEAD_GRAY: '#6B7280', // 死亡小怪統一純灰色
  ANOMALY_RED: '#B84255', // 核心異常體低飽和警戒紅
  AMBER: '#C8963E',
  SIGNAL_BLUE: '#5B8FB9',
};

export const DASH_CONFIG = {
  duration: 0.22,
  speed: 440, // 重量感短距離戰術滑步
  cooldown: 1.45,
  invulnDuration: 0.26,
  afterimageInterval: 0.045,
};

export const PHASE1_CONFIG = {
  supportDuration: 15.0,
  visionLockRange: 345,
  visionLockHalfFov: 0.58,
};

// 一隊（偵察組）：3 人共用 recon 模板，偏慢戰術移動
export const RECON_OPERATIVES = [
  {
    id: 'recon_1',
    archetype: 'recon',
    slot: 1,
    name: '鷹眼',
    role: '一隊偵察・常規步槍',
    color: COLORS.TEAM1_AMBER,
    maxHp: 100,
    maxAmmo: 30,
    reloadDuration: 1.4,
    speed: 162,
    accel: 9.5,
    radius: 14,
    fovHalf: PHASE1_CONFIG.visionLockHalfFov,
    fovRange: PHASE1_CONFIG.visionLockRange,
    attackCooldown: 0.2,
    attackDamage: 15, // 可擊殺紅小怪；對核心異常體不扣血但擊退打斷前搖
    projectileSpeed: 760,
    projectileRadius: 4.5,
    knockbackImpulse: 120,
    aiInvulnDuration: 1.5,
    aiEvadeDuration: 1.6,
    downBufferDuration: 5.0,
  },
  {
    id: 'recon_2',
    archetype: 'recon',
    slot: 2,
    name: '夜梟',
    role: '一隊偵察・常規步槍',
    color: COLORS.TEAM1_AMBER,
    maxHp: 100,
    maxAmmo: 30,
    reloadDuration: 1.4,
    speed: 162,
    accel: 9.5,
    radius: 14,
    fovHalf: PHASE1_CONFIG.visionLockHalfFov,
    fovRange: PHASE1_CONFIG.visionLockRange,
    attackCooldown: 0.2,
    attackDamage: 15,
    projectileSpeed: 760,
    projectileRadius: 4.5,
    knockbackImpulse: 120,
    aiInvulnDuration: 1.5,
    aiEvadeDuration: 1.6,
    downBufferDuration: 5.0,
  },
  {
    id: 'recon_3',
    archetype: 'recon',
    slot: 3,
    name: '灰狼',
    role: '一隊偵察・常規步槍',
    color: COLORS.TEAM1_AMBER,
    maxHp: 100,
    maxAmmo: 30,
    reloadDuration: 1.4,
    speed: 162,
    accel: 9.5,
    radius: 14,
    fovHalf: PHASE1_CONFIG.visionLockHalfFov,
    fovRange: PHASE1_CONFIG.visionLockRange,
    attackCooldown: 0.2,
    attackDamage: 15,
    projectileSpeed: 760,
    projectileRadius: 4.5,
    knockbackImpulse: 120,
    aiInvulnDuration: 1.5,
    aiEvadeDuration: 1.6,
    downBufferDuration: 5.0,
  },
];

// 二隊（處置組）：偏慢戰術節奏、各職能鮮明
export const TEAM2_OPERATIVES = [
  {
    id: 'leiming',
    archetype: 'leiming',
    slot: 1,
    name: '雷鳴',
    role: '遠程壓制・安全輸出',
    color: COLORS.TEAM2_YELLOW,
    maxHp: 118,
    maxAmmo: 30,
    reloadDuration: 1.25,
    speed: 178,
    accel: 9.2,
    radius: 14,
    fovHalf: 0.58,
    fovRange: 390,
    attackCooldown: 0.165,
    attackDamage: 18, // 對眩暈／控場目標雙倍 = 36
    projectileSpeed: 820,
    projectileRadius: 4.8,
    knockbackImpulse: 75,
    skillName: '側翼超載',
    skillDuration: 3.8,
    skillCooldown: 8.5,
    overdriveCooldown: 0.09,
    downBufferDuration: 0,
  },
  {
    id: 'panshi',
    archetype: 'panshi',
    slot: 2,
    name: '盤石',
    role: '前排盾衛・閃光斷招',
    color: COLORS.TEAM2_SHIELD_BLUE,
    maxHp: 225,
    speed: 146, // 最穩重的前排推進速度
    accel: 8.0,
    radius: 15,
    fovHalf: 0.65,
    fovRange: 340,
    shieldBlockRatio: 0.65, // 正面舉盾吸收 65% 傷害
    attackCooldown: 0.5,
    attackDamage: 20,
    bashReach: 86,
    bashKnockback: 360,
    skillName: '閃光盾擊',
    skillCooldown: 6.5,
    flashRange: 148,
    flashHalfFov: 0.72,
    flashDamage: 28,
    flashKnockback: 620,
    blindDuration: 2.0,
    stunDuration: 1.4,
    wallStunDuration: 2.8,
    wallSlamDamage: 35,
    downBufferDuration: 0,
  },
  {
    id: 'jiaozi',
    archetype: 'jiaozi',
    slot: 3,
    name: '餃子',
    role: '爆發處置・徒手破除',
    color: COLORS.JIAOZI_ORANGE, // 常駐橘紅色
    maxHp: 148,
    speed: 186, // 略快於常規，但仍具重量感
    accel: 9.8,
    radius: 14,
    fovHalf: 0.62,
    fovRange: 355,
    attackCooldown: 4.0, // 重擊／突進冷卻拉長至 4.0 秒（3.5～4.5s 之間）
    attackDamage: 46, // 無火藥武器高基礎傷害
    burstMultiplier: 2.3, // 命中眩暈／大硬直／低血量時觸發 2.3 倍爆發
    burstHpThreshold: 0.3, // 低血量門檻
    hitstopDuration: 0.085, // 短暫命中停頓 Hitstop
    lungeDist: 72,
    meleeReach: 84,
    meleeKnockback: 490,
    meleeStagger: 0.55,
    skillName: '封鎖線 / 收容',
    skillCooldown: 7.0,
    barrierLength: 132,
    barrierDuration: 6.5,
    captureRange: 150,
    captureDuration: 3.0,
    downBufferDuration: 0,
  },
];

// 存活紅小怪 / 死亡灰屍設定（提升戰鬥壓力）
export const MINION_CONFIG = {
  maxHp: 60,
  radius: 16,
  speed: 104,
  attackDamage: 20,
  attackCooldown: 1.15,
  attackRange: 42,
  aggroRange: 330,
};

export const MINION_SPAWNS = [
  { x: 485, y: 382 },
  { x: 748, y: 365 },
  { x: 560, y: 150 },
  { x: 960, y: 152 },
  { x: 350, y: 608 },
  { x: 960, y: 618 },
];

// 核心異常體 / Boss 數值（提高威脅感與壓迫感，需靠掩體、走位與隊員配合）
export const ANOMALY_CONFIG = {
  name: '核心異常體',
  radius: 23,
  patrolSpeed: 40,
  chaseSpeed: 152,
  pounceTelegraph: 0.62,
  pounceDuration: 0.38,
  pounceSpeed: 540,
  pounceCooldown: 1.45,
  pounceTriggerRange: 325,
  pounceDamage: 56, // 對主控 56；對一隊 AI 減半 = 28
  interruptStun: 0.9,

  phase2MaxHp: 960,
  capturableRatio: 0.25,
  berserkTimeLimit: 45.0,
  phase2ChaseSpeed: 156,
  phase2BerserkSpeed: 216,
  phase2PounceCd: 1.55,
  phase2BerserkPounceCd: 0.82,
  phase2PounceDamage: 46,
  phase2BerserkDamage: 62,
  pulseRange: 108, // 近身壓迫血紅衝擊波範圍
  pulseDamage: 28,
  pulseCooldown: 2.4,
  pulseBerserkCooldown: 1.4,
};

export const SUSPECT_SPAWNS = [
  { x: 244, y: 138 },
  { x: 636, y: 146 },
  { x: 1042, y: 140 },
  { x: 1010, y: 380 },
  { x: 874, y: 618 },
];

export const RADIO_LINES = {
  start: ['一隊進入隔間搜索，保持警戒', '發現異常體立即回撤入口'],
  expose: ['發現核心異常體！往入口撤離並保持視線 15s！', '邊退邊點射掩護，注意保命！'],
  lostSight: ['目標脫離視線！倒數暫停！'],
  regainSight: ['重新鎖定視野，倒數繼續'],
  interrupt: ['撲擊打斷！', '掩護成功，快退！'],
  aiHurt: ['遭受撲擊，全力後撤！'],
  downBuffer: ['倒地待援！打斷撲擊救我！'],
  evac: ['已重傷撤離，不計陣亡'],
  team2Deploy: ['二隊接管現場！一隊撤離！'],
  team1WipedDeploy: ['一隊失聯！二隊緊急接管，目標極度狂暴！'],
  weak: ['目標血量低於 25%！切 3 號位餃子按 E 活捉！'],
  captureStart: ['開始 3 秒收容鎖定！盤石卡位護我！'],
  captureInterrupt: ['收容讀條被攻擊打斷！'],
  berserkWarning: '收容裝置過載失效！目標已無法活捉——指揮部授權二隊直接擊斃（就地處決）！',
};

export function pickRandom(list) {
  if (!list || list.length === 0) return '';
  return list[Math.floor(Math.random() * list.length)];
}

export function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export function dist(ax, ay, bx, by) {
  return Math.hypot(bx - ax, by - ay);
}
