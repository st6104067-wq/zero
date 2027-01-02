// 第一張正式關卡模組：FILE // #004 異界行動 #02 — 墮天使（《聖骸教堂》美術與機制升級版）
// 本關卡所有專屬程式化美術、指引燈、密室鎖死、破城大錘掉落接手與理智失控叛變邏輯皆封裝於此模組。

import { ANOMALY_CONFIG, clamp, dist } from './config.js';
import {
  WORLD_WIDTH,
  WORLD_HEIGHT,
  clampOutsideWalls,
  getSteerPoint,
  moveCircleAlongWalls,
  pointInWall,
  resolveCircleWalls,
  segmentHitsWall,
  setActiveMap,
} from './map.js';
import { PANSHI_SHIELD_CONFIG, canPanshiBlockFeather } from './character_combat.js';

const T = 18; // 加厚實心教堂牆體
const CATHEDRAL_WIDTH = 1280;
const CATHEDRAL_HEIGHT = 1480;

// 墮天使 3D 烘焙精靈圖非同步預載快取（載入完成前或失敗時自動退回 2D 造型，絕不隱形或報錯）
const BOSS_SPRITE_BASE_URL = './assets/boss_fallen_angel/';
const BOSS_SPRITE_META_URL = `${BOSS_SPRITE_BASE_URL}metadata.json`;
const BOSS_SPRITE_IMG_URL = `${BOSS_SPRITE_BASE_URL}spritesheet.webp`;
export const bossSpriteAsset = {
  meta: null,
  img: null,
  stateImgs: {},
  ready: false,
  failed: false,
  started: false,
};

export function ensureBossSpriteLoaded() {
  if (bossSpriteAsset.started || typeof Image === 'undefined' || typeof fetch === 'undefined') {
    return bossSpriteAsset;
  }
  bossSpriteAsset.started = true;
  fetch(BOSS_SPRITE_META_URL)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then((meta) => {
      bossSpriteAsset.meta = meta;
      const loadImg = (url) =>
        new Promise((resolve, reject) => {
          const im = new Image();
          im.decoding = 'async';
          im.onload = () => resolve(im);
          im.onerror = () => reject(new Error(`Image load failed: ${url}`));
          im.src = url;
        });

      const stateEntries = Object.entries(meta.states || {}).filter(([, st]) => st && st.image);
      const stateLoads = stateEntries.map(([stateKey, st]) =>
        loadImg(`${BOSS_SPRITE_BASE_URL}${st.image}`)
          .then((im) => {
            bossSpriteAsset.stateImgs[stateKey] = im;
          })
          .catch(() => {
            // 次要精靈圖失敗時退回主圖，不中斷整體載入
          })
      );

      return Promise.all([loadImg(BOSS_SPRITE_IMG_URL), ...stateLoads]).then(([mainImg]) => {
        bossSpriteAsset.img = mainImg;
        bossSpriteAsset.ready = true;
      });
    })
    .catch(() => {
      bossSpriteAsset.failed = true;
    });
  return bossSpriteAsset;
}

// 二階段「三座祭壇全毀、墮天使脫困後」4 招慢節奏技能與牧師收容過場集中調參常數
export const FREED_ANGEL_CONFIG = {
  // 1) 不可躲避的理智波紋（穿牆軟倒數；餃子完全免疫）
  sanityRippleInterval: 8.0,
  sanityRippleSpeed: 320,
  sanityRippleMaxRadius: 1100,
  sanityRippleDrain: 14,
  lookAwaySanityRegen: 5.0, // 背對／側身避視線時理智回復速率（高於 8.0s/-14 波紋均耗 1.75/s，避免 AI 雷鳴永久停火）

  // 2) 單根巨型蓄力黑羽（遠程高傷，可側閃或由磐石舉盾格擋）
  featherCooldown: 4.6,
  featherChargeTime: 1.25,
  featherSpeed: 740,
  featherLength: 74,
  featherRadius: 10,
  featherDamage: 64,

  // 3) 揮翅近戰（防貼臉；20 幀 19.2fps：蓄勢→0.45s 最高潮出傷＋往前撲進 34px→平滑收回）
  wingSweepCooldown: 4.8,
  wingSweepChargeTime: 0.78,
  wingSweepHitTime: 0.45,
  wingSweepRange: 116,
  wingSweepHalfFov: 1.05,
  wingSweepDamage: 32,
  wingSweepKnockback: 440,
  wingSweepLungeDist: 34,
  wingSweepLungeStart: 0.22,
  wingSweepLungeEnd: 0.54,

  // 4) 地上紅圈範圍技（多發＋輕度預判封走位）
  aoeCooldown: 5.4,
  aoeChargeTime: 0.82,
  aoeRadius: 68,
  aoeDamage: 52,
  aoeCount: 2,
  aoeCountPhase2: 3, // Boss < 50% HP 時升至 3 顆
  aoeLeadTime: 0.72,
  aoeMaxLeadDist: 132,
  aoeFlankOffset: 94,

  // 二段升溫（Boss <= 50% HP = 1056 / 2112）
  phase2HpRatio: 0.5,
  phase2CooldownMult: 0.8,

  // 脫困技能全域間隔、追擊速度倍率與交戰距離帶（不貼臉，保有紅圈／黑羽／攔截空間）
  globalSkillGap: 1.25,
  freedMoveSpeedMult: 0.85,
  preferredEngageRange: 175,
  engageMinRange: 135,

  // 牧師收容過場動畫時間
  priestWalkDuration: 1.55,
  priestAmenDuration: 1.85,
};

// 垂直七區聖骸教堂藍圖牆體（南→北：撤離長走廊 → 前廳 → 窄通道 → 中堂(寬大廳＋5排長椅＋祭壇I/4導引燈) → 祈禱廳(祭壇II) → 祭壇密室(祭壇III/Boss)）
const CHURCH_WALLS = [
  // 1) 撤離長走廊（Extraction Corridor）：內框 x 568..712, y 1246..1444
  { x: 550, y: 1444, w: 180, h: T },
  { x: 550, y: 1228, w: T, h: 234 },
  { x: 712, y: 1228, w: T, h: 234 },

  // 2) 前廳（Vestibule）：內框 x 298..982, y 1024..1228
  { x: 280, y: 1228, w: 288, h: T },
  { x: 712, y: 1228, w: 288, h: T },
  { x: 280, y: 1006, w: T, h: 240 },
  { x: 982, y: 1006, w: T, h: 240 },
  // 前廳↔窄通道隔牆（中央門洞 x 586..694）
  { x: 280, y: 1006, w: 306, h: T },
  { x: 694, y: 1006, w: 306, h: T },

  // 3) 窄通道（Narrow Choke Corridor）：內框 x 586..694, y 862..1006
  { x: 568, y: 844, w: T, h: 180 },
  { x: 694, y: 844, w: T, h: 180 },

  // 4) 中堂（Grand Nave，左右突然拉寬）：內框 x 140..1140, y 444..844
  // 中堂南牆（中央門洞 x 586..694）
  { x: 122, y: 844, w: 464, h: T },
  { x: 694, y: 844, w: 464, h: T },
  // 中堂左右外牆
  { x: 122, y: 426, w: T, h: 436 },
  { x: 1140, y: 426, w: T, h: 436 },
  // 中堂北端兩根八角石柱實體碰撞（拱衛祭壇 I）
  { x: 459, y: 497, w: 34, h: 34 },
  { x: 787, y: 497, w: 34, h: 34 },
  // 中堂↔祈禱廳隔牆（中央門洞 x 564..716）
  { x: 122, y: 426, w: 442, h: T },
  { x: 716, y: 426, w: 442, h: T },

  // 5) 祈禱廳（Prayer Hall / 後段既有區）：內框 x 214..1066, y 244..426
  { x: 196, y: 226, w: T, h: 218 },
  { x: 1066, y: 226, w: T, h: 218 },
  // 祈禱廳兩排八角形石柱實體碰撞
  { x: 434, y: 289, w: 34, h: 34 },
  { x: 434, y: 359, w: 34, h: 34 },
  { x: 812, y: 289, w: 34, h: 34 },
  { x: 812, y: 359, w: 34, h: 34 },
  // 祈禱廳↔祭壇密室隔牆（中央結界門洞 x 570..710）
  { x: 196, y: 226, w: 374, h: T },
  { x: 710, y: 226, w: 374, h: T },

  // 6) 祭壇密室（Sanctum / Boss 區）：內框 x 298..982, y 34..226
  { x: 280, y: 16, w: 720, h: T },
  { x: 280, y: 16, w: T, h: 228 },
  { x: 982, y: 16, w: T, h: 228 },
];

const CHURCH_ROOMS = [
  { id: 'extraction', label: '', x: 568, y: 1246, w: 144, h: 198, tint: 'rgba(11, 17, 25, 0.56)' },
  { id: 'vestibule', label: '', x: 298, y: 1024, w: 684, h: 204, tint: 'rgba(13, 20, 30, 0.50)' },
  { id: 'corridor_choke', label: '', x: 586, y: 862, w: 108, h: 144, tint: 'rgba(12, 16, 24, 0.54)' },
  { id: 'nave', label: '', x: 140, y: 444, w: 1000, h: 400, tint: 'rgba(13, 18, 26, 0.42)' },
  { id: 'prayer', label: '', x: 214, y: 244, w: 852, h: 182, tint: 'rgba(14, 19, 28, 0.46)' },
  { id: 'sanctum', label: '', x: 298, y: 34, w: 684, h: 192, tint: 'rgba(22, 11, 14, 0.48)' },
];

const CHURCH_DOORWAYS = [
  { id: 'extraction_to_vestibule', x: 640, y: 1237, w: 144, h: T, orient: 'h', room: 'vestibule' },
  { id: 'vestibule_to_choke', x: 640, y: 1015, w: 108, h: T, orient: 'h', room: 'corridor_choke' },
  { id: 'choke_to_nave', x: 640, y: 853, w: 108, h: T, orient: 'h', room: 'nave' },
  { id: 'nave_to_prayer', x: 640, y: 435, w: 152, h: T, orient: 'h', room: 'prayer' },
  { id: 'prayer_to_sanctum', x: 640, y: 235, w: 140, h: T, orient: 'h', room: 'sanctum' },
];

const CHURCH_EXTRACTION = { x: 640, y: 1386, radius: 40 };

// 移除大面積模糊圓光圈，中央紅毯主走道暢通貫穿全場
const CHURCH_PROPS = [
  { kind: 'carpet', x: 598, y: 40, w: 84, h: 1396 },

  // 前廳：對稱入口長椅
  { kind: 'bench', x: 380, y: 1076, w: 156, h: 20 },
  { kind: 'bench', x: 744, y: 1076, w: 156, h: 20 },
  { kind: 'bench', x: 380, y: 1146, w: 156, h: 20 },
  { kind: 'bench', x: 744, y: 1146, w: 156, h: 20 },

  // 中堂：左右對稱 5 排長椅，中央留出寬敞暢通的紅毯主走道
  { kind: 'bench', x: 204, y: 602, w: 220, h: 20 },
  { kind: 'bench', x: 856, y: 602, w: 220, h: 20 },
  { kind: 'bench', x: 204, y: 650, w: 220, h: 20 },
  { kind: 'bench', x: 856, y: 650, w: 220, h: 20 },
  { kind: 'bench', x: 204, y: 698, w: 220, h: 20 },
  { kind: 'bench', x: 856, y: 698, w: 220, h: 20 },
  { kind: 'bench', x: 204, y: 746, w: 220, h: 20 },
  { kind: 'bench', x: 856, y: 746, w: 220, h: 20 },
  { kind: 'bench', x: 204, y: 794, w: 220, h: 20 },
  { kind: 'bench', x: 856, y: 794, w: 220, h: 20 },

  // 中堂北端：拱衛祭壇 I 的八角形石柱
  { kind: 'pillar_oct', x: 476, y: 514, r: 22 },
  { kind: 'pillar_oct', x: 804, y: 514, r: 22 },

  // 祈禱廳：兩排八角形石柱＋多排木製長椅
  { kind: 'pillar_oct', x: 451, y: 306, r: 22 },
  { kind: 'pillar_oct', x: 451, y: 376, r: 22 },
  { kind: 'pillar_oct', x: 829, y: 306, r: 22 },
  { kind: 'pillar_oct', x: 829, y: 376, r: 22 },
  { kind: 'bench', x: 256, y: 284, w: 140, h: 20 },
  { kind: 'bench', x: 256, y: 332, w: 140, h: 20 },
  { kind: 'bench', x: 256, y: 380, w: 140, h: 20 },
  { kind: 'bench', x: 884, y: 284, w: 140, h: 20 },
  { kind: 'bench', x: 884, y: 332, w: 140, h: 20 },
  { kind: 'bench', x: 884, y: 380, w: 140, h: 20 },
];

// 清空舊式大面積模糊光圈（改為成簇小亮點燭台群）
const CHURCH_WARM_LIGHTS = [];

// 成簇點狀燭台群（每簇 5～7 顆暖白／金橘色光點＋小半徑柔光）
const CANDLE_CLUSTERS = [
  // 祭壇密室四隅與法陣周邊
  { x: 350, y: 74, count: 6 },
  { x: 930, y: 74, count: 6 },
  { x: 350, y: 192, count: 5 },
  { x: 930, y: 192, count: 5 },
  { x: 522, y: 162, count: 7 },
  { x: 758, y: 162, count: 7 },
  { x: 552, y: 84, count: 5 },
  { x: 728, y: 84, count: 5 },
  // 祈禱廳角落
  { x: 242, y: 266, count: 5 },
  { x: 1038, y: 266, count: 5 },
  // 中堂四角與走道兩側
  { x: 176, y: 478, count: 5 },
  { x: 1104, y: 478, count: 5 },
  { x: 176, y: 812, count: 5 },
  { x: 1104, y: 812, count: 5 },
  // 窄通道兩端
  { x: 602, y: 932, count: 5 },
  { x: 678, y: 932, count: 5 },
  // 前廳兩側
  { x: 332, y: 1068, count: 5 },
  { x: 948, y: 1068, count: 5 },
  { x: 332, y: 1190, count: 5 },
  { x: 948, y: 1190, count: 5 },
  // 撤離長走廊入口燈火
  { x: 586, y: 1320, count: 5 },
  { x: 694, y: 1320, count: 5 },
];

// 中堂北端、環繞祭壇 I 的 4 座可破壞指引燈
const GUIDING_LAMP_DEFS = [
  { id: 'lamp_sw', label: '指引燈 SW', x: 536, y: 556, radius: 18, maxHp: 22 },
  { id: 'lamp_se', label: '指引燈 SE', x: 744, y: 556, radius: 18, maxHp: 22 },
  { id: 'lamp_nw', label: '指引燈 NW', x: 536, y: 478, radius: 18, maxHp: 22 },
  { id: 'lamp_ne', label: '指引燈 NE', x: 744, y: 478, radius: 18, maxHp: 22 },
];

// 進度綁定小兵波次座標（全部推至房間左右最外側牆邊安全區，距內牆 14px，避開中央紅毯 x: 598..682 與祭壇／長椅；無預警圓環直接刷出）
const CHURCH_MINION_RADIUS = 11.5; // 約 0.72× 原尺寸（16px），與 0.64× 角色比例協調
const ALTAR_HAMMER_HITS = 3; // 大錘敲破一座祭壇所需命中次數
const ALTAR1_GUARD_COOLDOWN = 6.5; // 祭壇 I 未破前，固定守備補兵冷卻秒數
const ALTAR1_GUARD_MAX_ALIVE = 6; // 中堂／祭壇 I 同場守衛上限
const ALTAR1_GUARD_BATCH_SIZE = 2; // 每次守備補兵數量（左右對稱包抄）

// 前廳（開場試水，直接存在，左右最外側牆邊）
const CHURCH_OPENING_MINION_SPAWNS = [
  { x: 312, y: 1194 },
  { x: 968, y: 1194 },
];

// 中堂／祭壇 I — 第 1 波（踏進中堂時刷 4 隻，左右最外側牆邊）
const CHURCH_NAVE_WAVE1_SPAWNS = [
  { x: 154, y: 760 },
  { x: 1126, y: 760 },
  { x: 154, y: 650 },
  { x: 1126, y: 650 },
];

// 中堂／祭壇 I — 第 2 波與固定守備輪換點（左右最外側牆邊）
const CHURCH_NAVE_WAVE2_SPAWNS = [
  { x: 154, y: 472 },
  { x: 1126, y: 472 },
  { x: 154, y: 556 },
  { x: 1126, y: 556 },
];

// 祈禱廳／祭壇 II — 第 1 波（踏進祈禱廳時刷 3 隻，左右最外側牆邊）
const CHURCH_PRAYER_WAVE1_SPAWNS = [
  { x: 228, y: 366 },
  { x: 1052, y: 366 },
  { x: 228, y: 264 },
];

// 祈禱廳／祭壇 II — 第 2 波（開始敲祭壇 II 或清完前波時補 3 隻，左右最外側牆邊）
const CHURCH_PRAYER_WAVE2_SPAWNS = [
  { x: 1052, y: 264 },
  { x: 228, y: 318 },
  { x: 1052, y: 318 },
];

// 墮天使（Boss）血量倍率與總血量（方便後續試玩微調）
export const ANGEL_MAX_HP_MULT = 2.2;
export const ANGEL_MAX_HP = Math.round(ANOMALY_CONFIG.phase2MaxHp * ANGEL_MAX_HP_MULT); // 960 * 2.2 = 2112

const ALTAR_DEFS = [
  { id: 'altar_1', roman: 'I', label: '祭壇 I', labelPos: 'above', zone: 'nave', x: 640, y: 516, radius: 22, maxHp: 130 },
  { id: 'altar_2', roman: 'II', label: '祭壇 II', labelPos: 'above', zone: 'prayer', x: 640, y: 330, radius: 22, maxHp: 150 },
  { id: 'altar_3', roman: 'III', label: '祭壇 III', labelPos: 'below', zone: 'sanctum', x: 640, y: 166, radius: 22, maxHp: 165 },
];

const ANGEL_HOME = { x: 640, y: 98 };
// 墮天使嚴格鎖死於祭壇密室內的安全邊界（與四周內牆及南側門洞保持距離）
const SANCTUM_BOSS_BOUNDS = { minX: 364, maxX: 916, minY: 66, maxY: 174 };

// 5 條金屬節點鎖鏈錨點（從墮天使週邊拉緊固定至地面法陣與祭壇 III）
const CHAIN_ANCHORS = [
  { x: 486, y: 74, fromOffset: { x: -24, y: -6 } },
  { x: 794, y: 74, fromOffset: { x: 24, y: -6 } },
  { x: 468, y: 180, fromOffset: { x: -22, y: 10 } },
  { x: 812, y: 180, fromOffset: { x: 22, y: 10 } },
  { x: 640, y: 166, fromOffset: { x: 0, y: 20 } },
];

// 一隊三人理智直視抗性（唯有直視 70° 內流失；約 6～8 秒歸零）
export const TEAM1_GAZE_DRAIN = {
  recon_1: 15.2, // 鷹眼：最慢（淨流失 ~13.2/s，約 7.6s）
  recon_2: 16.8, // 夜梟：標準（淨流失 ~14.8/s，約 6.8s）
  recon_3: 18.8, // 灰狼：最快（淨流失 ~16.8/s，約 6.0s）
};
// 二隊脫困戰直視墮天使理智淨流失（已設 lockSanityRegen，連續直視約 10–14s 見底；餃子完全免疫）
export const TEAM2_GAZE_DRAIN = {
  leiming: 8.6, // 雷鳴：~11.6s 歸零
  panshi: 7.8, // 磐石：~12.8s 歸零
};

const CHURCH_PLAY_BOUNDS = { minX: 140, maxX: 1140, minY: 34, maxY: 1444 };

// Stage 01 AI 雷鳴生存參數（僅限非操控、非持錘狀態）
export const LEIMING_AI_SURVIVAL = {
  aoeReactionMin: 0.25,    // 人類反應延遲下限（秒）
  aoeReactionMax: 0.32,    // 人類反應延遲上限（秒）
  aoeSafeMargin: 16,       // 額外安全邊距（px）
  bossMinAvoidDist: 135,   // 撤離紅圈時避免直接衝進 Boss 近戰距離（px）
  lookAwayEnterSanity: 35, // 理智 < 35 轉離視線並停火
  lookAwayExitSanity: 60,  // 理智 >= 60 才解除（遲滯區間防抖）
};

const GAZE_DIRECT_COS = Math.cos((70 * Math.PI) / 180); // 放寬直視判定至 ±70°，大致朝 Boss 方向即扣理智
const TEAM1_SLOW_SPEED = 128; // 放慢一隊預設推進節奏

// 模組層級單例按鍵偵測（用於撿起掉落破城大錘）
let _hammerPickupQueued = false;
if (typeof window !== 'undefined' && !window.__churchKeyListenerBound) {
  window.__churchKeyListenerBound = true;
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyE' && !e.repeat) {
      _hammerPickupQueued = true;
    }
  });
}

const HAMMER_CHARGE_DURATION = 0.42; // 滿蓄時間（原 2.0s，壓短至手感俐落的 0.42s）
const HAMMER_MIN_RELEASE_CHARGE = 0.14; // 手動鬆開觸發橫掃的最短按住門檻（低於則乾淨取消不誤揮）
const HAMMER_INTERRUPT_STUN = 0.6; // 被小兵打斷蓄力後的短暫硬直秒數
// 統一大錘水平橫掃（cleave）判定（視覺扇形與實際判定 1:1 對齊；背後絕不誤中）
const HAMMER_CLEAVE_RANGE = 88; // 水平橫掃半徑 px（對應原前緣 ~86px）
const HAMMER_CLEAVE_INNER_RADIUS = 16; // 橫掃殘影內緣半徑 px
const HAMMER_SWING_HALF_FOV = Math.PI * 0.56; // 水平橫掃扇形半角（約 ±101°，總寬 202°）
const HAMMER_SLAM_VFX_DURATION = 0.21; // 水平橫掃殘影淡出秒數（0.18–0.24s）

function getHammerCleave(holder) {
  const ang = holder.aimAngle ?? -Math.PI / 2;
  return {
    ang,
    x: holder.x,
    y: holder.y,
    radius: HAMMER_CLEAVE_RANGE,
    innerRadius: HAMMER_CLEAVE_INNER_RADIUS,
    halfFov: HAMMER_SWING_HALF_FOV,
  };
}

function isInHammerCleave(cleave, targetX, targetY, targetRadius = 0) {
  const d = dist(cleave.x, cleave.y, targetX, targetY);
  if (d > cleave.radius + targetRadius) return false;
  if (d < 0.001) return true;
  const angToTarget = Math.atan2(targetY - cleave.y, targetX - cleave.x);
  const diff = Math.abs(Math.atan2(Math.sin(angToTarget - cleave.ang), Math.cos(angToTarget - cleave.ang)));
  return diff <= cleave.halfFov;
}

