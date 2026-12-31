// 《零號現場處置員》引擎入口：組裝流程狀態機、關卡模組、流程 UI 與主迴圈

import {
  WORLD_WIDTH,
  WORLD_HEIGHT,
  PLAY_BOUNDS,
  ANOMALY_CONFIG,
  RADIO_LINES,
  dist,
} from './config.js';
import { ACTIVE_PLAY_BOUNDS, EXTRACTION_POINT, ROOMS, resetDefaultMap } from './map.js';
import { SoundEngine } from './audio.js';
import { EffectsManager } from './effects.js';
import { SquadManager } from './squad.js';
import { EnemyManager } from './enemy.js';
import { TacticalRenderer, TacticalTerminalUI } from './ui_renderer.js';
import { CameraSystem } from './camera.js';
import { GAME_STATES, GameFlowStateMachine } from './game_flow.js';
import { triggerTestExplosive } from './character_combat.js';
import { STAGE_REGISTRY as DEFAULT_STAGE_REGISTRY } from './stage_default.js';
import { STAGE_CHURCH_REGISTRY } from './stage_01_church.js';
import { DevTuningPanel } from './dev_tuning.js';
import { MobileControls } from './mobile_controls.js';

const STAGE_REGISTRY = [...STAGE_CHURCH_REGISTRY, ...DEFAULT_STAGE_REGISTRY];

const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');

const timerBadge = document.getElementById('timer-badge');
const squadAliveLabel = document.getElementById('squad-alive-label');
const phaseHintEl = document.getElementById('phase-hint');
const bossBarWrap = document.getElementById('boss-bar-wrap');
const bossStatusText = document.getElementById('boss-status-text');
const bossBerserkTimer = document.getElementById('boss-berserk-timer');
const bossBarFill = document.getElementById('boss-bar-fill');
const stageBossHud = document.getElementById('stage-boss-hud');
const stageBossName = document.getElementById('stage-boss-name');
const stageBossHpText = document.getElementById('stage-boss-hp-text');
const stageBossFill = document.getElementById('stage-boss-fill');
const squadCardsEl = document.getElementById('squad-cards');
const btnMute = document.getElementById('btn-mute');
const btnRestart = document.getElementById('btn-restart');
const btnKeys = document.getElementById('btn-keys');
const keyHintBar = document.getElementById('key-hint-bar');
const cooldownDock = document.getElementById('cooldown-dock');
const cdSlotSkill = document.getElementById('cd-slot-skill');
const cdSlotDash = document.getElementById('cd-slot-dash');
const cdSlotReload = document.getElementById('cd-slot-reload');

const audio = new SoundEngine();
const effects = new EffectsManager();
const squad = new SquadManager();
const enemyMgr = new EnemyManager();
const renderer = new TacticalRenderer();
const camera = new CameraSystem();
const devTuning = new DevTuningPanel({ camera, renderer, squad, enemyMgr, canvas });

const view = {
  cssW: window.innerWidth,
  cssH: window.innerHeight,
  scale: 1,
  offsetX: 0,
  offsetY: 0,
};

const input = {
  keys: new Set(),
  mouseX: WORLD_WIDTH * 0.55,
  mouseY: WORLD_HEIGHT * 0.5,
  mouseClientX: window.innerWidth * 0.5,
  mouseClientY: window.innerHeight * 0.5,
  mouseInitialized: false,
  mouseDown: false,
  touchMove: { x: 0, y: 0 },
  touchAimActive: false,
  hammerPickupQueued: false,
};
let mouseScreenOffset = { dx: 0, dy: 0 };

let hitstopTimer = 0;
let lastTimestamp = 0;
let cardElements = [];

function formatRecTime(sec) {
  const safe = Math.max(0, sec);
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  const tenths = Math.floor((safe % 1) * 10);
  return `T+${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${tenths}`;
}

