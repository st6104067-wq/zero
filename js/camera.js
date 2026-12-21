// 通用動態鏡頭模組（支援跨關卡覆寫縮放與跟隨模式）
// - mode: 'follow' | 'room_snap' | 'locked'
// - 支援平滑阻尼跟隨、準心微幅偏移（基於螢幕偏移，無回饋震盪）、邊界 Clamp
// - 提供 triggerCameraShake(intensity, duration) 與 focusTarget(x, y, duration, opts)
// - 提供精確 screenToWorld / worldToScreen 轉換，確保放大鏡頭下瞄準與射擊零偏移

import { WORLD_WIDTH, WORLD_HEIGHT, clamp } from './config.js';

export class CameraSystem {
  constructor(opts = {}) {
    this.defaults = {
      mode: 'locked', // 'follow' | 'room_snap' | 'locked'
      zoom: 1.0,
      smoothing: 7.0,
      zoomSmoothing: 5.5,
      mouseLead: 0.15,
      maxMouseLead: 90,
      bounds: { minX: 0, maxX: WORLD_WIDTH, minY: 0, maxY: WORLD_HEIGHT },
      lockedPos: { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2 },
      roomBoundsResolver: null,
    };

    this.x = WORLD_WIDTH / 2;
    this.y = WORLD_HEIGHT / 2;
    this.zoom = 1.0;
    this.baseZoom = 1.0;

    this.mode = this.defaults.mode;
    this.smoothing = this.defaults.smoothing;
    this.zoomSmoothing = this.defaults.zoomSmoothing;
    this.mouseLead = this.defaults.mouseLead;
    this.maxMouseLead = this.defaults.maxMouseLead;
    this.bounds = { ...this.defaults.bounds };
    this.lockedPos = { ...this.defaults.lockedPos };
    this.roomBoundsResolver = null;

    // 暫時聚焦狀態（例如「我就是母體」聚焦祭壇 III 與餃子）
    this.focusTimer = 0;
    this.focusPoint = null;
    this.focusZoom = null;

    // 獨立鏡頭震動狀態
    this.shakeTimer = 0;
    this.shakeDuration = 0;
    this.shakeIntensity = 0;

    if (opts && Object.keys(opts).length > 0) {
      this.configure(opts);
    }
  }

  configure(opts = {}) {
    const merged = { ...this.defaults, ...(opts || {}) };
    this.mode = merged.mode || 'locked';
    this.baseZoom = Math.max(0.5, Number(merged.zoom) || 1.0);
    this.zoom = this.baseZoom;
    this.smoothing = Math.max(1, Number(merged.smoothing) || 7.0);
    this.zoomSmoothing = Math.max(1, Number(merged.zoomSmoothing) || 5.5);
    this.mouseLead = Math.max(0, Number(merged.mouseLead) || 0.15);
    this.maxMouseLead = Math.max(0, Number(merged.maxMouseLead) || 90);
    this.bounds = merged.bounds
      ? {
          minX: merged.bounds.minX ?? 0,
          maxX: merged.bounds.maxX ?? WORLD_WIDTH,
          minY: merged.bounds.minY ?? 0,
          maxY: merged.bounds.maxY ?? WORLD_HEIGHT,
        }
      : { minX: 0, maxX: WORLD_WIDTH, minY: 0, maxY: WORLD_HEIGHT };
    this.lockedPos = merged.lockedPos
      ? { x: merged.lockedPos.x ?? WORLD_WIDTH / 2, y: merged.lockedPos.y ?? WORLD_HEIGHT / 2 }
      : { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2 };
    this.roomBoundsResolver = typeof merged.roomBoundsResolver === 'function' ? merged.roomBoundsResolver : null;

    this.focusTimer = 0;
    this.focusPoint = null;
    this.focusZoom = null;
    this.shakeTimer = 0;
    this.shakeDuration = 0;
    this.shakeIntensity = 0;

    const clamped = this._clampPosition(this.x, this.y, this.zoom);
    this.x = clamped.x;
    this.y = clamped.y;
  }

  reset() {
    this.configure({});
    this.snapTo(WORLD_WIDTH / 2, WORLD_HEIGHT / 2, 1.0);
  }

  _clampPosition(x, y, zoom = this.zoom) {
    const safeZoom = Math.max(0.5, zoom);
    const halfW = WORLD_WIDTH / 2 / safeZoom;
    const halfH = WORLD_HEIGHT / 2 / safeZoom;
    const minX = this.bounds.minX;
    const maxX = this.bounds.maxX;
    const minY = this.bounds.minY;
    const maxY = this.bounds.maxY;

    let cx = x;
    let cy = y;

    if (maxX - minX <= halfW * 2) {
      cx = (minX + maxX) / 2;
    } else {
      cx = clamp(cx, minX + halfW, maxX - halfW);
    }

    if (maxY - minY <= halfH * 2) {
      cy = (minY + maxY) / 2;
    } else {
      cy = clamp(cy, minY + halfH, maxY - halfH);
    }

    return { x: cx, y: cy };
  }