function churchGetZone(x, y) {
  if (y >= 1237) return 'extraction';
  if (y >= 1015) return 'vestibule';
  if (y >= 853) return 'corridor_choke';
  if (y >= 435) return 'nave';
  if (y >= 235) return 'prayer';
  return 'sanctum';
}

function churchGetDoorForZone(zone, doorways) {
  return doorways.find((d) => d.room === zone) || null;
}

function drawPillLabel(ctx, text, x, y, borderColor, textColor, fontSize = 9) {
  ctx.save();
  ctx.font = `700 ${fontSize}px "Microsoft JhengHei", monospace`;
  const padX = 4.5;
  const h = fontSize + 3.5;
  const w = ctx.measureText(text).width + padX * 2;
  ctx.fillStyle = 'rgba(6, 9, 14, 0.78)';
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h / 2, w, h, 1.5);
  ctx.fill();
  ctx.globalAlpha = 0.65;
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 0.85;
  ctx.stroke();
  ctx.globalAlpha = 0.92;
  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 0.5);
  ctx.restore();
}

function isNearOrHovered(x, y, squad, input, opRadius = 115, hoverRadius = 56) {
  if (input?.mouseInitialized && Math.hypot(input.mouseX - x, input.mouseY - y) <= hoverRadius) {
    return true;
  }
  return Boolean(
    squad?.operatives?.some(
      (o) => (o.status === 'alive' || o.status === 'downed_buffer') && Math.hypot(o.x - x, o.y - y) <= opRadius
    )
  );
}

// 加粗高對比血條／理智條（5～6px 深色底槽＋1px 邊框；血量依百分比切換暖綠／琥珀黃／亮紅）
function drawEnhancedBar(ctx, cx, y, w, h, ratio, mode = 'hp') {
  const clamped = clamp(ratio, 0, 1);
  let fillColor = '#22C55E';
  if (mode === 'hp') {
    if (clamped <= 0.3) fillColor = '#EF4444';
    else if (clamped <= 0.6) fillColor = '#F5B731';
  } else if (mode === 'sanity') {
    fillColor = clamped <= 0.3 ? '#E0F2FE' : '#67E8F9';
  } else if (mode === 'lamp') {
    fillColor = '#FDBA74';
  } else if (mode === 'boss') {
    fillColor = clamped <= 0.3 ? '#FF2A5F' : clamped <= 0.6 ? '#F97316' : '#F43F5E';
  }

  const x = cx - w / 2;
  ctx.save();
  ctx.fillStyle = 'rgba(4, 7, 12, 0.94)';
  ctx.fillRect(x, y, w, h);
  if (clamped > 0) {
    ctx.fillStyle = fillColor;
    ctx.fillRect(x + 1, y + 1, Math.max(0, (w - 2) * clamped), Math.max(1, h - 2));
  }
  ctx.strokeStyle = mode === 'sanity' ? 'rgba(186, 230, 253, 0.65)' : 'rgba(203, 213, 225, 0.55)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.restore();
}