// 抽象戰鬥／AI 世界介面（解耦關卡規則）
const world = {
  effects,
  audio,
  getMinions: () => enemyMgr.minions.filter((m) => !m.dead),
  getBoss: () => enemyMgr.boss,
  getExposedBoss: () => enemyMgr.exposedAnomaly,
  getActiveOperative: () => squad.active,
  getAliveOperatives: () => squad.operatives.filter((o) => o.status === 'alive'),
  getOperativeById: (id) => squad.getById(id),
  canCaptureBoss: (boss) => enemyMgr.canCapture(boss),
  damageMinion: (m, dmg) => enemyMgr.damageMinion(m, dmg, effects, audio),
  damageBoss: (boss, dmg, attacker, opts) => enemyMgr.damageBoss(boss, dmg, attacker, effects, audio, opts),
  completeCapture: (boss) => enemyMgr.completeCapture(boss, effects, audio),
  triggerHitstop: (duration = 0.085) => {
    hitstopTimer = Math.max(hitstopTimer, duration);
  },
  camera,
  triggerCameraShake: (intensity = 8, duration = 0.22) => camera.triggerCameraShake(intensity, duration),
  focusTarget: (x, y, duration = 1.4, opts = {}) => camera.focusTarget(x, y, duration, opts),
  getReconWaypoints: () => flow.stage?.getReconWaypoints?.() || null,
  getAltarTarget: (op) => flow.stage?.getPriorityAltarTarget?.(op) || null,
  getIntactAltars: () => (flow.stage?.altars || []).filter((a) => !a.destroyed),
  getGuidingLamps: () => (flow.stage?.guidingLamps || []).filter((l) => !l.destroyed),
  hitAltarsInRange: (op, aimX, aimY, reach, dmg) =>
    flow.stage?.onMeleeHitAltar?.(op, aimX, aimY, reach, dmg, flowContext) || false,
  triggerExplosiveAt: (x, y, radius) =>
    flow.stage?.onExplosiveAt?.(x, y, radius, flowContext) || false,
  isBossCharging: () => flow.stage?.isBossCharging?.() || false,
  interruptBossCharge: (boss) => flow.stage?.interruptBossCharge?.(boss, flowContext) || false,
  getHazardZones: () => flow.stage?.getHazardZones?.() || [],
  getSanityRipples: () => flow.stage?.getSanityRipples?.() || [],
  getIncomingFeathers: () => flow.stage?.getIncomingFeathers?.() || [],
  getLeimingSurvivalConfig: (op) => flow.stage?.getLeimingSurvivalConfig?.(op) || null,
  hasContactedAnomaly: () => flow.hasContactedAnomaly,
  isHammerHolderAI: (op) => flow.stage?.isHammerHolderAI?.(op) || false,
  isManualHammerWielder: (op) => flow.stage?.isManualHammerWielder?.(op) || false,
  getHammerChargeProgress: (op) => flow.stage?.getHammerChargeProgress?.(op) || null,
  canPickupDroppedHammer: (op) => Boolean(flow.stage?.canPickupDroppedHammer?.(op)),
  isOperativeCharging: (op) =>
    Boolean(flow.stage?.isOperativeCharging?.(op) || op?.isCharging || (op?.chargeTimer || 0) > 0),
  getMinionPriorityTarget: () => flow.stage?.getMinionPriorityTarget?.(squad) || null,
};

function resolveProjectiles() {
  for (let i = effects.projectiles.length - 1; i >= 0; i--) {
    const p = effects.projectiles[i];
    let hit = false;

    for (const m of enemyMgr.minions) {
      if (m.dead) continue;
      if (dist(p.x, p.y, m.x, m.y) <= m.radius + p.radius) {
        enemyMgr.damageMinion(m, p.damage, effects, audio);
        hit = true;
        break;
      }
    }

    if (!hit && flow.stage?.resolveBulletAgainstAltars?.(p, flowContext)) {
      hit = true;
    }

    if (!hit) {
      for (const target of enemyMgr.targets) {
        if (target.cleared || target.dead || target.captured) continue;
        if (dist(p.x, p.y, target.x, target.y) <= target.radius + p.radius) {
          if (squad.phase === 1) {
            enemyMgr.onReconBulletHitBoss(target, p, squad, effects, audio);
          } else {
            const attacker = squad.operatives.find((o) => o.id === p.ownerId) || squad.active;
            enemyMgr.damageBoss(target, p.damage, attacker, effects, audio);
          }
          hit = true;
          break;
        }
      }
    }

    if (hit) {
      effects.spawnHitSparks(p.x, p.y, p.angle + Math.PI, 5, '#FEF08A');
      effects.projectiles.splice(i, 1);
    }
  }
}

const flowContext = {
  squad,
  enemyMgr,
  effects,
  audio,
  input,
  world,
  camera,
  extractionPoint: EXTRACTION_POINT,
  get playBounds() { return ACTIVE_PLAY_BOUNDS; },
  hasContactedAnomaly: () => flow.hasContactedAnomaly,
  resolveProjectiles,
};

function applyStageCamera(stage, snapToActive = true) {
  const cfg = stage?.getCameraConfig?.();
  if (cfg) {
    camera.configure(cfg);
  } else {
    camera.configure({ zoom: 1.0, mode: 'locked' });
  }
  devTuning.onCameraConfigured();
  if (snapToActive && squad.active) {
    camera.snapTo(squad.active.x, squad.active.y);
  }
}

let ui = null;
const flow = new GameFlowStateMachine({
  onStateChange(nextState, fm) {
    ui?.syncState(nextState);
    if (fm.stage?.getMeta) {
      ui?.setMissionHeader(fm.stage.getMeta());
    }
    if (fm.stage?.getSceneSpec && nextState === GAME_STATES.RECON) {
      renderer.setSceneSpec(fm.stage.getSceneSpec());
    }
    if (nextState === GAME_STATES.RECON || nextState === GAME_STATES.DISPOSAL) {
      hitstopTimer = 0;
      devTuning.applyAll({ applyZoom: false });
      applyStageCamera(fm.stage, true);
      buildSquadCards();
      updateHUD();
      resizeCanvas();
    } else {
      stageBossHud?.classList.add('hidden');
      resizeCanvas();
    }
  },
  onStamp(stamp) {
    ui?.showStamp(stamp);
  },
  onHideStamp() {
    ui?.hideStamp();
    ui?.updateToast(null);
  },
  onBriefing(data) {
    input.mouseDown = false;
    mobileControls?.resetActiveTouches();
    stageBossHud?.classList.add('hidden');
    ui?.updateToast(null);
    ui?.showBriefing(data);
  },
  onResult(payload) {
    input.mouseDown = false;
    mobileControls?.resetActiveTouches();
    stageBossHud?.classList.add('hidden');
    ui?.updateToast(null);
    ui?.showResult(payload, formatRecTime);
  },
  onStageSelect() {
    input.mouseDown = false;
    mobileControls?.resetActiveTouches();
    stageBossHud?.classList.add('hidden');
    ui?.updateToast(null);
    resetDefaultMap();
    effects.reset();
    enemyMgr.reset();
    squad.initPhase1();
    applyStageCamera(STAGE_REGISTRY[0].factory(), true);
  },
});

