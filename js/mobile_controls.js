// 手機橫屏獨立觸控層模組（雙搖桿＋自動輔瞄＋大錘蓄力弧＋暗金藍圖圓形冷卻鈕）
// 僅在觸控裝置或 ?touch=1 啟用；電腦版完全隱藏且不註冊畫布觸控攔截，零影響。

import { DASH_CONFIG, clamp, dist } from './config.js';
import { segmentHitsWall } from './map.js';

const LEFT_DEADZONE = 8;
const LEFT_MAX_RADIUS = 42;
const RIGHT_DEADZONE = 12;
const RIGHT_MAX_RADIUS = 28;
const AUTO_AIM_RANGE = 560;

const ATTACK_RING_RADIUS = 44;
const ATTACK_RING_CIRCUMFERENCE = 2 * Math.PI * ATTACK_RING_RADIUS;
const SKILL_RING_RADIUS = 24;
const SKILL_RING_CIRCUMFERENCE = 2 * Math.PI * SKILL_RING_RADIUS;
const RELOAD_RING_RADIUS = 20;
const RELOAD_RING_CIRCUMFERENCE = 2 * Math.PI * RELOAD_RING_RADIUS;
const DASH_RING_RADIUS = 23;
const DASH_RING_CIRCUMFERENCE = 2 * Math.PI * DASH_RING_RADIUS;

export function detectTouchMode() {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  if (params.get('touch') === '1') return true;
  const hasTouchPoints = (navigator.maxTouchPoints || 0) > 0;
  const coarsePointer = Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  return hasTouchPoints || coarsePointer;
}

export class MobileControls {
  constructor(deps = {}) {
    this.canvas = deps.canvas || document.getElementById('game-canvas');
    this.input = deps.input;
    this.squad = deps.squad;
    this.world = deps.world;
    this.flow = deps.flow;
    this.audio = deps.audio;
    this.onSkill = deps.onSkill || (() => false);
    this.onReload = deps.onReload || (() => false);
    this.onDash = deps.onDash || (() => false);

    this.enabled = detectTouchMode();
    this.portraitDismissed = false;
    this.aimAngle = -Math.PI / 2;
    this.aimDist = 180;
    this.aimLockHoldTimer = 0;
    this._lastActiveOpId = null;
    this._lastSkillPointerTs = 0;
    this._lastReloadPointerTs = 0;
    this._lastDashPointerTs = 0;

    this.leftStick = {
      pointerId: null,
      originX: 0,
      originY: 0,
      curX: 0,
      curY: 0,
      vx: 0,
      vy: 0,
    };

    this.rightStick = {
      pointerId: null,
      startX: 0,
      startY: 0,
      curX: 0,
      curY: 0,
      dragged: false,
      inManualZone: false,
      active: false,
      hammerMode: false,
      panshiRaisedOnDrag: false,
    };

    this._buildDOM();

    if (this.enabled) {
      document.documentElement.classList.add('touch-mode');
      document.body.classList.add('touch-mode');
      this._bindEvents();
      this._syncOrientationGuard();
      this._syncFullscreenButton();
    }
  }

