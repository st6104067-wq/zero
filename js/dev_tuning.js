// 開發用即時調參抽屜面板（預設完全收合隱藏，不影響正常遊玩畫面）
// 熱鍵：~ (Backquote) 或 F2 展開／收合；所有數值即時生效並儲存至 localStorage

import { ANOMALY_CONFIG, RECON_OPERATIVES, TEAM2_OPERATIVES, clamp } from './config.js';
import { AI_TUNING } from './character_ai.js';
import { FREED_ANGEL_CONFIG, TEAM1_GAZE_DRAIN } from './stage_01_church.js';

const STORAGE_KEY = 'zero_dev_tuning_v1';

const BASE_GAZE_DRAIN = { ...TEAM1_GAZE_DRAIN };
const BASE_GAZE_REF = BASE_GAZE_DRAIN.recon_2 || 16.8;

const BASE_PHASE2_MAX_HP = ANOMALY_CONFIG.phase2MaxHp;
const BASE_RECON_SPEEDS = RECON_OPERATIVES.map((o) => o.speed);
const BASE_TEAM2_SPEEDS = TEAM2_OPERATIVES.map((o) => o.speed);

export const DEFAULT_TUNING = {
  pacingScale: 1.0,
  zoom: 1.48,
  ambientBrightness: 1.0,
  team1GazeDrain: BASE_GAZE_REF,
  bossMaxHp: ANOMALY_CONFIG.phase2MaxHp,
  aoeCooldown: FREED_ANGEL_CONFIG.aoeCooldown,
  featherCooldown: FREED_ANGEL_CONFIG.featherCooldown,
  wingSweepCooldown: FREED_ANGEL_CONFIG.wingSweepCooldown,
  sanityRippleInterval: FREED_ANGEL_CONFIG.sanityRippleInterval,
  squadMoveSpeedScale: 1.0,
  aiReactionDelayScale: 1.0,
  aiFireCadenceScale: 1.0,
};

const GROUPS = [
  {
    title: 'PACING & CAMERA // 節奏與鏡頭',
    controls: [
      { key: 'pacingScale', label: '整體節奏倍率', min: 0.5, max: 1.5, step: 0.05, fmt: (v) => `${v.toFixed(2)}x` },
      { key: 'zoom', label: '鏡頭縮放倍率', min: 0.85, max: 2.0, step: 0.02, fmt: (v) => `${v.toFixed(2)}x` },
      { key: 'ambientBrightness', label: '環境底光亮度', min: 0.5, max: 1.8, step: 0.05, fmt: (v) => `${v.toFixed(2)}x` },
    ],
  },
  {
    title: 'CHURCH-01 // 教堂理智',
    controls: [
      { key: 'team1GazeDrain', label: '理智扣減速率', min: 0, max: 32, step: 0.2, fmt: (v) => `${v.toFixed(1)}/s` },
    ],
  },
  {
    title: 'BOSS // 血量與脫困冷卻',
    controls: [
      { key: 'bossMaxHp', label: 'Boss 最大血量', min: 200, max: 4000, step: 20, fmt: (v) => `${Math.round(v)}` },
      { key: 'aoeCooldown', label: '定點 AOE 冷卻', min: 2.0, max: 15.0, step: 0.2, fmt: (v) => `${v.toFixed(1)}s` },
      { key: 'featherCooldown', label: '巨型黑羽冷卻', min: 2.0, max: 14.0, step: 0.2, fmt: (v) => `${v.toFixed(1)}s` },
      { key: 'wingSweepCooldown', label: '揮翅近戰冷卻', min: 1.5, max: 12.0, step: 0.2, fmt: (v) => `${v.toFixed(1)}s` },
      { key: 'sanityRippleInterval', label: '理智波紋間隔', min: 2.5, max: 18.0, step: 0.5, fmt: (v) => `${v.toFixed(1)}s` },
    ],
  },
  {
    title: 'SQUAD & AI // 手感與節奏',
    controls: [
      { key: 'squadMoveSpeedScale', label: '隊員移速倍率', min: 0.5, max: 1.8, step: 0.05, fmt: (v) => `${v.toFixed(2)}x` },
      { key: 'aiReactionDelayScale', label: 'AI 反應延遲倍率', min: 0.4, max: 2.5, step: 0.05, fmt: (v) => `${v.toFixed(2)}x` },
      { key: 'aiFireCadenceScale', label: 'AI 開火節奏倍率', min: 0.3, max: 1.8, step: 0.05, fmt: (v) => `${v.toFixed(2)}x` },
    ],
  },
];