function triggerSkillAction() {
  if (!flow.isSimulationRunning() || flow.stage?.isInputLocked?.()) return false;
  input.hammerPickupQueued = true;
  if (
    !flow.stage?.shouldInterceptSkillKey?.(squad.active) &&
    !world.isManualHammerWielder?.(squad.active) &&
    !world.isHammerHolderAI?.(squad.active)
  ) {
    return squad.trySkill(squad.active, input.mouseX, input.mouseY, world);
  }
  return false;
}

function triggerReloadAction() {
  if (!flow.isSimulationRunning() || flow.stage?.isInputLocked?.()) return false;
  return squad.tryReload(squad.active, world);
}

function triggerDashAction(dirX, dirY) {
  if (!flow.isSimulationRunning() || flow.stage?.isInputLocked?.()) return false;
  let dx = Number.isFinite(dirX) ? dirX : 0;
  let dy = Number.isFinite(dirY) ? dirY : 0;
  if (Math.hypot(dx, dy) < 0.05) {
    if (input.keys.has('KeyW') || input.keys.has('ArrowUp')) dy -= 1;
    if (input.keys.has('KeyS') || input.keys.has('ArrowDown')) dy += 1;
    if (input.keys.has('KeyA') || input.keys.has('ArrowLeft')) dx -= 1;
    if (input.keys.has('KeyD') || input.keys.has('ArrowRight')) dx += 1;
    if (Math.hypot(dx, dy) < 0.05 && input.touchMove && (input.touchMove.x || input.touchMove.y)) {
      dx = input.touchMove.x;
      dy = input.touchMove.y;
    }
  }
  return squad.tryDash(squad.active, dx, dy, world);
}

const mobileControls = new MobileControls({
  canvas,
  input,
  squad,
  world,
  flow,
  audio,
  onSkill: triggerSkillAction,
  onReload: triggerReloadAction,
  onDash: triggerDashAction,
});

ui = new TacticalTerminalUI({
  onSelectStage(factory) {
    audio.unlock();
    flow.startStage(factory, flowContext);
  },
  onConfirmBriefing() {
    audio.unlock();
    flow.confirmBriefing(flowContext);
  },
  onRestartStage() {
    audio.unlock();
    flow.restartStage(flowContext);
  },
  onReturnStageSelect() {
    audio.unlock();
    flow.returnToStageSelect();
  },
});

ui.renderStageList(STAGE_REGISTRY);
ui.syncState(flow.state);