  _buildDOM() {
    const mount = document.getElementById('app') || document.body;

    // 觸控控制層容器（電腦版維持 hidden / display: none，不攔截滑鼠）
    const root = document.createElement('div');
    root.id = 'mobile-controls';
    root.className = 'mobile-controls hidden';
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = `
      <div id="mc-move-zone" class="mc-move-zone" aria-label="左手移動區域">
        <div id="mc-move-base" class="mc-move-base" aria-hidden="true">
          <svg class="mc-move-svg" viewBox="0 0 104 104" width="104" height="104">
            <circle cx="52" cy="52" r="49" class="mc-bp-outer" />
            <circle cx="52" cy="52" r="28" class="mc-bp-inner" />
            <line x1="52" y1="3" x2="52" y2="11" class="mc-bp-tick" />
            <line x1="52" y1="93" x2="52" y2="101" class="mc-bp-tick" />
            <line x1="3" y1="52" x2="11" y2="52" class="mc-bp-tick" />
            <line x1="93" y1="52" x2="101" y2="52" class="mc-bp-tick" />
          </svg>
          <div id="mc-move-knob" class="mc-move-knob"></div>
        </div>
      </div>

      <div id="mc-right-cluster" class="mc-right-cluster">
        <button id="mc-btn-dash" class="mc-circle-btn mc-btn-dash" type="button" aria-label="位移閃避 SPACE">
          <svg class="mc-ring-svg" viewBox="0 0 54 54" width="54" height="54" aria-hidden="true">
            <circle cx="27" cy="27" r="25" class="mc-ring-frame" />
            <line x1="27" y1="3" x2="27" y2="7" class="mc-ring-tick" />
            <line x1="27" y1="47" x2="27" y2="51" class="mc-ring-tick" />
            <line x1="3" y1="27" x2="7" y2="27" class="mc-ring-tick" />
            <line x1="47" y1="27" x2="51" y2="27" class="mc-ring-tick" />
            <circle cx="27" cy="27" r="${DASH_RING_RADIUS}" class="mc-ring-track" />
            <circle id="mc-dash-ring-arc" cx="27" cy="27" r="${DASH_RING_RADIUS}" class="mc-ring-arc"
              stroke-dasharray="${DASH_RING_CIRCUMFERENCE.toFixed(2)}"
              stroke-dashoffset="0" />
          </svg>
          <span class="mc-btn-inner">
            <span id="mc-dash-key" class="mc-btn-key">DASH</span>
            <span id="mc-dash-state" class="mc-btn-state">RDY</span>
            <span id="mc-dash-label" class="mc-btn-label">EVADE</span>
          </span>
        </button>

        <button id="mc-btn-skill" class="mc-circle-btn mc-btn-skill" type="button" aria-label="角色技能 E">
          <svg class="mc-ring-svg" viewBox="0 0 56 56" width="56" height="56" aria-hidden="true">
            <circle cx="28" cy="28" r="26" class="mc-ring-frame" />
            <line x1="28" y1="4" x2="28" y2="8" class="mc-ring-tick" />
            <line x1="28" y1="48" x2="28" y2="52" class="mc-ring-tick" />
            <line x1="4" y1="28" x2="8" y2="28" class="mc-ring-tick" />
            <line x1="48" y1="28" x2="52" y2="28" class="mc-ring-tick" />
            <circle cx="28" cy="28" r="${SKILL_RING_RADIUS}" class="mc-ring-track" />
            <circle id="mc-skill-ring-arc" cx="28" cy="28" r="${SKILL_RING_RADIUS}" class="mc-ring-arc"
              stroke-dasharray="${SKILL_RING_CIRCUMFERENCE.toFixed(2)}"
              stroke-dashoffset="0" />
          </svg>
          <span class="mc-btn-inner">
            <span id="mc-skill-key" class="mc-btn-key">E</span>
            <span id="mc-skill-state" class="mc-btn-state">RDY</span>
            <span id="mc-skill-label" class="mc-btn-label">SKILL</span>
          </span>
        </button>

        <button id="mc-btn-reload" class="mc-circle-btn mc-btn-reload" type="button" aria-label="手動換彈 R">
          <svg class="mc-ring-svg" viewBox="0 0 48 48" width="48" height="48" aria-hidden="true">
            <circle cx="24" cy="24" r="22" class="mc-ring-frame" />
            <circle cx="24" cy="24" r="${RELOAD_RING_RADIUS}" class="mc-ring-track" />
            <circle id="mc-reload-ring-arc" cx="24" cy="24" r="${RELOAD_RING_RADIUS}" class="mc-ring-arc"
              stroke-dasharray="${RELOAD_RING_CIRCUMFERENCE.toFixed(2)}"
              stroke-dashoffset="0" />
          </svg>
          <span class="mc-btn-inner">
            <span id="mc-reload-key" class="mc-btn-key">R</span>
            <span id="mc-reload-state" class="mc-btn-state">30/30</span>
            <span id="mc-reload-label" class="mc-btn-label">AMMO</span>
          </span>
        </button>

        <div id="mc-attack-pad" class="mc-attack-pad" role="button" tabindex="-1" aria-label="主攻擊與瞄準搖桿">
          <svg class="mc-attack-svg" viewBox="0 0 96 96" width="96" height="96" aria-hidden="true">
            <circle cx="48" cy="48" r="46" class="mc-attack-frame" />
            <line x1="48" y1="3" x2="48" y2="10" class="mc-ring-tick" />
            <line x1="48" y1="86" x2="48" y2="93" class="mc-ring-tick" />
            <line x1="3" y1="48" x2="10" y2="48" class="mc-ring-tick" />
            <line x1="86" y1="48" x2="93" y2="48" class="mc-ring-tick" />
            <circle cx="48" cy="48" r="${ATTACK_RING_RADIUS}" class="mc-attack-track" />
            <circle id="mc-attack-ring-arc" cx="48" cy="48" r="${ATTACK_RING_RADIUS}" class="mc-attack-arc"
              stroke-dasharray="${ATTACK_RING_CIRCUMFERENCE.toFixed(2)}"
              stroke-dashoffset="${ATTACK_RING_CIRCUMFERENCE.toFixed(2)}" />
          </svg>
          <div id="mc-attack-knob" class="mc-attack-knob">
            <span id="mc-attack-label" class="mc-attack-label">FIRE</span>
            <span id="mc-attack-sub" class="mc-attack-sub">AIM</span>
          </div>
        </div>
      </div>
    `;
    mount.appendChild(root);

    // 直屏保護提示層（僅觸控模式且直屏時顯示）
    const guard = document.createElement('div');
    guard.id = 'mobile-portrait-guard';
    guard.className = 'mobile-portrait-guard hidden';
    guard.setAttribute('aria-hidden', 'true');
    guard.innerHTML = `
      <div class="mc-portrait-card">
        <div class="mc-portrait-corner tl"></div>
        <div class="mc-portrait-corner tr"></div>
        <div class="mc-portrait-corner bl"></div>
        <div class="mc-portrait-corner br"></div>
        <svg class="mc-portrait-icon" viewBox="0 0 64 44" width="64" height="44" aria-hidden="true">
          <rect x="6" y="7" width="34" height="22" fill="none" stroke="#C8A864" stroke-width="1.3" />
          <line x1="35" y1="14" x2="35" y2="22" stroke="#94A3B8" stroke-width="1.2" />
          <path d="M46 11 A11 11 0 0 1 56 24" fill="none" stroke="#C8A864" stroke-width="1.3" />
          <polyline points="52,22 56,25 59,21" fill="none" stroke="#C8A864" stroke-width="1.3" />
        </svg>
        <div class="mc-portrait-title">請橫握裝置以進行現場處置</div>
        <div class="mc-portrait-sub">LANDSCAPE ORIENTATION // TACTICAL FIELD TERMINAL</div>
        <button id="mc-portrait-skip" class="mc-portrait-skip" type="button">暫時略過</button>
      </div>
    `;
    mount.appendChild(guard);

    // 右上角全螢幕切換鈕（僅觸控模式顯示，掛於 .sidebar-actions 內與 RESET 並排不重疊）
    let fsBtn = document.getElementById('mc-btn-fullscreen');
    if (!fsBtn) {
      const actionsBar = document.querySelector('.sidebar-actions');
      if (actionsBar) {
        fsBtn = document.createElement('button');
        fsBtn.id = 'mc-btn-fullscreen';
        fsBtn.className = 'term-btn mc-fullscreen-btn';
        fsBtn.type = 'button';
        fsBtn.setAttribute('aria-label', '切換全螢幕');
        fsBtn.setAttribute('aria-pressed', 'false');
        fsBtn.innerHTML = `<span class="mc-fs-icon" aria-hidden="true">⛶</span><span class="mc-fs-text">FULL</span>`;
        actionsBar.appendChild(fsBtn);
      }
    }

    this.rootEl = root;
    this.moveZoneEl = root.querySelector('#mc-move-zone');
    this.moveBaseEl = root.querySelector('#mc-move-base');
    this.moveKnobEl = root.querySelector('#mc-move-knob');
    this.attackPadEl = root.querySelector('#mc-attack-pad');
    this.attackKnobEl = root.querySelector('#mc-attack-knob');
    this.attackArcEl = root.querySelector('#mc-attack-ring-arc');
    this.attackLabelEl = root.querySelector('#mc-attack-label');
    this.attackSubEl = root.querySelector('#mc-attack-sub');

    this.dashBtnEl = root.querySelector('#mc-btn-dash');
    this.dashArcEl = root.querySelector('#mc-dash-ring-arc');
    this.dashStateEl = root.querySelector('#mc-dash-state');
    this.dashLabelEl = root.querySelector('#mc-dash-label');

    this.skillBtnEl = root.querySelector('#mc-btn-skill');
    this.skillArcEl = root.querySelector('#mc-skill-ring-arc');
    this.skillKeyEl = root.querySelector('#mc-skill-key');
    this.skillStateEl = root.querySelector('#mc-skill-state');
    this.skillLabelEl = root.querySelector('#mc-skill-label');

    this.reloadBtnEl = root.querySelector('#mc-btn-reload');
    this.reloadArcEl = root.querySelector('#mc-reload-ring-arc');
    this.reloadStateEl = root.querySelector('#mc-reload-state');
    this.reloadLabelEl = root.querySelector('#mc-reload-label');

    this.fullscreenBtnEl = fsBtn;
    this.portraitGuardEl = guard;
    this.portraitSkipBtn = guard.querySelector('#mc-portrait-skip');
  }