function _sanitizeTuning(raw) {
  const out = { ...DEFAULT_TUNING };
  if (!raw || typeof raw !== 'object') return out;
  for (const g of GROUPS) {
    for (const c of g.controls) {
      const n = Number(raw[c.key]);
      if (Number.isFinite(n)) {
        out[c.key] = clamp(n, c.min, c.max);
      }
    }
  }
  return out;
}

export class DevTuningPanel {
  constructor(deps = {}) {
    this.camera = deps.camera || null;
    this.renderer = deps.renderer || null;
    this.squad = deps.squad || null;
    this.enemyMgr = deps.enemyMgr || null;
    this.canvas = deps.canvas || document.getElementById('game-canvas');

    this.isOpen = false;
    this.hasOverride = false;
    this._bossHpOverridden = false;
    this.values = { ...DEFAULT_TUNING };
    this._inputs = new Map();
    this._valLabels = new Map();
    this._copyTimer = null;

    this._loadFromStorage();
    this._buildDOM();
    this.applyAll({ applyZoom: false });
  }

  _loadFromStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      this.values = _sanitizeTuning(parsed);
      this.hasOverride = true;
      if (parsed && parsed.bossMaxHp !== undefined && Number(parsed.bossMaxHp) !== DEFAULT_TUNING.bossMaxHp) {
        this._bossHpOverridden = true;
      }
    } catch {
      this.values = { ...DEFAULT_TUNING };
      this.hasOverride = false;
    }
  }

  _saveToStorage() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.values));
      this.hasOverride = true;
    } catch {
      // localStorage unavailable (private mode / quota)
    }
  }

  _clearStorage() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    this.hasOverride = false;
  }

  getPacingScale() {
    return this.values.pacingScale ?? 1.0;
  }

  buildExportPayload() {
    const drainRatio = BASE_GAZE_REF > 0 ? this.values.team1GazeDrain / BASE_GAZE_REF : 1;
    return {
      pacingScale: Number(this.values.pacingScale.toFixed(2)),
      zoom: Number(this.values.zoom.toFixed(2)),
      ambientBrightness: Number(this.values.ambientBrightness.toFixed(2)),
      TEAM1_GAZE_DRAIN: {
        recon_1: Number((BASE_GAZE_DRAIN.recon_1 * drainRatio).toFixed(2)),
        recon_2: Number((BASE_GAZE_DRAIN.recon_2 * drainRatio).toFixed(2)),
        recon_3: Number((BASE_GAZE_DRAIN.recon_3 * drainRatio).toFixed(2)),
      },
      ANOMALY_CONFIG: {
        phase2MaxHp: Math.round(this.values.bossMaxHp),
      },
      FREED_ANGEL_CONFIG: {
        aoeCooldown: Number(this.values.aoeCooldown.toFixed(2)),
        featherCooldown: Number(this.values.featherCooldown.toFixed(2)),
        wingSweepCooldown: Number(this.values.wingSweepCooldown.toFixed(2)),
        sanityRippleInterval: Number(this.values.sanityRippleInterval.toFixed(2)),
      },
      squadMoveSpeedScale: Number(this.values.squadMoveSpeedScale.toFixed(2)),
      AI_TUNING: {
        reactionDelayScale: Number(this.values.aiReactionDelayScale.toFixed(2)),
        fireCadenceScale: Number(this.values.aiFireCadenceScale.toFixed(2)),
      },
    };
  }

  applyAll({ applyZoom = true } = {}) {
    const v = this.values;

    // 1. Stage 01 理智扣減速率（等比例調整 recon_1/2/3）
    const drainRatio = BASE_GAZE_REF > 0 ? v.team1GazeDrain / BASE_GAZE_REF : 1;
    TEAM1_GAZE_DRAIN.recon_1 = Math.max(0, BASE_GAZE_DRAIN.recon_1 * drainRatio);
    TEAM1_GAZE_DRAIN.recon_2 = Math.max(0, BASE_GAZE_DRAIN.recon_2 * drainRatio);
    TEAM1_GAZE_DRAIN.recon_3 = Math.max(0, BASE_GAZE_DRAIN.recon_3 * drainRatio);

    // 2. Boss 血量與脫困技能冷卻
    // 僅在使用者手動調整 bossMaxHp 滑桿（或 localStorage 存在覆寫）時才改寫關卡自訂 Boss 血量，避免覆蓋教堂 2112 HP
    if (this._bossHpOverridden) {
      const nextMaxHp = Math.max(100, Math.round(v.bossMaxHp));
      ANOMALY_CONFIG.phase2MaxHp = nextMaxHp;
      const boss = this.enemyMgr?.boss;
      if (boss && !boss.dead && !boss.captured && boss.maxHp !== nextMaxHp) {
        const ratio = boss.maxHp > 0 ? clamp(boss.hp / boss.maxHp, 0, 1) : 1;
        boss.maxHp = nextMaxHp;
        boss.hp = Math.max(1, Math.round(nextMaxHp * ratio));
      }
    }

    FREED_ANGEL_CONFIG.aoeCooldown = v.aoeCooldown;
    FREED_ANGEL_CONFIG.featherCooldown = v.featherCooldown;
    FREED_ANGEL_CONFIG.wingSweepCooldown = v.wingSweepCooldown;
    FREED_ANGEL_CONFIG.sanityRippleInterval = v.sanityRippleInterval;

    // 3. 隊員移速倍率（保留各角色基礎速度，避免重複乘算漂移）
    const spdScale = v.squadMoveSpeedScale;
    RECON_OPERATIVES.forEach((op, idx) => {
      op.speed = BASE_RECON_SPEEDS[idx] * spdScale;
    });
    TEAM2_OPERATIVES.forEach((op, idx) => {
      op.speed = BASE_TEAM2_SPEEDS[idx] * spdScale;
    });
    if (this.squad?.operatives) {
      for (const op of this.squad.operatives) {
        if (op._baseSpeed === undefined) {
          op._baseSpeed = op.speed;
        }
        op.speed = op._baseSpeed * spdScale;
      }
    }

    // 4. AI 反應延遲與開火節奏倍率
    AI_TUNING.reactionDelayScale = v.aiReactionDelayScale;
    AI_TUNING.fireCadenceScale = v.aiFireCadenceScale;

    // 5. 鏡頭縮放倍率
    if (applyZoom && this.camera) {
      this.camera.baseZoom = clamp(v.zoom, 0.5, 2.5);
      if (this.camera.focusTimer <= 0) {
        this.camera.zoom = this.camera.baseZoom;
      }
    }

    // 6. 環境底光亮度微調（同步調整迷霧透明度與畫布基礎亮度）
    if (this.renderer) {
      this.renderer.ambientBrightness = v.ambientBrightness;
    }
    if (this.canvas) {
      this.canvas.style.filter =
        Math.abs(v.ambientBrightness - 1.0) < 0.005
          ? ''
          : `saturate(0.65) contrast(1.08) brightness(${v.ambientBrightness.toFixed(2)})`;
    }
  }

  onCameraConfigured() {
    if (this.hasOverride) {
      this.applyAll({ applyZoom: true });
    } else if (this.camera) {
      this.values.zoom = clamp(this.camera.baseZoom, 0.85, 2.0);
      this._syncControls();
    }
  }

  _syncControls() {
    for (const g of GROUPS) {
      for (const c of g.controls) {
        const inputEl = this._inputs.get(c.key);
        const valEl = this._valLabels.get(c.key);
        const val = this.values[c.key];
        if (inputEl) inputEl.value = String(val);
        if (valEl) valEl.textContent = c.fmt(val);
      }
    }
  }

  toggle(forceState) {
    this.isOpen = typeof forceState === 'boolean' ? forceState : !this.isOpen;
    this.root.classList.toggle('open', this.isOpen);
    this.root.setAttribute('aria-hidden', this.isOpen ? 'false' : 'true');
    if (this.isOpen) {
      this._syncControls();
    }
  }

  reset() {
    this._clearStorage();
    this._bossHpOverridden = false;
    ANOMALY_CONFIG.phase2MaxHp = BASE_PHASE2_MAX_HP;
    this.values = { ...DEFAULT_TUNING };
    if (this.camera) {
      this.values.zoom = clamp(this.camera.baseZoom || DEFAULT_TUNING.zoom, 0.85, 2.0);
    }
    this.applyAll({ applyZoom: true });
    this._syncControls();
  }

  async copyJSON() {
    const text = JSON.stringify(this.buildExportPayload(), null, 2);
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }
    if (this.copyBtn) {
      clearTimeout(this._copyTimer);
      this.copyBtn.textContent = ok ? 'COPIED' : 'COPY FAIL';
      this._copyTimer = setTimeout(() => {
        if (this.copyBtn) this.copyBtn.textContent = 'Copy JSON';
      }, 1500);
    }
    return text;
  }

  _buildDOM() {
    const aside = document.createElement('aside');
    aside.id = 'dev-tuning-panel';
    aside.className = 'dev-tuning-panel';
    aside.setAttribute('aria-label', '開發用即時調參面板');
    aside.setAttribute('aria-hidden', 'true');

    // 防止面板內拖曳滑桿誤觸畫布射擊或滾輪
    for (const evtName of ['mousedown', 'pointerdown', 'click', 'dblclick', 'wheel']) {
      aside.addEventListener(evtName, (e) => e.stopPropagation());
    }

    const head = document.createElement('div');
    head.className = 'dtp-header';
    head.innerHTML = `
      <div class="dtp-title-wrap">
        <span class="dtp-title">DEV // TUNING</span>
        <span class="dtp-hotkey">F2 / ~</span>
      </div>
      <button id="dtp-close" class="term-btn dtp-close-btn" type="button" title="收合 (F2 / ~)">×</button>
    `;
    aside.appendChild(head);

    const body = document.createElement('div');
    body.className = 'dtp-body';

    for (const group of GROUPS) {
      const sec = document.createElement('section');
      sec.className = 'dtp-group';

      const secTitle = document.createElement('div');
      secTitle.className = 'dtp-group-title';
      secTitle.textContent = group.title;
      sec.appendChild(secTitle);

      for (const ctrl of group.controls) {
        const row = document.createElement('label');
        row.className = 'dtp-row';

        const meta = document.createElement('div');
        meta.className = 'dtp-row-head';

        const lbl = document.createElement('span');
        lbl.className = 'dtp-label';
        lbl.textContent = ctrl.label;

        const val = document.createElement('span');
        val.className = 'dtp-val';
        val.textContent = ctrl.fmt(this.values[ctrl.key]);

        meta.appendChild(lbl);
        meta.appendChild(val);

        const input = document.createElement('input');
        input.className = 'dtp-slider';
        input.type = 'range';
        input.min = String(ctrl.min);
        input.max = String(ctrl.max);
        input.step = String(ctrl.step);
        input.value = String(this.values[ctrl.key]);

        input.addEventListener('input', () => {
          const next = Number(input.value);
          this.values[ctrl.key] = next;
          if (ctrl.key === 'bossMaxHp') this._bossHpOverridden = true;
          val.textContent = ctrl.fmt(next);
          this._saveToStorage();
          this.applyAll({ applyZoom: ctrl.key === 'zoom' });
        });

        row.appendChild(meta);
        row.appendChild(input);
        sec.appendChild(row);

        this._inputs.set(ctrl.key, input);
        this._valLabels.set(ctrl.key, val);
      }

      body.appendChild(sec);
    }

    aside.appendChild(body);

    const foot = document.createElement('div');
    foot.className = 'dtp-footer';
    foot.innerHTML = `
      <button id="dtp-reset" class="term-btn dtp-btn" type="button">Reset</button>
      <button id="dtp-copy" class="term-btn dtp-btn" type="button">Copy JSON</button>
    `;
    aside.appendChild(foot);

    document.body.appendChild(aside);
    this.root = aside;
    this.copyBtn = aside.querySelector('#dtp-copy');

    aside.querySelector('#dtp-close').addEventListener('click', () => this.toggle(false));
    aside.querySelector('#dtp-reset').addEventListener('click', () => this.reset());
    this.copyBtn.addEventListener('click', () => this.copyJSON());
  }
}