function resizeCanvas() {
  const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 3));
  const pane = canvas.parentElement;
  const rect = pane ? pane.getBoundingClientRect() : { width: window.innerWidth, height: window.innerHeight };
  view.cssW = Math.max(320, rect.width || window.innerWidth);
  view.cssH = Math.max(240, rect.height || window.innerHeight);
  const targetW = Math.max(1, Math.round(view.cssW * dpr));
  const targetH = Math.max(1, Math.round(view.cssH * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  ctx.setTransform(canvas.width / view.cssW, 0, 0, canvas.height / view.cssH, 0, 0);

  // 右側主畫面以 Fit to Container 為基準（確保縱向運鏡與外殼比例不裁切）
  const scaleX = view.cssW / WORLD_WIDTH;
  const scaleY = view.cssH / WORLD_HEIGHT;
  view.scale = Math.min(scaleX, scaleY);
  view.offsetX = (view.cssW - WORLD_WIDTH * view.scale) / 2;
  view.offsetY = (view.cssH - WORLD_HEIGHT * view.scale) / 2;
}

if (typeof ResizeObserver !== 'undefined' && canvas.parentElement) {
  const bezelObserver = new ResizeObserver(() => resizeCanvas());
  bezelObserver.observe(canvas.parentElement);
}

function updateMouseWorld() {
  if (!input.mouseInitialized || input.touchAimActive) return;
  const rect = canvas.getBoundingClientRect();
  const res = camera.screenToWorld(input.mouseClientX, input.mouseClientY, rect, view);
  input.mouseX = res.x;
  input.mouseY = res.y;
  mouseScreenOffset.dx = (res.tx - WORLD_WIDTH / 2) / Math.max(0.5, camera.baseZoom);
  mouseScreenOffset.dy = (res.ty - WORLD_HEIGHT / 2) / Math.max(0.5, camera.baseZoom);
}

function playerSwitchTo(index) {
  if (squad.switchTo(index, effects, audio)) {
    flow.stage?.onPlayerSwitchOperative?.(squad.active);
    return true;
  }
  return false;
}

function playerCycleActive() {
  if (squad.cycleActive(effects, audio)) {
    flow.stage?.onPlayerSwitchOperative?.(squad.active);
    return true;
  }
  return false;
}

function buildSquadCards() {
  squadCardsEl.innerHTML = '';
  cardElements = squad.operatives.map((op) => {
    const card = document.createElement('div');
    card.className = 'op-card';
    card.style.setProperty('--op-color', op.color);
    const hasSkill = squad.phase === 2;
    const isJiaozi = op.id === 'jiaozi';
    card.innerHTML = `
      <div class="op-card-head">
        <div class="op-head-left">
          <div class="op-key">${op.slot}</div>
          <div class="op-name">${op.name}</div>
        </div>
        <span class="op-status-tag hidden"></span>
      </div>
      <div class="bar-row">
        <span class="bar-label">HP</span>
        <div class="bar-track"><div class="bar-fill hp"></div></div>
        <span class="bar-val hp-val"></span>
      </div>
      ${
        squad.phase === 1 || flow.stage?.id === 'CHURCH-01'
          ? `<div class="bar-row">
               <span class="bar-label">理</span>
               <div class="bar-track"><div class="bar-fill sanity"></div></div>
               <span class="bar-val san-val"></span>
             </div>`
          : ''
      }
      ${
        isJiaozi
          ? `<div class="bar-row">
               <span class="bar-label">擊</span>
               <div class="bar-track"><div class="bar-fill attack-cd"></div></div>
               <span class="bar-val atk-val"></span>
             </div>`
          : ''
      }
      ${
        hasSkill
          ? `<div class="bar-row">
               <span class="bar-label">E</span>
               <div class="bar-track"><div class="bar-fill skill"></div></div>
               <span class="bar-val skill-val"></span>
             </div>`
          : ''
      }
      <div class="op-foot-row">
        <span>${hasSkill ? op.skillName : '常規步槍'}</span>
      </div>
    `;
    const handleCardSelect = () => {
      audio.unlock();
      if (flow.isSimulationRunning() && !flow.stage?.isInputLocked?.()) {
        playerSwitchTo(op.index);
      }
    };
    card.addEventListener('click', handleCardSelect);
    if (mobileControls.enabled) {
      card.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        handleCardSelect();
      });
    }
    squadCardsEl.appendChild(card);
    return {
      root: card,
      statusTag: card.querySelector('.op-status-tag'),
      hpFill: card.querySelector('.bar-fill.hp'),
      hpVal: card.querySelector('.hp-val'),
      sanFill: card.querySelector('.bar-fill.sanity'),
      sanVal: card.querySelector('.san-val'),
      ammoPill: card.querySelector('.op-ammo-pill'),
      atkFill: card.querySelector('.bar-fill.attack-cd'),
      atkVal: card.querySelector('.atk-val'),
      skillFill: card.querySelector('.bar-fill.skill'),
      skillVal: card.querySelector('.skill-val'),
      dashPill: card.querySelector('.dash-pill'),
    };
  });
}