  snapTo(x, y, zoom = this.baseZoom) {
    this.zoom = Math.max(0.5, Number(zoom) || this.baseZoom);
    if (this.mode === 'locked') {
      const clamped = this._clampPosition(this.lockedPos.x, this.lockedPos.y, this.zoom);
      this.x = clamped.x;
      this.y = clamped.y;
      return;
    }
    const clamped = this._clampPosition(x, y, this.zoom);
    this.x = clamped.x;
    this.y = clamped.y;
  }

  triggerCameraShake(intensity = 8, duration = 0.22) {
    const nextInt = Math.max(0, Number(intensity) || 0);
    const nextDur = Math.max(0.05, Number(duration) || 0.2);
    if (nextInt >= this.shakeIntensity || this.shakeTimer <= 0) {
      this.shakeIntensity = nextInt;
      this.shakeDuration = nextDur;
      this.shakeTimer = nextDur;
    } else {
      this.shakeTimer = Math.max(this.shakeTimer, nextDur);
      this.shakeDuration = Math.max(this.shakeDuration, this.shakeTimer);
    }
  }

  getShakeOffset() {
    if (this.shakeTimer <= 0 || this.shakeDuration <= 0) {
      return { x: 0, y: 0 };
    }
    const frac = this.shakeTimer / this.shakeDuration;
    const amp = this.shakeIntensity * frac;
    return {
      x: (Math.random() * 2 - 1) * amp,
      y: (Math.random() * 2 - 1) * amp,
    };
  }

  focusTarget(x, y, duration = 1.4, opts = {}) {
    this.focusPoint = { x, y };
    this.focusTimer = Math.max(0.1, Number(duration) || 1.2);
    this.focusZoom = opts && opts.zoom ? Math.max(0.5, Number(opts.zoom)) : null;
  }

  _resolveRoomCenter(target, rooms) {
    if (!target) return null;
    if (this.roomBoundsResolver) {
      return this.roomBoundsResolver(target.x, target.y);
    }
    if (!Array.isArray(rooms)) return null;
    for (const r of rooms) {
      if (target.x >= r.x && target.x <= r.x + r.w && target.y >= r.y && target.y <= r.y + r.h) {
        return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
      }
    }
    return null;
  }

  update(dt, { target = null, mouseScreenOffset = null, rooms = null } = {}) {
    const safeDt = Math.min(Math.max(0, dt), 0.05);

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - safeDt);
      if (this.shakeTimer === 0) {
        this.shakeIntensity = 0;
        this.shakeDuration = 0;
      }
    }

    let desiredX = this.lockedPos.x;
    let desiredY = this.lockedPos.y;
    let desiredZoom = this.baseZoom;

    if (this.focusTimer > 0 && this.focusPoint) {
      this.focusTimer = Math.max(0, this.focusTimer - safeDt);
      desiredX = this.focusPoint.x;
      desiredY = this.focusPoint.y;
      if (this.focusZoom) {
        desiredZoom = this.focusZoom;
      }
      if (this.focusTimer === 0) {
        this.focusPoint = null;
        this.focusZoom = null;
      }
    } else if (this.mode === 'follow' && target) {
      desiredX = target.x;
      desiredY = target.y;

      if (mouseScreenOffset && this.mouseLead > 0) {
        const rawLx = (mouseScreenOffset.dx || 0) * this.mouseLead;
        const rawLy = (mouseScreenOffset.dy || 0) * this.mouseLead;
        const leadLen = Math.hypot(rawLx, rawLy);
        if (leadLen > this.maxMouseLead && leadLen > 0.001) {
          const scale = this.maxMouseLead / leadLen;
          desiredX += rawLx * scale;
          desiredY += rawLy * scale;
        } else {
          desiredX += rawLx;
          desiredY += rawLy;
        }
      }
    } else if (this.mode === 'room_snap' && target) {
      const center = this._resolveRoomCenter(target, rooms);
      if (center) {
        desiredX = center.x;
        desiredY = center.y;
      } else {
        desiredX = target.x;
        desiredY = target.y;
      }
    }

    const zBlend = 1 - Math.exp(-this.zoomSmoothing * safeDt);
    this.zoom += (desiredZoom - this.zoom) * zBlend;

    const clampedDesired = this._clampPosition(desiredX, desiredY, this.zoom);
    const pBlend = 1 - Math.exp(-this.smoothing * safeDt);
    this.x += (clampedDesired.x - this.x) * pBlend;
    this.y += (clampedDesired.y - this.y) * pBlend;

    const finalClamped = this._clampPosition(this.x, this.y, this.zoom);
    this.x = finalClamped.x;
    this.y = finalClamped.y;
  }

  screenToWorld(clientX, clientY, rect, view) {
    const scale = Math.max(0.0001, view.scale || 1);
    const tx = (clientX - rect.left - view.offsetX) / scale;
    const ty = (clientY - rect.top - view.offsetY) / scale;
    const wx = (tx - WORLD_WIDTH / 2) / this.zoom + this.x;
    const wy = (ty - WORLD_HEIGHT / 2) / this.zoom + this.y;
    return { x: wx, y: wy, tx, ty };
  }

  worldToScreen(wx, wy, view) {
    const scale = view.scale || 1;
    const tx = (wx - this.x) * this.zoom + WORLD_WIDTH / 2;
    const ty = (wy - this.y) * this.zoom + WORLD_HEIGHT / 2;
    return {
      x: tx * scale + view.offsetX,
      y: ty * scale + view.offsetY,
    };
  }
}