// 繪製成簇點狀燭台群（5～7 顆暖白／金橘色光點＋小半徑柔光）
function drawCandleCluster(ctx, x, y, count, time, lit = true, seed = 0) {
  ctx.save();
  ctx.translate(x, y);

  // 圓形鑄鐵燈座底盤
  ctx.fillStyle = lit ? 'rgba(28, 20, 14, 0.9)' : 'rgba(18, 22, 28, 0.85)';
  ctx.strokeStyle = lit ? 'rgba(180, 120, 62, 0.55)' : 'rgba(100, 116, 139, 0.4)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(0, 0, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (lit) {
    // 小半徑集中暖光暈（絕不擴散成大面積橘霧）
    const pulse = 0.9 + Math.sin(time * 5.2 + seed) * 0.1;
    const g = ctx.createRadialGradient(0, 0, 1, 0, 0, 26 * pulse);
    g.addColorStop(0, 'rgba(255, 240, 200, 0.48)');
    g.addColorStop(0.4, 'rgba(249, 115, 22, 0.22)');
    g.addColorStop(1, 'rgba(249, 115, 22, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 26 * pulse, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < count; i++) {
    const isCenter = i === 0;
    const ang = isCenter ? 0 : ((i - 1) / Math.max(1, count - 1)) * Math.PI * 2 + seed * 0.7;
    const rad = isCenter ? 0 : 5.5 + ((i + seed) % 2) * 2.2;
    const cx = Math.cos(ang) * rad;
    const cy = Math.sin(ang) * rad;

    // 蠟身小圓
    ctx.fillStyle = lit ? '#E7DEC8' : '#475569';
    ctx.beginPath();
    ctx.arc(cx, cy, isCenter ? 2.1 : 1.7, 0, Math.PI * 2);
    ctx.fill();

    if (lit) {
      const flk = 0.8 + Math.sin(time * 9 + i * 2.1 + seed) * 0.25;
      ctx.fillStyle = i % 2 === 0 ? '#FFFBEB' : '#FDBA74';
      ctx.beginPath();
      ctx.arc(cx, cy, (isCenter ? 1.8 : 1.45) * flk, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

// 繪製環狀金屬節點串聯鎖鏈
function drawLinkedChain(ctx, x1, y1, x2, y2, time, tense = false) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.max(1, Math.hypot(dx, dy));
  const ang = Math.atan2(dy, dx);
  const segLen = 13;
  const count = Math.max(2, Math.floor(length / segLen));

  ctx.save();
  // 鎖鏈地面投影
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.52)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(x1, y1 + 3);
  ctx.lineTo(x2, y2 + 3);
  ctx.stroke();

  // 環狀金屬節點逐節繪製
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const jitter = tense && i > 0 && i < count ? Math.sin(time * 28 + i * 1.9) * 1.3 : 0;
    const nx = -Math.sin(ang) * jitter;
    const ny = Math.cos(ang) * jitter;
    const px = x1 + dx * t + nx;
    const py = y1 + dy * t + ny;

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(ang);
    if (i % 2 === 0) {
      ctx.strokeStyle = tense ? '#FDA4AF' : '#94A3B8';
      ctx.fillStyle = 'rgba(15, 23, 34, 0.8)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(0, 0, 5.2, 2.7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.strokeStyle = tense ? '#E11D48' : '#CBD5E1';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(-4.8, 0);
      ctx.lineTo(4.8, 0);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 錨點固定圓環
  ctx.fillStyle = '#1E293B';
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(x1, y1, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

// 繪製聖骸壁龕（簡潔線條拱框＋骨架剪影）
function drawOssuaryNiche(ctx, x, y, facing = 'right') {
  const dir = facing === 'right' ? 1 : -1;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(dir, 1);

  ctx.fillStyle = 'rgba(8, 10, 16, 0.92)';
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-10, -20);
  ctx.lineTo(4, -20);
  ctx.arc(4, 0, 12, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(-10, 20);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // 骨架剪影（頭骨＋肋骨簡潔線條）
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.58)';
  ctx.fillStyle = 'rgba(203, 213, 225, 0.25)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.arc(0, -8, 4.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // 脊柱與肋骨
  ctx.beginPath();
  ctx.moveTo(0, -3);
  ctx.lineTo(0, 12);
  for (let ry = 0; ry <= 8; ry += 4) {
    ctx.moveTo(-5, ry);
    ctx.lineTo(5, ry);
  }
  ctx.stroke();
  ctx.restore();
}

// 繪製十字碑／石棺
function drawSarcophagus(ctx, x, y, w = 44, h = 24, orient = 'h') {
  ctx.save();
  ctx.translate(x, y);
  if (orient === 'v') ctx.rotate(Math.PI / 2);

  // 投影
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.fillRect(-w / 2 + 2, -h / 2 + 3, w, h);

  // 石棺本體
  ctx.fillStyle = '#1B202B';
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
  ctx.lineWidth = 1.4;
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.strokeRect(-w / 2, -h / 2, w, h);

  // 內側斜角棺蓋
  ctx.strokeStyle = 'rgba(100, 116, 139, 0.42)';
  ctx.lineWidth = 1;
  ctx.strokeRect(-w / 2 + 4, -h / 2 + 4, w - 8, h - 8);

  // 浮雕十字紋
  ctx.strokeStyle = 'rgba(212, 168, 72, 0.52)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-w * 0.24, 0);
  ctx.lineTo(w * 0.24, 0);
  ctx.moveTo(-w * 0.08, -h * 0.26);
  ctx.lineTo(-w * 0.08, h * 0.26);
  ctx.stroke();
  ctx.restore();
}

// 共用實體「破城大槌」圖形（粗短深棕握柄＋厚重暗鐵矩形槌頭＋亮邊高光，蓄力時發亮）
function drawWarHammerShape(ctx, chargeFrac = 0) {
  ctx.save();
  // 蓄力時加上明顯金光
  if (chargeFrac > 0.02) {
    ctx.shadowColor = '#FACC15';
    ctx.shadowBlur = 6 + chargeFrac * 16;
  }

  // 粗短深棕／暗灰握柄
  ctx.fillStyle = '#5C3D24';
  ctx.strokeStyle = chargeFrac > 0.02 ? '#FDE68A' : '#94A3B8';
  ctx.lineWidth = 1.0;
  ctx.fillRect(-10, -2.2, 21, 4.4);
  ctx.strokeRect(-10, -2.2, 21, 4.4);

  // 厚重暗鐵矩形槌頭（加亮邊高光便於在暗色地板上辨識）
  ctx.fillStyle = chargeFrac > 0.02 ? '#475569' : '#263040';
  ctx.strokeStyle = chargeFrac > 0.02 ? '#FEF08A' : '#E2E8F0';
  ctx.lineWidth = 1.45;
  ctx.fillRect(6, -9.5, 10.5, 19);
  ctx.strokeRect(6, -9.5, 10.5, 19);

  // 槌頭中央暗鐵高光肋線
  ctx.strokeStyle = chargeFrac > 0.02 ? '#FFFBEB' : 'rgba(226, 232, 240, 0.55)';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(8, -6.5);
  ctx.lineTo(14.5, -6.5);
  ctx.moveTo(8, 6.5);
  ctx.lineTo(14.5, 6.5);
  ctx.stroke();
  ctx.restore();
}

// 繪製掉落於地面的「破城大錘」（與手持同款實體大槌＋淡淡呼吸提示環）
function drawDroppedHammer(ctx, x, y, time) {
  ctx.save();
  ctx.translate(x, y);
  const pulse = 0.55 + Math.sin(time * 6) * 0.3;

  ctx.strokeStyle = `rgba(250, 204, 21, ${pulse})`;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, 20 + Math.sin(time * 5) * 2.5, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = 'rgba(250, 204, 21, 0.1)';
  ctx.fill();

  ctx.rotate(-0.55);
  drawWarHammerShape(ctx, 0);
  ctx.restore();
  // 已移除掉落大錘 pill label，保留金色光環與錘體圖示
}

// 建立《聖骸教堂》靜態離屏快取畫布：
//   - 低飽和暖暗棕紅色中央矩形地磚 vs 外圍深灰藍棋盤格
//   - 牆體 45° 斜線陰影紋理（Blueprint Hatching）與內側銳利冷藍細邊
//   - 密室壁龕與對稱石棺／十字碑
function buildChurchArtCache() {
  const c = document.createElement('canvas');
  c.width = CATHEDRAL_WIDTH;
  c.height = CATHEDRAL_HEIGHT;
  const ctx = c.getContext('2d');

  // 0) 牆外無效區：#0c1015 配極淡 45° 斜線剖面線，並挖空室內房間與門洞讓棋盤格石磚透出
  const extHatchTile = document.createElement('canvas');
  extHatchTile.width = 14;
  extHatchTile.height = 14;
  const ehctx = extHatchTile.getContext('2d');
  ehctx.strokeStyle = 'rgba(148, 184, 224, 0.055)';
  ehctx.lineWidth = 1;
  ehctx.beginPath();
  ehctx.moveTo(-2, 14);
  ehctx.lineTo(14, -2);
  ehctx.moveTo(0, 16);
  ehctx.lineTo(16, 0);
  ehctx.stroke();
  const extHatchPattern = ctx.createPattern(extHatchTile, 'repeat');

  ctx.fillStyle = '#0c1015';
  ctx.fillRect(0, 0, CATHEDRAL_WIDTH, CATHEDRAL_HEIGHT);
  ctx.fillStyle = extHatchPattern;
  ctx.fillRect(0, 0, CATHEDRAL_WIDTH, CATHEDRAL_HEIGHT);

  for (const room of CHURCH_ROOMS) {
    ctx.clearRect(room.x, room.y, room.w, room.h);
  }
  for (const door of CHURCH_DOORWAYS) {
    ctx.clearRect(door.x - door.w / 2, door.y - door.h / 2, door.w, door.h);
  }

  // 1) 中央主區：低飽和暖暗棕紅色矩形交錯地磚（帶微弱接縫線）
  const warmZones = [
    { x: 298, y: 34, w: 684, h: 192 }, // 祭壇密室全區
    { x: 492, y: 244, w: 296, h: 182 }, // 祈禱廳中央區
    { x: 472, y: 444, w: 336, h: 400 }, // 中堂中央祭壇與主走道
  ];

  const tileW = 36;
  const tileH = 22;
  for (const wz of warmZones) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(wz.x, wz.y, wz.w, wz.h);
    ctx.clip();

    // 避免蓋掉中央紅地毯 (x: 604..676) 之外的質感衝突：畫於整塊區域但採低對比半透明疊層
    for (let row = 0, y = wz.y; y < wz.y + wz.h; row++, y += tileH) {
      const offsetX = (row % 2) * (tileW / 2);
      for (let x = wz.x - tileW; x < wz.x + wz.w + tileW; x += tileW) {
        const shade = ((Math.floor(x / tileW) + row * 3) & 1) === 0;
        ctx.fillStyle = shade ? 'rgba(72, 40, 38, 0.56)' : 'rgba(56, 32, 31, 0.54)';
        ctx.fillRect(x + offsetX, y, tileW, tileH);
        ctx.strokeStyle = 'rgba(18, 12, 13, 0.62)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + offsetX + 0.5, y + 0.5, tileW - 1, tileH - 1);
      }
    }

    // 中央區域溫潤暗紅內框線條（強化與外圍冷灰藍棋盤格的色溫對比）
    ctx.strokeStyle = 'rgba(168, 92, 78, 0.24)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(wz.x + 1, wz.y + 1, wz.w - 2, wz.h - 2);
    ctx.restore();
  }

  // 重新壓回中央低飽和紅地毯金邊質感（貫穿撤離走廊至祭壇密室）
  ctx.save();
  ctx.fillStyle = 'rgba(116, 22, 46, 0.64)';
  ctx.fillRect(598, 40, 84, 1396);
  ctx.strokeStyle = 'rgba(212, 168, 72, 0.36)';
  ctx.lineWidth = 1.4;
  ctx.strokeRect(602, 44, 76, 1388);
  ctx.restore();

  // 2) 牆體 45° 斜線陰影紋理（Blueprint Hatching）＋內側銳利冷藍細邊
  const hatchTile = document.createElement('canvas');
  hatchTile.width = 10;
  hatchTile.height = 10;
  const hctx = hatchTile.getContext('2d');
  hctx.strokeStyle = 'rgba(148, 184, 224, 0.13)';
  hctx.lineWidth = 1;
  hctx.beginPath();
  hctx.moveTo(-2, 10);
  hctx.lineTo(10, -2);
  hctx.moveTo(0, 12);
  hctx.lineTo(12, 0);
  hctx.stroke();
  const hatchPattern = ctx.createPattern(hatchTile, 'repeat');

  for (const w of CHURCH_WALLS) {
    ctx.fillStyle = 'rgba(8, 12, 19, 0.45)';
    ctx.fillRect(w.x, w.y, w.w, w.h);
    ctx.fillStyle = hatchPattern;
    ctx.fillRect(w.x, w.y, w.w, w.h);
    ctx.strokeStyle = 'rgba(125, 178, 228, 0.28)';
    ctx.lineWidth = 1;
    ctx.strokeRect(w.x + 1.5, w.y + 1.5, w.w - 3, w.h - 3);
  }

  // 3) 祭壇密室左右牆面聖骸壁龕（骨架剪影框）
  drawOssuaryNiche(ctx, 308, 98, 'right');
  drawOssuaryNiche(ctx, 308, 166, 'right');
  drawOssuaryNiche(ctx, 972, 98, 'left');
  drawOssuaryNiche(ctx, 972, 166, 'left');

  // 4) 兩側對稱石棺／十字碑
  drawSarcophagus(ctx, 386, 128, 48, 26, 'h');
  drawSarcophagus(ctx, 894, 128, 48, 26, 'h');
  drawSarcophagus(ctx, 404, 1110, 42, 24, 'v');
  drawSarcophagus(ctx, 876, 1110, 42, 24, 'v');

  return c;
}

export function createStage01Church() {
  const stage = {
    id: 'CHURCH-01',
    title: '異界行動 #02 — 墮天使',
    altars: [],
    guidingLamps: [],
    lampsCleared: false,
    threatBoost: 0,
    angelAwake: false,
    angelPos: { ...ANGEL_HOME },
    jiaoziVesselTriggered: false,
    reconExplosiveDemoDone: false,
    reconIntelExplosive: false,
    reconIntelGaze: false,
    reconContacted: false,
    gazeAlertLevel: 0,
    // 破城大錘掉落／接手與 AI 自動蓄力狀態
    hammerHolderId: 'jiaozi',
    droppedHammer: null,
    manualHammerControl: false,
    hammerChargeTimer: 0,
    hammerManualHolding: false,
    hammerFollowThroughTimer: 0,
    hammerInterruptStun: 0,
    hammerLastHp: null,
    hammerSlamEffects: [],
    // 理智失控叛變子彈清單
    insaneBullets: [],
    // 進度綁定小兵波次與 0.6s 地板預警圓環狀態
    pendingMinionSpawns: [],
    waveState: {
      naveWave1: false,
      naveWave2: false,
      naveStopped: false,
      prayerWave1: false,
      prayerWave2: false,
      prayerStopped: false,
    },
    altar1GuardTimer: ALTAR1_GUARD_COOLDOWN,
    altar1GuardCursor: 0,
    _nextMinionId: 100,
    // 二階段脫困 4 招技能與牧師收容過場狀態
    freedMode: false,
    freedSanityRipples: [],
    freedFeathers: [],
    freedAoeZones: [],
    freedSkillState: null,
    _aoeCastHoldTimer: 0,
    _sweepHoldTimer: 0,
    _sweepHoldTotal: 0.26,
    _lastSweepAngle: Math.PI / 2,
    cutscene: null,
    _artCache: null,
    _outcome: null,
    _sanctumWarnCd: 0,
    _phase: 1,
    _lastCamera: null,

    isInputLocked() {
      return Boolean(this.cutscene);
    },

    _ensureArtCache() {
      if (!this._artCache) {
        this._artCache = buildChurchArtCache();
      }
      return this._artCache;
    },

    getMeta() {
      return {
        code: 'FILE // #004',
        title: '異界行動 #02 — 墮天使',
      };
    },

    getCameraConfig() {
      return {
        zoom: 1.48,
        mode: 'follow',
        smoothing: 6.5,
        zoomSmoothing: 4.5,
        mouseLead: 0.14,
        maxMouseLead: 88,
        bounds: { minX: 72, maxX: 1208, minY: 0, maxY: CATHEDRAL_HEIGHT },
      };
    },

    getSceneSpec() {
      return {
        theme: {
          bgDeep: '#05080D',
          checkerDark: '#0A0F17',
          checkerLight: '#0E141E',
          checkerSize: 38,
          enableAO: true,
          focusedLights: true,
          fogAlpha: 0.50,
          operativeScale: 0.64,
          customOpBars: true,
          wallStyle: 'solid',
          wallCore: '#070B12',
          wallTopFace: '#0D131E',
          wallOuterLine: 'rgba(71, 95, 130, 0.16)',
          wallInnerLine: 'rgba(125, 178, 228, 0.22)',
          wallGlow: 'rgba(0, 0, 0, 0.72)',
          warmLightColor: '#F97316',
        },
        layout: {
          worldWidth: CATHEDRAL_WIDTH,
          worldHeight: CATHEDRAL_HEIGHT,
          playBounds: { minX: 140, maxX: 1140, minY: 34, maxY: 1444 },
          walls: CHURCH_WALLS,
          rooms: CHURCH_ROOMS,
          doorways: CHURCH_DOORWAYS,
          extractionZone: CHURCH_EXTRACTION,
          props: CHURCH_PROPS,
          warmLights: CHURCH_WARM_LIGHTS,
          getZone: churchGetZone,
          getDoorForZone: churchGetDoorForZone,
        },
      };
    },

    getReconWaypoints() {
      if (!this.lampsCleared) {
        return [
          { x: 536, y: 556 },
          { x: 744, y: 556 },
          { x: 536, y: 478 },
          { x: 744, y: 478 },
        ];
      }
      return [
        { x: 540, y: 520 },
        { x: 740, y: 520 },
        { x: 640, y: 516 },
      ];
    },

    getProgressSlot(flow) {
      const destroyed = this.altars.filter((a) => a.destroyed).length;
      const chargeSum = this.altars.reduce((s, a) => s + (a.destroyed ? 0 : a.chargePct), 0);
      const lampsDown = this.guidingLamps.filter((l) => l.destroyed).length;
      const stepIcons = this.altars.map((a) => (a.destroyed ? `${a.roman}✕` : a.roman)).join(' ');
      const pct = Math.min(100, Math.round((destroyed / 3) * 100));

      if (flow.state === 'STATE_RECON') {
        if (!this.lampsCleared) {
          return {
            hidden: false,
            label: '前置目標：中堂指引燈',
            steps: `指引燈 ${lampsDown}/4`,
            percent: Math.round((lampsDown / 4) * 50),
          };
        }
        const intelCount = (this.reconIntelExplosive ? 1 : 0) + (this.reconIntelGaze ? 1 : 0);
        return {
          hidden: false,
          label: flow.hasContactedAnomaly
            ? `情報解鎖 — 撤回前廳（威脅 +${Math.round(this.threatBoost)}%）`
            : `一隊中廊偵察（情報 ${intelCount}/2・祭壇充能 ${chargeSum}%）`,
          steps: stepIcons || 'I II III',
          percent: flow.hasContactedAnomaly ? 100 : Math.min(90, 50 + intelCount * 22),
        };
      }
      if (flow.state === 'STATE_DISPOSAL') {
        const holderOp = this.hammerHolderId;
        const label = this.cutscene
          ? '祭壇全毀 — 收容中'
          : destroyed >= 3
          ? '祭壇全毀 — 破盾完成'
          : this.droppedHammer
          ? '破城大錘已掉落 — 按 E 撿起！'
          : this.threatBoost > 0
          ? `祭壇破除（威脅 +${Math.round(this.threatBoost)}%）`
          : destroyed === 2
          ? holderOp === 'jiaozi'
            ? '餃子可入密室砸毀祭壇 III'
            : '持錘隊員可入密室砸毀祭壇 III'
          : '近戰砸毀三座祭壇（禁爆破）';
        return {
          hidden: false,
          label,
          steps: stepIcons || 'I II III',
          percent: pct,
        };
      }
      return { hidden: true };
    },

    getHudOverride(flow, enemyMgr) {
      if (flow.state !== 'STATE_DISPOSAL') return null;
      const destroyed = this.altars.filter((a) => a.destroyed).length;
      const remaining = 3 - destroyed;
      const boss = enemyMgr?.boss || null;
      const bossHp = boss ? Math.ceil(boss.hp || 0) : 0;
      const isContaining = Boolean(this.cutscene || (remaining === 0 && bossHp <= 0));
      // 墮天使血條百分比：只讀取墮天使自身的 hp / maxHp，與祭壇數量完全獨立
      const bossHpPct = boss ? Math.max(0, Math.min(100, (boss.hp / Math.max(1, boss.maxHp)) * 100)) : 0;
      const maxCharge = Math.max(0, ...this.altars.filter((a) => !a.destroyed).map((a) => a.chargePct));
      if (isContaining) {
        return {
          statusText: '墮天使 // 收容程序執行中',
          timerText: '牧師已進場',
          barPercent: 0,
          hint: '收容程序執行中 — 牧師已進場',
          berserk: false,
          capturable: false,
          hideThreshold: true,
        };
      }
      return {
        statusText:
          remaining > 0
            ? `墮天使（祭壇護盾無敵 — 剩餘 ${remaining} 座）${this.angelAwake ? ' // 已驚醒' : ' // 沉睡中'}`
            : `墮天使（護盾崩潰）// HP ${bossHp}/${boss?.maxHp || 0}`,
        timerText: maxCharge > 0 ? `充能威脅 ${Math.min(100, Math.round(maxCharge))}%` : `祭壇 ${destroyed}/3`,
        barPercent: bossHpPct,
        hint: this.droppedHammer
          ? '破城大錘已掉落！切換存活隊員走近按 E 撿起並摧毀祭壇 III！'
          : remaining === 1
          ? this.hammerHolderId === 'jiaozi'
            ? '切 3 號位「餃子（母體識別植入體）」獨自進入祭壇密室，砸毀祭壇 III！'
            : '持大錘隊員進入祭壇密室砸毀祭壇 III（非母體需較多下）'
          : remaining === 0
          ? '祭壇已全毀！墮天使護盾崩潰，可集中火力輸出至 HP 歸零完成收容'
          : '近戰砸毀三座祭壇',
        berserk: this.angelAwake || maxCharge >= 60,
        capturable: false,
        hideThreshold: remaining === 0,
      };
    },

    _setupMapAndSpawns(ctx, phase) {
      this._phase = phase;
      setActiveMap(this.getSceneSpec().layout);

      const offsets =
        phase === 1
          ? [
              { dx: 0, dy: -22 },
              { dx: -36, dy: 6 },
              { dx: 36, dy: 6 },
            ]
          : [
              { dx: -36, dy: 6 },
              { dx: 0, dy: -22 },
              { dx: 36, dy: 6 },
            ];

      ctx.squad.operatives.forEach((op, i) => {
        if (op._baseRadius == null) op._baseRadius = op.radius;
        op.radius = +(op._baseRadius * 0.64).toFixed(2);
        const off = offsets[i] || { dx: 0, dy: 0 };
        op.x = CHURCH_EXTRACTION.x + off.dx;
        op.y = CHURCH_EXTRACTION.y + off.dy;
        op.aimAngle = -Math.PI / 2;
        op.isInsane = false;
        op.insaneFireCd = 0;
        if (phase === 1) {
          op.speed = TEAM1_SLOW_SPEED; // 放慢一隊預設推進節奏
        }
        resolveCircleWalls(op, op.radius);
      });

      this.pendingMinionSpawns = [];
      this.waveState = {
        naveWave1: false,
        naveWave2: false,
        naveStopped: false,
        prayerWave1: false,
        prayerWave2: false,
        prayerStopped: false,
      };
      this.altar1GuardTimer = ALTAR1_GUARD_COOLDOWN;
      this.altar1GuardCursor = 0;
      this._nextMinionId = CHURCH_OPENING_MINION_SPAWNS.length + 1;

      ctx.enemyMgr.minions = CHURCH_OPENING_MINION_SPAWNS.map((msp, idx) => {
        const msafe = clampOutsideWalls(msp.x, msp.y, CHURCH_MINION_RADIUS + 2);
        return {
          id: idx + 1,
          x: msafe.x,
          y: msafe.y,
          kbVx: 0,
          kbVy: 0,
          radius: CHURCH_MINION_RADIUS,
          hp: 42,
          maxHp: 42,
          dead: false,
          attackCd: 1.25 + Math.random() * 0.6,
          aimAngle: Math.PI / 2,
          hurtFlash: 0,
          waveZone: 'vestibule',
          waveNum: 0,
        };
      });

      ctx.enemyMgr.targets = [
        {
          id: 1,
          isReal: true,
          isFallenAngel: true,
          disableManualCapture: true,
          exposed: phase === 2,
          cleared: false,
          dead: false,
          captured: false,
          invulnerable: true,
          dormant: true,
          x: ANGEL_HOME.x,
          y: ANGEL_HOME.y,
          kbVx: 0,
          kbVy: 0,
          patrolOriginX: ANGEL_HOME.x,
          patrolOriginY: ANGEL_HOME.y,
          patrolAngle: 0,
          aimAngle: Math.PI / 2,
          radius: 22,
          hp: ANGEL_MAX_HP,
          maxHp: ANGEL_MAX_HP,
          state: 'patrol',
          stateTimer: 0,
          attackCd: 1.8,
          pounceDx: 0,
          pounceDy: 1,
          pounceTargetId: null,
          pounceHitIds: new Set(),
          hurtFlash: 0,
          stunTimer: 0,
          blindTimer: 0,
          pinnedTimer: 0,
          wallSlamArmedTimer: 0,
          pulseCd: 2.2,
        },
      ];
      ctx.enemyMgr.berserk = false;
      ctx.enemyMgr.weakNoticeShown = false;
      ctx.enemyMgr.phase2Elapsed = 0;
    },

    onInit(ctx) {
      this._outcome = null;
      this.threatBoost = 0;
      this.angelAwake = false;
      this.jiaoziVesselTriggered = false;
      this.reconExplosiveDemoDone = false;
      this.reconIntelExplosive = false;
      this.reconIntelGaze = false;
      this.reconContacted = false;
      this.lampsCleared = false;
      this.gazeAlertLevel = 0;
      this._sanctumWarnCd = 0;
      this.hammerHolderId = 'jiaozi';
      this.droppedHammer = null;
      this.manualHammerControl = false;
      this.hammerChargeTimer = 0;
      this.hammerManualHolding = false;
      this.hammerFollowThroughTimer = 0;
      this.hammerInterruptStun = 0;
      this.hammerLastHp = null;
      this.hammerSlamEffects = [];
      this.insaneBullets = [];
      this.freedMode = false;
      this.freedSanityRipples = [];
      this.freedFeathers = [];
      this.freedAoeZones = [];
      this.freedSkillState = null;
      this._aoeCastHoldTimer = 0;
      this._sweepHoldTimer = 0;
      this._sweepHoldTotal = 0.26;
      ensureBossSpriteLoaded();
      this.cutscene = null;
      _hammerPickupQueued = false;

      this.guidingLamps = GUIDING_LAMP_DEFS.map((l) => ({
        ...l,
        hp: l.maxHp,
        destroyed: false,
        hurtFlash: 0,
      }));

      this.altars = ALTAR_DEFS.map((a) => ({
        ...a,
        hp: a.maxHp,
        hammerHits: 0,
        destroyed: false,
        chargePct: 0,
        glowTimer: 0,
        hurtFlash: 0,
      }));

      ctx.enemyMgr.reset();
      this._setupMapAndSpawns(ctx, 1);
      ctx.effects.spawnRipple(640, 1386, { color: '#7BA6C7', maxRadius: 115, duration: 0.6, count: 2 });

      ctx.effects.showBanner(
        '前置目標：指引燈 0/4',
        '推進至中堂北端祭壇 I，摧毀四周 4 座指引燈',
        3.2
      );
    },

    getBriefingData(reconSummary) {
      const kia = reconSummary ? reconSummary.kiaCount : 0;
      const insaneCount = reconSummary?.roster
        ? reconSummary.roster.filter((r) => r.status === 'insane').length
        : 0;
      return {
        stageId: this.id,
        title: '先讀懂它',
        anomalyName: '墮天使（FILE // #004 異界行動 #02）',
        notes: [
          { code: '01', icon: 'blast', text: '炸藥＝給祭壇充能（大範圍殺傷，禁用）' },
          { code: '02', icon: 'eye_off', text: '越看它，理智掉得越快（歸零將失控叛變攻擊隊友）' },
          {
            code: '03',
            icon: 'altars',
            text: `三座祭壇不倒，它打不死（一座一座砸）｜一隊陣亡 ${kia} 人${insaneCount > 0 ? `・失控 ${insaneCount} 人` : ''}`,
          },
        ],
        loadout: [
          {
            slot: '01/03',
            name: '母體識別植入體',
            color: '#B84A4A',
            blueprint: 'implant',
            approved: true,
            gear: '配備：餃子。誤導墮天使將其視為母體，單獨進入密室。',
          },
          {
            slot: '02/03',
            name: '破城大錘',
            color: '#5B8FB9',
            blueprint: 'hammer',
            approved: true,
            gear: '純物理破障；持有人陣亡會掉落，隊友可按 E 接手。',
          },
          {
            slot: '03/03',
            name: '榴彈發射器',
            color: '#94A3B8',
            blueprint: 'launcher',
            rejected: true,
            rejectedText: '駁回',
            gear: '爆炸會替祭壇充能（+30%），倫理委員會禁止投入。',
          },
        ],
      };
    },

    onDisposalStart(ctx) {
      this._outcome = null;
      this.angelAwake = false;
      this.jiaoziVesselTriggered = false;
      this.gazeAlertLevel = 0;
      this.hammerHolderId = 'jiaozi';
      this.droppedHammer = null;
      this.manualHammerControl = false;
      this.hammerChargeTimer = 0;
      this.hammerManualHolding = false;
      this.hammerFollowThroughTimer = 0;
      this.hammerInterruptStun = 0;
      this.hammerLastHp = null;
      this.hammerSlamEffects = [];
      this.insaneBullets = [];
      this.freedMode = false;
      this.freedSanityRipples = [];
      this.freedFeathers = [];
      this.freedAoeZones = [];
      this.freedSkillState = null;
      this._aoeCastHoldTimer = 0;
      this._sweepHoldTimer = 0;
      this._sweepHoldTotal = 0.26;
      this._lastSweepAngle = Math.PI / 2;
      ensureBossSpriteLoaded();
      this.cutscene = null;
      _hammerPickupQueued = false;

      const jiaozi = ctx.squad?.getById?.('jiaozi') || ctx.squad?.operatives?.find((o) => o.id === 'jiaozi');
      if (jiaozi) {
        jiaozi.sanityImmune = true;
        jiaozi.sanity = 100;
      }

      // 二隊階段預設指引燈已熄滅
      this.lampsCleared = true;
      this.guidingLamps = GUIDING_LAMP_DEFS.map((l) => ({
        ...l,
        hp: 0,
        destroyed: true,
        hurtFlash: 0,
      }));

      this.altars = ALTAR_DEFS.map((a) => ({
        ...a,
        hp: a.maxHp,
        hammerHits: 0,
        destroyed: false,
        chargePct: 0,
        glowTimer: 0,
        hurtFlash: 0,
      }));
      this.threatBoost = 0;

      ctx.enemyMgr.phase = 2;
      this._setupMapAndSpawns(ctx, 2);

      ctx.effects.showBanner(
        '第二階段 // 收容作業',
        '破壞祭壇 I・II，並由持錘單位進入密室破壞祭壇 III',
        3.2
      );
    },

    getPriorityAltarTarget(op) {
      const intact = this.altars.filter((a) => !a.destroyed);
      if (intact.length === 0) return null;
      if (op && op.id === this.hammerHolderId) {
        let best = intact[0];
        let bestD = Infinity;
        for (const a of intact) {
          const d = dist(op.x, op.y, a.x, a.y);
          if (d < bestD) {
            bestD = d;
            best = a;
          }
        }
        return best;
      }
      return intact.find((a) => a.id !== 'altar_3') || null;
    },

    onExplosiveAt(x, y, radius, ctx) {
      let chargedAny = false;
      for (const a of this.altars) {
        if (a.destroyed) continue;
        if (dist(x, y, a.x, a.y) <= radius + a.radius) {
          chargedAny = true;
          a.chargePct = Math.min(100, a.chargePct + 30);
          a.glowTimer = 1.8;
          this.threatBoost = Math.min(100, this.threatBoost + 30);
          ctx.effects.spawnPing(a.x, a.y, '#F43F5E', 88);
          ctx.effects.spawnSquareDebris(a.x, a.y, 0, 18, Math.PI * 2, ['#F43F5E', '#FDE047', '#FFFFFF']);
          // 炸藥充能不震動畫面
          ctx.audio.playTimeStopWarn();

          if (!this.reconIntelExplosive && this.lampsCleared) {
            this.reconIntelExplosive = true;
            this.reconContacted = true;
          }
        }
      }
      return chargedAny;
    },

    _damageGuidingLamp(lamp, dmg, ctx) {
      if (lamp.destroyed) return;
      lamp.hp = Math.max(0, lamp.hp - dmg);
      lamp.hurtFlash = 0.12;
      ctx.audio.playHit(false);
      ctx.effects.spawnBurst(lamp.x, lamp.y, 5, '#FDBA74', 110, 2.5);

      if (lamp.hp <= 0) {
        lamp.destroyed = true;
        ctx.audio.playInterrupt();
        ctx.effects.spawnRipple(lamp.x, lamp.y, { color: '#F8FAFC', maxRadius: 92, duration: 0.4, count: 2, lineWidth: 1.2 });
        ctx.effects.spawnScorchMark(lamp.x, lamp.y, 22);
        ctx.effects.spawnDustPuffs(lamp.x, lamp.y, 8);
        ctx.effects.spawnSquareDebris(lamp.x, lamp.y, 0, 14, Math.PI * 2, ['#1E293B', '#334155', '#0F172A', '#FDBA74']);
        ctx.camera?.triggerCameraShake(2.0, 0.1);

        const remaining = this.guidingLamps.filter((l) => !l.destroyed).length;
        if (remaining > 0) {
          ctx.effects.showBanner(
            `指引燈已熄滅｜剩餘 ${remaining} / 4`,
            '持續推進祈禱廳，打掉全部指引燈以解鎖祭壇情報',
            2.2
          );
        } else {
          this.lampsCleared = true;
          ctx.effects.showBanner(
            '全部 4 個指引燈已熄滅！',
            '密室情報解鎖 — 注意祭壇充能與墮天使直視理智壓迫！',
            3.0
          );
          // 4 燈全滅後觸發祭壇 I 情報示範
          const altar1 = this.altars[0];
          if (altar1 && !this.reconExplosiveDemoDone && this._phase === 1) {
            this.reconExplosiveDemoDone = true;
            this.reconIntelExplosive = true;
            this.reconContacted = true;
            this.onExplosiveAt(altar1.x, altar1.y, 56, ctx);
          }
        }
      }
    },

    _hitAltarWithHammer(a, op, aimX, aimY, damage, ctx) {
      // 祭壇禁傷紅線：二階段所有祭壇僅能由持大錘者擊破，徒手與其他攻擊一律 0 傷
      if (this._phase === 2 && op.id !== this.hammerHolderId) {
        return false;
      }

      if (this._phase === 1) {
        a.hurtFlash = 0.14;
        ctx.effects.showBanner('偵察階段限制', '需由二隊配備「破城大錘」才能砸毀祭壇', 1.8);
        ctx.effects.spawnSquareDebris(a.x, a.y, 0, 8, Math.PI * 2, ['#CBD5E1', '#FDE047']);
        ctx.audio.playShieldBlock();
        return true;
      }

      // 大錘 3 下破一座祭壇（固定每次扣 1/3 血量，無浮字跳字）
      a.hammerHits = (a.hammerHits || 0) + 1;
      if (a.hammerHits >= ALTAR_HAMMER_HITS) {
        a.hp = 0;
      } else {
        a.hp = Math.max(1, Math.round(a.maxHp * (1 - a.hammerHits / ALTAR_HAMMER_HITS)));
      }
      a.hurtFlash = 0.15;
      ctx.audio.playShieldBash();
      ctx.effects.spawnGroundCrack(a.x, a.y, 20 + a.hammerHits * 4);
      ctx.effects.spawnSquareDebris(
        a.x,
        a.y,
        Math.atan2(aimY - op.y, aimX - op.x),
        10 + a.hammerHits * 3,
        1.5,
        ['#C8A048', '#E2E8F0', '#94A3B8']
      );

      if (a.id === 'altar_2' && !this.angelAwake) {
        this._awakenAngel(ctx, '祭壇 II 受擊 — 墮天使已驚醒！');
      }

      if (a.hp <= 0) {
        a.destroyed = true;
        ctx.audio.playInterrupt();
        ctx.effects.addShake(11, 0.14);
        ctx.camera?.triggerCameraShake(3.0, 0.18);
        ctx.effects.triggerRedFlash(0.14);
        ctx.effects.spawnRipple(a.x, a.y, { color: '#E2E8F0', maxRadius: 130, duration: 0.45, count: 2, lineWidth: 1.3 });
        ctx.effects.spawnScorchMark(a.x, a.y, 32);
        ctx.effects.spawnGroundCrack(a.x, a.y, 32);
        ctx.effects.spawnDustPuffs(a.x, a.y, 10);
        ctx.effects.spawnSquareDebris(a.x, a.y, 0, 26, Math.PI * 2, ['#1E293B', '#334155', '#0F172A', '#94A3B8']);

        if (a.id === 'altar_2' && !this.angelAwake) {
          this._awakenAngel(ctx, '祭壇 II 崩毀 — 墮天使驚醒！');
        }

        const allDown = this.altars.every((x) => x.destroyed);
        if (allDown) {
          // 僅解除墮天使無敵護盾與密室限制，絕不改寫或清空墮天使自身 hp / captured 狀態
          const boss = ctx.enemyMgr.boss;
          if (boss) {
            boss.invulnerable = false;
            boss.dormant = false;
            boss.exposed = true;
            boss.state = 'chase';
          }
          ctx.effects.showBanner(
            '三座祭壇全數摧毀 — 護盾崩潰！',
            '墮天使已解除無敵並可走出密室，請集中火力擊敗！',
            3.2
          );
        } else if (a.id === 'altar_1') {
          ctx.effects.showBanner('祭壇 I 已破壞', '推進至北側祈禱廳，利用八角石柱掩體破壞祭壇 II', 2.6);
        } else if (a.id === 'altar_2') {
          ctx.effects.showBanner('祭壇 II 已破壞', '由持大錘隊員進入祭壇密室摧毀祭壇 III！', 3.0);
        }
      }
      return true;
    },

    _performHammerSwing(holder, ctx) {
      const cleave = getHammerCleave(holder);
      const { ang, x: originX, y: originY, radius: cleaveRadius, innerRadius, halfFov } = cleave;
      let hitCount = 0;

      this.hammerFollowThroughTimer = HAMMER_SLAM_VFX_DURATION;
      ctx.audio.playShieldBash();
      ctx.effects.spawnDustPuffs(originX + Math.cos(ang) * (cleaveRadius * 0.6), originY + Math.sin(ang) * (cleaveRadius * 0.6), 5);
      ctx.effects.spawnSquareDebris(originX + Math.cos(ang) * (cleaveRadius * 0.55), originY + Math.sin(ang) * (cleaveRadius * 0.55), ang, 8, 1.8, ['#C8A048', '#94A3B8', '#334155']);
      ctx.camera?.triggerCameraShake(2.2, 0.11);
      ctx.effects.addShake(5.0, 0.09);

      // 1) 正面橫掃扇形內小兵：一揮一個直接擊殺（背後絕不誤中，視覺與判定 1:1 對齊）
      if (ctx.enemyMgr?.minions) {
        for (const m of ctx.enemyMgr.minions) {
          if (m.dead) continue;
          if (isInHammerCleave(cleave, m.x, m.y, m.radius)) {
            ctx.enemyMgr.damageMinion(m, Math.max(m.hp, m.maxHp, 999), ctx.effects, ctx.audio);
            hitCount += 1;
          }
        }
      }

      // 2) 正面橫掃扇形內失控隊友
      for (const ally of ctx.squad.operatives) {
        if (ally === holder || ally.status !== 'insane') continue;
        if (isInHammerCleave(cleave, ally.x, ally.y, ally.radius)) {
          this._damageInsaneOperative(ally, 999, ctx);
          hitCount += 1;
        }
      }

      // 3) 正面橫掃扇形內未破祭壇：大錘 3 下破一座
      for (const a of this.altars) {
        if (a.destroyed) continue;
        if (isInHammerCleave(cleave, a.x, a.y, a.radius)) {
          if (this._hitAltarWithHammer(a, holder, a.x, a.y, a.maxHp, ctx)) {
            hitCount += 1;
          }
        }
      }

      // 記錄俐落水平橫掃（cleave）扇形殘影（0.21s 淡出，取代舊版垂直圓形衝擊波環）
      this.hammerSlamEffects.push({
        x: originX,
        y: originY,
        angle: ang,
        radius: cleaveRadius,
        innerRadius,
        halfFov,
        elapsed: 0,
        duration: HAMMER_SLAM_VFX_DURATION,
        hitCount,
      });
    },

    getHammerMetrics() {
      return {
        mode: 'cleave',
        chargeDuration: HAMMER_CHARGE_DURATION,
        minReleaseCharge: HAMMER_MIN_RELEASE_CHARGE,
        cleaveRange: HAMMER_CLEAVE_RANGE,
        cleaveInnerRadius: HAMMER_CLEAVE_INNER_RADIUS,
        swingHalfFovRad: HAMMER_SWING_HALF_FOV,
        swingHalfFovDeg: Math.round((HAMMER_SWING_HALF_FOV * 180) / Math.PI),
        slamVfxDuration: HAMMER_SLAM_VFX_DURATION,
        minionRadius: CHURCH_MINION_RADIUS,
        altarRadius: ALTAR_DEFS[0]?.radius ?? 22,
      };
    },

    _queueMinionWave(spawns, zone, wave, ctx) {
      if (!ctx?.enemyMgr?.minions) return;
      for (const sp of spawns) {
        const safe = clampOutsideWalls(sp.x, sp.y, CHURCH_MINION_RADIUS + 2);
        ctx.enemyMgr.minions.push({
          id: this._nextMinionId++,
          x: safe.x,
          y: safe.y,
          kbVx: 0,
          kbVy: 0,
          radius: CHURCH_MINION_RADIUS,
          hp: 42,
          maxHp: 42,
          dead: false,
          attackCd: 1.0 + Math.random() * 0.5,
          aimAngle: Math.PI / 2,
          hurtFlash: 0,
          waveZone: zone,
          waveNum: wave,
        });
      }
    },

    _updateMinionWaves(dt, ctx) {
      this.pendingMinionSpawns.length = 0;

      const ws = this.waveState;
      const aliveOps = ctx.squad.operatives.filter((o) => o.status === 'alive');
      if (aliveOps.length === 0) return;

      // 2) 中堂／祭壇 I 守備波次與停刷條件：祭壇 I 被摧毀即停止中堂／祭壇 I 守衛刷怪
      const altar1 = this.altars.find((a) => a.id === 'altar_1');
      if (!altar1 || altar1.destroyed) {
        ws.naveStopped = true;
      }
      const lampsDown = this.guidingLamps.filter((l) => l.destroyed).length;
      if (!ws.naveStopped) {
        const enteredNave = aliveOps.some((o) => o.y <= 844 && o.y >= 444);
        if (!ws.naveWave1 && enteredNave) {
          ws.naveWave1 = true;
          this.altar1GuardTimer = ALTAR1_GUARD_COOLDOWN;
          this._queueMinionWave(CHURCH_NAVE_WAVE1_SPAWNS, 'nave', 1, ctx);
        }
        if (!ws.naveWave2 && !this.lampsCleared && lampsDown >= 1 && lampsDown < this.guidingLamps.length) {
          ws.naveWave2 = true;
          this._queueMinionWave(CHURCH_NAVE_WAVE2_SPAWNS, 'nave', 2, ctx);
        }
        // 祭壇 I 未破前：持續定時補出守衛小兵（受同場上限 ALTAR1_GUARD_MAX_ALIVE 約束）
        if (ws.naveWave1 && altar1 && !altar1.destroyed) {
          this.altar1GuardTimer -= dt;
          if (this.altar1GuardTimer <= 0) {
            this.altar1GuardTimer = ALTAR1_GUARD_COOLDOWN;
            const naveAlive = ctx.enemyMgr.minions.filter((m) => !m.dead && m.waveZone === 'nave').length;
            const slots = ALTAR1_GUARD_MAX_ALIVE - naveAlive;
            if (slots > 0) {
              const count = Math.min(ALTAR1_GUARD_BATCH_SIZE, slots);
              const batch = [];
              for (let k = 0; k < count; k++) {
                const idx = (this.altar1GuardCursor + k) % CHURCH_NAVE_WAVE2_SPAWNS.length;
                batch.push(CHURCH_NAVE_WAVE2_SPAWNS[idx]);
              }
              this.altar1GuardCursor = (this.altar1GuardCursor + count) % CHURCH_NAVE_WAVE2_SPAWNS.length;
              this._queueMinionWave(batch, 'nave', 2, ctx);
            }
          }
        }
      }

      // 3) 祈禱廳／祭壇 II 停刷條件：祭壇 II 破掉即不再刷祈禱廳兵
      const altar2 = this.altars.find((a) => a.id === 'altar_2');
      if (!altar2 || altar2.destroyed) {
        ws.prayerStopped = true;
      }
      if (!ws.prayerStopped) {
        const enteredPrayer = aliveOps.some((o) => o.y <= 426 && o.y >= 244);
        if (!ws.prayerWave1 && enteredPrayer) {
          ws.prayerWave1 = true;
          this._queueMinionWave(CHURCH_PRAYER_WAVE1_SPAWNS, 'prayer', 1, ctx);
        }
        if (ws.prayerWave1 && !ws.prayerWave2) {
          const altar2Hit = altar2.hp < altar2.maxHp;
          const wave1Alive = ctx.enemyMgr.minions.some(
            (m) => !m.dead && m.waveZone === 'prayer' && m.waveNum === 1
          );
          if (altar2Hit || !wave1Alive) {
            ws.prayerWave2 = true;
            this._queueMinionWave(CHURCH_PRAYER_WAVE2_SPAWNS, 'prayer', 2, ctx);
          }
        }
      }
    },

    getMinionPriorityTarget(squad) {
      if (this._phase !== 2 || !this.hammerHolderId || !squad?.operatives) return null;
      const holder = squad.operatives.find((o) => o.id === this.hammerHolderId);
      if (holder && holder.status === 'alive') return holder;
      return null;
    },

    onMeleeHitAltar(op, aimX, aimY, reach, damage, ctx) {
      let hitAny = false;

      // 允許近戰擊殺 [失控] 叛變隊友
      for (const ally of ctx.squad.operatives) {
        if (ally === op || ally.status !== 'insane') continue;
        if (dist(op.x, op.y, ally.x, ally.y) <= reach + ally.radius + 10) {
          this._damageInsaneOperative(ally, damage, ctx);
          hitAny = true;
        }
      }

      // 允許近戰打掉祈禱廳指引燈
      for (const lamp of this.guidingLamps) {
        if (lamp.destroyed) continue;
        if (dist(op.x, op.y, lamp.x, lamp.y) <= reach + lamp.radius + 10) {
          this._damageGuidingLamp(lamp, damage, ctx);
          hitAny = true;
        }
      }

      // 祭壇禁傷紅線：祭壇僅能由破城大錘 3 下擊破，徒手近戰對祭壇一律造成 0 傷
      return hitAny;
    },

    _damageInsaneOperative(op, dmg, ctx) {
      if (op.status !== 'insane') return;
      op.hp = Math.max(0, op.hp - dmg);
      op.hurtTimer = 0.25;
      ctx.audio.playHit(true);
      ctx.effects.spawnBurst(op.x, op.y, 6, '#EF4444', 130, 3.2);
      if (op.hp <= 0) {
        op.status = 'kia';
        op.isInsane = false;
        ctx.effects.showBanner(`[失控] ${op.name} 已被處決`, '繼續完成偵察目標或撤回前廳撤離區', 2.4);
      }
    },

    isHammerHolderAI(op) {
      if (!op || this._phase !== 2) return false;
      if (op.id !== this.hammerHolderId) return false;
      return this.altars.some((a) => !a.destroyed);
    },

    isManualHammerWielder(op) {
      if (!op || this._phase !== 2 || op.status !== 'alive') return false;
      if (!this.manualHammerControl) return false;
      if (op.id !== this.hammerHolderId) return false;
      return this.altars.some((a) => !a.destroyed);
    },

    onPlayerSwitchOperative(op) {
      if (this._phase !== 2) return;
      this.hammerChargeTimer = 0;
      this.hammerManualHolding = false;
      if (op && op.id === this.hammerHolderId) {
        this.manualHammerControl = true;
      } else {
        this.manualHammerControl = false;
      }
    },

    canPickupDroppedHammer(op) {
      return Boolean(
        this._phase === 2 &&
        this.droppedHammer &&
        op &&
        op.status === 'alive' &&
        dist(op.x, op.y, this.droppedHammer.x, this.droppedHammer.y) <= 88
      );
    },

    shouldInterceptSkillKey(op) {
      if (!op || this._phase !== 2) return false;
      if (this.canPickupDroppedHammer(op)) {
        return true;
      }
      return this.isManualHammerWielder(op) || this.isHammerHolderAI(op);
    },

    getHammerChargeProgress(op) {
      if (!op || this._phase !== 2 || op.id !== this.hammerHolderId || !this.altars.some((a) => !a.destroyed)) {
        return { charging: false, progress: 0, ready: false, full: false, duration: HAMMER_CHARGE_DURATION };
      }
      const progress = clamp(this.hammerChargeTimer / HAMMER_CHARGE_DURATION, 0, 1);
      return {
        charging: this.hammerChargeTimer > 0.01 || Boolean(this.hammerManualHolding),
        progress,
        ready: this.hammerChargeTimer >= HAMMER_MIN_RELEASE_CHARGE,
        full: this.hammerChargeTimer >= HAMMER_CHARGE_DURATION - 0.005,
        duration: HAMMER_CHARGE_DURATION,
      };
    },

    isOperativeCharging(op) {
      if (!op || op.status !== 'alive') return false;
      if (this._phase === 2 && this.hammerHolderId === op.id && this.hammerChargeTimer > 0.02) {
        return true;
      }
      return Boolean(op.isCharging || (op.chargeTimer || 0) > 0);
    },

    _awakenAngel(ctx, message) {
      if (this.angelAwake) return;
      this.angelAwake = true;
      const boss = ctx.enemyMgr.boss;
      const stillBound = !this.freedMode && this.altars.some((a) => !a.destroyed);
      if (boss && !stillBound) {
        boss.dormant = false;
        boss.exposed = true;
        boss.state = 'chase';
      }
      ctx.audio.playTimeStopWarn();
      ctx.effects.addShake(10, 0.28);
      ctx.effects.triggerRedFlash(0.18);
      ctx.effects.spawnRipple(640, 98, { color: '#B84255', maxRadius: 165, duration: 0.68, count: 3 });
      ctx.effects.showBanner(message, '背對視線減少理智流失，利用八角石柱掩體拉扯！', 3.0);
    },

    resolveBulletAgainstAltars(p, ctx) {
      // 1) 子彈打到 [失控] 隊友 → 造成傷害直至擊斃
      for (const op of ctx.squad.operatives) {
        if (op.status !== 'insane') continue;
        if (p.ownerId === op.id) continue;
        if (dist(p.x, p.y, op.x, op.y) <= op.radius + p.radius + 2) {
          this._damageInsaneOperative(op, p.damage, ctx);
          return true;
        }
      }

      // 2) 子彈打到祈禱廳 4 座指引燈
      for (const lamp of this.guidingLamps) {
        if (lamp.destroyed) continue;
        if (dist(p.x, p.y, lamp.x, lamp.y) <= lamp.radius + p.radius + 2) {
          this._damageGuidingLamp(lamp, p.damage, ctx);
          return true;
        }
      }

      // 3) 子彈打到祭壇：一律不可對祭壇造成傷害（即使射手持有大錘，必須使用大錘近戰揮擊／蓄力砸擊）
      for (const a of this.altars) {
        if (a.destroyed) continue;
        if (dist(p.x, p.y, a.x, a.y) <= a.radius + p.radius) {
          a.hurtFlash = 0.08;
          ctx.effects.spawnBurst(p.x, p.y, 4, '#CBD5E1', 100, 2.5);
          return true;
        }
      }
      return false;
    },

    onUpdate(dt, ctx) {
      this._lastCamera = ctx.camera || null;
      this._sanctumWarnCd = Math.max(0, this._sanctumWarnCd - dt);

      if (this.cutscene) {
        this._updatePriestCutscene(dt, ctx);
        return { contacted: true };
      }

      for (const a of this.altars) {
        a.glowTimer = Math.max(0, a.glowTimer - dt);
        a.hurtFlash = Math.max(0, a.hurtFlash - dt);
      }
      for (const l of this.guidingLamps) {
        l.hurtFlash = Math.max(0, l.hurtFlash - dt);
      }
      for (let i = this.hammerSlamEffects.length - 1; i >= 0; i--) {
        this.hammerSlamEffects[i].elapsed += dt;
        if (this.hammerSlamEffects[i].elapsed >= this.hammerSlamEffects[i].duration) {
          this.hammerSlamEffects.splice(i, 1);
        }
      }
      this.hammerFollowThroughTimer = Math.max(0, (this.hammerFollowThroughTimer || 0) - dt);

      this._updateMinionWaves(dt, ctx);

      // === 機制 3：破城大錘掉落、按 E 接手、AI 短蓄力橫掃，與玩家「按住蓄力 → 鬆開觸發」水平橫掃 ===
      if (this._phase === 2) {
        const cancelQueued = Boolean(ctx.input.hammerCancelQueued);
        ctx.input.hammerCancelQueued = false;

        const hasIntactAltarForHammer = this.altars.some((a) => !a.destroyed);
        if (this.hammerHolderId && hasIntactAltarForHammer) {
          const holder = ctx.squad.operatives.find((o) => o.id === this.hammerHolderId);
          if (!holder || holder.status === 'kia' || holder.status === 'insane') {
            const dropPt = holder ? { x: holder.x, y: holder.y } : { x: 640, y: 248 };
            resolveCircleWalls(dropPt, 14);
            this.droppedHammer = dropPt;
            this.hammerHolderId = null;
            this.manualHammerControl = false;
            this.hammerChargeTimer = 0;
            this.hammerManualHolding = false;
            this.hammerInterruptStun = 0;
            this.hammerLastHp = null;
            ctx.effects.spawnPing(dropPt.x, dropPt.y, '#FACC15', 86);
            ctx.effects.showBanner('破城大錘已掉落！', '存活隊員靠近按 E 撿起接手敲毀祭壇 III', 3.4);
          }
        }

        if (this.droppedHammer && (_hammerPickupQueued || ctx.input.hammerPickupQueued)) {
          const activeOp = ctx.squad.active;
          if (activeOp && activeOp.status === 'alive' && dist(activeOp.x, activeOp.y, this.droppedHammer.x, this.droppedHammer.y) <= 88) {
            this.hammerHolderId = activeOp.id;
            if (activeOp.archetype === 'panshi') activeOp.shieldRaised = false;
            this.droppedHammer = null;
            this.manualHammerControl = false; // 撿起後自動轉 AI，讓玩家切給其他隊友護衛
            this.hammerChargeTimer = 0;
            this.hammerManualHolding = false;
            this.hammerInterruptStun = 0;
            this.hammerLastHp = activeOp.hp;
            ctx.audio.playSwitch();
            ctx.effects.spawnPing(activeOp.x, activeOp.y, '#FACC15', 70);
            ctx.effects.showBanner(`${activeOp.name} 已接手破城大錘`, '已轉為 AI 推進敲擊，請操作隊友護衛！', 2.8);
          }
        }

        const holder = this.hammerHolderId
          ? ctx.squad.operatives.find((o) => o.id === this.hammerHolderId && o.status === 'alive')
          : null;

        if (!holder) {
          // 持錘者倒地／離場時確保蓄力狀態完全歸零
          this.hammerChargeTimer = 0;
          this.hammerManualHolding = false;
          this.hammerInterruptStun = 0;
        } else {
          if (hasIntactAltarForHammer && holder.archetype === 'panshi' && holder.shieldRaised) {
            holder.shieldRaised = false;
          }
          const otherAlive = ctx.squad.operatives.filter((o) => o.status === 'alive' && o !== holder);

          // 只要還有未破祭壇與其他存活隊友且玩家未主動切回持槌者 → 自動交由 AI 控制並切換玩家操控給護衛隊友
          if (hasIntactAltarForHammer && otherAlive.length > 0 && !this.manualHammerControl && ctx.squad.active === holder) {
            this.hammerChargeTimer = 0;
            this.hammerManualHolding = false;
            ctx.squad.switchTo(otherAlive[0].index, ctx.effects, ctx.audio);
            ctx.effects.showBanner(
              `${holder.name} 持有破城大錘`,
              '已自動交由 AI 推進蓄力，請護衛其敲破祭壇！',
              2.6
            );
          }

          // 若玩家之前按住蓄力但已切離持錘者，清空手動蓄力狀態
          if (this.hammerManualHolding && holder !== ctx.squad.active) {
            this.hammerChargeTimer = 0;
            this.hammerManualHolding = false;
          }

          // 受傷打斷蓄力判定（歸零，短暫硬直 0.6s 後才可重新蓄力）
          if (this.hammerLastHp === null) this.hammerLastHp = holder.hp;
          if (holder.hp < this.hammerLastHp) {
            if (this.hammerChargeTimer > 0 || this.hammerManualHolding) {
              this.hammerChargeTimer = 0;
              this.hammerManualHolding = false;
              this.hammerInterruptStun = HAMMER_INTERRUPT_STUN;
              ctx.audio.playInterrupt();
              ctx.effects.addShake(5, 0.12);
            }
          }
          this.hammerLastHp = holder.hp;

          if (this.hammerInterruptStun > 0) {
            this.hammerInterruptStun = Math.max(0, this.hammerInterruptStun - dt);
            this.hammerChargeTimer = 0;
            this.hammerManualHolding = false;
          } else {
            const isAiControlled = holder !== ctx.squad.active;

            if (isAiControlled) {
              // 統一所有 AI 持錘者（jiaozi / leiming / panshi）：共用同一套 0.42s 短蓄力水平橫掃
              const intactAltars = this.altars.filter((a) => !a.destroyed);
              let targetAltar = null;
              let bestAltarDist = Infinity;
              for (const a of intactAltars) {
                const ad = dist(holder.x, holder.y, a.x, a.y);
                if (ad < bestAltarDist) {
                  bestAltarDist = ad;
                  targetAltar = a;
                }
              }

              if (targetAltar) {
                const dAltar = bestAltarDist;
                const hitRange = targetAltar.radius + holder.radius + 36;
                let closeMinion = null;
                let closeMinionDist = Infinity;
                const clearRange = holder.radius + 54;
                if (ctx.enemyMgr?.minions) {
                  for (const m of ctx.enemyMgr.minions) {
                    if (m.dead) continue;
                    const md = dist(holder.x, holder.y, m.x, m.y);
                    if (md <= clearRange + m.radius && md < closeMinionDist) {
                      closeMinionDist = md;
                      closeMinion = m;
                    }
                  }
                }

                if (dAltar <= hitRange) {
                  holder.aimAngle = Math.atan2(targetAltar.y - holder.y, targetAltar.x - holder.x);
                  this.hammerChargeTimer += dt;
                  if (this.hammerChargeTimer >= HAMMER_CHARGE_DURATION) {
                    this.hammerChargeTimer = 0;
                    this._performHammerSwing(holder, ctx);
                  }
                } else if (closeMinion) {
                  holder.aimAngle = Math.atan2(closeMinion.y - holder.y, closeMinion.x - holder.x);
                  this.hammerChargeTimer += dt;
                  if (this.hammerChargeTimer >= HAMMER_CHARGE_DURATION) {
                    this.hammerChargeTimer = 0;
                    this._performHammerSwing(holder, ctx);
                  }
                } else {
                  this.hammerChargeTimer = Math.max(0, this.hammerChargeTimer - dt * 1.5);
                  const steer = getSteerPoint(holder.x, holder.y, targetAltar.x, targetAltar.y);
                  const sd = Math.max(1, dist(holder.x, holder.y, steer.x, steer.y));
                  if (sd > 6) {
                    const spd = (holder.speed || 152) * 0.92;
                    moveCircleAlongWalls(
                      holder,
                      ((steer.x - holder.x) / sd) * spd * dt,
                      ((steer.y - holder.y) / sd) * spd * dt,
                      holder.radius
                    );
                    holder.aimAngle = Math.atan2(steer.y - holder.y, steer.x - holder.x);
                  }
                }
              } else {
                this.hammerChargeTimer = Math.max(0, this.hammerChargeTimer - dt * 2.0);
              }
            } else {
              // 玩家手動操控持槌者：嚴格「按住蓄力 → 鬆開才揮擊」（隨時隨地可蓄力，滿蓄後按住不提前出傷）
              const manualHold = Boolean(ctx.input.mouseDown || ctx.input.keys.has('KeyE'));
              if (cancelQueued) {
                this.hammerChargeTimer = 0;
                this.hammerManualHolding = false;
              } else if (manualHold) {
                if (ctx.input.mouseInitialized) {
                  holder.aimAngle = Math.atan2(ctx.input.mouseY - holder.y, ctx.input.mouseX - holder.x);
                }
                this.hammerManualHolding = true;
                this.hammerChargeTimer = Math.min(HAMMER_CHARGE_DURATION, this.hammerChargeTimer + dt);
              } else if (this.hammerManualHolding) {
                const releasedCharge = this.hammerChargeTimer;
                this.hammerManualHolding = false;
                this.hammerChargeTimer = 0;
                if (releasedCharge >= HAMMER_MIN_RELEASE_CHARGE) {
                  if (ctx.input.mouseInitialized) {
                    holder.aimAngle = Math.atan2(ctx.input.mouseY - holder.y, ctx.input.mouseX - holder.x);
                  }
                  this._performHammerSwing(holder, ctx);
                }
              } else {
                this.hammerChargeTimer = 0;
              }
            }
          }
        }
      } else {
        this.hammerChargeTimer = 0;
        this.hammerManualHolding = false;
        this.hammerInterruptStun = 0;
      }
      _hammerPickupQueued = false;
      ctx.input.hammerPickupQueued = false;

      // === 祭壇密室封鎖線已關閉：動線暢通，但只要尚有任一祭壇未毀，墮天使仍嚴格維持束縛狀態 ===
      const anyAltarIntact = this.altars.some((a) => !a.destroyed);
      if (this._phase === 2 && !anyAltarIntact && !this.angelAwake) {
        this._awakenAngel(ctx, '三座祭壇全數崩毀 — 墮天使解除束縛！');
      }

      // === 機制 4：僅一隊啟用理智系統；二隊（STATE_DISPOSAL）完全關閉理智計算與失控判定 ===
      const boss = ctx.enemyMgr.boss;
      const activeOp = ctx.squad.active;

      // === 非操控隊友 AI 跟隨／繞門／主動避視線補強（撤離階段與脫困 Boss 戰交由 character_ai 全權驅動） ===
      const isExtracting = Boolean(this.reconContacted || ctx.hasContactedAnomaly?.());
      const isFreedBossFight = this._phase === 2 && this.freedMode;
      if (activeOp && activeOp.status === 'alive' && !(this._phase === 1 && isExtracting) && !isFreedBossFight) {
        const aiEvadeCos = Math.cos((52 * Math.PI) / 180); // 提前於 52° 警戒角介入轉身避視線
        for (const op of ctx.squad.operatives) {
          if (op.status !== 'alive' || op === activeOp) continue;
          // 持大錘 AI 推進中由大錘邏輯單獨驅動，避免雙重疊加速度；二隊隊友正由 character_ai 主動接戰／卡位／舉盾／躲避時亦不覆寫
          const activePhase2Ai =
            this._phase === 2 &&
            ((op.shoulderBashTimer || 0) > 0 ||
              (op.dashTimer || 0) > 0 ||
              op.aiIntent === 'evade_aoe' ||
              op.aiIntent === 'guard_charging_ally' ||
              op.aiIntent === 'support_interrupt' ||
              op.aiLookAway ||
              (op.id === 'panshi' && op.shieldRaised) ||
              (op.id === 'leiming' &&
                op.aiCachedTarget &&
                !op.aiCachedTarget.dead &&
                !op.aiCachedTarget.destroyed &&
                op.aiCachedTarget !== boss) ||
              (op.id === 'jiaozi' &&
                (op.attackCd > 0 ||
                  (ctx.enemyMgr.minions || []).some(
                    (m) => !m.dead && dist(op.x, op.y, m.x, m.y) < 320 && !segmentHitsWall(op.x, op.y, m.x, m.y)
                  ))));
          if (this.isHammerHolderAI(op) || activePhase2Ai) {
            op._prevChurchPos = { x: op.x, y: op.y };
            continue;
          }
          const sideSign = op.index % 2 === 0 ? -1 : 1;
          const movedDist = op._prevChurchPos
            ? dist(op.x, op.y, op._prevChurchPos.x, op._prevChurchPos.y)
            : 999;
          const isStuckOrIdle = movedDist < 18 * dt;

          // 1) 一隊偵察階段（已推進至中堂以北）：若即將或正在無遮擋直視墮天使 → 主動轉身側背並往掩體／遠離方向移動
          if (this._phase === 1 && boss && !boss.captured && op.y <= 860) {
            const dBoss = Math.max(1, dist(op.x, op.y, boss.x, boss.y));
            const blockedBoss = segmentHitsWall(op.x, op.y, boss.x, boss.y);
            const toBossX = (boss.x - op.x) / dBoss;
            const toBossY = (boss.y - op.y) / dBoss;
            const gazeDot = Math.cos(op.aimAngle) * toBossX + Math.sin(op.aimAngle) * toBossY;

            if (dBoss < 580 && !blockedBoss && gazeDot >= aiEvadeCos) {
              // 主動轉身背對／側身避開直視判定錐角
              const awayAng = Math.atan2(op.y - boss.y, op.x - boss.x);
              op.aimAngle = awayAng + sideSign * 0.42;

              // 優先往最近八角石柱掩體後方或側後方拉開
              const coverX = op.x < 640 ? 451 : 829;
              const coverY = op.y < 340 ? 378 : Math.min(545, op.y + 42);
              const steer = getSteerPoint(op.x, op.y, coverX, coverY);
              const sd = Math.max(1, dist(op.x, op.y, steer.x, steer.y));
              const spd = (op.speed || TEAM1_SLOW_SPEED) * 0.92;
              moveCircleAlongWalls(op, ((steer.x - op.x) / sd) * spd * dt, ((steer.y - op.y) / sd) * spd * dt, op.radius);
              op._prevChurchPos = { x: op.x, y: op.y };
              continue;
            }
          }

          // 2) 基本陣型跟隨與繞門（一隊：跟緊領隊推進；二隊：無需避視線，穩定跟隨支援）
          const followDist = this._phase === 1 ? 86 : 128;
          const dActive = dist(op.x, op.y, activeOp.x, activeOp.y);
          if (dActive > followDist || (isStuckOrIdle && dActive > 58)) {
            const slotX = clamp(activeOp.x + sideSign * 52, 148, 1132);
            const slotY = clamp(activeOp.y + (this._phase === 1 ? 36 : 26), 46, 1430);
            const steer = getSteerPoint(op.x, op.y, slotX, slotY);
            const sd = Math.max(1, dist(op.x, op.y, steer.x, steer.y));
            if (sd > 8) {
              let mx = (steer.x - op.x) / sd;
              let my = (steer.y - op.y) / sd;
              // 跨越垂直門洞時對齊門洞中央 x: 640，避免卡住門框邊角
              const doorYs = [1237, 1015, 853, 435, 235];
              const crossingDoor = doorYs.some((dy) => (op.y - dy) * (steer.y - dy) < 0);
              if (crossingDoor && Math.abs(op.x - 640) > 36) {
                mx = op.x < 640 ? 0.85 : -0.85;
                my *= 0.35;
                const mlen = Math.hypot(mx, my);
                mx /= mlen;
                my /= mlen;
              }
              const spd = (op.speed || 132) * (dActive > 180 ? 1.05 : 0.82);
              moveCircleAlongWalls(op, mx * spd * dt, my * spd * dt, op.radius);

              // 一隊跟隨移動時若會直視墮天使，將朝向偏轉至側方安全角
              if (this._phase === 1 && boss && !boss.captured) {
                const moveAng = Math.atan2(my, mx);
                const db = Math.max(1, dist(op.x, op.y, boss.x, boss.y));
                const facingDot = Math.cos(moveAng) * ((boss.x - op.x) / db) + Math.sin(moveAng) * ((boss.y - op.y) / db);
                if (facingDot >= aiEvadeCos) {
                  op.aimAngle = Math.atan2(op.y - boss.y, op.x - boss.x) + sideSign * 0.55;
                }
              }
            }
          }
          op._prevChurchPos = { x: op.x, y: op.y };
        }
      }

      let activeGazeDanger = 0;
      if (this._phase === 2) {
        if (!this.freedMode) {
          for (const op of ctx.squad.operatives) {
            op.sanity = 100;
            if (op.isInsane) op.isInsane = false;
          }
        } else {
          const gazeTarget = boss && !boss.captured ? boss : ANGEL_HOME;
          for (const op of ctx.squad.operatives) {
            if (op.id === 'jiaozi' || op.sanityImmune) {
              op.sanity = 100;
            } else {
              op.lockSanityRegen = true;
              if (op.status === 'alive') {
                const d = Math.max(1, dist(op.x, op.y, gazeTarget.x, gazeTarget.y));
                const toX = (gazeTarget.x - op.x) / d;
                const toY = (gazeTarget.y - op.y) / d;
                const dot = Math.cos(op.aimAngle) * toX + Math.sin(op.aimAngle) * toY;
                const t2Drain = TEAM2_GAZE_DRAIN[op.id] || 8.0;
                if (dot >= GAZE_DIRECT_COS) {
                  op.sanity = Math.max(0, (op.sanity ?? 100) - dt * t2Drain);
                  if (op === ctx.squad.active) activeGazeDanger = 1.0;
                } else {
                  // 轉向避開視線：穩定回復理智（足以抵銷 8.0s/-14 全場波紋）
                  op.sanity = Math.min(100, (op.sanity ?? 100) + dt * FREED_ANGEL_CONFIG.lookAwaySanityRegen);
                }
                if ((op.sanity ?? 100) < 20) {
                  op._shakenLabelCd = Math.max(0, (op._shakenLabelCd || 0) - dt);
                  if (op._shakenLabelCd <= 0) {
                    op._shakenLabelCd = 2.2;
                  }
                }
              }
            }
            if (op.isInsane) op.isInsane = false;
          }
        }
        this.gazeAlertLevel = activeGazeDanger;
      } else if (!boss || !boss.captured) {
        // 一隊進入中堂以北（y <= 844）後生效：面朝 boss（未 spawn 時朝 ANGEL_HOME）±70° 內直接扣理智
        const gazeTarget = boss && !boss.captured ? boss : ANGEL_HOME;
        this.angelPos.x = gazeTarget.x;
        this.angelPos.y = gazeTarget.y;

        for (const op of ctx.squad.operatives) {
          if (op.status !== 'alive') continue;
          const inGazeZone = op.y <= 844;
          const d = Math.max(1, dist(op.x, op.y, gazeTarget.x, gazeTarget.y));
          const toX = (gazeTarget.x - op.x) / d;
          const toY = (gazeTarget.y - op.y) / d;
          const dot = Math.cos(op.aimAngle) * toX + Math.sin(op.aimAngle) * toY;

          const baseGazeDrain = TEAM1_GAZE_DRAIN[op.id] || 11.2;
          if (inGazeZone && dot >= GAZE_DIRECT_COS) {
            op.sanity = Math.max(0, (op.sanity ?? 100) - dt * baseGazeDrain);
            if (op === ctx.squad.active) activeGazeDanger = 1.0;
            if (!this.reconIntelGaze) {
              this.reconIntelGaze = true;
              ctx.effects.showBanner('視線異常：直視將加速理智流失', '背離目標視線可減緩消耗', 2.8);
            }
            if (this.lampsCleared) {
              this.reconContacted = true;
            }
          } else {
            // 尚未進入中堂或側身／背對（夾角超過 ±70°）：緩慢回穩
            op.sanity = Math.min(100, (op.sanity ?? 100) + dt * 0.6);
          }

          // 理智歸零 → 觸發 [失控] 叛變（血量適中方便擊斃，不可切換操控）
          if (op.sanity <= 0 && op.status === 'alive') {
            op.status = 'insane';
            op.isInsane = true;
            op.color = '#EF4444';
            op.hp = Math.min(op.hp, 55);
            op.insaneFireCd = 0.85;
            ctx.audio.playTimeStopWarn();
            ctx.effects.spawnRipple(op.x, op.y, { color: '#B84255', maxRadius: 95, duration: 0.55, count: 2 });
            ctx.effects.triggerRedFlash(0.15);
            ctx.effects.addShake(6, 0.18);
            ctx.effects.showBanner(`${op.name} 理智歸零 — [失控]！`, '已轉為敵對狀態並攻擊隊友，無法再切換操控！', 3.2);
            if (op === ctx.squad.active) {
              ctx.squad.cycleActive(ctx.effects, ctx.audio);
            }
          }
        }
        this.gazeAlertLevel += (activeGazeDanger - this.gazeAlertLevel) * Math.min(1, dt * 6);
      }

      // 驅動 [失控] 隊員追擊並攻擊最近存活隊友
      for (const op of ctx.squad.operatives) {
        if (op.status !== 'insane') continue;
        op.hurtTimer = Math.max(0, op.hurtTimer - dt);
        op.insaneFireCd = Math.max(0, (op.insaneFireCd || 0) - dt);

        const aliveAllies = ctx.squad.operatives.filter((o) => o.status === 'alive');
        if (aliveAllies.length === 0) continue;
        let target = aliveAllies[0];
        let bestD = Infinity;
        for (const a of aliveAllies) {
          const ad = dist(op.x, op.y, a.x, a.y);
          if (ad < bestD) {
            bestD = ad;
            target = a;
          }
        }

        const ang = Math.atan2(target.y - op.y, target.x - op.x);
        op.aimAngle = ang;
        if (bestD > 95) {
          moveCircleAlongWalls(op, Math.cos(ang) * 96 * dt, Math.sin(ang) * 96 * dt, op.radius);
        }

        if (op.insaneFireCd <= 0 && !segmentHitsWall(op.x, op.y, target.x, target.y)) {
          op.insaneFireCd = 0.72;
          this.insaneBullets.push({
            x: op.x + Math.cos(ang) * 24,
            y: op.y + Math.sin(ang) * 24,
            vx: Math.cos(ang) * 440,
            vy: Math.sin(ang) * 440,
            life: 1.4,
            damage: 18,
            ownerId: op.id,
          });
          ctx.audio.playShoot(false);
        }
      }

      // 更新失控叛變子彈與友軍傷害判定
      for (let i = this.insaneBullets.length - 1; i >= 0; i--) {
        const b = this.insaneBullets[i];
        const prevX = b.x;
        const prevY = b.y;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.life -= dt;
        if (b.life <= 0 || segmentHitsWall(prevX, prevY, b.x, b.y)) {
          this.insaneBullets.splice(i, 1);
          continue;
        }
        let hit = false;
        for (const ally of ctx.squad.operatives) {
          if (ally.status !== 'alive' || ally.id === b.ownerId) continue;
          if (dist(b.x, b.y, ally.x, ally.y) <= ally.radius + 5) {
            ctx.squad.damageOperative(ally, b.damage, ctx.world, (b.vx / 440) * 140, (b.vy / 440) * 140);
            hit = true;
            break;
          }
        }
        if (hit) this.insaneBullets.splice(i, 1);
      }

      if (this._phase === 2 && !this.freedMode && this.altars.length > 0 && this.altars.every((a) => a.destroyed)) {
        this._enterFreedMode(ctx, boss);
      }

      const hasIntactAltarPre = this.altars.some((a) => !a.destroyed);
      const isBound = Boolean(boss && !boss.captured && !this.freedMode && hasIntactAltarPre);
      if (isBound) {
        // 未脫困（束縛）期間：強制鎖死座標並完全禁用移動與所有攻擊／冷卻／蓄力
        boss.dormant = true;
        boss.x = ANGEL_HOME.x;
        boss.y = ANGEL_HOME.y;
        boss.kbVx = 0;
        boss.kbVy = 0;
        boss.state = 'patrol';
        boss.stateTimer = 0;
        boss.aimAngle = Math.PI / 2;
        boss.attackCd = 99;
        boss.pulseCd = 99;
        boss.pounceTargetId = null;
        boss.pounceHitIds?.clear?.();
      } else if (this.freedMode && boss && !boss.captured && !boss.dead) {
        boss.attackCd = 99;
        boss.pulseCd = 99;
      }

      const prevBossX = boss ? boss.x : ANGEL_HOME.x;
      const prevBossY = boss ? boss.y : ANGEL_HOME.y;
      ctx.enemyMgr.update(dt, ctx.input, ctx.squad, ctx.effects, ctx.audio, null, null, ctx.world);

      // 墮天使自身血量歸零或被收容後，進入牧師收容過場（鎖定操作，純動畫；需讀 raw targets 因 damageBoss 會設 dead=true）
      const rawBoss = ctx.enemyMgr.targets?.find((t) => t.isReal) || boss;
      if (this._phase === 2 && !this._outcome && !this.cutscene && rawBoss && (rawBoss.dead || rawBoss.captured || rawBoss.hp <= 0)) {
        this._startPriestCutscene(ctx, rawBoss);
        return { contacted: true };
      }

      if (this.freedMode && boss && !boss.captured && !this.cutscene) {
        this._updateFreedAngelKit(dt, ctx, boss);
      }

      // === 機制 2：未脫困時鎖死 ANGEL_HOME；脫困後才解除密室限制並恢復攻擊 ===
      if (boss && !boss.captured) {
        const hasIntactAltar = this.altars.some((a) => !a.destroyed);
        boss.invulnerable = hasIntactAltar;
        if (!this.freedMode && hasIntactAltar) {
          boss.dormant = true;
          boss.x = ANGEL_HOME.x;
          boss.y = ANGEL_HOME.y;
          boss.kbVx = 0;
          boss.kbVy = 0;
          boss.state = 'patrol';
          boss.stateTimer = 0;
          boss.aimAngle = Math.PI / 2;
          boss.attackCd = 99;
          boss.pulseCd = 99;
          boss.pounceTargetId = null;
          boss.pounceHitIds?.clear?.();
        } else if (this._phase === 2 && this.angelAwake) {
          const speedFactor = this.freedMode ? FREED_ANGEL_CONFIG.freedMoveSpeedMult : 0.72;
          const chargingFreeze = this.freedSkillState?.active ? 0.15 : speedFactor;
          boss.x = prevBossX + (boss.x - prevBossX) * chargingFreeze;
          boss.y = prevBossY + (boss.y - prevBossY) * chargingFreeze;
          if (!this.freedMode && boss.attackCd > 1.0 && boss.attackCd < 2.2) {
            boss.attackCd = Math.min(2.4, boss.attackCd + dt * 0.35);
          }
        }

        // 祭壇破壞前：強制夾住於祭壇密室內；祭壇全數破壞後：解除密室限制，僅保留不穿出地圖最外圍邊界
        const activeBounds = hasIntactAltar
          ? SANCTUM_BOSS_BOUNDS
          : {
              minX: 140 + boss.radius,
              maxX: 1140 - boss.radius,
              minY: 34 + boss.radius,
              maxY: 1444 - boss.radius,
            };
        const clampedX = clamp(boss.x, activeBounds.minX, activeBounds.maxX);
        const clampedY = clamp(boss.y, activeBounds.minY, activeBounds.maxY);
        if (clampedX !== boss.x || clampedY !== boss.y) {
          boss.x = clampedX;
          boss.y = clampedY;
          boss.kbVx *= 0.15;
          boss.kbVy *= 0.15;
          if (boss.state === 'pouncing') {
            boss.state = 'chase';
            boss.stateTimer = 0;
            boss.pounceTargetId = null;
          }
        }

        // 堕天使為浮空 Boss：保留受擊判定（Hurtbox），移除對隊員的實體阻擋與推開碰撞，避免閃招／繞背卡住或推穿外牆
      }

      // 安全邊界防護：確保所有存活／失控幹員不會落入教堂外框黑區
      for (const op of ctx.squad.operatives) {
        if (op.status !== 'alive' && op.status !== 'insane' && op.status !== 'downed_buffer') continue;
        const pad = op.radius + 1;
        const inRoom = CHURCH_ROOMS.some(
          (rm) => op.x >= rm.x + pad && op.x <= rm.x + rm.w - pad && op.y >= rm.y + pad && op.y <= rm.y + rm.h - pad
        );
        const inDoor = CHURCH_DOORWAYS.some(
          (dr) => Math.abs(op.x - dr.x) <= dr.w * 0.5 + pad && Math.abs(op.y - dr.y) <= dr.h * 0.5 + pad + 4
        );
        if (!inRoom && !inDoor) {
          let bestX = op.x;
          let bestY = op.y;
          let bestD = Infinity;
          for (const rm of CHURCH_ROOMS) {
            const cx = clamp(op.x, rm.x + pad, rm.x + rm.w - pad);
            const cy = clamp(op.y, rm.y + pad, rm.y + rm.h - pad);
            const d = Math.hypot(op.x - cx, op.y - cy);
            if (d < bestD) {
              bestD = d;
              bestX = cx;
              bestY = cy;
            }
          }
          op.x = bestX;
          op.y = bestY;
          op.vx *= 0.2;
          op.vy *= 0.2;
          resolveCircleWalls(op, op.radius);
        }
      }

      return { contacted: this.reconContacted };
    },

    _enterFreedMode(ctx, boss) {
      this.freedMode = true;
      this.freedSanityRipples = [];
      this.freedFeathers = [];
      this.freedAoeZones = [];
      this.freedSkillState = {
        sanityTimer: 1.8,
        featherCd: 2.2,
        sweepCd: 3.4,
        aoeCd: 1.5,
        gapTimer: 0.6,
        lastSkill: null,
        active: null, // { type: 'feather' | 'sweep', timer, maxTimer, angle, targetX, targetY }
      };
      for (const op of ctx.squad.operatives) {
        if (op.id === 'jiaozi' || op.sanityImmune) {
          op.sanityImmune = true;
          op.sanity = 100;
        } else {
          op.lockSanityRegen = true;
        }
      }
      if (boss) {
        boss.invulnerable = false;
        boss.dormant = false;
        boss.exposed = true;
        boss.state = 'chase';
        boss.attackCd = 99;
        boss.preferDpsTarget = true;
        boss.preferredEngageRange = FREED_ANGEL_CONFIG.preferredEngageRange;
        boss.engageMinRange = FREED_ANGEL_CONFIG.engageMinRange;
      }
    },

    _updateFreedAngelKit(dt, ctx, boss) {
      const st = this.freedSkillState;
      if (!st) return;

      const aliveOps = ctx.squad.operatives.filter((o) => o.status === 'alive');
      if (aliveOps.length === 0) return;

      // 1) 更新已釋放的穿牆理智波紋（只降不升、絕不觸發失控叛變；餃子完全免疫）
      for (let i = this.freedSanityRipples.length - 1; i >= 0; i--) {
        const rp = this.freedSanityRipples[i];
        rp.radius += FREED_ANGEL_CONFIG.sanityRippleSpeed * dt;
        for (const op of aliveOps) {
          if (rp.hitIds.has(op.id)) continue;
          if (dist(rp.x, rp.y, op.x, op.y) <= rp.radius) {
            rp.hitIds.add(op.id);
            if (op.id === 'jiaozi' || op.sanityImmune) {
              // 餃子具母體植入體，完全免疫理智波紋
            } else {
              op.sanity = Math.max(0, (op.sanity ?? 100) - FREED_ANGEL_CONFIG.sanityRippleDrain);
              ctx.effects.triggerRedFlash(0.08);
            }
          }
        }
        if (rp.radius >= rp.maxRadius) {
          this.freedSanityRipples.splice(i, 1);
        }
      }

      // 2) 更新飛行中的巨型暗紅黑羽／暗矛
      for (let i = this.freedFeathers.length - 1; i >= 0; i--) {
        const f = this.freedFeathers[i];
        const prevX = f.x;
        const prevY = f.y;
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.life -= dt;
        if (f.life <= 0 || pointInWall(f.x, f.y, 2) || segmentHitsWall(prevX, prevY, f.x, f.y)) {
          ctx.effects.spawnHitSparks(prevX, prevY, f.angle + Math.PI, 8, '#B84255');
          ctx.effects.spawnDustPuffs(prevX, prevY, 4);
          this.freedFeathers.splice(i, 1);
          continue;
        }
        const segX = f.x - prevX;
        const segY = f.y - prevY;
        const segLenSq = segX * segX + segY * segY;
        let hitTarget = null;
        let bestT = Infinity;
        for (const op of aliveOps) {
          const hitR = op.radius + FREED_ANGEL_CONFIG.featherRadius;
          let t = 1;
          let nearX = f.x;
          let nearY = f.y;
          if (segLenSq > 1e-6) {
            t = clamp(((op.x - prevX) * segX + (op.y - prevY) * segY) / segLenSq, 0, 1);
            nearX = prevX + segX * t;
            nearY = prevY + segY * t;
          }
          if (dist(nearX, nearY, op.x, op.y) <= hitR && t < bestT) {
            bestT = t;
            hitTarget = op;
          }
        }
        if (hitTarget) {
          const kbX = Math.cos(f.angle) * 260;
          const kbY = Math.sin(f.angle) * 260;
          const featherBlocked = canPanshiBlockFeather(hitTarget, f.vx, f.vy, ctx.world);
          if (featherBlocked) {
            const dealt = ctx.squad.damageOperative(
              hitTarget,
              FREED_ANGEL_CONFIG.featherDamage,
              ctx.world,
              kbX,
              kbY,
              { isFeather: true }
            );
            if (!dealt) {
              ctx.audio.playShieldBlock();
            }
            const shieldX = hitTarget.x + Math.cos(hitTarget.aimAngle) * 20;
            const shieldY = hitTarget.y + Math.sin(hitTarget.aimAngle) * 20;
            ctx.effects.spawnShieldFeatherBlock(shieldX, shieldY, hitTarget.aimAngle, {
              opX: hitTarget.x,
              opY: hitTarget.y,
              sparkColor: PANSHI_SHIELD_CONFIG.blockSparkColor,
              metalColor: PANSHI_SHIELD_CONFIG.blockMetalColor,
              ashColors: PANSHI_SHIELD_CONFIG.blockFeatherAshColors,
            });
          } else {
            ctx.squad.damageOperative(
              hitTarget,
              FREED_ANGEL_CONFIG.featherDamage,
              ctx.world,
              kbX,
              kbY,
              { isFeather: true, unblockable: true }
            );
            ctx.effects.spawnHitSparks(f.x, f.y, f.angle + Math.PI, 10, '#B84255');
            ctx.effects.triggerRedFlash(0.12);
          }
          this.freedFeathers.splice(i, 1);
        }
      }

      // 3) 更新地上 1px 暗紅圈定點 AOE
      for (let i = this.freedAoeZones.length - 1; i >= 0; i--) {
        const z = this.freedAoeZones[i];
        z.elapsed += dt;
        if (z.elapsed >= z.chargeTime) {
          ctx.audio.playInterrupt();
          ctx.effects.spawnRipple(z.x, z.y, { color: '#B84255', maxRadius: z.radius + 26, duration: 0.42, count: 2, lineWidth: 1.2 });
          ctx.effects.spawnGroundCrack(z.x, z.y, 24);
          ctx.effects.spawnSquareDebris(z.x, z.y, 0, 14, Math.PI * 2, ['#1E293B', '#334155', '#9E2A3B']);
          ctx.effects.addShake(6, 0.16);
          for (const op of aliveOps) {
            if (dist(z.x, z.y, op.x, op.y) <= z.radius + op.radius * 0.6) {
              const ang = Math.atan2(op.y - z.y, op.x - z.x);
              ctx.squad.damageOperative(
                op,
                FREED_ANGEL_CONFIG.aoeDamage,
                ctx.world,
                Math.cos(ang) * 220,
                Math.sin(ang) * 220,
                { unblockable: true, isAoe: true }
              );
              ctx.effects.triggerRedFlash(0.12);
            }
          }
          this.freedAoeZones.splice(i, 1);
        }
      }

      // 被眩暈／致盲時暫停蓄力與冷卻推進（無浮字，靠微頓幀＋碎裂效果回饋）
      if (boss.stunTimer > 0 || boss.blindTimer > 0) {
        if (st.active) {
          this.interruptBossCharge(boss, ctx);
        }
        return;
      }

      // 技能 1：定期釋放穿牆理智波紋（不佔用其他招式動作）
      st.sanityTimer -= dt;
      if (st.sanityTimer <= 0) {
        st.sanityTimer = FREED_ANGEL_CONFIG.sanityRippleInterval;
        this.freedSanityRipples.push({
          x: boss.x,
          y: boss.y,
          radius: 14,
          maxRadius: FREED_ANGEL_CONFIG.sanityRippleMaxRadius,
          hitIds: new Set(),
        });
        ctx.audio.playRadarPing();
      }

      // 若正受到餃子「鐵肩衝撞」嘲諷（1.5s），優先將仇恨轉移鎖定至嘲諷者以掩護隊友
      const tauntedOp =
        (boss.tauntTimer || 0) > 0 && boss.tauntTargetId
          ? aliveOps.find((o) => o.id === boss.tauntTargetId)
          : null;

      // 優先鎖定嘲諷者，其次鎖定存活輸出（leiming）作為遠程／保持距離的主目標
      let nearestOp = tauntedOp || aliveOps.find((o) => o.id === 'leiming') || aliveOps[0];
      let nearestDist = Infinity;
      if (tauntedOp) {
        nearestDist = dist(boss.x, boss.y, tauntedOp.x, tauntedOp.y);
        boss.currentTargetId = tauntedOp.id;
      } else if (nearestOp && nearestOp.id === 'leiming') {
        nearestDist = dist(boss.x, boss.y, nearestOp.x, nearestOp.y);
      } else {
        for (const op of aliveOps) {
          const d = dist(boss.x, boss.y, op.x, op.y);
          if (d < nearestDist) {
            nearestDist = d;
            nearestOp = op;
          }
        }
      }

      // 另行偵測距離 Boss 最近的存活隊員（含衝前排的 jiaozi／舉盾卡位的 panshi），供近身揮翅觸發
      let closestOp = tauntedOp || aliveOps[0];
      let closestDist = tauntedOp ? dist(boss.x, boss.y, tauntedOp.x, tauntedOp.y) : Infinity;
      if (!tauntedOp) {
        for (const op of aliveOps) {
          const d = dist(boss.x, boss.y, op.x, op.y);
          if (d < closestDist) {
            closestDist = d;
            closestOp = op;
          }
        }
      }

      // 二段升溫判定：Boss <= 50% HP（<= 1056 / 2112）
      const phase2Escalated = boss.maxHp > 0 && boss.hp / boss.maxHp <= FREED_ANGEL_CONFIG.phase2HpRatio;
      const cdMult = phase2Escalated ? FREED_ANGEL_CONFIG.phase2CooldownMult : 1.0;

      this._aoeCastHoldTimer = Math.max(0, (this._aoeCastHoldTimer || 0) - dt);
      this._sweepHoldTimer = Math.max(0, (this._sweepHoldTimer || 0) - dt);

      // 二段脫困後：更新 3D 精靈圖動作計時與地上紅圈
      if (st.active) {
        const act = st.active;
        act.timer += dt;
        boss.aimAngle = act.angle;
        if (act.type === 'feather' && act.timer < act.maxTimer * 0.72) {
          // 前 72% 蓄力期間緩慢追蹤目標角度，後段鎖定讓玩家可抓時機側閃
          const targetAng = Math.atan2(nearestOp.y - boss.y, nearestOp.x - boss.x);
          const diff = Math.atan2(Math.sin(targetAng - act.angle), Math.cos(targetAng - act.angle));
          act.angle += diff * Math.min(1, dt * 3.2);
        }
        if (act.type === 'sweep') {
          // 揮翅主動揮擊區間：沿攻擊方向平滑往前撲進 34px（套用牆體滑動與場地邊界，不穿牆、不卡死）
          const lungeStart = FREED_ANGEL_CONFIG.wingSweepLungeStart ?? 0.22;
          const lungeEnd = FREED_ANGEL_CONFIG.wingSweepLungeEnd ?? 0.54;
          const lungeSpan = Math.max(0.01, lungeEnd - lungeStart);
          const prevT = Math.max(0, act.timer - dt);
          const u0 = clamp((prevT - lungeStart) / lungeSpan, 0, 1);
          const u1 = clamp((act.timer - lungeStart) / lungeSpan, 0, 1);
          if (u1 > u0) {
            const ease = (u) => u * u * (3 - 2 * u);
            const stepDist = (FREED_ANGEL_CONFIG.wingSweepLungeDist ?? 34) * (ease(u1) - ease(u0));
            if (stepDist > 0.0001) {
              moveCircleAlongWalls(
                boss,
                Math.cos(act.angle) * stepDist,
                Math.sin(act.angle) * stepDist,
                boss.radius
              );
              boss.x = clamp(boss.x, 140 + boss.radius, 1140 - boss.radius);
              boss.y = clamp(boss.y, 34 + boss.radius, 1444 - boss.radius);
            }
          }
        }
        // 揮翅出傷時機：精準對齊 0.45s 揮翅高潮幀（撲進後新座標直接對齊攻擊扇形與特效）
        if (act.type === 'sweep' && !act.hitTriggered && act.timer >= FREED_ANGEL_CONFIG.wingSweepHitTime) {
          act.hitTriggered = true;
          ctx.audio.playShieldBash();
          ctx.effects.spawnMeleeSlash(boss.x, boss.y, act.angle, '#B84255');
          ctx.effects.addShake(7, 0.16);
          for (const op of aliveOps) {
            const d = dist(boss.x, boss.y, op.x, op.y);
            if (d <= FREED_ANGEL_CONFIG.wingSweepRange + op.radius) {
              const angToOp = Math.atan2(op.y - boss.y, op.x - boss.x);
              const diff = Math.abs(Math.atan2(Math.sin(angToOp - act.angle), Math.cos(angToOp - act.angle)));
              if (diff <= FREED_ANGEL_CONFIG.wingSweepHalfFov) {
                ctx.squad.damageOperative(
                  op,
                  FREED_ANGEL_CONFIG.wingSweepDamage,
                  ctx.world,
                  Math.cos(angToOp) * FREED_ANGEL_CONFIG.wingSweepKnockback,
                  Math.sin(angToOp) * FREED_ANGEL_CONFIG.wingSweepKnockback
                );
                ctx.effects.triggerRedFlash(0.12);
              }
            }
          }
        }
        if (act.timer >= act.maxTimer) {
          if (act.type === 'feather') {
            const ang = act.angle;
            this.freedFeathers.push({
              x: boss.x + Math.cos(ang) * (boss.radius + 14),
              y: boss.y + Math.sin(ang) * (boss.radius + 14),
              vx: Math.cos(ang) * FREED_ANGEL_CONFIG.featherSpeed,
              vy: Math.sin(ang) * FREED_ANGEL_CONFIG.featherSpeed,
              angle: ang,
              life: 2.2,
            });
            ctx.audio.playShoot(true);
            ctx.effects.addShake(5, 0.14);
            st.featherCd = FREED_ANGEL_CONFIG.featherCooldown * cdMult;
          } else if (act.type === 'sweep') {
            st.sweepCd = FREED_ANGEL_CONFIG.wingSweepCooldown * cdMult;
            this._sweepHoldTotal = 0.26;
            this._sweepHoldTimer = 0.26;
          }
          st.active = null;
          st.gapTimer = FREED_ANGEL_CONFIG.globalSkillGap * cdMult;
        }
        return;
      }

      st.featherCd = Math.max(0, st.featherCd - dt);
      st.sweepCd = Math.max(0, st.sweepCd - dt);
      st.aoeCd = Math.max(0, st.aoeCd - dt);
      st.gapTimer = Math.max(0, st.gapTimer - dt);
      if (st.gapTimer > 0) return;

      // 技能 3（近身優先）：任何存活隊員進入近戰揮翅範圍且冷卻就緒 → 直接轉向該近身目標觸發 sweep 揮翅
      if (
        st.sweepCd <= 0 &&
        closestOp &&
        closestDist <= FREED_ANGEL_CONFIG.wingSweepRange + 14 &&
        !segmentHitsWall(boss.x, boss.y, closestOp.x, closestOp.y)
      ) {
        st.lastSkill = 'sweep';
        const sweepAng = Math.atan2(closestOp.y - boss.y, closestOp.x - boss.x);
        boss.aimAngle = sweepAng;
        this._lastSweepAngle = sweepAng;
        st.active = {
          type: 'sweep',
          timer: 0,
          maxTimer: FREED_ANGEL_CONFIG.wingSweepChargeTime,
          hitTriggered: false,
          angle: sweepAng,
          targetId: closestOp.id,
        };
        return;
      }

      // 技能 4：多發紅圈定點 AOE＋輕度預判封走位（2 顆；Boss <= 50% HP 升為 3 顆）
      if (st.aoeCd <= 0 && (st.lastSkill !== 'aoe' || (st.featherCd > 0 && st.sweepCd > 0))) {
        const aoeTotal = phase2Escalated ? FREED_ANGEL_CONFIG.aoeCountPhase2 : FREED_ANGEL_CONFIG.aoeCount;
        const vx = (nearestOp.moveVx || 0) + (nearestOp.vx || 0);
        const vy = (nearestOp.moveVy || 0) + (nearestOp.vy || 0);
        const spd = Math.hypot(vx, vy);

        let leadX = 0;
        let leadY = 0;
        let ux = 0;
        let uy = 1;
        if (spd >= 20) {
          ux = vx / spd;
          uy = vy / spd;
          const rawLead = Math.min(FREED_ANGEL_CONFIG.aoeMaxLeadDist, spd * FREED_ANGEL_CONFIG.aoeLeadTime);
          leadX = ux * rawLead;
          leadY = uy * rawLead;
        } else {
          const angFromBoss = Math.atan2(nearestOp.y - boss.y, nearestOp.x - boss.x);
          ux = Math.cos(angFromBoss);
          uy = Math.sin(angFromBoss);
        }

        const perpX = -uy;
        const perpY = ux;
        const flank = FREED_ANGEL_CONFIG.aoeFlankOffset;
        const clampCenter = (cx, cy) => {
          const pt = {
            x: clamp(cx, 170, 1110),
            y: clamp(cy, 66, 1412),
          };
          resolveCircleWalls(pt, 22);
          if (pointInWall(pt.x, pt.y, 12)) {
            const safe = clampOutsideWalls(pt.x, pt.y, 22);
            pt.x = safe.x;
            pt.y = safe.y;
          }
          return pt;
        };

        const centers = [
          // 第 1 顆：目標前方輕度預判
          { ...clampCenter(nearestOp.x + leadX, nearestOp.y + leadY), isLead: true, leadDx: leadX, leadDy: leadY },
        ];
        if (aoeTotal >= 2) {
          // 第 2 顆：側前方／退路錯落布設，保留可滑步脫離的縫隙
          centers.push({
            ...clampCenter(nearestOp.x + leadX * 0.45 + perpX * flank, nearestOp.y + leadY * 0.45 + perpY * flank),
            isLead: false,
            leadDx: 0,
            leadDy: 0,
          });
        }
        if (aoeTotal >= 3) {
          // 第 3 顆（二段升溫 <= 50% HP）：反向側翼封走位，保留後方或滑步空隙
          centers.push({
            ...clampCenter(nearestOp.x - ux * 28 - perpX * flank, nearestOp.y - uy * 28 - perpY * flank),
            isLead: false,
            leadDx: 0,
            leadDy: 0,
          });
        }

        for (const c of centers) {
          this.freedAoeZones.push({
            x: c.x,
            y: c.y,
            radius: FREED_ANGEL_CONFIG.aoeRadius,
            elapsed: 0,
            chargeTime: FREED_ANGEL_CONFIG.aoeChargeTime,
            isLead: c.isLead,
            leadDx: c.leadDx,
            leadDy: c.leadDy,
            phase2: phase2Escalated,
          });
        }
        st.aoeCd = FREED_ANGEL_CONFIG.aoeCooldown * cdMult;
        st.lastSkill = 'aoe';
        st.gapTimer = FREED_ANGEL_CONFIG.globalSkillGap * cdMult;
        this._aoeCastHoldTimer = 0.92;
        return;
      }

      // 技能 2：單根巨型蓄力黑羽
      if (st.featherCd <= 0 && (st.lastSkill !== 'feather' || st.sweepCd > 0)) {
        st.lastSkill = 'feather';
        st.active = {
          type: 'feather',
          timer: 0,
          maxTimer: FREED_ANGEL_CONFIG.featherChargeTime,
          angle: Math.atan2(nearestOp.y - boss.y, nearestOp.x - boss.x),
        };
        return;
      }
    },

    _startPriestCutscene(ctx, boss) {
      boss.hp = 0;
      boss.dead = false;
      boss.captured = false;
      boss.state = 'patrol';
      boss.stunTimer = 99;
      boss.kbVx = 0;
      boss.kbVy = 0;
      this.freedFeathers = [];
      this.freedAoeZones = [];
      this.freedSanityRipples = [];
      if (this.freedSkillState) this.freedSkillState.active = null;
      ctx.input.mouseDown = false;

      // 依 Boss 倒下所在區塊，將表演座標安全收束到「同一可走廳室中央」，絕不跨隔牆
      let stageX = 640;
      let stageY = 290;
      let priestStartY = 392;
      let priestTargetY = 354;
      let squadSlots = [];

      if (boss.y < 235) {
        // 祭壇密室 (y: 34..226)
        stageX = clamp(boss.x, 460, 820);
        stageY = 104;
        priestStartY = 204;
        priestTargetY = 172;
        squadSlots = [
          { x: stageX - 96, y: 132 },
          { x: stageX + 96, y: 132 },
          { x: stageX - 118, y: 178 },
        ];
      } else if (boss.y < 435) {
        // 祈禱廳 (y: 244..426，避開兩排石柱 x:434..468 / 812..846)
        stageX = 640;
        stageY = 308;
        priestStartY = 408;
        priestTargetY = 368;
        squadSlots = [
          { x: stageX - 98, y: 326 },
          { x: stageX + 98, y: 326 },
          { x: stageX - 114, y: 376 },
        ];
      } else {
        // 中廊 (y: 424..596)
        stageX = 640;
        stageY = 486;
        priestStartY = 582;
        priestTargetY = 548;
        squadSlots = [
          { x: stageX - 88, y: 502 },
          { x: stageX + 88, y: 502 },
          { x: stageX - 112, y: 552 },
        ];
      }

      boss.x = stageX;
      boss.y = stageY;

      // 將存活的二隊幹員收束進鏡頭內的安全站位，避免餃子上空失聯或重疊於牆／Boss 中心
      const aliveOps = ctx.squad.operatives.filter((o) => o.status === 'alive' || o.status === 'insane');
      aliveOps.forEach((op, idx) => {
        const slot = squadSlots[idx] || { x: stageX + (idx % 2 === 0 ? -92 : 92), y: stageY + 24 };
        op.x = slot.x;
        op.y = slot.y;
        op.vx = 0;
        op.vy = 0;
        op.aimAngle = Math.atan2(stageY - op.y, stageX - op.x);
        resolveCircleWalls(op, op.radius);
      });

      this.cutscene = {
        phase: 'walk',
        timer: 0,
        amenElapsed: 0,
        priest: {
          x: stageX,
          y: priestStartY,
          startX: stageX,
          startY: priestStartY,
          targetX: stageX,
          targetY: priestTargetY,
          spoke: false,
        },
        bossX: stageX,
        bossY: stageY,
      };
      ctx.camera?.focusTarget(stageX, stageY + 34, 4.2, { zoom: 1.44 });
    },

    _updatePriestCutscene(dt, ctx) {
      const cs = this.cutscene;
      if (!cs) return;
      cs.timer += dt;
      const p = cs.priest;

      if (cs.phase === 'walk') {
        const frac = clamp(cs.timer / FREED_ANGEL_CONFIG.priestWalkDuration, 0, 1);
        const eased = 1 - Math.pow(1 - frac, 2);
        p.x = p.startX + (p.targetX - p.startX) * eased;
        p.y = p.startY + (p.targetY - p.startY) * eased;
        if (frac >= 1) {
          cs.phase = 'amen';
          cs.timer = 0;
          cs.amenElapsed = 0;
          p.spoke = true;
          ctx.audio.playSealSuccess();
        }
        return;
      }

      if (cs.phase === 'amen') {
        cs.amenElapsed += dt;
        if (cs.timer >= FREED_ANGEL_CONFIG.priestAmenDuration) {
          const boss =
            ctx.enemyMgr.targets?.find((t) => t.isReal) || ctx.enemyMgr.boss;
          if (boss) boss.captured = true;
          this.cutscene = null;
          this._outcome = 'captured';
        }
      }
    },

    checkWinCondition() {
      if (this._outcome === 'captured') {
        return {
          won: true,
          outcome: 'captured',
          label: '已收容 — 異界行動 #02',
          stampSubtext: '異界行動 #02',
          note: '三座祭壇全數破壞，墮天使無敵護盾瓦解並成功收容。',
        };
      }
      return null;
    },

    // ============================================================
    // 關卡專屬程式化美術渲染（《聖骸教堂》風格）
    // ============================================================
    drawStageFloor(ctx) {
      // 0) 離屏快取地板與牆外剖面：暖暗棕紅中央矩形地磚、紅地毯暗金滾邊、牆體 45° 斜線紋理、壁龕與對稱石棺
      //    獨立於地板層，確保小兵與幹員永遠繪製於紅毯與走道地板之上
      ctx.drawImage(this._ensureArtCache(), 0, 0);

      // 雙層細線同心圓法陣（地板層，圍繞祭壇密室核心）
      ctx.save();
      ctx.translate(640, 130);
      ctx.strokeStyle = 'rgba(212, 168, 72, 0.34)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, 88, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.42)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.arc(0, 0, 74, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([4, 6]);
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.28)';
      ctx.beginPath();
      ctx.arc(0, 0, 81, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      // 放射細刻線
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.22)';
      for (let i = 0; i < 8; i++) {
        const ang = (Math.PI / 4) * i;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * 74, Math.sin(ang) * 74);
        ctx.lineTo(Math.cos(ang) * 88, Math.sin(ang) * 88);
        ctx.stroke();
      }
      ctx.restore();
    },

    drawStageEntities(ctx, time, _flow, squad, enemyMgr, input) {
      // 1) 成簇點狀燭台群（每簇 5～7 顆暖白／金橘色光點＋小半徑柔光）
      for (let i = 0; i < CANDLE_CLUSTERS.length; i++) {
        const cl = CANDLE_CLUSTERS[i];
        drawCandleCluster(ctx, cl.x, cl.y, cl.count, time, true, i);
      }

      // 3) 5 條環狀金屬節點鎖鏈（連接墮天使與地面法陣／祭壇 III）
      const boss = enemyMgr.boss;
      if (boss && !boss.captured && !this.altars[2]?.destroyed) {
        for (const ch of CHAIN_ANCHORS) {
          drawLinkedChain(
            ctx,
            ch.x,
            ch.y,
            boss.x + ch.fromOffset.x,
            boss.y + ch.fromOffset.y,
            time,
            this.angelAwake
          );
        }
      }

      // 4) 祈禱廳 4 座可破壞指引燈
      for (let i = 0; i < this.guidingLamps.length; i++) {
        const l = this.guidingLamps[i];
        drawCandleCluster(ctx, l.x, l.y, 6, time, !l.destroyed, 20 + i);
        if (!l.destroyed) {
          drawEnhancedBar(ctx, l.x, l.y + 18, 34, 5.5, l.hp / l.maxHp, 'lamp');
        }
      }

      // 5) 祭壇密室結界封鎖線已關閉（地板與門口動線保持乾淨通暢）

      // 6) 掉落中的破城大錘＋持槌者自動蓄力光環與硬直提示
      if (this.droppedHammer) {
        drawDroppedHammer(ctx, this.droppedHammer.x, this.droppedHammer.y, time);
      }
      if (this._phase === 2 && this.hammerHolderId) {
        const holder = squad.operatives.find((o) => o.id === this.hammerHolderId && o.status === 'alive');
        if (holder) {
          if (this.hammerChargeTimer > 0.02) {
            const frac = clamp(this.hammerChargeTimer / HAMMER_CHARGE_DURATION, 0, 1);
            const readyToRelease = this.hammerChargeTimer >= HAMMER_MIN_RELEASE_CHARGE;
            const cleave = getHammerCleave(holder);

            ctx.save();
            ctx.translate(cleave.x, cleave.y);

            // 1) 低飽和暗金水平橫掃扇形預示（1:1 對應 cleave 方向與半徑 88px，取代舊版垂直圓形落點）
            const wedgeR = cleave.innerRadius + (cleave.radius - cleave.innerRadius) * (0.28 + frac * 0.72);
            const wedgeGrad = ctx.createRadialGradient(0, 0, cleave.innerRadius, 0, 0, cleave.radius);
            wedgeGrad.addColorStop(0, 'rgba(200, 160, 72, 0)');
            wedgeGrad.addColorStop(0.55, `rgba(200, 160, 72, ${(0.03 + frac * 0.06).toFixed(3)})`);
            wedgeGrad.addColorStop(1, `rgba(216, 184, 108, ${(0.07 + frac * 0.12).toFixed(3)})`);
            ctx.fillStyle = wedgeGrad;
            ctx.beginPath();
            ctx.arc(0, 0, wedgeR, cleave.ang - cleave.halfFov, cleave.ang + cleave.halfFov);
            ctx.arc(0, 0, cleave.innerRadius, cleave.ang + cleave.halfFov, cleave.ang - cleave.halfFov, true);
            ctx.closePath();
            ctx.fill();

            // 1:1 實際判定外緣虛線扇弧（清楚預示橫掃半徑與正負 101° 範圍）
            ctx.setLineDash([5, 4]);
            ctx.strokeStyle = `rgba(200, 160, 72, ${(0.32 + frac * 0.34).toFixed(3)})`;
            ctx.lineWidth = readyToRelease ? 1.25 : 1.0;
            ctx.beginPath();
            ctx.arc(0, 0, cleave.radius, cleave.ang - cleave.halfFov, cleave.ang + cleave.halfFov);
            ctx.stroke();
            ctx.setLineDash([]);

            // 兩側收束邊線（極細低干擾，不搶角色與血條視覺）
            ctx.strokeStyle = `rgba(200, 160, 72, ${(0.18 + frac * 0.24).toFixed(3)})`;
            ctx.lineWidth = 0.95;
            for (const side of [-1, 1]) {
              const ea = cleave.ang + side * cleave.halfFov;
              ctx.beginPath();
              ctx.moveTo(Math.cos(ea) * cleave.innerRadius, Math.sin(ea) * cleave.innerRadius);
              ctx.lineTo(Math.cos(ea) * cleave.radius, Math.sin(ea) * cleave.radius);
              ctx.stroke();
            }

            // 滿蓄待機提示：外緣柔和亮起細暗金實線弧（不閃爍霓虹、不提前出傷）
            if (frac >= 0.999) {
              ctx.strokeStyle = 'rgba(228, 200, 130, 0.72)';
              ctx.lineWidth = 1.6;
              ctx.beginPath();
              ctx.arc(0, 0, cleave.radius, cleave.ang - cleave.halfFov * 0.96, cleave.ang + cleave.halfFov * 0.96);
              ctx.stroke();
            }

            // 2) 持錘者身側極克制的暗金橫掃蓄力弧（由左向右蓄勢填滿）
            const arcR = holder.radius + 7;
            ctx.strokeStyle = 'rgba(200, 160, 72, 0.22)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(0, 0, arcR, cleave.ang - cleave.halfFov, cleave.ang + cleave.halfFov);
            ctx.stroke();

            ctx.strokeStyle = readyToRelease ? '#D4B05A' : '#A88940';
            ctx.lineWidth = 2.6;
            const span = cleave.halfFov * 2 * frac;
            ctx.beginPath();
            ctx.arc(0, 0, arcR, cleave.ang - span * 0.5, cleave.ang + span * 0.5);
            ctx.stroke();
            ctx.restore();
          } else if (this.hammerInterruptStun > 0) {
            ctx.save();
            ctx.translate(holder.x, holder.y);
            ctx.strokeStyle = 'rgba(184, 66, 66, 0.7)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(0, 0, holder.radius + 7, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      // 6.5) 大錘水平橫掃（cleave）寬扇形殘影（0.21s 俐落淡出，完全取代舊版垂直圓形衝擊波環）
      for (const ef of this.hammerSlamEffects) {
        const t = clamp(ef.elapsed / Math.max(0.01, ef.duration), 0, 1);
        const ease = 1 - Math.pow(1 - t, 2.8);
        const alpha = (1 - t) * (1 - t * 0.2);
        const outerR = ef.radius;
        const innerR = ef.innerRadius ?? HAMMER_CLEAVE_INNER_RADIUS;
        const startA = ef.angle - ef.halfFov;
        const endA = ef.angle + ef.halfFov;
        const sweepTailA = startA + (endA - startA) * Math.max(0, ease * 0.42);

        ctx.save();
        ctx.translate(ef.x, ef.y);

        // A) 寬扇形水平橫掃漸層殘影帶（1:1 對齊判定扇形外徑 outerR）
        const fanGrad = ctx.createRadialGradient(0, 0, innerR, 0, 0, outerR);
        fanGrad.addColorStop(0, 'rgba(200, 160, 72, 0)');
        fanGrad.addColorStop(0.45, `rgba(176, 141, 66, ${((ef.hitCount > 0 ? 0.16 : 0.11) * alpha).toFixed(3)})`);
        fanGrad.addColorStop(0.84, `rgba(216, 184, 108, ${((ef.hitCount > 0 ? 0.34 : 0.25) * alpha).toFixed(3)})`);
        fanGrad.addColorStop(1, `rgba(232, 206, 140, ${((ef.hitCount > 0 ? 0.48 : 0.34) * alpha).toFixed(3)})`);
        ctx.fillStyle = fanGrad;
        ctx.beginPath();
        ctx.arc(0, 0, outerR, sweepTailA, endA);
        ctx.arc(0, 0, innerR + (outerR - innerR) * 0.18 * ease, endA, sweepTailA, true);
        ctx.closePath();
        ctx.fill();

        // B) 次層內側拖尾速度線（強化水平橫掃動勢感）
        ctx.strokeStyle = `rgba(200, 160, 72, ${(0.42 * alpha).toFixed(3)})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(0, 0, outerR * 0.78, sweepTailA + 0.08, endA - 0.06);
        ctx.stroke();

        // C) 銳利外緣刀弧（精準對應 1:1 實際命中邊界）
        ctx.strokeStyle = `rgba(232, 206, 140, ${((ef.hitCount > 0 ? 0.92 : 0.78) * alpha).toFixed(3)})`;
        ctx.lineWidth = (ef.hitCount > 0 ? 3.2 : 2.3) * (1 - t * 0.45);
        ctx.beginPath();
        ctx.arc(0, 0, outerR, sweepTailA, endA);
        ctx.stroke();
        ctx.restore();
      }

      // 7) 三座祭壇（祭壇 III 升級為帶金色微光與十字光芒的矩形發光祭壇）
      for (const a of this.altars) {
        const showAltarLabel = isNearOrHovered(a.x, a.y, squad, input, 130, 60);
        ctx.save();
        ctx.translate(a.x, a.y);

        if (a.destroyed) {
          // 貼地低對比焦黑爆痕（移除大圓盤 X 與常駐文字標籤，不搶紅地毯視覺）
          const scorch = ctx.createRadialGradient(0, 0, 2, 0, 0, a.radius * 1.15);
          scorch.addColorStop(0, 'rgba(6, 7, 10, 0.62)');
          scorch.addColorStop(0.55, 'rgba(12, 13, 18, 0.34)');
          scorch.addColorStop(1, 'rgba(12, 13, 18, 0)');
          ctx.fillStyle = scorch;
          ctx.beginPath();
          ctx.arc(0, 0, a.radius * 1.15, 0, Math.PI * 2);
          ctx.fill();

          // 細微藍圖放射裂紋
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
          ctx.lineWidth = 0.9;
          const cracks = [
            [0, -2, -9, -13, -15, -15],
            [2, 1, 10, -8, 17, -10],
            [-2, 3, -11, 10, -16, 14],
            [1, 3, 9, 12, 14, 17],
          ];
          for (const c of cracks) {
            ctx.beginPath();
            ctx.moveTo(c[0], c[1]);
            ctx.lineTo(c[2], c[3]);
            ctx.lineTo(c[4], c[5]);
            ctx.stroke();
          }

          // 少量貼地散落暗色碎石
          const chips = [
            [-11, -4, 4, 2.5, 0.3],
            [12, 3, 3.5, 2.5, -0.5],
            [-4, 11, 4.5, 2.8, 0.8],
            [7, -11, 3, 2, 0.2],
            [2, 2, 3.5, 2.2, -0.4],
          ];
          for (const [cx, cy, cw, ch, rot] of chips) {
            ctx.save();
            ctx.translate(cx, cy);
            ctx.rotate(rot);
            ctx.fillStyle = 'rgba(30, 36, 46, 0.72)';
            ctx.fillRect(-cw / 2, -ch / 2, cw, ch);
            ctx.restore();
          }
          ctx.restore();
          continue;
        }

        if (a.id === 'altar_3') {
          // 矩形金色十字發光祭壇
          const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 44);
          g.addColorStop(0, 'rgba(254, 240, 138, 0.42)');
          g.addColorStop(0.5, 'rgba(234, 179, 8, 0.16)');
          g.addColorStop(1, 'rgba(234, 179, 8, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(0, 0, 44, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = a.hurtFlash > 0 ? '#FFFFFF' : '#261A0C';
          ctx.strokeStyle = a.chargePct > 0 ? '#C96D3B' : '#D4A848';
          ctx.shadowColor = '#D4A848';
          ctx.shadowBlur = a.glowTimer > 0 ? 8 : 4;
          ctx.lineWidth = 2.4;
          ctx.fillRect(-27, -15, 54, 30);
          ctx.strokeRect(-27, -15, 54, 30);
          ctx.shadowBlur = 0;

          // 中央十字光芒
          ctx.strokeStyle = '#FEF9C3';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(-14, 0);
          ctx.lineTo(14, 0);
          ctx.moveTo(0, -9);
          ctx.lineTo(0, 9);
          ctx.stroke();

          drawEnhancedBar(ctx, 0, 20, 50, 6, a.hp / a.maxHp, 'hp');
          if (a.chargePct > 0) {
            const cFrac = clamp(a.chargePct / 100, 0, 1);
            ctx.strokeStyle = '#C96D3B';
            ctx.lineWidth = 2.6;
            ctx.beginPath();
            ctx.arc(0, 0, a.radius + 8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * cFrac);
            ctx.stroke();
          }
          ctx.restore();
          continue;
        }

        const glowBoost = a.glowTimer > 0 ? 7 + Math.sin(time * 24) * 2 : 3 + a.chargePct * 0.04;
        const rimColor = a.glowTimer > 0 ? '#D4425E' : a.chargePct >= 30 ? '#C96D3B' : '#B84255';

        if (a.chargePct > 0 || a.glowTimer > 0) {
          ctx.strokeStyle = rimColor;
          ctx.globalAlpha = 0.45 + Math.sin(time * 10) * 0.25;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(0, 0, a.radius + 8 + (a.chargePct / 100) * 7, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }

        ctx.fillStyle = a.hurtFlash > 0 ? '#FFFFFF' : 'rgba(42, 10, 18, 0.94)';
        ctx.strokeStyle = rimColor;
        ctx.shadowColor = rimColor;
        ctx.shadowBlur = glowBoost;
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const ang = (Math.PI / 3) * i - Math.PI / 6;
          const px = Math.cos(ang) * a.radius;
          const py = Math.sin(ang) * a.radius;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.shadowBlur = 0;

        ctx.fillStyle = '#FEF08A';
        ctx.font = '900 13px "Consolas", serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(a.roman, 0, 1);

        drawEnhancedBar(ctx, 0, a.radius + 5, 48, 6, a.hp / a.maxHp, 'hp');

        if (a.chargePct > 0) {
          const cFrac = clamp(a.chargePct / 100, 0, 1);
          ctx.strokeStyle = '#C96D3B';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(0, 0, a.radius + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * cFrac);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 7.5) 二階段脫困後：地上清晰暗紅圈定點 AOE（繪製於 Boss 之下，確保正確的地面預警圖層）
      for (const z of this.freedAoeZones) {
        const frac = clamp(z.elapsed / Math.max(0.01, z.chargeTime), 0, 1);
        const remain = z.chargeTime - z.elapsed;
        const nearPop = remain <= 0.25;
        const flashPulse = nearPop ? 0.55 + Math.sin(time * 42) * 0.45 : 0;
        ctx.save();
        ctx.fillStyle = `rgba(127, 29, 45, ${0.12 + flashPulse * 0.14})`;
        ctx.beginPath();
        ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = `rgba(184, 52, 74, ${0.18 + frac * 0.26 + flashPulse * 0.16})`;
        ctx.beginPath();
        ctx.arc(z.x, z.y, z.radius * frac, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = nearPop ? `rgba(253, 186, 198, ${(0.8 + flashPulse * 0.2).toFixed(2)})` : 'rgba(209, 68, 90, 0.92)';
        ctx.lineWidth = nearPop ? 2.2 : 1.8;
        ctx.beginPath();
        ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = `rgba(251, 207, 214, ${(0.38 + flashPulse * 0.35).toFixed(2)})`;
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.arc(z.x, z.y, z.radius - 2.4, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = nearPop ? 'rgba(255, 228, 230, 0.88)' : 'rgba(244, 114, 134, 0.78)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.arc(z.x, z.y, z.radius * frac, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 8) 墮天使專屬造型（優先使用 3D 烘焙透明精靈圖，未載入或失敗時自動退回原 2D 造型）
      if (boss && !boss.captured) {
        ensureBossSpriteLoaded();
        ctx.save();
        ctx.translate(boss.x, boss.y);

        const activeOp = squad.active;
        if (!this.cutscene && activeOp && activeOp.status === 'alive' && (this.angelAwake || activeOp.y < 540)) {
          ctx.save();
          ctx.strokeStyle = this.angelAwake ? 'rgba(244, 63, 94, 0.52)' : 'rgba(244, 63, 94, 0.22)';
          ctx.lineWidth = this.angelAwake ? 1.8 : 1.1;
          ctx.setLineDash([6, 6]);
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(activeOp.x - boss.x, activeOp.y - boss.y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }

        if (bossSpriteAsset.ready && bossSpriteAsset.img && bossSpriteAsset.meta) {
          const meta = bossSpriteAsset.meta;
          const activeSkill = this.freedSkillState?.active?.type || null;
          let animState = 'idle';
          if (!this.freedMode || boss.dormant || boss.invulnerable) {
            animState = 'bound';
          } else if (activeSkill === 'sweep' || this._sweepHoldTimer > 0) {
            animState = 'sweep';
          } else if (activeSkill === 'feather' || this._aoeCastHoldTimer > 0) {
            animState = 'cast';
          }
          const stInfo = meta.states?.[animState] || meta.states?.idle || { startIndex: 12, frames: 12, fps: 6.5 };
          const stateImg = (stInfo.image && bossSpriteAsset.stateImgs?.[animState]) || bossSpriteAsset.img;
          const useCustomSheet = Boolean(stInfo.image && bossSpriteAsset.stateImgs?.[animState]);
          const cols = (useCustomSheet && stInfo.cols) || meta.cols || 8;
          const cw = (useCustomSheet && stInfo.cellWidth) || meta.cellWidth || 200;
          const ch = (useCustomSheet && stInfo.cellHeight) || meta.cellHeight || 200;
          const frameCount = Math.max(1, (!useCustomSheet && animState === 'sweep' ? 12 : stInfo.frames) || 1);
          const startIdx = !useCustomSheet && animState === 'sweep' ? 36 : stInfo.startIndex;
          let localFrame;
          if (animState === 'sweep') {
            // 揮翅動畫每次觸發皆從第 0 幀完整播放至最後一幀（20 幀 F37–F56），避免全局時鐘取模導致跳幀
            const sweepElapsed =
              activeSkill === 'sweep'
                ? this.freedSkillState?.active?.timer || 0
                : FREED_ANGEL_CONFIG.wingSweepChargeTime + Math.max(0, (this._sweepHoldTotal || 0.26) - (this._sweepHoldTimer || 0));
            const sweepFps = useCustomSheet ? stInfo.fps || 19.2 : 11.5;
            localFrame = clamp(Math.floor(sweepElapsed * sweepFps), 0, frameCount - 1);
          } else {
            localFrame = Math.floor(time * (stInfo.fps || 6.5)) % frameCount;
          }
          let sx;
          let sy;
          if (typeof startIdx === 'number') {
            const atlasIdx = startIdx + localFrame;
            sx = (atlasIdx % cols) * cw;
            sy = Math.floor(atlasIdx / cols) * ch;
          } else {
            sx = localFrame * cw;
            sy = (stInfo.row || 0) * ch;
          }
          const drawSize =
            (useCustomSheet && stInfo.drawSize) ||
            (animState === 'bound' ? 274 : animState === 'sweep' ? 342 : 306);
          const anchorX = (useCustomSheet && stInfo.anchorX != null ? stInfo.anchorX : meta.anchorX) ?? 0.5;
          const anchorY = (useCustomSheet && stInfo.anchorY != null ? stInfo.anchorY : meta.anchorY) ?? 0.44;
          const hoverY =
            animState === 'bound'
              ? Math.sin(time * 1.45) * 2.0
              : animState === 'sweep'
                ? Math.sin(time * 3.1) * 2.6
                : animState === 'cast'
                  ? Math.sin(time * 3.6) * 5.2
                  : Math.sin(time * 2.2) * 4.8;
          const dx = -drawSize * anchorX;
          const dy = -drawSize * anchorY + hoverY;

          // 柔和接地陰影（等比放大至 ~1.65×，徑向漸層淡出，區隔巨型黑曜石雕像、暗紅滾邊與紅毯／暗地板）
          const shadowScale = 1 - hoverY * 0.008;
          const shadowRx = (animState === 'bound' ? 80 : animState === 'sweep' ? 110 : 98) * shadowScale;
          const shadowRy = (animState === 'bound' ? 27 : animState === 'sweep' ? 37 : 34) * shadowScale;
          ctx.save();
          ctx.translate(0, 74);
          ctx.scale(1, shadowRy / shadowRx);
          const shadowGrad = ctx.createRadialGradient(0, 0, shadowRx * 0.12, 0, 0, shadowRx);
          shadowGrad.addColorStop(0, 'rgba(2, 4, 8, 0.58)');
          shadowGrad.addColorStop(0.55, 'rgba(2, 4, 8, 0.28)');
          shadowGrad.addColorStop(1, 'rgba(2, 4, 8, 0)');
          ctx.fillStyle = shadowGrad;
          ctx.beginPath();
          ctx.arc(0, 0, shadowRx, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          // 微暗金／石板灰環境托底背光（等比放大至 ~1.65×，冷石板灰＋古暗金雙層托底，確保暗紅滾邊與黑曜石不融進紅毯或暗地板）
          const rimR = animState === 'cast' ? 178 : animState === 'sweep' ? 192 : animState === 'bound' ? 150 : 166;
          const rimY = -8 + hoverY * 0.4;
          const rimGrad = ctx.createRadialGradient(0, rimY, 18, 0, rimY, rimR);
          if (animState === 'bound') {
            rimGrad.addColorStop(0, 'rgba(156, 170, 188, 0.21)');
            rimGrad.addColorStop(0.42, 'rgba(176, 141, 66, 0.17)');
            rimGrad.addColorStop(0.72, 'rgba(58, 69, 84, 0.12)');
            rimGrad.addColorStop(1, 'rgba(15, 20, 28, 0)');
          } else if (animState === 'cast') {
            rimGrad.addColorStop(0, 'rgba(176, 141, 66, 0.23)');
            rimGrad.addColorStop(0.45, 'rgba(148, 163, 184, 0.19)');
            rimGrad.addColorStop(0.75, 'rgba(122, 46, 58, 0.10)');
            rimGrad.addColorStop(1, 'rgba(15, 20, 28, 0)');
          } else {
            rimGrad.addColorStop(0, 'rgba(156, 170, 188, 0.22)');
            rimGrad.addColorStop(0.46, 'rgba(176, 141, 66, 0.16)');
            rimGrad.addColorStop(0.74, 'rgba(58, 69, 84, 0.11)');
            rimGrad.addColorStop(1, 'rgba(15, 20, 28, 0)');
          }
          ctx.fillStyle = rimGrad;
          ctx.beginPath();
          ctx.arc(0, rimY, rimR, 0, Math.PI * 2);
          ctx.fill();

          // 束縛態暗紅護盾虛線環
          if (boss.invulnerable) {
            ctx.save();
            ctx.rotate(-time * 0.9);
            ctx.strokeStyle = 'rgba(184, 66, 85, 0.62)';
            ctx.lineWidth = 1.8;
            ctx.setLineDash([12, 8]);
            ctx.beginPath();
            ctx.arc(0, 6, boss.radius + 42, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();
          }

          // 繪製 3D 烘焙透明精靈圖
          // 新版 Blender 20 幀 sweep 由左側蓄勢向右貫穿（+X），目標在左側（aimCos < 0）時水平翻轉使揮擊與撲進方向 100% 一致；收尾幀鎖定原揮擊角不跳向
          const effectiveAim =
            animState === 'sweep'
              ? (activeSkill === 'sweep' ? (this.freedSkillState?.active?.angle ?? boss.aimAngle) : (this._lastSweepAngle ?? boss.aimAngle))
              : boss.aimAngle;
          const aimCos = Math.cos(effectiveAim ?? Math.PI / 2);
          const flipX =
            animState === 'sweep'
              ? useCustomSheet
                ? aimCos < 0
                  ? -1
                  : 1
                : aimCos >= 0
                  ? -1
                  : 1
              : aimCos < -0.15
                ? -1
                : 1;
          ctx.save();
          if (flipX === -1) ctx.scale(-1, 1);
          ctx.drawImage(stateImg, sx, sy, cw, ch, dx, dy, drawSize, drawSize);

          // 受擊回饋：克制的同輪廓微亮閃光
          if (boss.hurtFlash > 0) {
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = clamp(boss.hurtFlash * 2.8, 0.16, 0.34);
            ctx.drawImage(stateImg, sx, sy, cw, ch, dx, dy, drawSize, drawSize);
          }
          ctx.restore();
          // 舊版頭頂浮動小血條已移除，改由畫面頂端中央極簡暗金橫條（#stage-boss-hud）顯示
        } else {
          // Safe fallback：精靈圖未載入或失敗時使用原本 2D 造型
          const wingFlap = Math.sin(time * (this.angelAwake ? 5.4 : 2.2)) * 4;
          ctx.save();
          ctx.fillStyle = 'rgba(24, 10, 18, 0.94)';
          ctx.strokeStyle = this.angelAwake ? '#B84255' : '#9F1239';
          ctx.shadowColor = '#B84255';
          ctx.shadowBlur = this.angelAwake ? 6 : 3;
          ctx.lineWidth = 2.2;
          for (const side of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(side * 9, -4);
            ctx.quadraticCurveTo(side * 50, -26 + wingFlap, side * 72, -6 + wingFlap);
            ctx.lineTo(side * 52, 7 + wingFlap * 0.4);
            ctx.lineTo(side * 58, 18 + wingFlap * 0.3);
            ctx.lineTo(side * 32, 12);
            ctx.quadraticCurveTo(side * 20, 15, side * 9, 9);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();

          ctx.strokeStyle = '#C93B5B';
          ctx.shadowColor = '#C93B5B';
          ctx.shadowBlur = 5;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.ellipse(0, -16, 20, 6, 0, 0, Math.PI * 2);
          ctx.stroke();

          if (boss.invulnerable) {
            ctx.save();
            ctx.rotate(-time * 0.9);
            ctx.strokeStyle = 'rgba(184, 66, 85, 0.72)';
            ctx.lineWidth = 2;
            ctx.setLineDash([12, 8]);
            ctx.beginPath();
            ctx.arc(0, 0, boss.radius + 11, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();
          }

          ctx.fillStyle = '#3B0714';
          ctx.strokeStyle = '#C96A7E';
          ctx.lineWidth = 2.8;
          ctx.beginPath();
          ctx.arc(0, 0, boss.radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#FFE4E6';
          ctx.beginPath();
          ctx.arc(0, 1.5, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowBlur = 0;
          // 舊版頭頂浮動小血條已移除，統一由頂端中央極簡暗金橫條顯示
        }
        ctx.restore();
      }

      // 9) [失控] 叛變隊員紅框與紅字標記（單一組血條＋理智條改於 drawStageOverlay 覆蓋舊版預設細條）
      for (const op of squad.operatives) {
        if (op.status !== 'insane') continue;
        ctx.save();
        ctx.translate(op.x, op.y);
        ctx.strokeStyle = '#B84242';
        ctx.shadowColor = '#B84242';
        ctx.shadowBlur = 4;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(0, 0, op.radius + 6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.shadowBlur = 0;
        // 已移除 [失控] pill label，保留紅框標記
        ctx.restore();
      }

      // 10) [失控] 叛變隊員發射的紅色子彈
      for (const b of this.insaneBullets) {
        ctx.save();
        ctx.fillStyle = '#D9536A';
        ctx.shadowColor = '#B84242';
        ctx.shadowBlur = 3;
        ctx.beginPath();
        ctx.arc(b.x, b.y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 11) 地上 AOE 紅圈已移至 step 7.5（確保位於 Boss 本體之下）

      // 12) 二階段脫困後：不可躲避的 1px 暗紅穿牆理智波紋
      for (const rp of this.freedSanityRipples) {
        const alpha = clamp(1 - rp.radius / rp.maxRadius, 0.12, 0.78);
        ctx.save();
        ctx.strokeStyle = `rgba(184, 66, 85, ${alpha.toFixed(2)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.radius, 0, Math.PI * 2);
        ctx.stroke();
        if (rp.radius > 28) {
          ctx.strokeStyle = `rgba(158, 42, 59, ${(alpha * 0.55).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(rp.x, rp.y, rp.radius - 18, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 13) 二階段脫困後：巨型黑羽雙線窄帶蓄力軌道／揮翅扇形預警
      if (this.freedMode && this.freedSkillState?.active && boss && !boss.captured) {
        const act = this.freedSkillState.active;
        const frac = clamp(act.timer / Math.max(0.01, act.maxTimer), 0, 1);
        if (act.type === 'feather') {
          const locked = frac >= 0.72;
          const halfW = 8.5 - frac * 2.2;
          const trackLen = 580;
          ctx.save();
          ctx.translate(boss.x, boss.y);
          ctx.rotate(act.angle);

          // 漸亮窄帶底色
          ctx.fillStyle = locked
            ? `rgba(190, 48, 72, ${(0.22 + frac * 0.14).toFixed(2)})`
            : `rgba(158, 42, 59, ${(0.1 + frac * 0.12).toFixed(2)})`;
          ctx.fillRect(boss.radius + 8, -halfW, trackLen, halfW * 2);

          // 雙線平行軌道邊界
          ctx.strokeStyle = locked ? 'rgba(251, 180, 192, 0.92)' : `rgba(217, 83, 106, ${(0.55 + frac * 0.35).toFixed(2)})`;
          ctx.lineWidth = locked ? 1.5 : 1.1;
          if (!locked) ctx.setLineDash([10, 6]);
          ctx.beginPath();
          ctx.moveTo(boss.radius + 8, -halfW);
          ctx.lineTo(boss.radius + 8 + trackLen, -halfW);
          ctx.moveTo(boss.radius + 8, halfW);
          ctx.lineTo(boss.radius + 8 + trackLen, halfW);
          ctx.stroke();
          ctx.setLineDash([]);

          // 中央漸亮準心細芯
          ctx.strokeStyle = locked ? 'rgba(255, 228, 230, 0.85)' : 'rgba(244, 114, 134, 0.55)';
          ctx.lineWidth = locked ? 1.3 : 0.9;
          ctx.beginPath();
          ctx.moveTo(boss.radius + 8, 0);
          ctx.lineTo(boss.radius + 8 + trackLen, 0);
          ctx.stroke();

          // Boss 身上的暗紅蓄力亮核
          const coreR = 10 + frac * 14;
          const coreGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, coreR);
          coreGrad.addColorStop(0, `rgba(255, 228, 230, ${(0.55 + frac * 0.35).toFixed(2)})`);
          coreGrad.addColorStop(0.45, `rgba(209, 68, 90, ${(0.45 + frac * 0.35).toFixed(2)})`);
          coreGrad.addColorStop(1, 'rgba(158, 42, 59, 0)');
          ctx.fillStyle = coreGrad;
          ctx.beginPath();
          ctx.arc(0, 0, coreR, 0, Math.PI * 2);
          ctx.fill();

          // 蓄力中的巨型暗紅黑羽輪廓
          const len = 42 + frac * 44;
          ctx.fillStyle = '#18050A';
          ctx.strokeStyle = locked ? '#FBCFE8' : '#D9536A';
          ctx.lineWidth = locked ? 2.0 : 1.5;
          ctx.beginPath();
          ctx.moveTo(boss.radius + 10 + len, 0);
          ctx.lineTo(boss.radius + 10 + len * 0.32, -8.5);
          ctx.lineTo(boss.radius + 10, 0);
          ctx.lineTo(boss.radius + 10 + len * 0.32, 8.5);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        } else if (act.type === 'sweep') {
          const rng = FREED_ANGEL_CONFIG.wingSweepRange;
          const hf = FREED_ANGEL_CONFIG.wingSweepHalfFov;
          const hitTime = Math.max(0.05, FREED_ANGEL_CONFIG.wingSweepHitTime || 0.45);
          const windupFrac = clamp(act.timer / hitTime, 0, 1);
          const postFade = act.timer <= hitTime ? 1 : clamp(1 - (act.timer - hitTime) / 0.22, 0, 1);
          if (postFade > 0.01) {
            ctx.save();
            ctx.translate(boss.x, boss.y);
            ctx.fillStyle = `rgba(158, 42, 59, ${((0.11 + windupFrac * 0.17) * postFade).toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.arc(0, 0, rng * windupFrac, act.angle - hf, act.angle + hf);
            ctx.closePath();
            ctx.fill();

            ctx.strokeStyle = `rgba(184, 66, 85, ${(0.85 * postFade).toFixed(3)})`;
            ctx.lineWidth = act.timer >= hitTime * 0.88 && act.timer <= hitTime + 0.06 ? 1.8 : 1.2;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.arc(0, 0, rng, act.angle - hf, act.angle + hf);
            ctx.closePath();
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      // 14) 二階段脫困後：飛行中的單根巨型暗紅黑羽／暗矛（清晰黑羽身＋暗紅輪廓與尾跡）
      for (const f of this.freedFeathers) {
        const len = FREED_ANGEL_CONFIG.featherLength * 1.15;
        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.rotate(f.angle);

        // 漸層尾跡帶
        const tGrad = ctx.createLinearGradient(-len * 1.65, 0, -len * 0.2, 0);
        tGrad.addColorStop(0, 'rgba(158, 42, 59, 0)');
        tGrad.addColorStop(0.65, 'rgba(190, 62, 84, 0.36)');
        tGrad.addColorStop(1, 'rgba(244, 114, 134, 0.72)');
        ctx.fillStyle = tGrad;
        ctx.beginPath();
        ctx.moveTo(-len * 1.65, 0);
        ctx.lineTo(-len * 0.25, -6.5);
        ctx.lineTo(-len * 0.25, 6.5);
        ctx.closePath();
        ctx.fill();

        // 巨型深黑羽身＋暗紅輪廓
        ctx.fillStyle = '#140409';
        ctx.strokeStyle = '#E05B74';
        ctx.lineWidth = 2.1;
        ctx.beginPath();
        ctx.moveTo(len * 0.5, 0);
        ctx.lineTo(-len * 0.08, -11);
        ctx.lineTo(-len * 0.6, -4.5);
        ctx.lineTo(-len * 0.45, 0);
        ctx.lineTo(-len * 0.6, 4.5);
        ctx.lineTo(-len * 0.08, 11);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // 羽軸亮紅白細線
        ctx.strokeStyle = '#FFE4E6';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(-len * 0.38, 0);
        ctx.lineTo(len * 0.42, 0);
        ctx.stroke();
        ctx.restore();
      }

      // 15) 收尾過場：牧師走入現場喊「阿門。」
      if (this.cutscene?.priest) {
        const p = this.cutscene.priest;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.fillStyle = 'rgba(8, 11, 16, 0.92)';
        ctx.strokeStyle = '#D4A848';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // 白色領口／極簡十字標記
        ctx.strokeStyle = '#E2E8F0';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(0, -6);
        ctx.lineTo(0, 6);
        ctx.moveTo(-4.5, -1.5);
        ctx.lineTo(4.5, -1.5);
        ctx.stroke();

        // 僅保留神父「阿門。」一個 pill label
        if (p.spoke) {
          drawPillLabel(ctx, '「阿門。」', 0, -45, '#E8D8B5', '#FFFFFF', 10.5);
        }
        ctx.restore();
      }
    },

    isCutsceneActive() {
      return Boolean(this.cutscene);
    },

    isBossCharging() {
      return Boolean(this.freedMode && this.freedSkillState?.active);
    },

    getTopBossHudState(enemyMgr) {
      if (this._phase !== 2 || !this.freedMode || this.cutscene) return null;
      const boss = enemyMgr?.boss;
      if (!boss || boss.dead || boss.captured || boss.hp <= 0) return null;
      return {
        name: '墮天使',
        sub: 'FALLEN ANGEL',
        hp: boss.hp,
        maxHp: boss.maxHp,
      };
    },

    getHazardZones() {
      return this.freedMode && Array.isArray(this.freedAoeZones) ? this.freedAoeZones : [];
    },

    getSanityRipples() {
      return this.freedMode && Array.isArray(this.freedSanityRipples) ? this.freedSanityRipples : [];
    },

    getIncomingFeathers() {
      return this.freedMode && Array.isArray(this.freedFeathers) ? this.freedFeathers : [];
    },

    getLeimingSurvivalConfig(op) {
      if (!op || op.id !== 'leiming' || !this.freedMode || this._phase !== 2) return null;
      if (this.isHammerHolderAI(op)) return null;
      return {
        ...LEIMING_AI_SURVIVAL,
        playBounds: CHURCH_PLAY_BOUNDS,
      };
    },

    interruptBossCharge(boss, ctx) {
      const act = this.freedSkillState?.active;
      if (!act) return false;
      const bx = boss?.x ?? 640;
      const by = boss?.y ?? 200;
      const ang = act.angle ?? Math.PI / 2;
      // 蓄力軌道碎裂消散（冷白／暗金／暗紅碎片，無「打斷！」浮字）
      if (ctx?.effects) {
        for (let k = 1; k <= 5; k++) {
          const sx = bx + Math.cos(ang) * (24 + k * 46);
          const sy = by + Math.sin(ang) * (24 + k * 46);
          ctx.effects.spawnSquareDebris(sx, sy, ang, 4, 2.4, ['#E2E8F0', '#C8A864', '#B84255']);
        }
        ctx.effects.spawnRipple(bx, by, {
          color: '#E2E8F0',
          maxRadius: 96,
          duration: 0.28,
          count: 1,
          lineWidth: 1.5,
        });
      }
      if (act.type === 'feather') {
        this.freedSkillState.featherCd = Math.max(this.freedSkillState.featherCd, 2.6);
      } else if (act.type === 'sweep') {
        this.freedSkillState.sweepCd = Math.max(this.freedSkillState.sweepCd, 2.2);
      }
      this.freedSkillState.active = null;
      this.freedSkillState.gapTimer = Math.max(this.freedSkillState.gapTimer, 1.2);
      return true;
    },

    drawStageOverlay(ctx, time, _flow, squad) {
      // 1) 在 ui_renderer.js 繪製完角色之後，依鏡頭座標覆蓋繪製「唯一一組」血條（＋一隊專屬理智條）
      //    完全遮蓋舊版預設細條（active y:23..25.6 / inactive y:21..23.6），避免雙層重疊錯位
      if (squad && squad.operatives) {
        const cam = this._lastCamera;
        const camX = cam ? cam.x : WORLD_WIDTH / 2;
        const camY = cam ? cam.y : WORLD_HEIGHT / 2;
        const camZoom = cam ? cam.zoom : 1.3;

        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
        ctx.clip();
        ctx.translate(WORLD_WIDTH / 2, WORLD_HEIGHT / 2);
        ctx.scale(camZoom, camZoom);
        ctx.translate(-camX, -camY);

        for (const op of squad.operatives) {
          if (op.status !== 'alive' && op.status !== 'insane') continue;
          // 唯一一組極簡「一粗一細」低飽和角色狀態條（無厚灰框，寬 22px）
          const bw = 22;
          const bx = op.x - bw / 2;
          const hpY = op.y + 13.5;
          const hpH = 3.5;
          const hpRatio = clamp(op.hp / Math.max(1, op.maxHp), 0, 1);
          ctx.fillStyle = 'rgba(10, 12, 16, 0.72)';
          ctx.fillRect(bx, hpY, bw, hpH);
          if (hpRatio > 0) {
            ctx.fillStyle = hpRatio <= 0.35 ? '#963c40' : '#5a8a63';
            ctx.fillRect(bx, hpY, bw * hpRatio, hpH);
          }
          // 副條：僅在聖骸教堂一隊存活或二隊脫困戰期間且非免疫時繪製理智條（緊貼血條正下方 1px，高 2px）
          const showSanity =
            op.status === 'alive' &&
            !op.sanityImmune &&
            (this._phase === 1 || (this._phase === 2 && this.freedMode));
          if (showSanity) {
            const sanY = hpY + hpH + 1;
            const sanH = 2;
            const sanVal = clamp(op.sanity ?? 100, 0, 100);
            const sanRatio = sanVal / 100;
            ctx.fillStyle = 'rgba(10, 12, 16, 0.72)';
            ctx.fillRect(bx, sanY, bw, sanH);
            if (sanRatio > 0) {
              ctx.fillStyle = sanVal <= 25 ? '#963c40' : sanVal <= 50 ? '#a38443' : '#5d7e96';
              ctx.fillRect(bx, sanY, bw * sanRatio, sanH);
            }
          }
        }

        // 1.5) 持槌者最上層實體「破城大槌」（保證高於角色圓圈與地板，不只在蓄力時才畫）
        if (this._phase === 2 && this.hammerHolderId && this.altars.some((a) => !a.destroyed)) {
          const holder = squad.operatives.find((o) => o.id === this.hammerHolderId && o.status === 'alive');
          if (holder) {
            const chargeFrac = clamp(this.hammerChargeTimer / HAMMER_CHARGE_DURATION, 0, 1);
            const followFrac = clamp((this.hammerFollowThroughTimer || 0) / HAMMER_SLAM_VFX_DURATION, 0, 1);

            ctx.save();
            ctx.translate(holder.x, holder.y);
            if (followFrac > 0.01) {
              // 鬆開後俐落水平橫掃至對側收勢
              ctx.rotate(holder.aimAngle + (1 - followFrac) * 0.35 + 1.05 * followFrac);
              ctx.translate(10, 8 - followFrac * 18);
              ctx.rotate(0.85 * followFrac);
            } else {
              ctx.rotate(holder.aimAngle);
              // 蓄力時往身側水平拉開預示橫掃，不遮蓋腳下血條／理智條
              const pullBack = chargeFrac > 0.02 ? -chargeFrac * 5.5 : 0;
              const sidePull = chargeFrac > 0.02 ? -chargeFrac * 7.5 : 0;
              const swingTilt = chargeFrac > 0.02 ? -0.55 - chargeFrac * 0.85 : 0.35;
              ctx.translate(9 + pullBack, 11 + sidePull);
              ctx.rotate(swingTilt);
            }
            drawWarHammerShape(ctx, followFrac > 0.01 ? 0.45 : chargeFrac);
            ctx.restore();

            // 蓄力中於頭頂名牌上方繪製極克制的暗金細進度條（不遮蓋名牌或腳下血條／理智條）
            if (chargeFrac > 0.02) {
              const bw = 28;
              const bh = 3;
              const bx = holder.x - bw / 2;
              const by = holder.y - 31;
              ctx.fillStyle = 'rgba(10, 12, 16, 0.72)';
              ctx.fillRect(bx, by, bw, bh);
              ctx.fillStyle = '#C8A048';
              ctx.fillRect(bx, by, bw * chargeFrac, bh);
            }
          }
        }

        // 1.8) 牧師「阿門。」柔和白金擴散波紋演出（大範圍暈光＋4 層掃過整個聖殿與視野的暖白金波紋環）
        if (this.cutscene?.phase === 'amen') {
          const cs = this.cutscene;
          const t = clamp(cs.amenElapsed / Math.max(0.01, FREED_ANGEL_CONFIG.priestAmenDuration), 0, 1);
          const easeOut = 1 - Math.pow(1 - t, 2.0);
          const fadeOut = clamp(1 - Math.pow(t, 2.4), 0, 1);
          const cx = cs.bossX;
          const cy = cs.bossY + 12;

          // 大範圍柔和白金漸層光暈（掃過整個聖殿）
          const haloR = 110 + easeOut * 780;
          const haloGrad = ctx.createRadialGradient(cx, cy, Math.max(10, haloR * 0.08), cx, cy, haloR);
          haloGrad.addColorStop(0, `rgba(255, 251, 240, ${(0.44 * fadeOut).toFixed(3)})`);
          haloGrad.addColorStop(0.32, `rgba(242, 228, 196, ${(0.3 * fadeOut).toFixed(3)})`);
          haloGrad.addColorStop(0.65, `rgba(226, 232, 240, ${(0.16 * fadeOut).toFixed(3)})`);
          haloGrad.addColorStop(1, 'rgba(226, 232, 240, 0)');
          ctx.fillStyle = haloGrad;
          ctx.beginPath();
          ctx.arc(cx, cy, haloR, 0, Math.PI * 2);
          ctx.fill();

          // 4 層錯開的暖白金／冷白銀擴散波紋環（明顯對比柔光寬邊＋亮白細芯）
          const rings = [
            { delay: 0.0, maxR: 820, col: '245, 230, 196', core: '255, 252, 245', glowW: 24, lineW: 3.0 },
            { delay: 0.1, maxR: 700, col: '226, 232, 240', core: '255, 255, 255', glowW: 18, lineW: 2.3 },
            { delay: 0.22, maxR: 560, col: '232, 212, 168', core: '252, 244, 224', glowW: 16, lineW: 2.0 },
            { delay: 0.34, maxR: 420, col: '214, 192, 144', core: '248, 240, 220', glowW: 12, lineW: 1.6 },
          ];
          for (const rg of rings) {
            const rt = clamp((t - rg.delay) / (1 - rg.delay), 0, 1);
            if (rt <= 0) continue;
            const r = 28 + (1 - Math.pow(1 - rt, 1.95)) * rg.maxR;
            const ra = Math.sin(rt * Math.PI * 0.94) * (1 - rt * 0.32);
            ctx.save();
            ctx.strokeStyle = `rgba(${rg.col}, ${(ra * 0.38).toFixed(3)})`;
            ctx.lineWidth = rg.glowW * (1 - rt * 0.35);
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.stroke();

            ctx.strokeStyle = `rgba(${rg.core}, ${(ra * 0.92).toFixed(3)})`;
            ctx.lineWidth = rg.lineW;
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
        }
        ctx.restore();
      }

      // 1.9) 牧師「阿門。」短暫全畫面柔和白金閃光（約 0.22s 淡出）＋螢幕級暖白金柔光帷幕
      if (this.cutscene?.phase === 'amen') {
        const cs = this.cutscene;
        const flashFrac = clamp(1 - cs.amenElapsed / 0.24, 0, 1);
        if (flashFrac > 0.01) {
          ctx.save();
          ctx.fillStyle = `rgba(252, 246, 232, ${(flashFrac * flashFrac * 0.36).toFixed(3)})`;
          ctx.fillRect(0, 0, 1280, 760);
          ctx.restore();
        }
        const t = clamp(cs.amenElapsed / Math.max(0.01, FREED_ANGEL_CONFIG.priestAmenDuration), 0, 1);
        const veilAlpha = Math.sin(Math.min(1, t * 1.1) * Math.PI) * 0.22;
        if (veilAlpha > 0.005) {
          ctx.save();
          const vGrad = ctx.createRadialGradient(640, 380, 40, 640, 380, 780);
          vGrad.addColorStop(0, `rgba(255, 250, 238, ${veilAlpha.toFixed(3)})`);
          vGrad.addColorStop(1, `rgba(232, 216, 181, ${(veilAlpha * 0.42).toFixed(3)})`);
          ctx.fillStyle = vGrad;
          ctx.fillRect(0, 0, 1280, 760);
          ctx.restore();
        }
      }

      // 2) 直視墮天使時的螢幕邊緣警戒波紋
      if (this.gazeAlertLevel < 0.08) return;
      ctx.save();
      const pulse = 0.75 + Math.sin(time * 14) * 0.25;
      const alpha = Math.min(0.42, this.gazeAlertLevel * 0.38 * pulse);
      const grad = ctx.createRadialGradient(640, 380, 260, 640, 380, 720);
      grad.addColorStop(0, 'rgba(244, 63, 94, 0)');
      grad.addColorStop(1, `rgba(220, 38, 38, ${alpha})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 1280, 760);

      if (this.gazeAlertLevel > 0.55) {
        ctx.strokeStyle = `rgba(251, 113, 133, ${alpha * 1.3})`;
        ctx.lineWidth = 2;
        ctx.strokeRect(24, 24, 1232, 712);
      }
      ctx.restore();
    },
  };

  return stage;
}

export const STAGE_CHURCH_REGISTRY = [
  {
    id: 'CHURCH-01',
    code: 'FILE // #004 異界行動 #02',
    name: '墮天使（聖骸教堂）',
    desc: '前廳 → 中廊 → 祈禱廳（打掉 4 指引燈）→ 祭壇密室｜大錘繼承、理智失控叛變',
    factory: createStage01Church,
  },
];