function updateHUD() {
  timerBadge.textContent = formatRecTime(flow.elapsedTime);
  const aliveDisplay = squad.aliveDisplayCount();

  // 更新頂部第二列「關卡進度條插槽」與緊湊半透明細條提示
  if (flow.stage?.getProgressSlot) {
    ui?.updateProgressSlot(flow.stage.getProgressSlot(flow, flowContext));
  }
  ui?.updateToast(effects.banner);

  // 更新最底部 4 組分格狀態燈（SQUAD 黃 / THREAT 紅 / LINK 綠 / SIGNAL 藍）
  const squadLit = Math.max(0, Math.round((aliveDisplay / 3) * 6));
  const threatLit = enemyMgr.berserk
    ? 6
    : enemyMgr.exposedAnomaly
    ? 4
    : Math.min(3, enemyMgr.minions.filter((m) => !m.dead).length);
  const avgSanity = squad.operatives.reduce((acc, o) => acc + (o.sanity ?? 100), 0) / Math.max(1, squad.operatives.length);
  const linkLit = Math.max(1, Math.round((avgSanity / 100) * 6));
  const signalLit = flow.hasContactedAnomaly || flow.state === GAME_STATES.DISPOSAL ? 5 : 6;
  ui?.setStatusLights({ squad: squadLit, threat: threatLit, link: linkLit, signal: signalLit });

  if (flow.state === GAME_STATES.RECON) {
    bossBarWrap.classList.add('hidden');
    squadAliveLabel.textContent = `一隊存活 ${aliveDisplay}/3`;
    squadAliveLabel.className = aliveDisplay <= 1 ? 'alive-badge danger' : aliveDisplay === 2 ? 'alive-badge warn' : 'alive-badge';

    if (flow.hasContactedAnomaly) {
      const activeInZone = squad.isOperativeInZone(squad.active, EXTRACTION_POINT);
      const extracted = squad.extractedCount();
      const onField = squad.activeOnFieldCount();
      phaseHintEl.textContent = activeInZone
        ? `${squad.active.name} 撤離確認中 ${Math.max(0, 1 - (squad.active.extractTimer || 0)).toFixed(1)}s（按 F 立即撤離）`
        : `已撤離 ${extracted} / 場上剩餘 ${onField} — 各自退回撤離區`;
      phaseHintEl.className = activeInZone ? 'phase-hint paused' : 'phase-hint active';
    } else {
      phaseHintEl.textContent = '第一階段：搜索隔間並接觸異常體，再退回入口撤離區';
      phaseHintEl.className = 'phase-hint';
    }
  } else if (flow.state === GAME_STATES.DISPOSAL) {
    squadAliveLabel.textContent = `二隊存活 ${aliveDisplay}/3`;
    squadAliveLabel.className = aliveDisplay <= 1 ? 'alive-badge danger' : 'alive-badge team2';

    const boss = enemyMgr.boss;
    const hudOverride = flow.stage?.getHudOverride?.(flow, enemyMgr);
    if (hudOverride) {
      bossBarWrap.classList.remove('hidden');
      bossBarFill.style.width = `${hudOverride.barPercent}%`;
      bossBarFill.className = hudOverride.berserk ? 'boss-bar-fill berserk' : hudOverride.capturable ? 'boss-bar-fill capturable' : 'boss-bar-fill';
      bossBarWrap.className = hudOverride.berserk ? 'boss-bar-wrap berserk' : 'boss-bar-wrap';
      const thresholdEl = bossBarWrap.querySelector('.boss-threshold');
      if (thresholdEl) thresholdEl.style.display = hudOverride.hideThreshold ? 'none' : '';
      bossStatusText.textContent = hudOverride.statusText;
      bossStatusText.className = hudOverride.capturable ? 'boss-status-text capturable' : 'boss-status-text';
      bossBerserkTimer.textContent = hudOverride.timerText;
      phaseHintEl.textContent = hudOverride.hint;
      phaseHintEl.className = hudOverride.berserk ? 'phase-hint berserk' : 'phase-hint active';
    } else if (boss) {
      const thresholdEl = bossBarWrap.querySelector('.boss-threshold');
      if (thresholdEl) thresholdEl.style.display = '';
      bossBarWrap.classList.remove('hidden');
      const hpPct = Math.max(0, Math.min(100, (boss.hp / boss.maxHp) * 100));
      const canCap = enemyMgr.canCapture(boss);
      bossBarFill.style.width = `${hpPct}%`;
      bossBarFill.className = enemyMgr.berserk ? 'boss-bar-fill berserk' : canCap ? 'boss-bar-fill capturable' : 'boss-bar-fill';
      bossBarWrap.className = enemyMgr.berserk ? 'boss-bar-wrap berserk' : 'boss-bar-wrap';

      if (enemyMgr.berserk) {
        bossStatusText.textContent = '極度狂暴態 — 收容裝置失效！';
        bossStatusText.className = 'boss-status-text';
        bossBerserkTimer.textContent = '授權就地處決';
        phaseHintEl.textContent = RADIO_LINES.berserkWarning;
        phaseHintEl.className = 'phase-hint berserk';
      } else if (canCap) {
        bossStatusText.textContent = '虛弱狀態 — 切 3 號位「餃子」靠近按 E 活捉（3s）';
        bossStatusText.className = 'boss-status-text capturable';
        bossBerserkTimer.textContent = `狂暴剩餘 ${Math.max(0, ANOMALY_CONFIG.berserkTimeLimit - enemyMgr.phase2Elapsed).toFixed(1)}s`;
        phaseHintEl.textContent = '可活捉收容（S 級）或直接擊斃（A/B 級）';
        phaseHintEl.className = 'phase-hint active';
      } else {
        bossStatusText.textContent = '核心異常體 // 壓至 25% 以下可活捉';
        bossStatusText.className = 'boss-status-text';
        bossBerserkTimer.textContent = `狂暴倒數 ${Math.max(0, ANOMALY_CONFIG.berserkTimeLimit - enemyMgr.phase2Elapsed).toFixed(1)}s`;
        phaseHintEl.textContent = '第二階段：1 雷鳴 / 2 磐石 / 3 餃子';
        phaseHintEl.className = 'phase-hint';
      }
    }
  }

  // 頂端中央極簡暗金 Boss 血條（僅 Stage 01 脫困戰存活期間顯示，其餘狀態與 Sector 00 隱藏）
  if (stageBossHud && stageBossFill && stageBossHpText) {
    const topBoss = flow.stage?.getTopBossHudState?.(enemyMgr) || null;
    if (topBoss && flow.state === GAME_STATES.DISPOSAL) {
      stageBossHud.classList.remove('hidden');
      const hpCur = Math.max(0, Math.round(topBoss.hp));
      const hpMax = Math.max(1, Math.round(topBoss.maxHp));
      stageBossFill.style.width = `${Math.max(0, Math.min(100, (hpCur / hpMax) * 100))}%`;
      stageBossHpText.textContent = `${hpCur} / ${hpMax}`;
      if (stageBossName) {
        stageBossName.innerHTML = `${topBoss.name} <small>${topBoss.sub || 'FALLEN ANGEL'}</small>`;
      }
    } else {
      stageBossHud.classList.add('hidden');
    }
  }

  for (let i = 0; i < squad.operatives.length; i++) {
    const op = squad.operatives[i];
    const uiCard = cardElements[i];
    if (!uiCard) continue;

    uiCard.root.className = 'op-card';
    if (op.status === 'downed_buffer') uiCard.root.classList.add('down-buffer');
    else if (op.status === 'evacuated' || op.status === 'extracted') uiCard.root.classList.add('evacuated');
    else if (op.status === 'kia') uiCard.root.classList.add('kia');
    else if (i === squad.activeIndex) uiCard.root.classList.add('active');

    const isKia = op.status === 'kia';
    const hpValNum = isKia ? 0 : Math.ceil(op.hp);
    const hpPct = isKia ? 0 : Math.max(0, Math.min(100, (op.hp / op.maxHp) * 100));
    uiCard.hpFill.style.width = `${hpPct}%`;
    uiCard.hpFill.classList.toggle('low', hpPct < 35);
    uiCard.hpVal.textContent = `${hpValNum}`;

    if (uiCard.sanFill && uiCard.sanVal) {
      const sanPct = op.sanityImmune ? 100 : Math.max(0, Math.min(100, op.sanity ?? 100));
      uiCard.sanFill.style.width = `${sanPct}%`;
      uiCard.sanFill.classList.toggle('low', !op.sanityImmune && sanPct <= 30);
      uiCard.sanVal.textContent = op.sanityImmune ? '免疫' : `${Math.ceil(sanPct)}`;
    }

    if (uiCard.ammoPill && op.maxAmmo) {
      if (op.reloadTimer > 0) {
        uiCard.ammoPill.textContent = '換彈中';
        uiCard.ammoPill.className = 'op-ammo-pill reloading';
      } else {
        const lowAmmo = op.ammo / Math.max(1, op.maxAmmo) <= 0.25;
        uiCard.ammoPill.textContent = `${op.ammo}/${op.maxAmmo}`;
        uiCard.ammoPill.className = lowAmmo ? 'op-ammo-pill low' : 'op-ammo-pill';
      }
    }

    if (uiCard.atkFill && uiCard.atkVal && op.attackCooldown) {
      const ready = op.attackCd <= 0;
      const pct = ready ? 100 : Math.max(0, Math.min(100, (1 - op.attackCd / op.attackCooldown) * 100));
      uiCard.atkFill.style.width = `${pct}%`;
      uiCard.atkFill.style.height = '100%';
      uiCard.atkFill.style.background = ready ? '#F07152' : '#7C2D12';
      uiCard.atkVal.textContent = ready ? 'RDY' : `${op.attackCd.toFixed(1)}s`;
    }

    if (uiCard.skillFill && uiCard.skillVal && op.skillCooldown) {
      const ready = op.skillCd <= 0;
      const pct = ready ? 100 : Math.max(0, Math.min(100, (1 - op.skillCd / op.skillCooldown) * 100));
      uiCard.skillFill.style.width = `${pct}%`;
      uiCard.skillFill.classList.toggle('ready', ready);
      uiCard.skillVal.textContent = ready ? 'RDY' : `${op.skillCd.toFixed(1)}s`;
    }

    if (uiCard.dashPill) {
      uiCard.dashPill.classList.toggle('cooling', op.dashCd > 0 || op.status !== 'alive');
      if (op.status !== 'alive') {
        uiCard.dashPill.textContent =
          op.status === 'extracted' ? 'OUT' : op.status === 'evacuated' ? 'EVAC' : op.status === 'kia' ? 'KIA' : 'HOLD';
      } else {
        uiCard.dashPill.textContent = op.dashCd > 0 ? `DASH ${op.dashCd.toFixed(1)}s` : 'DASH RDY';
      }
    }

    // 統一更新右下「技能 / 滑步 / 換彈」冷卻框群組（僅顯示當前操控角色）
    if (op === squad.active && cooldownDock) {
      const showDock = flow.isSimulationRunning();
      cooldownDock.classList.toggle('hidden', !showDock);
      if (showDock) {
        const setSlot = (el, { state, label, maskPct, ready, active, disabled, low }) => {
          if (!el) return;
          const mask = el.querySelector('.cd-mask');
          const stEl = el.querySelector('.cd-state');
          const lbEl = el.querySelector('.cd-label');
          if (mask) mask.style.height = `${Math.max(0, Math.min(100, maskPct))}%`;
          if (stEl) stEl.textContent = state;
          if (lbEl && label) lbEl.textContent = label;
          el.classList.toggle('ready', Boolean(ready));
          el.classList.toggle('is-active', Boolean(active));
          el.classList.toggle('is-disabled', Boolean(disabled));
          el.classList.toggle('is-low', Boolean(low));
        };

        // E 技能
        if (op.skillCooldown && op.skillCooldown > 0) {
          const ready = op.skillCd <= 0 && op.status === 'alive';
          const pct = ready ? 0 : Math.min(100, (op.skillCd / op.skillCooldown) * 100);
          setSlot(cdSlotSkill, {
            state: ready ? 'RDY' : `${op.skillCd.toFixed(1)}s`,
            label: 'SKILL',
            maskPct: pct,
            ready,
            active: Boolean((op.shoulderBashTimer || 0) > 0 || (op.skillTimer || 0) > 0),
            disabled: op.status !== 'alive',
            low: false,
          });
        } else {
          setSlot(cdSlotSkill, {
            state: '—',
            label: 'SKILL',
            maskPct: 0,
            ready: false,
            active: false,
            disabled: true,
            low: false,
          });
        }

        // SPACE 滑步
        const dashMax = op.dashCooldown || 1.45;
        const dashReady = op.dashCd <= 0 && op.status === 'alive';
        const dashPct = dashReady ? 0 : Math.min(100, (op.dashCd / dashMax) * 100);
        setSlot(cdSlotDash, {
          state: dashReady ? 'RDY' : `${op.dashCd.toFixed(1)}s`,
          label: 'DASH',
          maskPct: dashPct,
          ready: dashReady,
          active: op.dashTimer > 0,
          disabled: op.status !== 'alive',
          low: false,
        });

        // R 彈藥 / RELOADING
        if (op.maxAmmo && op.maxAmmo > 0) {
          const reloading = op.reloadTimer > 0;
          const relDur = op.reloadDuration || 0.78;
          const relPct = reloading ? Math.min(100, (op.reloadTimer / relDur) * 100) : 0;
          const lowAmmo = !reloading && op.ammo / op.maxAmmo <= 0.25;
          setSlot(cdSlotReload, {
            state: reloading ? `${op.reloadTimer.toFixed(1)}s` : `${op.ammo}/${op.maxAmmo}`,
            label: reloading ? 'RELOAD' : 'AMMO',
            maskPct: relPct,
            ready: !reloading && !lowAmmo,
            active: reloading,
            disabled: op.status !== 'alive',
            low: lowAmmo,
          });
        } else {
          setSlot(cdSlotReload, {
            state: 'MELEE',
            label: 'WEAP',
            maskPct: 0,
            ready: false,
            active: false,
            disabled: true,
            low: false,
          });
        }
      }
    }

    if (op.status === 'downed_buffer') {
      uiCard.statusTag.className = 'op-status-tag buffer-tag';
      uiCard.statusTag.textContent = `待援 ${op.downBufferTimer.toFixed(1)}s`;
    } else if (op.status === 'extracted') {
      uiCard.statusTag.className = 'op-status-tag evac-tag';
      uiCard.statusTag.textContent = '已撤離';
    } else if (op.status === 'evacuated') {
      uiCard.statusTag.className = 'op-status-tag evac-tag';
      uiCard.statusTag.textContent = '重傷撤離';
    } else if (op.status === 'kia') {
      uiCard.statusTag.className = 'op-status-tag kia-tag';
      uiCard.statusTag.textContent = '陣亡';
    } else if (op.isCapturing) {
      uiCard.statusTag.className = 'op-status-tag buffer-tag';
      uiCard.statusTag.textContent = '收容中';
    } else if (i === squad.activeIndex) {
      uiCard.statusTag.className = 'op-status-tag';
      uiCard.statusTag.textContent = 'ACTIVE';
    } else {
      uiCard.statusTag.className = 'op-status-tag hidden';
    }
  }
}