  _bindEvents() {
    // 防止下拉重整與雙指縮放（僅作用於畫布與觸控控制層，不影響覆蓋層按鈕）
    const preventTouchDefault = (e) => {
      if (e.cancelable) e.preventDefault();
    };
    this.canvas?.addEventListener('touchmove', preventTouchDefault, { passive: false });
    this.rootEl.addEventListener('touchmove', preventTouchDefault, { passive: false });
    this.rootEl.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('gesturestart', preventTouchDefault, { passive: false });
    window.addEventListener('gesturechange', preventTouchDefault, { passive: false });

    // 直屏保護監聽
    window.addEventListener('resize', () => this._syncOrientationGuard());
    window.addEventListener('orientationchange', () => this._syncOrientationGuard());
    this.portraitSkipBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.portraitDismissed = true;
      this._syncOrientationGuard();
    });

    // 左手浮動搖桿（以 pointerId 獨立追蹤）
    this.moveZoneEl.addEventListener('pointerdown', (e) => this._onLeftDown(e));

    // 右手主攻擊搖桿（以 pointerId 獨立追蹤）
    this.attackPadEl.addEventListener('pointerdown', (e) => this._onRightDown(e));

    // E 技能圓鈕（支援多指同時 pointerdown 與一般 click）
    this.skillBtnEl.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
      this._lastSkillPointerTs = performance.now();
      this._handleSkillPress();
    });
    this.skillBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      if (performance.now() - this._lastSkillPointerTs < 350) return;
      this._handleSkillPress();
    });

    // R 換彈圓鈕（支援多指同時 pointerdown 與一般 click）
    this.reloadBtnEl.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
      this._lastReloadPointerTs = performance.now();
      this._handleReloadPress();
    });
    this.reloadBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      if (performance.now() - this._lastReloadPointerTs < 350) return;
      this._handleReloadPress();
    });

    // 位移／閃避圓鈕（支援多指同時 pointerdown 與一般 click）
    this.dashBtnEl?.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
      this._lastDashPointerTs = performance.now();
      this._handleDashPress();
    });
    this.dashBtnEl?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (performance.now() - this._lastDashPointerTs < 350) return;
      this._handleDashPress();
    });

    // 右上角全螢幕切換鈕（僅觸控模式啟用）
    this.fullscreenBtnEl?.addEventListener('click', (e) => {
      e.stopPropagation();
      this._toggleFullscreen();
    });
    document.addEventListener('fullscreenchange', () => this._syncFullscreenButton());
    document.addEventListener('webkitfullscreenchange', () => this._syncFullscreenButton());

    // 全域多指分流更新與釋放（嚴格依 pointerId 匹配，左右手完全獨立）
    window.addEventListener('pointermove', (e) => this._onPointerMove(e), { passive: true });
    window.addEventListener('pointerup', (e) => this._onPointerUp(e), { passive: true });
    window.addEventListener('pointercancel', (e) => this._onPointerUp(e), { passive: true });
    window.addEventListener('blur', () => this.resetActiveTouches());
  }

  _toggleFullscreen() {
    const doc = document;
    const el = doc.documentElement;
    const isFs = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
    try {
      if (isFs) {
        const exitFn = doc.exitFullscreen || doc.webkitExitFullscreen;
        if (typeof exitFn === 'function') {
          const res = exitFn.call(doc);
          if (res && typeof res.catch === 'function') res.catch(() => {});
        }
      } else {
        const reqFn = el.requestFullscreen || el.webkitRequestFullscreen;
        if (typeof reqFn === 'function') {
          const res = reqFn.call(el);
          if (res && typeof res.catch === 'function') res.catch(() => {});
        }
      }
    } catch {
      // 不支援或遭瀏覽器拒絕時安全忽略，零報錯
    }
    this._syncFullscreenButton();
  }

  _syncFullscreenButton() {
    if (!this.fullscreenBtnEl) return;
    const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    this.fullscreenBtnEl.classList.toggle('is-fullscreen', isFs);
    this.fullscreenBtnEl.setAttribute('aria-pressed', isFs ? 'true' : 'false');
    const iconEl = this.fullscreenBtnEl.querySelector('.mc-fs-icon');
    const textEl = this.fullscreenBtnEl.querySelector('.mc-fs-text');
    if (iconEl) iconEl.textContent = isFs ? '⤢' : '⛶';
    if (textEl) textEl.textContent = isFs ? 'EXIT' : 'FULL';
  }

  _syncOrientationGuard() {
    if (!this.enabled || !this.portraitGuardEl) return;
    const isPortrait = window.innerHeight > window.innerWidth;
    if (!isPortrait) {
      // 轉回橫屏自動消失並重置略過狀態
      this.portraitDismissed = false;
      this.portraitGuardEl.classList.add('hidden');
      this.portraitGuardEl.setAttribute('aria-hidden', 'true');
      return;
    }
    const show = isPortrait && !this.portraitDismissed;
    this.portraitGuardEl.classList.toggle('hidden', !show);
    this.portraitGuardEl.setAttribute('aria-hidden', show ? 'false' : 'true');
    if (show) {
      this.resetActiveTouches();
    }
  }

  _canControl() {
    if (!this.enabled) return false;
    if (!this.flow?.isSimulationRunning?.()) return false;
    if (this.flow?.stage?.isInputLocked?.()) return false;
    return true;
  }

  isAttackHolding() {
    return Boolean(this.enabled && this.rightStick.active);
  }

  _onLeftDown(e) {
    if (!this._canControl()) return;
    if (this.leftStick.pointerId !== null) return;
    if (e.target && e.target.closest('button, .op-card, .term-btn, .dev-tuning-panel, .overlay')) return;

    this.audio?.unlock?.();
    if (e.cancelable) e.preventDefault();

    const margin = 58;
    const originX = clamp(e.clientX, margin, Math.max(margin, window.innerWidth * 0.5 - margin));
    const originY = clamp(e.clientY, margin, Math.max(margin, window.innerHeight - margin));

    this.leftStick.pointerId = e.pointerId;
    this.leftStick.originX = originX;
    this.leftStick.originY = originY;
    this.leftStick.curX = e.clientX;
    this.leftStick.curY = e.clientY;
    this.leftStick.vx = 0;
    this.leftStick.vy = 0;

    try {
      this.moveZoneEl.setPointerCapture(e.pointerId);
    } catch {
      // 合成事件環境下忽略 capture 例外，由 window pointermove/pointerup 接續追蹤
    }

    this.moveBaseEl.style.left = `${originX}px`;
    this.moveBaseEl.style.top = `${originY}px`;
    this.moveBaseEl.classList.add('visible');
    this._updateLeftStick(e.clientX, e.clientY);
  }

  _updateLeftStick(clientX, clientY) {
    this.leftStick.curX = clientX;
    this.leftStick.curY = clientY;
    const dx = clientX - this.leftStick.originX;
    const dy = clientY - this.leftStick.originY;
    const d = Math.hypot(dx, dy);

    const clampedD = Math.min(d, LEFT_MAX_RADIUS);
    const nx = d > 0.001 ? dx / d : 0;
    const ny = d > 0.001 ? dy / d : 0;
    this.moveKnobEl.style.transform = `translate3d(${(nx * clampedD).toFixed(1)}px, ${(ny * clampedD).toFixed(1)}px, 0)`;

    if (d <= LEFT_DEADZONE) {
      this.leftStick.vx = 0;
      this.leftStick.vy = 0;
    } else {
      const mag = clamp((d - LEFT_DEADZONE) / (LEFT_MAX_RADIUS - LEFT_DEADZONE), 0.25, 1);
      this.leftStick.vx = nx * mag;
      this.leftStick.vy = ny * mag;
    }

    if (this.input?.touchMove) {
      this.input.touchMove.x = this.leftStick.vx;
      this.input.touchMove.y = this.leftStick.vy;
    }
  }

  _resetLeftStick() {
    this.leftStick.pointerId = null;
    this.leftStick.vx = 0;
    this.leftStick.vy = 0;
    if (this.input?.touchMove) {
      this.input.touchMove.x = 0;
      this.input.touchMove.y = 0;
    }
    this.moveBaseEl?.classList.remove('visible');
    if (this.moveKnobEl) {
      this.moveKnobEl.style.transform = 'translate3d(0px, 0px, 0)';
    }
  }

  _onRightDown(e) {
    if (!this._canControl()) return;
    if (this.rightStick.pointerId !== null) return;
    const op = this.squad?.active;
    if (!op || op.status !== 'alive') return;

    this.audio?.unlock?.();
    e.stopPropagation();
    if (e.cancelable) e.preventDefault();

    const isHammer = Boolean(this.world?.isManualHammerWielder?.(op));
    this.rightStick.pointerId = e.pointerId;
    this.rightStick.startX = e.clientX;
    this.rightStick.startY = e.clientY;
    this.rightStick.curX = e.clientX;
    this.rightStick.curY = e.clientY;
    this.rightStick.dragged = false;
    this.rightStick.inManualZone = false;
    this.rightStick.active = true;
    this.rightStick.hammerMode = isHammer;
    this.rightStick.panshiRaisedOnDrag = false;

    try {
      this.attackPadEl.setPointerCapture(e.pointerId);
    } catch {
      // 合成事件環境下由 window 事件接續追蹤
    }

    this.attackPadEl.classList.add('is-pressed');

    // 按下即先做一次自動輔瞄鎖定（持錘鎖祭壇；否則鎖存活脫困 Boss 或最近小兵）
    this._applyAutoAim(op, isHammer);

    if (isHammer) {
      // 共用既有的 input.mouseDown 蓄力管線，不另寫重複大錘邏輯
      this.input.mouseDown = true;
    } else if (op.archetype !== 'panshi') {
      this.input.mouseDown = true;
      this.squad.tryAttack(op, this.input.mouseX, this.input.mouseY, this.world);
    }
  }

  _updateRightStick(clientX, clientY) {
    this.rightStick.curX = clientX;
    this.rightStick.curY = clientY;
    const dx = clientX - this.rightStick.startX;
    const dy = clientY - this.rightStick.startY;
    const d = Math.hypot(dx, dy);

    const clampedD = Math.min(d, RIGHT_MAX_RADIUS);
    const nx = d > 0.001 ? dx / d : 0;
    const ny = d > 0.001 ? dy / d : 0;
    this.attackKnobEl.style.transform = `translate3d(${(nx * clampedD).toFixed(1)}px, ${(ny * clampedD).toFixed(1)}px, 0)`;

    const op = this.squad?.active;
    if (!op || op.status !== 'alive') return;

    if (d > RIGHT_DEADZONE) {
      this.rightStick.dragged = true;
      this.rightStick.inManualZone = true;
      this.aimAngle = Math.atan2(dy, dx);
      this.aimDist = 180;
      this._syncAimToInput(op);

      if (
        op.archetype === 'panshi' &&
        !this.world?.isManualHammerWielder?.(op) &&
        !this.world?.isHammerHolderAI?.(op)
      ) {
        if (!op.shieldRaised && op.attackCd <= 0 && !this.rightStick.panshiRaisedOnDrag) {
          this.squad.tryAttack(op, this.input.mouseX, this.input.mouseY, this.world);
          this.rightStick.panshiRaisedOnDrag = true;
        }
      }
    } else {
      // 拉回中心死區內即無縫恢復自動鎖敵追蹤
      this.rightStick.inManualZone = false;
      const isHammer = Boolean(this.world?.isManualHammerWielder?.(op));
      this._applyAutoAim(op, isHammer);
    }
  }

  _releaseRightStick(cancelled = false) {
    const wasDragged = this.rightStick.dragged;
    const wasHammer = this.rightStick.hammerMode;
    const op = this.squad?.active;

    this.rightStick.pointerId = null;
    this.rightStick.active = false;
    this.rightStick.dragged = false;
    this.rightStick.inManualZone = false;
    this.rightStick.hammerMode = false;
    this.rightStick.panshiRaisedOnDrag = false;

    if (this.input) {
      this.input.mouseDown = false;
    }

    this.attackPadEl?.classList.remove('is-pressed');
    if (this.attackKnobEl) {
      this.attackKnobEl.style.transform = 'translate3d(0px, 0px, 0)';
    }

    if (cancelled) return;

    // 磐石輕點（未超死區）：自動鎖定威脅並切換舉盾／收盾
    if (
      !wasDragged &&
      !wasHammer &&
      op &&
      op.status === 'alive' &&
      op.archetype === 'panshi' &&
      !this.world?.isManualHammerWielder?.(op) &&
      !this.world?.isHammerHolderAI?.(op)
    ) {
      this._applyAutoAim(op, false);
      this.squad.tryAttack(op, this.input.mouseX, this.input.mouseY, this.world);
    }

    this.aimLockHoldTimer = 0.45;
  }

  _onPointerMove(e) {
    if (e.pointerId === this.leftStick.pointerId) {
      this._updateLeftStick(e.clientX, e.clientY);
    } else if (e.pointerId === this.rightStick.pointerId) {
      this._updateRightStick(e.clientX, e.clientY);
    }
  }

  _onPointerUp(e) {
    const cancelled = e.type === 'pointercancel';
    if (e.pointerId === this.leftStick.pointerId) {
      this._resetLeftStick();
    } else if (e.pointerId === this.rightStick.pointerId) {
      this._releaseRightStick(cancelled);
    }
  }

  _handleSkillPress() {
    if (!this._canControl()) return;
    this.audio?.unlock?.();
    const op = this.squad?.active;
    if (!op || op.status !== 'alive') return;
    if (!this.rightStick.active) {
      this._applyAutoAim(op, Boolean(this.world?.isManualHammerWielder?.(op)));
    }
    this.onSkill();
  }

  _handleReloadPress() {
    if (!this._canControl()) return;
    this.audio?.unlock?.();
    this.onReload();
  }

  _handleDashPress() {
    if (!this._canControl()) return;
    this.audio?.unlock?.();
    const op = this.squad?.active;
    if (!op || op.status !== 'alive') return;
    // 優先依左手移動向量方向執行閃避；原地按則依當前 aimAngle
    const hasMove = Math.hypot(this.leftStick.vx, this.leftStick.vy) > 0.08;
    const dx = hasMove ? this.leftStick.vx : Math.cos(this.aimAngle);
    const dy = hasMove ? this.leftStick.vy : Math.sin(this.aimAngle);
    this.onDash(dx, dy);
  }

  findAutoAimTarget(op, preferAltar = false) {
    if (!op || op.status !== 'alive') return null;

    const hasClearLos = (tx, ty) => {
      const d = dist(op.x, op.y, tx, ty);
      if (d <= 72) return true;
      return !segmentHitsWall(op.x, op.y, tx, ty);
    };

    const pickNearest = (list, requireLos = true) => {
      let best = null;
      let bestD = Infinity;
      for (const t of list) {
        if (!t) continue;
        const d = dist(op.x, op.y, t.x, t.y);
        if (d > AUTO_AIM_RANGE) continue;
        if (requireLos && !hasClearLos(t.x, t.y)) continue;
        if (d < bestD) {
          bestD = d;
          best = t;
        }
      }
      return best;
    };

    // 1) 持錘時優先鎖定最近未毀祭壇（其次小兵）
    if (preferAltar) {
      const intactAltars = this.world?.getIntactAltars?.() || [];
      if (intactAltars.length > 0) {
        const altar = pickNearest(intactAltars, true) || pickNearest(intactAltars, false);
        if (altar) return altar;
      }
      const priorityAltar = this.world?.getAltarTarget?.(op);
      if (priorityAltar && !priorityAltar.destroyed && dist(op.x, op.y, priorityAltar.x, priorityAltar.y) <= AUTO_AIM_RANGE) {
        return priorityAltar;
      }
    }

    // 2) 非持錘：優先存活脫困 Boss 或最近小兵
    const minions = this.world?.getMinions?.() || [];
    const boss = this.world?.getBoss?.();
    const bossValid = Boolean(
      boss &&
      !boss.dead &&
      !boss.captured &&
      !boss.cleared &&
      !boss.dormant &&
      !boss.invulnerable
    );

    const losMinion = pickNearest(minions, true);
    const bossDist = bossValid ? dist(op.x, op.y, boss.x, boss.y) : Infinity;
    const bossInLos = bossValid && bossDist <= AUTO_AIM_RANGE && hasClearLos(boss.x, boss.y);

    if (losMinion && dist(op.x, op.y, losMinion.x, losMinion.y) < 140) {
      return losMinion;
    }
    if (bossInLos) {
      return boss;
    }
    if (losMinion) {
      return losMinion;
    }
    if (bossValid && bossDist <= AUTO_AIM_RANGE) {
      return boss;
    }

    const fallbackMinion = pickNearest(minions, false);
    if (fallbackMinion) {
      return fallbackMinion;
    }

    // 3) 失控隊友或偵察階段指引燈（無敵人與脫困 Boss 時的後備鎖定）
    const insaneAllies = (this.squad?.operatives || []).filter((o) => o !== op && o.status === 'insane');
    const insaneTarget = pickNearest(insaneAllies, true);
    if (insaneTarget) return insaneTarget;

    if (this.squad?.phase === 1) {
      const lamps = this.world?.getGuidingLamps?.() || [];
      const lamp = pickNearest(lamps, true);
      if (lamp) return lamp;
    }

    return null;
  }

  _applyAutoAim(op, preferAltar = false) {
    if (!op) return null;
    const target = this.findAutoAimTarget(op, preferAltar);
    if (target) {
      this.aimAngle = Math.atan2(target.y - op.y, target.x - op.x);
      this.aimDist = clamp(dist(op.x, op.y, target.x, target.y), 48, AUTO_AIM_RANGE);
    }
    this._syncAimToInput(op);
    return target;
  }

  _syncAimToInput(op) {
    if (!this.input || !op) return;
    this.input.touchAimActive = true;
    this.input.mouseInitialized = true;
    this.input.mouseX = op.x + Math.cos(this.aimAngle) * this.aimDist;
    this.input.mouseY = op.y + Math.sin(this.aimAngle) * this.aimDist;
    op.aimAngle = this.aimAngle;
  }

  resetActiveTouches() {
    this._resetLeftStick();
    if (this.rightStick.active || this.rightStick.pointerId !== null) {
      this._releaseRightStick(true);
    } else if (this.enabled && this.input) {
      this.input.mouseDown = false;
    }
  }

  update(dt) {
    if (!this.enabled) return;

    if (!this._canControl()) {
      this.resetActiveTouches();
      return;
    }

    const op = this.squad?.active;
    if (!op || op.status !== 'alive') {
      this.resetActiveTouches();
      return;
    }

    // 切換幹員時同步朝向並釋放舊右搖桿按住狀態，避免誤觸
    if (this._lastActiveOpId !== op.id) {
      this._lastActiveOpId = op.id;
      this.aimAngle = Number.isFinite(op.aimAngle) ? op.aimAngle : -Math.PI / 2;
      this.aimDist = 180;
      if (this.rightStick.active) {
        this._releaseRightStick(true);
      }
    }

    if (this.aimLockHoldTimer > 0) {
      this.aimLockHoldTimer = Math.max(0, this.aimLockHoldTimer - dt);
    }

    if (this.rightStick.active) {
      const isHammer = Boolean(this.world?.isManualHammerWielder?.(op));
      this.rightStick.hammerMode = isHammer;
      if (!this.rightStick.inManualZone) {
        // 按住中心死區內每幀持續搜尋並追蹤最近有效威脅（持錘追祭壇；否則追脫困 Boss／小兵）
        this._applyAutoAim(op, isHammer);
      } else {
        this._syncAimToInput(op);
      }
      if (this.input && (isHammer || op.archetype !== 'panshi')) {
        this.input.mouseDown = true;
      }
      return;
    }

    // 僅左手移動且未在右手瞄準／輔瞄保持期時，讓角色面朝移動方向（方便背對避視線）
    if (this.aimLockHoldTimer <= 0) {
      const moveMag = Math.hypot(this.leftStick.vx, this.leftStick.vy);
      if (moveMag > 0.15) {
        this.aimAngle = Math.atan2(this.leftStick.vy, this.leftStick.vx);
        this.aimDist = 180;
      }
    }

    this._syncAimToInput(op);
  }

  syncUI() {
    if (!this.enabled || !this.rootEl) return;

    const show = Boolean(this.flow?.isSimulationRunning?.());
    this.rootEl.classList.toggle('hidden', !show);
    this.rootEl.setAttribute('aria-hidden', show ? 'false' : 'true');
    if (!show) return;

    const op = this.squad?.active;
    if (!op) return;

    const isManualHammer = Boolean(this.world?.isManualHammerWielder?.(op));
    const isHammerHolder = isManualHammer || Boolean(this.world?.isHammerHolderAI?.(op));
    const canPickupHammer = Boolean(this.world?.canPickupDroppedHammer?.(op));

    // 1) 更新右手主攻擊搖桿（蓄力進度弧 / 舉盾 / 普攻狀態）
    const charge = isManualHammer ? this.world?.getHammerChargeProgress?.(op) : null;
    const chargeFrac = charge ? clamp(charge.progress, 0, 1) : 0;
    const isCharging = Boolean(charge && charge.charging && chargeFrac > 0.01);
    const isFullCharge = Boolean(charge && charge.full);

    this.attackPadEl.classList.toggle('is-hammer', isManualHammer);
    this.attackPadEl.classList.toggle('is-charging', isCharging);
    this.attackPadEl.classList.toggle('is-full-charge', isFullCharge);
    this.attackPadEl.classList.toggle('is-shield-raised', Boolean(!isHammerHolder && op.archetype === 'panshi' && op.shieldRaised));
    this.attackPadEl.dataset.hammerCharge = chargeFrac.toFixed(2);
    this.attackPadEl.dataset.hammerFull = isFullCharge ? 'true' : 'false';

    if (this.attackArcEl) {
      if (isManualHammer) {
        const dashOffset = ATTACK_RING_CIRCUMFERENCE * (1 - chargeFrac);
        this.attackArcEl.style.strokeDashoffset = dashOffset.toFixed(2);
      } else if (!isHammerHolder && op.archetype === 'panshi' && op.shieldRaised) {
        this.attackArcEl.style.strokeDashoffset = '0';
      } else {
        this.attackArcEl.style.strokeDashoffset = ATTACK_RING_CIRCUMFERENCE.toFixed(2);
      }
    }

    if (this.attackLabelEl && this.attackSubEl) {
      if (isManualHammer) {
        this.attackLabelEl.textContent = isFullCharge ? 'MAX' : isCharging ? `${Math.round(chargeFrac * 100)}%` : 'SWEEP';
        this.attackSubEl.textContent = isFullCharge ? 'RELEASE' : 'HOLD';
      } else if (op.archetype === 'panshi') {
        this.attackLabelEl.textContent = op.shieldRaised ? 'GUARD' : 'SHIELD';
        this.attackSubEl.textContent = op.shieldRaised ? 'ON' : 'TAP';
      } else if (op.archetype === 'jiaozi') {
        this.attackLabelEl.textContent = 'STRIKE';
        this.attackSubEl.textContent = 'MELEE';
      } else {
        this.attackLabelEl.textContent = 'FIRE';
        this.attackSubEl.textContent = 'AIM';
      }
    }

    // 2) 更新位移／閃避暗金圓形冷卻鈕
    if (this.dashBtnEl) {
      const dashMax = op.dashCooldown || DASH_CONFIG.cooldown || 1.45;
      const dashReady = op.dashCd <= 0 && op.status === 'alive';
      const dashActive = (op.dashTimer || 0) > 0;
      const dashProgress = dashReady ? 1 : clamp(1 - op.dashCd / dashMax, 0, 1);
      this.dashBtnEl.className =
        'mc-circle-btn mc-btn-dash' +
        (dashReady ? ' is-ready' : ' is-cooling') +
        (dashActive ? ' is-active' : '') +
        (op.status !== 'alive' ? ' is-disabled' : '');
      this.dashBtnEl.dataset.mode = dashActive ? 'active' : dashReady ? 'ready' : 'cooldown';
      if (this.dashStateEl) {
        this.dashStateEl.textContent = dashActive ? 'GO' : dashReady ? 'RDY' : op.dashCd.toFixed(1);
      }
      if (this.dashLabelEl) {
        this.dashLabelEl.textContent = dashActive ? 'SLIDE' : 'EVADE';
      }
      if (this.dashArcEl) {
        this.dashArcEl.style.strokeDashoffset = (DASH_RING_CIRCUMFERENCE * (1 - dashProgress)).toFixed(2);
      }
    }

    // 3) 更新 E 技能暗金圓形冷卻鈕
    if (this.skillBtnEl) {
      if (canPickupHammer) {
        this.skillBtnEl.className = 'mc-circle-btn mc-btn-skill is-ready is-pickup';
        this.skillBtnEl.dataset.mode = 'pickup';
        this.skillKeyEl.textContent = 'E';
        this.skillStateEl.textContent = 'PICKUP';
        this.skillLabelEl.textContent = 'HAMMER';
        this.skillArcEl.style.strokeDashoffset = '0';
      } else if (isHammerHolder) {
        this.skillBtnEl.className = 'mc-circle-btn mc-btn-skill is-hammer';
        this.skillBtnEl.dataset.mode = 'hammer';
        this.skillKeyEl.textContent = 'E';
        this.skillStateEl.textContent = 'HAMMER';
        this.skillLabelEl.textContent = 'LOCKED';
        this.skillArcEl.style.strokeDashoffset = '0';
      } else if (op.skillCooldown && op.skillCooldown > 0) {
        const ready = op.skillCd <= 0 && op.status === 'alive';
        const active = Boolean((op.shoulderBashTimer || 0) > 0 || (op.skillTimer || 0) > 0);
        const cdRatio = ready ? 0 : clamp(op.skillCd / op.skillCooldown, 0, 1);
        const progress = ready ? 1 : 1 - cdRatio;
        this.skillBtnEl.className =
          'mc-circle-btn mc-btn-skill' +
          (ready ? ' is-ready' : ' is-cooling') +
          (active ? ' is-active' : '') +
          (op.status !== 'alive' ? ' is-disabled' : '');
        this.skillBtnEl.dataset.mode = ready ? 'ready' : 'cooldown';
        this.skillKeyEl.textContent = 'E';
        this.skillStateEl.textContent = ready ? 'RDY' : op.skillCd.toFixed(1);
        this.skillLabelEl.textContent = active ? 'ACTIVE' : 'SKILL';
        this.skillArcEl.style.strokeDashoffset = (SKILL_RING_CIRCUMFERENCE * (1 - progress)).toFixed(2);
      } else {
        this.skillBtnEl.className = 'mc-circle-btn mc-btn-skill is-disabled';
        this.skillBtnEl.dataset.mode = 'none';
        this.skillKeyEl.textContent = 'E';
        this.skillStateEl.textContent = '—';
        this.skillLabelEl.textContent = 'SKILL';
        this.skillArcEl.style.strokeDashoffset = SKILL_RING_CIRCUMFERENCE.toFixed(2);
      }
    }

    // 3) 更新 R 換彈暗金圓形冷卻鈕（僅彈匣武器且非持錘時顯示）
    if (this.reloadBtnEl) {
      const showReload = Boolean(op.status === 'alive' && op.maxAmmo && op.maxAmmo > 0 && !isHammerHolder);
      this.reloadBtnEl.classList.toggle('hidden', !showReload);
      if (showReload) {
        const reloading = (op.reloadTimer || 0) > 0;
        const relDur = op.reloadDuration || 1.3;
        const relProgress = reloading ? clamp(1 - op.reloadTimer / relDur, 0, 1) : clamp((op.ammo ?? 0) / op.maxAmmo, 0, 1);
        const lowAmmo = !reloading && (op.ammo ?? 0) / op.maxAmmo <= 0.25;
        this.reloadBtnEl.classList.toggle('is-reloading', reloading);
        this.reloadBtnEl.classList.toggle('is-low', lowAmmo);
        this.reloadBtnEl.classList.toggle('is-ready', !reloading && !lowAmmo);
        this.reloadStateEl.textContent = reloading ? op.reloadTimer.toFixed(1) : `${op.ammo}/${op.maxAmmo}`;
        this.reloadLabelEl.textContent = reloading ? 'RELOAD' : 'AMMO';
        this.reloadArcEl.style.strokeDashoffset = (RELOAD_RING_CIRCUMFERENCE * (1 - relProgress)).toFixed(2);
      }
    }
  }
}