function handleKeyDown(e) {
  audio.unlock();
  if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
    e.preventDefault();
  }
  if (e.repeat) return;
  if (e.code === 'Backquote' || e.code === 'F2') {
    e.preventDefault();
    devTuning.toggle();
    return;
  }
  if (e.key === '?' || e.code === 'KeyH') {
    toggleKeysPopover();
    return;
  }
  input.keys.add(e.code);

  // STATE_BRIEFING：按 Space 或 Enter 確認進入第二階段
  if (flow.state === GAME_STATES.BRIEFING) {
    if (e.code === 'Space' || e.code === 'Enter') {
      flow.confirmBriefing(flowContext);
    }
    return;
  }

  if (!flow.isSimulationRunning() || flow.stage?.isInputLocked?.()) return;

  if (e.code === 'Escape') {
    input.hammerCancelQueued = true;
    return;
  }

  if (e.code === 'Digit1' || e.code === 'Numpad1') {
    playerSwitchTo(0);
  } else if (e.code === 'Digit2' || e.code === 'Numpad2') {
    playerSwitchTo(1);
  } else if (e.code === 'Digit3' || e.code === 'Numpad3') {
    playerSwitchTo(2);
  } else if (e.code === 'Tab') {
    playerCycleActive();
  } else if (e.code === 'Space') {
    triggerDashAction();
  } else if (e.code === 'KeyE') {
    triggerSkillAction();
  } else if (e.code === 'KeyG') {
    triggerTestExplosive(squad.active, input.mouseX, input.mouseY, world);
  } else if (e.code === 'KeyF') {
    flow.tryConfirmExtract(flowContext);
  } else if (e.code === 'KeyR') {
    triggerReloadAction();
  }
}

function handleKeyUp(e) {
  input.keys.delete(e.code);
}

function frame(timestamp) {
  if (!lastTimestamp) lastTimestamp = timestamp;
  const rawDt = (timestamp - lastTimestamp) / 1000;
  lastTimestamp = timestamp;
  const dt = Math.min(rawDt, 0.05);
  const simDt = dt * devTuning.getPacingScale();

  mobileControls.update(dt);

  camera.update(dt, {
    target: squad.active,
    mouseScreenOffset: input.mouseInitialized && !input.touchAimActive ? mouseScreenOffset : null,
    rooms: ROOMS,
  });
  updateMouseWorld();

  if (flow.isSimulationRunning()) {
    if (hitstopTimer > 0) {
      hitstopTimer = Math.max(0, hitstopTimer - simDt);
      effects.update(simDt * 0.25, ACTIVE_PLAY_BOUNDS);
    } else {
      flow.update(simDt, flowContext);
    }
    updateHUD();
  } else {
    // 印章演出期間仍需更新狀態機的過場計時器；簡報/選關/結算時則凍結物理與戰鬥
    if (flow.pendingNextState) {
      flow.update(simDt, flowContext);
    }
    effects.update(simDt * 0.5, ACTIVE_PLAY_BOUNDS);
  }

  mobileControls.syncUI();

  renderer.render(ctx, view, {
    mode: flow.isSimulationRunning() ? 'playing' : 'paused',
    squad,
    enemyMgr,
    effects,
    input,
    flow,
    stage: flow.stage,
    camera,
    time: timestamp / 1000,
  });

  requestAnimationFrame(frame);
}

window.addEventListener('resize', resizeCanvas);
window.addEventListener('keydown', handleKeyDown, { passive: false });
window.addEventListener('keyup', handleKeyUp);
window.addEventListener('blur', () => {
  input.keys.clear();
  input.mouseDown = false;
  input.hammerCancelQueued = true;
  mobileControls.resetActiveTouches();
});

canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('mousemove', (e) => {
  if (mobileControls.enabled) return;
  input.mouseClientX = e.clientX;
  input.mouseClientY = e.clientY;
  input.mouseInitialized = true;
  updateMouseWorld();
});
canvas.addEventListener('mousedown', (e) => {
  if (mobileControls.enabled) return;
  audio.unlock();
  input.mouseClientX = e.clientX;
  input.mouseClientY = e.clientY;
  input.mouseInitialized = true;
  updateMouseWorld();
  if (e.button === 2) {
    input.hammerCancelQueued = true;
    return;
  }
  if (e.button === 0 && flow.isSimulationRunning() && !flow.stage?.isInputLocked?.()) {
    input.mouseDown = true;
    if (
      squad.active?.archetype === 'panshi' &&
      !world.isManualHammerWielder?.(squad.active) &&
      !world.isHammerHolderAI?.(squad.active)
    ) {
      squad.tryAttack(squad.active, input.mouseX, input.mouseY, world);
    }
  }
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0 && !mobileControls.isAttackHolding()) input.mouseDown = false;
});

if (typeof window !== 'undefined') {
  window.__ZERO_GAME = { flow, flowContext, squad, enemyMgr, effects, world, input, mobileControls, STAGE_REGISTRY };
}

btnRestart.addEventListener('click', () => {
  audio.unlock();
  flow.restartStage(flowContext);
});

btnMute.addEventListener('click', () => {
  audio.unlock();
  const muted = audio.toggleMute();
  btnMute.textContent = muted ? 'AUDIO OFF' : 'AUDIO ON';
  btnMute.classList.toggle('muted', muted);
});

function toggleKeysPopover() {
  if (!btnKeys || !keyHintBar) return;
  const willShow = keyHintBar.classList.contains('hidden');
  keyHintBar.classList.toggle('hidden', !willShow);
  btnKeys.classList.toggle('open', willShow);
  btnKeys.setAttribute('aria-expanded', willShow ? 'true' : 'false');
}

if (btnKeys) {
  btnKeys.addEventListener('click', () => {
    audio.unlock();
    toggleKeysPopover();
  });
}

resizeCanvas();
enemyMgr.reset();
const defaultStage = STAGE_REGISTRY[0].factory();
renderer.setSceneSpec(defaultStage.getSceneSpec());
ui.setMissionHeader(defaultStage.getMeta());
applyStageCamera(defaultStage, true);

// 本地即時觀察捷徑：開啟 ?demo=freed 可直接進入 Stage 01 墮天使脫困戰並讓三位隊員全由 AI 接手實戰
if (new URLSearchParams(window.location.search).get('demo') === 'freed') {
  window.__ALL_AI_DEMO = true;
  flow.startStage(STAGE_REGISTRY[0].factory, flowContext);
  if (flow.stage) {
    flow.stage.lampsCleared = true;
    flow.stage.jiaoziVesselTriggered = true;
    flow.stage.angelAwake = true;
    flow._enterDisposal(flowContext);
    for (const a of flow.stage.altars || []) {
      a.hp = 0;
      a.destroyed = true;
    }
    const boss = enemyMgr.boss;
    if (boss && typeof flow.stage._enterFreedMode === 'function') {
      boss.x = 640;
      boss.y = 128;
      flow.stage._enterFreedMode(flowContext, boss);
    }
    const startPositions = {
      leiming: { x: 560, y: 318 },
      panshi: { x: 640, y: 222 },
      jiaozi: { x: 735, y: 268 },
    };
    for (const op of squad.operatives) {
      const sp = startPositions[op.id];
      if (sp) {
        op.x = sp.x;
        op.y = sp.y;
      }
      op.aimAngle = -Math.PI / 2;
    }
    applyStageCamera(flow.stage, true);
  }
}
requestAnimationFrame(frame);
