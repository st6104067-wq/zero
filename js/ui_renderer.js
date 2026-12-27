// 獨立「通用 UI 與視覺渲染模組（UI & Renderer）」
// 只負責「畫畫面」與「吃狀態資料顯示」，不包含任何戰鬥或關卡規則邏輯。
// 嚴格分離：
//   1. 固定不變的「通用監控終端外框 / 角色外觀與身邊 HUD / 過場與結算排版」
//   2. 由各關卡模組傳入的「theme + layout 場景渲染插槽」

import { WORLD_WIDTH, WORLD_HEIGHT, ANOMALY_CONFIG } from './config.js';
import { ACTIVE_WORLD_WIDTH, ACTIVE_WORLD_HEIGHT, castVisionPolygon, isVisibleToSquad } from './map.js';

export const DEFAULT_SCENE_THEME = {
  bgDeep: '#0B0F15',
  checkerDark: '#121923',
  checkerLight: '#17202D',
  checkerSize: 40,
  wallCore: '#0B121B',
  wallOuterLine: '#64748B',
  wallInnerLine: '#CBD5E1',
  wallGlow: 'rgba(148, 163, 184, 0.35)',
  warmLightColor: '#F5B731',
};

// ============================================================
// 一、純視覺 Canvas 渲染器（TacticalRenderer）
// ============================================================
export class TacticalRenderer {
  constructor() {
    this.sceneSpec = null;
    this.mapCanvas = null;
    this.wallOverlayCanvas = null;
    this.fogCanvas = null;
    this.scanlinePattern = null;
  }

  // 場景渲染插槽：接收關卡傳入的 { theme, layout }，UI 本身不寫死地圖
  setSceneSpec(spec) {
    this.sceneSpec = spec;
    this.mapCanvas = null;
    this.wallOverlayCanvas = null;
    this.fogCanvas = null;
  }

  _ensureCanvases() {
    if (this.mapCanvas && this.wallOverlayCanvas && this.fogCanvas) return;
    const spec = this.sceneSpec || { theme: DEFAULT_SCENE_THEME, layout: { walls: [], rooms: [], doorways: [], props: [], warmLights: [] } };
    const theme = { ...DEFAULT_SCENE_THEME, ...(spec.theme || {}) };
    const layout = spec.layout || {};

    const wW = layout.worldWidth || ACTIVE_WORLD_WIDTH || WORLD_WIDTH;
    const wH = layout.worldHeight || ACTIVE_WORLD_HEIGHT || WORLD_HEIGHT;

    // 1. 地板、暗灰藍棋盤格、隔間裝飾（紅地毯／長椅／石柱）與暖光光暈
    const mc = document.createElement('canvas');
    mc.width = wW;
    mc.height = wH;
    const mctx = mc.getContext('2d');

    mctx.fillStyle = theme.bgDeep;
    mctx.fillRect(0, 0, wW, wH);

    // 暗灰藍棋盤格地板基底
    const tile = theme.checkerSize || 40;
    for (let y = 24; y < wH - 24; y += tile) {
      for (let x = 24; x < wW - 24; x += tile) {
        const even = ((Math.floor(x / tile) + Math.floor(y / tile)) % 2) === 0;
        mctx.fillStyle = even ? theme.checkerDark : theme.checkerLight;
        mctx.fillRect(x, y, tile, tile);
      }
    }

    // 隔間微暗覆蓋與編號
    for (const room of layout.rooms || []) {
      mctx.fillStyle = room.tint || 'rgba(8, 12, 18, 0.25)';
      mctx.fillRect(room.x, room.y, room.w, room.h);
      mctx.fillStyle = 'rgba(203, 213, 225, 0.17)';
      mctx.font = '700 11px "Consolas", "Microsoft JhengHei", monospace';
      mctx.textAlign = 'left';
      // 房間大標字已停用以降低畫布噪音
    }

    // 可替換裝飾物插槽（紅地毯 / 長椅 / 石柱 / 通風口 / 桌 / 木箱）
    for (const p of layout.props || []) {
      mctx.save();
      if (p.kind === 'carpet') {
        mctx.fillStyle = 'rgba(136, 19, 55, 0.56)';
        mctx.strokeStyle = 'rgba(212, 168, 72, 0.42)';
        mctx.lineWidth = 1.6;
        mctx.fillRect(p.x, p.y, p.w, p.h);
        mctx.strokeRect(p.x + 4, p.y + 4, p.w - 8, p.h - 8);
      } else if (p.kind === 'bench') {
        mctx.fillStyle = 'rgba(71, 52, 34, 0.72)';
        mctx.strokeStyle = 'rgba(180, 140, 95, 0.45)';
        mctx.lineWidth = 1.4;
        mctx.fillRect(p.x, p.y, p.w, p.h);
        mctx.strokeRect(p.x, p.y, p.w, p.h);
        mctx.beginPath();
        mctx.moveTo(p.x + 4, p.y + p.h / 2);
        mctx.lineTo(p.x + p.w - 4, p.y + p.h / 2);
        mctx.stroke();
      } else if (p.kind === 'pillar') {
        mctx.fillStyle = '#1E293B';
        mctx.strokeStyle = '#94A3B8';
        mctx.lineWidth = 1.8;
        mctx.beginPath();
        mctx.arc(p.x, p.y, p.r || 14, 0, Math.PI * 2);
        mctx.fill();
        mctx.stroke();
        mctx.strokeStyle = '#CBD5E1';
        mctx.lineWidth = 1;
        mctx.beginPath();
        mctx.arc(p.x, p.y, (p.r || 14) - 5, 0, Math.PI * 2);
        mctx.stroke();
      } else if (p.kind === 'vent') {
        mctx.fillStyle = 'rgba(30, 41, 59, 0.72)';
        mctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
        mctx.lineWidth = 1.4;
        mctx.fillRect(p.x, p.y, p.w, p.h);
        mctx.strokeRect(p.x, p.y, p.w, p.h);
        for (let ly = p.y + 6; ly < p.y + p.h - 4; ly += 6) {
          mctx.beginPath();
          mctx.moveTo(p.x + 4, ly);
          mctx.lineTo(p.x + p.w - 4, ly);
          mctx.stroke();
        }
      } else if (p.kind === 'desk') {
        mctx.fillStyle = 'rgba(30, 41, 59, 0.48)';
        mctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
        mctx.lineWidth = 1.4;
        mctx.fillRect(p.x, p.y, p.w, p.h);
        mctx.strokeRect(p.x, p.y, p.w, p.h);
      } else if (p.kind === 'crate') {
        mctx.translate(p.x + p.w / 2, p.y + p.h / 2);
        mctx.rotate(p.rot || 0);
        mctx.fillStyle = 'rgba(120, 74, 42, 0.42)';
        mctx.strokeStyle = 'rgba(217, 155, 82, 0.45)';
        mctx.lineWidth = 1.6;
        mctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        mctx.strokeRect(-p.w / 2, -p.h / 2, p.w, p.h);
      } else if (p.kind === 'cross_stele') {
        mctx.fillStyle = 'rgba(30, 41, 59, 0.88)';
        mctx.strokeStyle = '#94A3B8';
        mctx.lineWidth = 1.6;
        mctx.fillRect(p.x, p.y, p.w, p.h);
        mctx.strokeRect(p.x, p.y, p.w, p.h);
        mctx.strokeStyle = '#E2E8F0';
        mctx.lineWidth = 2.4;
        const cx = p.x + p.w / 2;
        const cy = p.y + p.h / 2;
        mctx.beginPath();
        mctx.moveTo(cx, p.y + 7);
        mctx.lineTo(cx, p.y + p.h - 7);
        mctx.moveTo(p.x + 7, cy - 3);
        mctx.lineTo(p.x + p.w - 7, cy - 3);
        mctx.stroke();
      } else if (p.kind === 'pillar_oct') {
        const r = p.r || 20;
        mctx.translate(p.x, p.y);
        mctx.fillStyle = '#1B2534';
        mctx.strokeStyle = '#CBD5E1';
        mctx.lineWidth = 2;
        mctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const ang = (Math.PI / 4) * i + Math.PI / 8;
          const px = Math.cos(ang) * r;
          const py = Math.sin(ang) * r;
          if (i === 0) mctx.moveTo(px, py);
          else mctx.lineTo(px, py);
        }
        mctx.closePath();
        mctx.fill();
        mctx.stroke();
        mctx.strokeStyle = 'rgba(148, 163, 184, 0.6)';
        mctx.lineWidth = 1.2;
        mctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const ang = (Math.PI / 4) * i + Math.PI / 8;
          const px = Math.cos(ang) * (r - 6);
          const py = Math.sin(ang) * (r - 6);
          if (i === 0) mctx.moveTo(px, py);
          else mctx.lineTo(px, py);
        }
        mctx.closePath();
        mctx.stroke();
      } else if (p.kind === 'magic_circle') {
        const r = p.r || 56;
        mctx.translate(p.x, p.y);
        mctx.strokeStyle = 'rgba(244, 63, 94, 0.45)';
        mctx.lineWidth = 2;
        mctx.beginPath();
        mctx.arc(0, 0, r, 0, Math.PI * 2);
        mctx.stroke();
        mctx.beginPath();
        mctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
        mctx.stroke();
        mctx.setLineDash([5, 5]);
        mctx.beginPath();
        mctx.arc(0, 0, r * 0.86, 0, Math.PI * 2);
        mctx.stroke();
        mctx.setLineDash([]);
        for (let i = 0; i < 6; i++) {
          const a = (Math.PI / 3) * i;
          mctx.beginPath();
          mctx.moveTo(Math.cos(a) * r * 0.72, Math.sin(a) * r * 0.72);
          mctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
          mctx.stroke();
        }
      } else if (p.kind === 'chain_line') {
        mctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
        mctx.lineWidth = 2.6;
        mctx.setLineDash([6, 4]);
        mctx.beginPath();
        mctx.moveTo(p.x1, p.y1);
        mctx.lineTo(p.x2, p.y2);
        mctx.stroke();
        mctx.setLineDash([]);
      } else if (p.kind === 'candelabra') {
        mctx.translate(p.x, p.y);
        mctx.fillStyle = '#B45309';
        mctx.strokeStyle = '#FDE68A';
        mctx.lineWidth = 1.2;
        mctx.beginPath();
        mctx.arc(0, 0, 7, 0, Math.PI * 2);
        mctx.fill();
        mctx.stroke();
        mctx.fillStyle = '#FEF08A';
        mctx.beginPath();
        mctx.arc(0, 0, 2.5, 0, Math.PI * 2);
        mctx.fill();
      } else if (p.kind === 'door_arrow') {
        mctx.fillStyle = 'rgba(245, 183, 49, 0.7)';
        mctx.font = '800 15px "Consolas", sans-serif';
        mctx.textAlign = 'center';
        mctx.textBaseline = 'middle';
        mctx.fillText(p.dir === 'left' ? '←' : '→', p.x, p.y);
      }
      mctx.restore();
    }

    // 門口虛線（支援水平與垂直側室門洞）
    for (const door of layout.doorways || []) {
      mctx.save();
      mctx.strokeStyle = 'rgba(203, 213, 225, 0.34)';
      mctx.lineWidth = 2;
      mctx.setLineDash([7, 7]);
      mctx.beginPath();
      if (door.orient === 'v') {
        mctx.moveTo(door.x, door.y - door.h / 2);
        mctx.lineTo(door.x, door.y + door.h / 2);
      } else {
        mctx.moveTo(door.x - door.w / 2, door.y);
        mctx.lineTo(door.x + door.w / 2, door.y);
      }
      mctx.stroke();
      mctx.setLineDash([]);
      mctx.restore();
    }

    // 入口撤離區標示（吃關卡座標）
    if (layout.extractionZone) {
      const ez = layout.extractionZone;
      mctx.save();
      mctx.translate(ez.x, ez.y);
      mctx.strokeStyle = 'rgba(245, 183, 49, 0.55)';
      mctx.lineWidth = 2;
      mctx.setLineDash([6, 6]);
      mctx.beginPath();
      mctx.arc(0, 0, ez.radius, 0, Math.PI * 2);
      mctx.stroke();
      mctx.setLineDash([]);
      mctx.fillStyle = 'rgba(200, 160, 72, 0.07)';
      mctx.fill();
      mctx.fillStyle = 'rgba(212, 168, 72, 0.42)';
      mctx.font = '700 9px "Consolas", "Microsoft JhengHei", monospace';
      mctx.textAlign = 'center';
      mctx.fillText('ENTRY / 撤離', 0, 24);
      mctx.restore();
    }

    // 牆角與沿牆柔和暗影（AO）
    if (theme.enableAO || theme.wallStyle === 'solid') {
      const aoSize = 28;
      for (const room of layout.rooms || []) {
        mctx.save();
        // 上邊緣
        let g = mctx.createLinearGradient(0, room.y, 0, room.y + aoSize);
        g.addColorStop(0, 'rgba(2, 4, 8, 0.62)');
        g.addColorStop(1, 'rgba(2, 4, 8, 0)');
        mctx.fillStyle = g;
        mctx.fillRect(room.x, room.y, room.w, aoSize);
        // 下邊緣
        g = mctx.createLinearGradient(0, room.y + room.h, 0, room.y + room.h - aoSize);
        g.addColorStop(0, 'rgba(2, 4, 8, 0.62)');
        g.addColorStop(1, 'rgba(2, 4, 8, 0)');
        mctx.fillStyle = g;
        mctx.fillRect(room.x, room.y + room.h - aoSize, room.w, aoSize);
        // 左邊緣
        g = mctx.createLinearGradient(room.x, 0, room.x + aoSize, 0);
        g.addColorStop(0, 'rgba(2, 4, 8, 0.62)');
        g.addColorStop(1, 'rgba(2, 4, 8, 0)');
        mctx.fillStyle = g;
        mctx.fillRect(room.x, room.y, aoSize, room.h);
        // 右邊緣
        g = mctx.createLinearGradient(room.x + room.w, 0, room.x + room.w - aoSize, 0);
        g.addColorStop(0, 'rgba(2, 4, 8, 0.62)');
        g.addColorStop(1, 'rgba(2, 4, 8, 0)');
        mctx.fillStyle = g;
        mctx.fillRect(room.x + room.w - aoSize, room.y, aoSize, room.h);

        // 四角加強 AO 暗角
        const corners = [
          [room.x, room.y],
          [room.x + room.w, room.y],
          [room.x, room.y + room.h],
          [room.x + room.w, room.y + room.h],
        ];
        for (const [cx, cy] of corners) {
          const cg = mctx.createRadialGradient(cx, cy, 2, cx, cy, 46);
          cg.addColorStop(0, 'rgba(1, 3, 7, 0.58)');
          cg.addColorStop(1, 'rgba(1, 3, 7, 0)');
          mctx.fillStyle = cg;
          mctx.beginPath();
          mctx.arc(cx, cy, 46, 0, Math.PI * 2);
          mctx.fill();
        }
        mctx.restore();
      }

      // 牆體與八角石柱周圍環境遮蔽暗影（AO）
      mctx.save();
      mctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
      mctx.shadowBlur = 10;
      mctx.fillStyle = 'rgba(2, 4, 8, 0.45)';
      for (const w of layout.walls || []) {
        mctx.fillRect(w.x, w.y, w.w, w.h);
      }
      mctx.restore();
    }

    // 點狀暖色微光光暈（支援 focusedLights 縮小集中、中心高亮、暗處夠暗對比）
    for (const lt of layout.warmLights || []) {
      const col = lt.color || theme.warmLightColor;
      const r = lt.radius || (theme.focusedLights ? 32 : 48);
      mctx.save();
      const g = mctx.createRadialGradient(lt.x, lt.y, 0.5, lt.x, lt.y, r);
      if (theme.focusedLights) {
        g.addColorStop(0, '#FFF7ED');
        g.addColorStop(0.16, col + 'CC');
        g.addColorStop(0.42, col + '44');
        g.addColorStop(1, col + '00');
      } else {
        g.addColorStop(0, col);
        g.addColorStop(0.24, col + '55');
        g.addColorStop(1, col + '00');
      }
      mctx.fillStyle = g;
      mctx.beginPath();
      mctx.arc(lt.x, lt.y, r, 0, Math.PI * 2);
      mctx.fill();

      mctx.fillStyle = '#FFFBEB';
      mctx.beginPath();
      mctx.arc(lt.x, lt.y, theme.focusedLights ? 2.4 : 2.2, 0, Math.PI * 2);
      mctx.fill();
      mctx.restore();
    }
    this.mapCanvas = mc;

    // 2. 牆體渲染（支援 solid 深灰藍實心厚牆＋內側冷光邊緣高光，或預設雙層藍圖牆）
    const wc = document.createElement('canvas');
    wc.width = wW;
    wc.height = wH;
    const wctx = wc.getContext('2d');
    if (theme.wallStyle === 'solid') {
      // 柔和地面陰影增加厚重與立體感
      wctx.save();
      wctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
      wctx.shadowBlur = 8;
      wctx.shadowOffsetX = 0;
      wctx.shadowOffsetY = 4;
      wctx.fillStyle = theme.wallCore || '#0C121B';
      for (const w of layout.walls || []) {
        wctx.fillRect(w.x, w.y, w.w, w.h);
      }
      wctx.restore();

      // 實心厚牆頂面微層次填充（略深於地板）
      for (const w of layout.walls || []) {
        wctx.fillStyle = theme.wallCore || '#0C121B';
        wctx.fillRect(w.x, w.y, w.w, w.h);
        if (w.w > 6 && w.h > 6) {
          wctx.fillStyle = theme.wallTopFace || '#141E2C';
          wctx.fillRect(w.x + 2, w.y + 2, w.w - 4, w.h - 4);
        }
      }

      // 細緻低對比外輪廓
      wctx.strokeStyle = theme.wallOuterLine || 'rgba(100, 125, 160, 0.28)';
      wctx.lineWidth = 1;
      for (const w of layout.walls || []) {
        wctx.strokeRect(w.x + 0.5, w.y + 0.5, w.w - 1, w.h - 1);
      }

      // 內側微弱冷光邊緣高光（可由 theme.wallInnerLine 大幅降低透明度）
      wctx.strokeStyle = theme.wallInnerLine || 'rgba(148, 184, 224, 0.14)';
      wctx.lineWidth = 1.0;
      for (const w of layout.walls || []) {
        if (w.w > 10 && w.h > 10) {
          wctx.beginPath();
          wctx.moveTo(w.x + 3, w.y + w.h - 3);
          wctx.lineTo(w.x + 3, w.y + 3);
          wctx.lineTo(w.x + w.w - 3, w.y + 3);
          wctx.stroke();
        }
      }
    } else {
      for (const w of layout.walls || []) {
        wctx.fillStyle = theme.wallCore;
        wctx.fillRect(w.x, w.y, w.w, w.h);
      }
      wctx.shadowColor = theme.wallGlow;
      wctx.shadowBlur = 3;
      wctx.strokeStyle = theme.wallOuterLine;
      wctx.lineWidth = 2;
      for (const w of layout.walls || []) {
        wctx.strokeRect(w.x + 1, w.y + 1, w.w - 2, w.h - 2);
      }
      wctx.shadowBlur = 0;
      wctx.strokeStyle = theme.wallInnerLine;
      wctx.lineWidth = 1.1;
      for (const w of layout.walls || []) {
        if (w.w > 6 && w.h > 6) {
          wctx.strokeRect(w.x + 4, w.y + 4, w.w - 8, w.h - 8);
        }
      }
    }
    this.wallOverlayCanvas = wc;

    // 3. 真實視野迷霧畫布
    const fc = document.createElement('canvas');
    fc.width = wW;
    fc.height = wH;
    this.fogCanvas = fc;
  }

  _ensureScanlinePattern(ctx) {
    if (this.scanlinePattern) return this.scanlinePattern;
    const t = document.createElement('canvas');
    t.width = 4;
    t.height = 4;
    const tctx = t.getContext('2d');
    tctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
    tctx.fillRect(0, 0, 4, 1);
    this.scanlinePattern = ctx.createPattern(t, 'repeat');
    return this.scanlinePattern;
  }

  _renderFogMask(squad) {
    const fctx = this.fogCanvas.getContext('2d');
    const baseFogAlpha = this.sceneSpec?.theme?.fogAlpha ?? 0.72;
    const bright = this.ambientBrightness ?? 1.0;
    const fogAlpha = Math.max(0.12, Math.min(0.94, baseFogAlpha * (2 - bright)));
    fctx.globalCompositeOperation = 'source-over';
    fctx.clearRect(0, 0, this.fogCanvas.width, this.fogCanvas.height);
    fctx.fillStyle = `rgba(3, 6, 11, ${fogAlpha.toFixed(3)})`;
    fctx.fillRect(0, 0, this.fogCanvas.width, this.fogCanvas.height);

    fctx.globalCompositeOperation = 'destination-out';
    for (const op of squad.operatives) {
      if (op.status === 'kia' || op.status === 'evacuated' || op.status === 'extracted') continue;
      const isActive = op === squad.active;

      if (op.status === 'alive') {
        const cone = castVisionPolygon(op.x, op.y, op.aimAngle, op.fovHalf, op.fovRange, 28);
        fctx.fillStyle = 'rgba(255, 255, 255, 1)';
        fctx.beginPath();
        cone.forEach((pt, i) => (i === 0 ? fctx.moveTo(pt.x, pt.y) : fctx.lineTo(pt.x, pt.y)));
        fctx.closePath();
        fctx.fill();
      }

      // Soft feathered ambient cutout around every visible squad member (wider for ACTIVE)
      const nearR = isActive ? 112 : 88;
      const nearGrad = fctx.createRadialGradient(op.x, op.y, 24, op.x, op.y, nearR);
      nearGrad.addColorStop(0, 'rgba(255, 255, 255, 1)');
      nearGrad.addColorStop(0.68, 'rgba(255, 255, 255, 0.88)');
      nearGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      fctx.fillStyle = nearGrad;
      fctx.beginPath();
      fctx.arc(op.x, op.y, nearR, 0, Math.PI * 2);
      fctx.fill();
    }
    fctx.globalCompositeOperation = 'source-over';
  }

  render(ctx, view, state) {
    const { squad, enemyMgr, effects, input, time, flow, stage, camera } = state;
    this._ensureCanvases();

    ctx.save();
    ctx.fillStyle = '#06090E';
    ctx.fillRect(0, 0, view.cssW, view.cssH);

    // 進入終端基準座標系 [0..WORLD_WIDTH, 0..WORLD_HEIGHT]
    ctx.translate(view.offsetX, view.offsetY);
    ctx.scale(view.scale, view.scale);

    // 世界鏡頭轉換層（含視口裁切，避免放大後溢出黃框外）
    const fxShake = effects.getShakeOffset();
    const camShake = camera ? camera.getShakeOffset() : { x: 0, y: 0 };
    const shakeX = fxShake.x + camShake.x;
    const shakeY = fxShake.y + camShake.y;
    const camX = camera ? camera.x : WORLD_WIDTH / 2;
    const camY = camera ? camera.y : WORLD_HEIGHT / 2;
    const camZoom = camera ? camera.zoom : 1.0;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    ctx.clip();
    ctx.translate(WORLD_WIDTH / 2 + shakeX, WORLD_HEIGHT / 2 + shakeY);
    ctx.scale(camZoom, camZoom);
    ctx.translate(-camX, -camY);

    // 1. 關卡場景層
    ctx.drawImage(this.mapCanvas, 0, 0);
    // 1.5 關卡地板附加層（地磚／紅地毯／法陣，確保永遠位於小兵與幹員之下）
    stage?.drawStageFloor?.(ctx, time, flow, squad, enemyMgr, input);

    // 2. 地表裂痕與焦黑殘骸（近戰重擊／破壞回饋）
    this._drawGroundCracks(ctx, effects.groundCracks);
    this._drawScorchMarks(ctx, effects.scorchMarks);

    // 3. 半透明橘黃色視野光錐
    this._drawVisionCones(ctx, squad);

    // 4. 死亡小怪灰標
    for (const dm of effects.deadMinions) {
      if (!isVisibleToSquad(dm.x, dm.y, squad, 86)) continue;
      this._drawDeadMinion(ctx, dm);
    }

    // 5. 視野迷霧 + 低飽和環境照明圈 + 雙層冷灰藍牆壁
    this._renderFogMask(squad);
    ctx.drawImage(this.fogCanvas, 0, 0);
    this._drawOperativeAmbientLights(ctx, squad);
    ctx.drawImage(this.wallOverlayCanvas, 0, 0);

    // 6. 技能、撤離區進度環、陣亡紅色 ✕ 標記
    this._drawFlashCones(ctx, effects.flashCones);
    this._drawBarriers(ctx, effects.barriers, time);
    this._drawPounceTelegraphs(ctx, enemyMgr.targets, squad);
    if (flow) {
      const ez = this.sceneSpec?.layout?.extractionZone;
      if (ez) this._drawExtractZoneState(ctx, flow, squad, ez, time);
      if (!stage?.isCutsceneActive?.()) {
        this._drawFallenMarkers(ctx, flow.fallenTeam1Markers);
      }
    }

    // 7. 擴散波、1px 警戒波紋環與殘影
    this._drawRadarPings(ctx, effects.radarPings);
    this._drawRippleRings(ctx, effects.rippleRings);
    this._drawAfterimages(ctx, effects.afterimages);

    // 8. 存活紅小怪（僅視線內顯示）
    for (const m of enemyMgr.minions) {
      if (m.dead) continue;
      if (!isVisibleToSquad(m.x, m.y, squad, 86)) continue;
      this._drawMinion(ctx, m);
    }

    // 9. 核心異常體／未知目標（僅視線內顯示；關卡自繪 Boss 交由 drawStageEntities）
    for (const target of enemyMgr.targets) {
      if (target.cleared || target.dead || target.captured || target.isFallenAngel) continue;
      if (!isVisibleToSquad(target.x, target.y, squad, 86)) continue;
      this._drawTargetMarker(ctx, target, enemyMgr, time);
    }

    // 9.5 關卡專屬實體渲染插槽（如：三座祭壇、結界門、墮天使）
    stage?.drawStageEntities?.(ctx, time, flow, squad, enemyMgr, input);

    // 10. 幹員圓環＋身邊緊貼 HUD（代號、彈藥、極細理智條）
    for (const op of squad.operatives) {
      if (op.status === 'evacuated' || op.status === 'extracted') continue;
      if (op.status === 'kia' && stage?.isCutsceneActive?.()) continue;
      this._drawOperativeMarker(ctx, op, op === squad.active, time, enemyMgr);
    }

    // 11. 活捉鎖定光束
    const jiaozi = squad.getJiaozi();
    const boss = enemyMgr.boss;
    if (jiaozi && jiaozi.isCapturing && boss) {
      this._drawCaptureBeam(ctx, jiaozi, boss, time);
    }

    // 12. 亮黃細彈道線、槍口閃光、子彈、近戰弧光、碎石煙塵、粒子
    this._drawTracers(ctx, effects.tracerLines);
    this._drawMuzzleFlashes(ctx, effects.muzzleFlashes);
    this._drawProjectiles(ctx, effects.projectiles);
    this._drawMeleeSlashes(ctx, effects.meleeSlashes);
    this._drawDustPuffs(ctx, effects.dustPuffs);
    this._drawBreachDebris(ctx, effects.breachDebris);
    this._drawParticles(ctx, effects.particles);

    // 13. 浮字、無線電短訊（階段提示改交由底部刻度尺上緣 DOM toast 顯示，不遮蔽密室與祭壇）
    this._drawFloatingLabels(ctx, effects.floatingLabels);
    this._drawRadioTags(ctx, effects.speechBubbles);

    if (state.mode === 'playing') {
      this._drawCrosshair(ctx, input.mouseX, input.mouseY, squad.active);
    }

    // 結束世界鏡頭轉換層與裁切，回到固定終端外框座標
    ctx.restore();

    // 輕微泛紅警戒回饋
    if (effects.redFlashAlpha > 0.005) {
      ctx.save();
      ctx.fillStyle = `rgba(184, 66, 85, ${effects.redFlashAlpha.toFixed(3)})`;
      ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
      ctx.restore();
    }

    // 13.5 關卡專屬螢幕覆蓋效果插槽（固定貼合螢幕邊緣，如：直視理智暴跌警戒波紋）
    stage?.drawStageOverlay?.(ctx, time, flow, squad, enemyMgr);

    // 14. 通用監控終端掃描線、暗角與四角暗金取景框（固定不跟隨鏡頭）
    this._drawTerminalFrame(ctx);
    ctx.restore();
  }

  _drawVisionCones(ctx, squad) {
    for (const op of squad.operatives) {
      if (op.status !== 'alive') continue;
      const poly = castVisionPolygon(op.x, op.y, op.aimAngle, op.fovHalf, op.fovRange, 26);
      ctx.save();
      ctx.beginPath();
      poly.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
      ctx.closePath();
      const grad = ctx.createRadialGradient(op.x, op.y, 10, op.x, op.y, op.fovRange);
      // 固定風格：半透明橘黃色視野光錐
      grad.addColorStop(0, op === squad.active ? 'rgba(245, 183, 49, 0.28)' : 'rgba(245, 183, 49, 0.14)');
      grad.addColorStop(0.65, op === squad.active ? 'rgba(245, 183, 49, 0.11)' : 'rgba(245, 183, 49, 0.05)');
      grad.addColorStop(1, 'rgba(245, 183, 49, 0)');
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();
    }
  }

  _drawOperativeAmbientLights(ctx, squad) {
    for (const op of squad.operatives) {
      if (op.status === 'kia' || op.status === 'evacuated' || op.status === 'extracted') continue;
      const isActive = op === squad.active;
      const radius = isActive ? 74 : 52;
      ctx.save();
      const grad = ctx.createRadialGradient(op.x, op.y, 4, op.x, op.y, radius);
      if (isActive) {
        // ACTIVE 單位：柔和低飽和暗金環境照明圈（不刺眼、暗處清晰可辨）
        grad.addColorStop(0, 'rgba(200, 160, 72, 0.22)');
        grad.addColorStop(0.48, 'rgba(200, 160, 72, 0.08)');
        grad.addColorStop(1, 'rgba(200, 160, 72, 0)');
      } else {
        // 非主控隊員：較收斂的低飽和冷暖中性微光圈
        grad.addColorStop(0, 'rgba(184, 198, 214, 0.13)');
        grad.addColorStop(0.55, 'rgba(148, 163, 184, 0.04)');
        grad.addColorStop(1, 'rgba(148, 163, 184, 0)');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(op.x, op.y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawOperativeMarker(ctx, op, isActive, time, enemyMgr) {
    ctx.save();
    ctx.translate(op.x, op.y);

    const opScale = this.sceneSpec?.theme?.operativeScale ?? 1.0;
    const isBuffer = op.status === 'downed_buffer';
    const isKia = op.status === 'kia';
    const color = isKia ? '#EF4444' : isBuffer ? '#F5B731' : op.color;
    const r = (isActive && op.status === 'alive' ? 13.5 : 12) * opScale;

    if (isKia) {
      const xHalf = 9 * opScale;
      // 陣亡原地保留紅色 ✕ 標記
      ctx.strokeStyle = '#B84242';
      ctx.shadowColor = '#B84242';
      ctx.shadowBlur = 3;
      ctx.lineWidth = Math.max(2.0, 3.2 * opScale);
      ctx.beginPath();
      ctx.moveTo(-xHalf, -xHalf);
      ctx.lineTo(xHalf, xHalf);
      ctx.moveTo(xHalf, -xHalf);
      ctx.lineTo(-xHalf, xHalf);
      ctx.stroke();
      ctx.shadowBlur = 0;
      this._drawOperativeNameplate(ctx, `${op.name} KIA`, -r - 9, 'rgba(196, 118, 122, 0.72)');
      ctx.restore();
      return;
    }

    if (op.invulnTimer > 0 && Math.floor(time * 16) % 2 === 0) ctx.globalAlpha = 0.65;

    if (isActive && op.status === 'alive') {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.52;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5 * opScale, 5 * opScale]);
      ctx.rotate(time * 0.7);
      ctx.beginPath();
      ctx.arc(0, 0, 19.5 * opScale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 磐石弧形防暴盾（舉盾姿態明顯強化，收盾姿態僅保留淡細收合輪廓）
    if (op.id === 'panshi' && op.status === 'alive') {
      const raised = Boolean(op.shieldRaised);
      ctx.save();
      ctx.rotate(op.aimAngle);
      if (raised) {
        // 舉盾狀態：清晰低飽和藍圖重盾弧板
        ctx.strokeStyle = 'rgba(138, 184, 217, 0.32)';
        ctx.lineWidth = 8.5 * opScale;
        ctx.beginPath();
        ctx.arc(0, 0, 20.5 * opScale, -0.96, 0.96);
        ctx.stroke();

        ctx.strokeStyle = '#8AB8D9';
        ctx.lineWidth = Math.max(2.4, 3.8 * opScale);
        ctx.beginPath();
        ctx.arc(0, 0, 20.5 * opScale, -0.96, 0.96);
        ctx.stroke();

        ctx.strokeStyle = '#E2E8F0';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(0, 0, 22.2 * opScale, -0.92, 0.92);
        ctx.stroke();

        // 暗金藍圖中軸鉚釘標記
        ctx.strokeStyle = '#C8A864';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(16.5 * opScale, 0);
        ctx.lineTo(24.0 * opScale, 0);
        ctx.stroke();
      } else {
        // 收盾狀態：貼身極淡收合細弧
        ctx.strokeStyle = 'rgba(123, 166, 199, 0.36)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, 16.2 * opScale, -0.58, 0.58);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 磐石 E 技「破勢盾震」冷白／暗金藍圖弧形脈衝波
    if (op.id === 'panshi' && op.pulseVisualTimer > 0) {
      const pMax = op.pulseVisualMax || 0.34;
      const t = 1 - op.pulseVisualTimer / pMax;
      const maxR = op.pulseRange || 140;
      const curR = 20 + (1 - Math.pow(1 - t, 2.2)) * (maxR - 20);
      const alpha = Math.max(0, (1 - t) * 0.92);
      const hf = op.pulseHalfFov || 0.85;
      ctx.save();
      ctx.rotate(op.pulseAngle ?? op.aimAngle);
      ctx.strokeStyle = `rgba(226, 232, 240, ${alpha.toFixed(2)})`;
      ctx.lineWidth = 2.6 * (1 - t * 0.5);
      ctx.beginPath();
      ctx.arc(0, 0, curR, -hf, hf);
      ctx.stroke();

      ctx.strokeStyle = `rgba(200, 168, 100, ${(alpha * 0.72).toFixed(2)})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(16, curR - 14), -hf * 0.9, hf * 0.9);
      ctx.stroke();
      ctx.restore();
    }

    // 外伸細短指向線
    ctx.save();
    ctx.rotate(op.aimAngle);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(r + 1.5 * opScale, 0);
    ctx.lineTo(r + 10 * opScale, 0);
    ctx.stroke();
    ctx.restore();

    // 戰術圓環＋方向箭頭
    ctx.save();
    ctx.fillStyle = 'rgba(8, 13, 20, 0.9)';
    ctx.shadowColor = color;
    ctx.shadowBlur = isActive ? 4 : 0;
    ctx.strokeStyle = color;
    ctx.lineWidth = (isActive ? 2.2 : 1.8) * Math.max(0.75, opScale);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    if (isBuffer) {
      ctx.fillStyle = '#FDE047';
      ctx.font = `800 ${Math.max(6.5, 8.5 * opScale).toFixed(1)}px "Consolas", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(op.downBufferTimer.toFixed(0), 0, 0.5);
    } else {
      ctx.save();
      ctx.rotate(op.aimAngle);
      ctx.fillStyle = op.hurtTimer > 0 ? '#FFFFFF' : color;
      ctx.beginPath();
      ctx.moveTo(7.2 * opScale, 0);
      ctx.lineTo(-4.6 * opScale, -4.6 * opScale);
      ctx.lineTo(-2.2 * opScale, 0);
      ctx.lineTo(-4.6 * opScale, 4.6 * opScale);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 弱化無框小字名牌（操控角亮度正常；AI 隊友調淡避免擁擠搶焦點）
    const tagText = isBuffer ? `待援 ${op.downBufferTimer.toFixed(1)}s` : op.name;
    const tagColor = isBuffer
      ? 'rgba(224, 184, 102, 0.92)'
      : isActive
      ? 'rgba(226, 232, 240, 0.92)'
      : 'rgba(203, 213, 225, 0.42)';
    this._drawOperativeNameplate(ctx, tagText, -r - 9.5, tagColor);

    // 換彈中：角色頭頂極簡暗金細進度條（寬 24px、高 2px，不與名牌或腳下血條重疊；無彈藥近戰角色不會出現）
    if (op.maxAmmo > 0 && op.reloadTimer > 0 && op.status === 'alive') {
      const dur = Math.max(0.01, op.reloadDuration || 0.78);
      const reloadFrac = Math.max(0, Math.min(1, 1 - op.reloadTimer / dur));
      const rw = 24;
      const rh = 2;
      const ry = -r - 18.5;
      ctx.save();
      ctx.fillStyle = 'rgba(10, 12, 16, 0.72)';
      ctx.fillRect(-rw / 2, ry - rh / 2, rw, rh);
      if (reloadFrac > 0) {
        ctx.fillStyle = '#c8a048';
        ctx.fillRect(-rw / 2, ry - rh / 2, rw * reloadFrac, rh);
      }
      ctx.restore();
    }

    // 非自訂血條關卡（例如 Sector 00）：腳下僅繪製 1 條極簡血條（不畫理智條）
    if (!this.sceneSpec?.theme?.customOpBars) {
      const hpRatio = Math.max(0, Math.min(1, op.hp / Math.max(1, op.maxHp || 1)));
      const bw = 24;
      const bh = 3.5;
      const by = r + 5.5;
      ctx.fillStyle = 'rgba(10, 12, 16, 0.72)';
      ctx.fillRect(-bw / 2, by, bw, bh);
      if (hpRatio > 0) {
        ctx.fillStyle = hpRatio <= 0.35 ? '#963c40' : '#5a8a63';
        ctx.fillRect(-bw / 2, by, bw * hpRatio, bh);
      }
    }

    // 極簡低飽和藍圖風技能冷卻環形細弧（換彈改為頭頂進度條；避開磐石舉盾弧線）
    let cdProgress = null;
    let cdColor = 'rgba(200, 160, 72, 0.72)';
    if (op.id === 'jiaozi' && op.skillCd > 0.05) {
      const dur = Math.max(0.01, op.skillCooldown || 6.5);
      cdProgress = Math.max(0, Math.min(1, 1 - op.skillCd / dur));
      cdColor = 'rgba(200, 160, 72, 0.76)';
    } else if (op.id === 'panshi' && op.skillCd > 0.05) {
      const dur = Math.max(0.01, op.skillCooldown || 8.0);
      cdProgress = Math.max(0, Math.min(1, 1 - op.skillCd / dur));
      cdColor = 'rgba(123, 166, 199, 0.78)';
    } else if (op.id === 'leiming' && op.skillCd > 0.05) {
      const dur = Math.max(0.01, op.skillCooldown || 8.5);
      cdProgress = Math.max(0, Math.min(1, 1 - op.skillCd / dur));
      cdColor = 'rgba(200, 150, 62, 0.72)';
    }
    if (cdProgress !== null) {
      const cdR = op.id === 'panshi' ? r + 3.0 : r + 4.5;
      const startAngle = -Math.PI / 2;
      const endAngle = startAngle + Math.PI * 2 * cdProgress;
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, cdR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = cdColor;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, cdR, startAngle, endAngle);
      ctx.stroke();
      ctx.restore();
    }

    // 餃子空手戰士體質：鐵肩衝撞霸體前弧＋戰意硬骨疊層微點（不遮擋腳下血條與名牌）
    if (op.id === 'jiaozi' && op.status === 'alive') {
      if ((op.shoulderBashTimer || 0) > 0) {
        const ang = Math.atan2(op.shoulderBashDy || 0, op.shoulderBashDx || 1);
        ctx.save();
        ctx.strokeStyle = 'rgba(200, 160, 72, 0.82)';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, r + 3.2, ang - 0.85, ang + 0.85);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(0, 0, r + 5.6, ang - 0.65, ang + 0.65);
        ctx.stroke();
        ctx.restore();
      }
      const stacks = Math.min(3, Math.max(0, op.bruiserDrStacks || 0));
      if (stacks > 0) {
        ctx.save();
        const py = -(r + 6.5);
        const gap = 4.6;
        const startX = -((stacks - 1) * gap) / 2;
        for (let si = 0; si < stacks; si++) {
          ctx.fillStyle = si === 2 ? 'rgba(200, 160, 72, 0.88)' : 'rgba(148, 163, 184, 0.78)';
          ctx.beginPath();
          ctx.arc(startX + si * gap, py, 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    if (op.id === 'jiaozi' && op.status === 'alive' && !op.isCapturing && enemyMgr.canCapture(enemyMgr.boss)) {
      if (Math.hypot(enemyMgr.boss.x - op.x, enemyMgr.boss.y - op.y) <= op.captureRange + enemyMgr.boss.radius) {
        ctx.fillStyle = '#FEF08A';
        ctx.font = '800 9.5px "Microsoft JhengHei", monospace';
        ctx.fillText('[E 收容]', 0, r + 26);
      }
    }

    ctx.restore();
  }

  _drawFallenMarkers(ctx, markers) {
    if (!markers || markers.length === 0) return;
    for (const m of markers) {
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.strokeStyle = '#B84242';
      ctx.shadowColor = '#B84242';
      ctx.shadowBlur = 3;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(-8, -8);
      ctx.lineTo(8, 8);
      ctx.moveTo(8, -8);
      ctx.lineTo(-8, 8);
      ctx.stroke();
      ctx.shadowBlur = 0;
      this._drawOperativeNameplate(ctx, `${m.name} KIA`, -18, 'rgba(196, 118, 122, 0.72)');
      ctx.restore();
    }
  }

  _drawOperativeNameplate(ctx, text, yOffset, textColor) {
    ctx.save();
    ctx.font = '600 8px "Microsoft JhengHei", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
    ctx.shadowBlur = 2;
    ctx.shadowOffsetY = 1;
    ctx.fillStyle = textColor;
    ctx.fillText(text, 0, yOffset);
    ctx.restore();
  }

  _drawCallsignBadge(ctx, text, yOffset, borderColor, textColor) {
    ctx.save();
    ctx.font = '800 8.5px "Microsoft JhengHei", monospace';
    const w = ctx.measureText(text).width + 6;
    const h = 12;
    ctx.fillStyle = 'rgba(8, 12, 18, 0.88)';
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.roundRect(-w / 2, yOffset - h / 2, w, h, 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, yOffset + 0.5);
    ctx.restore();
  }

  _drawMinion(ctx, m) {
    const s = Math.max(0.55, (m.radius || 16) / 16);
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.fillStyle = m.hurtFlash > 0 ? 'rgba(255,255,255,0.4)' : 'rgba(60, 10, 10, 0.9)';
    ctx.strokeStyle = '#EF4444';
    ctx.lineWidth = Math.max(1.8, 2.6 * s);
    ctx.beginPath();
    ctx.arc(0, 0, m.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.rotate(m.aimAngle);
    ctx.fillStyle = '#EF4444';
    ctx.beginPath();
    ctx.moveTo(7 * s, 0);
    ctx.lineTo(-5 * s, -5 * s);
    ctx.lineTo(-5 * s, 5 * s);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 存活且受傷時顯示極細無框暗紅血條（滿血隱藏、死亡由 _drawDeadMinion 繪製故不顯示）
    if (m.hp > 0 && m.maxHp > 0 && m.hp < m.maxHp) {
      const barW = 18;
      const barH = 2;
      const ratio = Math.max(0, Math.min(1, m.hp / m.maxHp));
      const bx = m.x - barW * 0.5;
      const by = m.y - (m.radius || 16) - 6;
      ctx.save();
      ctx.fillStyle = 'rgba(10, 12, 16, 0.72)';
      ctx.fillRect(bx, by, barW, barH);
      ctx.fillStyle = '#8e3338';
      ctx.fillRect(bx, by, barW * ratio, barH);
      ctx.restore();
    }
  }

  _drawDeadMinion(ctx, dm) {
    const s = Math.max(0.55, (dm.radius || 16) / 16);
    const fadeStart = dm.fadeStart ?? 0.7;
    const alpha = dm.life !== undefined ? Math.max(0, Math.min(1, dm.life / Math.max(0.1, fadeStart))) : 1;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(dm.x, dm.y);
    ctx.fillStyle = 'rgba(31, 41, 55, 0.72)';
    ctx.strokeStyle = '#6B7280';
    ctx.lineWidth = Math.max(1.4, 2 * s);
    ctx.beginPath();
    ctx.arc(0, 0, dm.radius * 0.88, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#9CA3AF';
    ctx.lineWidth = Math.max(1.5, 2.2 * s);
    const arm = 5 * s;
    ctx.beginPath();
    ctx.moveTo(-arm, -arm);
    ctx.lineTo(arm, arm);
    ctx.moveTo(arm, -arm);
    ctx.lineTo(-arm, arm);
    ctx.stroke();
    ctx.restore();
  }

  _drawTargetMarker(ctx, t, enemyMgr, time) {
    ctx.save();
    ctx.translate(t.x, t.y);
    if (!t.exposed) {
      const r = t.radius * 0.88;
      ctx.fillStyle = 'rgba(20, 26, 36, 0.88)';
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#CBD5E1';
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();
      this._drawCallsignBadge(ctx, '未知目標', -r - 16, '#94A3B8', '#CBD5E1');
      ctx.restore();
      return;
    }

    const r = t.radius;
    const isWeak = enemyMgr.canCapture(t);
    const color = isWeak ? (Math.sin(time * 12) > 0 ? '#F5B731' : '#EF4444') : enemyMgr.berserk ? '#FF2A5F' : '#F43F5E';

    ctx.save();
    ctx.rotate(t.aimAngle);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(r + 2, 0);
    ctx.lineTo(r + 16, 0);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.fillStyle = t.hurtFlash > 0 ? 'rgba(255,255,255,0.35)' : 'rgba(54, 8, 18, 0.9)';
    ctx.shadowColor = color;
    ctx.shadowBlur = enemyMgr.berserk ? 8 : 4;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.rotate(t.aimAngle);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(13, 0);
    ctx.lineTo(-8, -8);
    ctx.lineTo(-3.5, 0);
    ctx.lineTo(-8, 8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    const badge = isWeak ? '可收容！3號位按E' : enemyMgr.berserk ? '極度狂暴' : t.stunTimer > 0 ? '眩暈中' : '異常體';
    this._drawCallsignBadge(ctx, badge, -r - 20, color, isWeak ? '#FEF08A' : '#FDA4AF');
    ctx.restore();
  }

  _drawExtractZoneState(ctx, flow, squad, ez, time) {
    if (flow.state !== 'STATE_RECON' || !flow.hasContactedAnomaly) return;
    const progress = Math.min(1, flow.extractHoldTimer / 1.0);
    const inZone = squad.hasAliveInZone(ez);
    ctx.save();
    ctx.translate(ez.x, ez.y);
    ctx.strokeStyle = inZone ? '#22C55E' : '#FACC15';
    ctx.lineWidth = 3;
    ctx.globalAlpha = 0.65 + Math.sin(time * 8) * 0.25;
    ctx.beginPath();
    ctx.arc(0, 0, ez.radius + 5, 0, Math.PI * 2);
    ctx.stroke();
    if (progress > 0) {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#4ADE80';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(0, 0, ez.radius + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
      ctx.stroke();
    }
    // 撤離提示移至撤離圈下方並加上深色半透明底膠囊，避免壓到向北推進的隊員
    const ezText = inZone ? `撤離中 ${Math.max(0, 1 - flow.extractHoldTimer).toFixed(1)}s / 按 F` : '退回撤離區';
    ctx.globalAlpha = 0.96;
    this._drawCallsignBadge(ctx, ezText, ez.radius + 14, inZone ? '#22C55E' : '#C8963E', inZone ? '#86EFAC' : '#FEF08A');
    ctx.restore();
  }

  _drawGroundCracks(ctx, cracks) {
    for (const cr of cracks) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, cr.life / 2.5) * 0.72;
      ctx.translate(cr.x, cr.y);
      ctx.strokeStyle = '#0B0F15';
      ctx.lineWidth = 3;
      for (const ln of cr.lines) {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(ln.midX, ln.midY);
        ctx.lineTo(ln.endX, ln.endY);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.35)';
      ctx.lineWidth = 1;
      for (const ln of cr.lines) {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(ln.midX, ln.midY);
        ctx.lineTo(ln.endX, ln.endY);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawDustPuffs(ctx, puffs) {
    for (const d of puffs) {
      ctx.save();
      ctx.globalAlpha = (d.life / d.maxLife) * 0.42;
      ctx.fillStyle = '#CBD5E1';
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawScorchMarks(ctx, marks) {
    for (const sm of marks || []) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, sm.life / 3) * 0.72;
      const g = ctx.createRadialGradient(sm.x, sm.y, 2, sm.x, sm.y, sm.radius);
      g.addColorStop(0, 'rgba(5, 7, 10, 0.92)');
      g.addColorStop(0.55, 'rgba(15, 19, 26, 0.65)');
      g.addColorStop(1, 'rgba(15, 19, 26, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(sm.x, sm.y, sm.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawTracers(ctx, tracers) {
    for (const tr of tracers) {
      ctx.save();
      const alpha = Math.max(0, tr.life / tr.maxLife);
      ctx.globalAlpha = alpha;
      const grad = ctx.createLinearGradient(tr.x1, tr.y1, tr.x2, tr.y2);
      grad.addColorStop(0, 'rgba(254, 240, 138, 0)');
      grad.addColorStop(0.55, 'rgba(250, 204, 21, 0.65)');
      grad.addColorStop(1, tr.color || '#FEF9C3');
      ctx.strokeStyle = grad;
      ctx.lineWidth = tr.width || 1.6;
      ctx.beginPath();
      ctx.moveTo(tr.x1, tr.y1);
      ctx.lineTo(tr.x2, tr.y2);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawMuzzleFlashes(ctx, flashes) {
    for (const mf of flashes) {
      ctx.save();
      ctx.globalAlpha = mf.life / mf.maxLife;
      ctx.translate(mf.x, mf.y);
      ctx.rotate(mf.angle);
      ctx.fillStyle = '#FEF9C3';
      ctx.shadowColor = '#D4A848';
      ctx.shadowBlur = 4;
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.lineTo(-2, -6);
      ctx.lineTo(2, 0);
      ctx.lineTo(-2, 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  _drawCaptureBeam(ctx, jiaozi, boss, time) {
    const frac = Math.min(1, jiaozi.captureTimer / jiaozi.captureDuration);
    ctx.save();
    ctx.strokeStyle = '#B84242';
    ctx.lineWidth = 3 + Math.sin(time * 20);
    ctx.setLineDash([10, 6]);
    ctx.beginPath();
    ctx.moveTo(jiaozi.x, jiaozi.y);
    ctx.lineTo(boss.x, boss.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#D4A848';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(boss.x, boss.y, boss.radius + 18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
    ctx.stroke();
    ctx.restore();
  }

  _drawPounceTelegraphs(ctx, targets, squad) {
    for (const t of targets) {
      if (t.cleared || !t.exposed || t.state !== 'telegraph') continue;
      if (!isVisibleToSquad(t.x, t.y, squad, 90)) continue;
      const progress = 1 - Math.max(0, t.stateTimer / ANOMALY_CONFIG.pounceTelegraph);
      ctx.save();
      ctx.translate(t.x, t.y);
      ctx.rotate(Math.atan2(t.pounceDy, t.pounceDx));
      ctx.fillStyle = `rgba(184, 66, 85, ${0.14 + progress * 0.22})`;
      ctx.fillRect(0, -14, 240, 28);
      ctx.strokeStyle = '#B84255';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(240 * progress, 0);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawFlashCones(ctx, cones) {
    for (const fc of cones) {
      ctx.save();
      ctx.globalAlpha = fc.life / fc.maxLife;
      ctx.translate(fc.x, fc.y);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, fc.range, fc.angle - fc.halfFov, fc.angle + fc.halfFov);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  _drawBarriers(ctx, barriers, time) {
    for (const b of barriers) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, b.life);
      ctx.strokeStyle = '#B84242';
      ctx.shadowColor = '#B84242';
      ctx.shadowBlur = 4;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();
      ctx.strokeStyle = '#FEE2E2';
      ctx.lineWidth = 2;
      ctx.setLineDash([12, 8]);
      ctx.lineDashOffset = -time * 36;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
  }

  _drawMeleeSlashes(ctx, list) {
    for (const s of list) {
      const alpha = Math.max(0, s.life / Math.max(0.01, s.maxLife));
      const rad = s.radius ?? 34;
      const lw = s.lineWidth ?? 7;
      const half = s.arcHalf ?? 0.95;
      ctx.save();
      ctx.globalAlpha = alpha * 0.85;
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle);
      ctx.lineCap = 'round';
      ctx.strokeStyle = s.color;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.arc(0, 0, rad, -half, half);
      ctx.stroke();
      if (s.secondaryColor) {
        ctx.globalAlpha = alpha * 0.52;
        ctx.strokeStyle = s.secondaryColor;
        ctx.lineWidth = Math.max(1.2, lw * 0.42);
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(8, rad - lw * 1.15), -half * 0.82, half * 0.82);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawRadarPings(ctx, pings) {
    for (const rp of pings) {
      ctx.save();
      ctx.globalAlpha = (rp.life / rp.maxLife) * 0.85;
      ctx.strokeStyle = rp.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, rp.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawRippleRings(ctx, rings) {
    for (const rr of rings || []) {
      if (rr.delay > 0) continue;
      ctx.save();
      ctx.globalAlpha = Math.max(0, rr.life / rr.maxLife) * 0.82;
      ctx.strokeStyle = rr.color;
      ctx.lineWidth = rr.lineWidth || 1;
      ctx.beginPath();
      ctx.arc(rr.x, rr.y, rr.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawAfterimages(ctx, afterimages) {
    for (const a of afterimages) {
      ctx.save();
      ctx.globalAlpha = (a.life / a.maxLife) * 0.35;
      ctx.strokeStyle = a.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(a.x, a.y, 17, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawProjectiles(ctx, projectiles) {
    for (const p of projectiles) {
      const tailLen = 30;
      const dx = Math.cos(p.angle || 0);
      const dy = Math.sin(p.angle || 0);
      const tx = p.x - dx * tailLen;
      const ty = p.y - dy * tailLen;

      ctx.save();
      const grad = ctx.createLinearGradient(tx, ty, p.x, p.y);
      grad.addColorStop(0, 'rgba(254, 240, 138, 0)');
      grad.addColorStop(0.55, 'rgba(250, 204, 21, 0.65)');
      grad.addColorStop(1, '#FEF9C3');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();

      ctx.fillStyle = '#FEF9C3';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawBreachDebris(ctx, list) {
    for (const d of list) {
      ctx.save();
      ctx.globalAlpha = d.life / d.maxLife;
      ctx.translate(d.x, d.y);
      ctx.rotate(d.rot);
      ctx.fillStyle = d.color;
      ctx.fillRect(-d.w / 2, -d.h / 2, d.w, d.h);
      ctx.restore();
    }
  }

  _drawParticles(ctx, particles) {
    for (const pt of particles) {
      ctx.save();
      ctx.globalAlpha = pt.life / pt.maxLife;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawFloatingLabels(ctx, labels) {
    for (const fl of labels) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, fl.life / 0.25);
      ctx.font = '800 12.5px "Microsoft JhengHei", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0,0,0,0.72)';
      ctx.fillText(fl.text, fl.x + 1, fl.y + 1);
      ctx.fillStyle = fl.color;
      ctx.fillText(fl.text, fl.x, fl.y);
      ctx.restore();
    }
  }

  _drawRadioTags(ctx, bubbles) {
    for (const b of bubbles) {
      if (!b.owner) continue;
      ctx.save();
      ctx.globalAlpha = Math.min(1, b.life / 0.25) * 0.85;
      ctx.font = '700 9px "Microsoft JhengHei", monospace';
      const w = ctx.measureText(b.text).width + 8;
      const cx = Math.max(w / 2 + 24, Math.min(WORLD_WIDTH - w / 2 - 24, b.owner.x));
      const by = b.owner.y - 38;
      ctx.fillStyle = 'rgba(7, 10, 15, 0.82)';
      ctx.strokeStyle = 'rgba(200, 160, 72, 0.45)';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.roundRect(cx - w / 2, by - 14, w, 14, 1.5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#E2E8F0';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.text, cx, by - 6.5);
      ctx.restore();
    }
  }

  _drawBanner(ctx, banner) {
    const progress = 1 - banner.timer / banner.maxTimer;
    let alpha = 1;
    if (progress < 0.14) alpha = progress / 0.14;
    else if (progress > 0.78) alpha = (1 - progress) / 0.22;
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.translate(WORLD_WIDTH / 2, 152);
    ctx.fillStyle = 'rgba(8, 12, 18, 0.88)';
    ctx.strokeStyle = banner.text.includes('狂暴') ? '#EF4444' : 'rgba(245, 183, 49, 0.78)';
    ctx.lineWidth = 1.6;
    ctx.fillRect(-275, -28, 550, 56);
    ctx.strokeRect(-275, -28, 550, 56);
    ctx.fillStyle = banner.text.includes('狂暴') ? '#FCA5A5' : '#F8FAFC';
    ctx.font = '800 18px "Microsoft JhengHei", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(banner.text, 0, banner.subtext ? -7 : 0);
    if (banner.subtext) {
      ctx.fillStyle = '#CBD5E1';
      ctx.font = '700 11.5px "Microsoft JhengHei", monospace';
      ctx.fillText(banner.subtext, 0, 14);
    }
    ctx.restore();
  }

  // 通用監控終端外框：掃描線、暗角、四角暗金取景標 ┌ ┐ └ ┘ 與下緣建築刻度尺（Ruler Ticks）
  _drawTerminalFrame(ctx) {
    ctx.save();
    ctx.fillStyle = this._ensureScanlinePattern(ctx);
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    const vig = ctx.createRadialGradient(WORLD_WIDTH / 2, WORLD_HEIGHT / 2, WORLD_HEIGHT * 0.38, WORLD_WIDTH / 2, WORLD_HEIGHT / 2, WORLD_WIDTH * 0.64);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(2,5,10,0.28)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    ctx.strokeStyle = 'rgba(200, 160, 72, 0.2)';
    ctx.lineWidth = 1;
    ctx.strokeRect(8, 8, WORLD_WIDTH - 16, WORLD_HEIGHT - 16);

    const pad = 12;
    const len = 34;
    ctx.strokeStyle = 'rgba(200, 160, 72, 0.86)';
    ctx.lineWidth = 2.4;
    const corners = [
      [pad, pad, 1, 1],
      [WORLD_WIDTH - pad, pad, -1, 1],
      [pad, WORLD_HEIGHT - pad, 1, -1],
      [WORLD_WIDTH - pad, WORLD_HEIGHT - pad, -1, -1],
    ];
    for (const [cx, cy, dx, dy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * len, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + dy * len);
      ctx.stroke();
    }

    // 下緣建築刻度尺（Ruler Ticks，直接貼齊畫布底邊）
    const rulerY = WORLD_HEIGHT - 12;
    const rulerStartX = 64;
    const rulerEndX = WORLD_WIDTH - 64;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(rulerStartX, rulerY);
    ctx.lineTo(rulerEndX, rulerY);
    ctx.stroke();

    ctx.font = '600 8px "Consolas", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    let majorIdx = 0;
    for (let rx = rulerStartX; rx <= rulerEndX; rx += 16) {
      const isMajor = (rx - rulerStartX) % 80 === 0;
      const tickH = isMajor ? 7 : 3.5;
      ctx.strokeStyle = isMajor ? 'rgba(200, 160, 72, 0.62)' : 'rgba(148, 163, 184, 0.28)';
      ctx.beginPath();
      ctx.moveTo(rx + 0.5, rulerY);
      ctx.lineTo(rx + 0.5, rulerY - tickH);
      ctx.stroke();
      if (isMajor) {
        ctx.fillStyle = 'rgba(200, 160, 72, 0.54)';
        ctx.fillText(String(majorIdx * 5).padStart(2, '0'), rx, rulerY - 8.5);
        majorIdx++;
      }
    }
    ctx.restore();
  }

  _drawCrosshair(ctx, mx, my, activeOp) {
    const color = activeOp ? activeOp.color : '#F5B731';
    ctx.save();
    ctx.translate(mx, my);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.arc(0, 0, 9, 0, Math.PI * 2);
    ctx.moveTo(-15, 0);
    ctx.lineTo(-5, 0);
    ctx.moveTo(5, 0);
    ctx.lineTo(15, 0);
    ctx.moveTo(0, -15);
    ctx.lineTo(0, -5);
    ctx.moveTo(0, 5);
    ctx.lineTo(0, 15);
    ctx.stroke();
    ctx.restore();
  }
}

// ============================================================
// 二、純資料驅動 DOM 終端介面控制器（TacticalTerminalUI）
// ============================================================
export class TacticalTerminalUI {
  constructor(handlers = {}) {
    this.handlers = handlers;

    this.overlaySelect = document.getElementById('overlay-select');
    this.stageListEl = document.getElementById('stage-list');
    this.overlayBriefing = document.getElementById('overlay-briefing');
    this.briefingTitleEl = document.getElementById('briefing-title');
    this.briefingAnomalyEl = document.getElementById('briefing-anomaly');
    this.briefingNotesEl = document.getElementById('briefing-notes');
    this.briefingLoadoutEl = document.getElementById('briefing-loadout');
    this.btnConfirmBriefing = document.getElementById('btn-confirm-briefing');

    this.stampOverlay = document.getElementById('stamp-overlay');
    this.stampBox = document.getElementById('stamp-box');
    this.stampMain = document.getElementById('stamp-main');
    this.stampSub = document.getElementById('stamp-sub');

    this.overlayReport = document.getElementById('overlay-report');
    this.reportGradeEl = document.getElementById('report-grade');
    this.reportOutcomeEl = document.getElementById('report-outcome');
    this.reportNoteEl = document.getElementById('report-note');
    this.reportStatsEl = document.getElementById('report-stats');
    this.castTableBodyEl = document.getElementById('cast-table-body');
    this.btnReplayReport = document.getElementById('btn-replay-report');
    this.btnSelectReport = document.getElementById('btn-select-report');

    this.hudTop = document.getElementById('hud-top');
    this.hudBottom = document.getElementById('hud-bottom');
    this.recFloating = document.getElementById('rec-floating');
    this.missionTitleEl = document.getElementById('mission-title');
    this.missionCodeEl = document.getElementById('mission-code');
    this.progressSlotEl = document.getElementById('progress-slot');
    this.progressLabelEl = document.getElementById('progress-label');
    this.progressStepsEl = document.getElementById('progress-steps');
    this.progressFillEl = document.getElementById('progress-fill');
    this.toastEl = document.getElementById('tactical-toast');
    this.toastTitleEl = document.getElementById('tactical-toast-title');
    this.toastSubEl = document.getElementById('tactical-toast-sub');

    this.meterCells = {};
    this._initStatusLights();
    this._bindEvents();
  }

  _initStatusLights() {
    for (const key of ['squad', 'threat', 'link', 'signal']) {
      const el = document.getElementById(`meter-${key}`);
      if (!el) continue;
      el.innerHTML = '';
      const cells = [];
      for (let i = 0; i < 6; i++) {
        const d = document.createElement('div');
        d.className = 'meter-cell';
        el.appendChild(d);
        cells.push(d);
      }
      this.meterCells[key] = cells;
    }
  }

  setStatusLights({ squad = 6, threat = 0, link = 6, signal = 6 }) {
    const map = [
      ['squad', squad, 'on-amber'],
      ['threat', threat, 'on-red'],
      ['link', link, 'on-green'],
      ['signal', signal, 'on-blue'],
    ];
    for (const [key, count, cls] of map) {
      const cells = this.meterCells[key] || [];
      for (let i = 0; i < cells.length; i++) {
        cells[i].className = i < count ? `meter-cell ${cls}` : 'meter-cell';
      }
    }
  }

  setMissionHeader({ code = 'FILE-00', title = '現場處置任務' }) {
    if (this.missionCodeEl) this.missionCodeEl.textContent = code;
    if (this.missionTitleEl) this.missionTitleEl.textContent = title;
  }

  updateProgressSlot(slotData) {
    if (!this.progressSlotEl) return;
    if (!slotData || slotData.hidden) {
      this.progressSlotEl.classList.add('hidden');
      return;
    }
    this.progressSlotEl.classList.remove('hidden');
    if (this.progressLabelEl) this.progressLabelEl.textContent = slotData.label || '';
    if (this.progressStepsEl) this.progressStepsEl.textContent = slotData.steps || 'I / II / III';
    if (this.progressFillEl) {
      this.progressFillEl.style.width = `${Math.max(0, Math.min(100, slotData.percent || 0))}%`;
    }
  }

  // 畫布底部刻度尺上緣短暫提示（2.5 秒自動淡出隱藏，不遮擋祭壇與密室）
  updateToast(banner) {
    if (!this.toastEl) return;
    if (!banner || !banner.text) {
      this.toastEl.classList.add('hidden');
      return;
    }
    const maxShow = Math.min(2.5, Math.max(0.01, banner.maxTimer));
    const elapsed = Math.max(0, banner.maxTimer - banner.timer);
    if (elapsed >= maxShow) {
      this.toastEl.classList.add('hidden');
      return;
    }
    const progress = elapsed / maxShow;
    let alpha = 1;
    if (progress < 0.1) alpha = progress / 0.1;
    else if (progress > 0.78) alpha = (1 - progress) / 0.22;

    this.toastEl.classList.remove('hidden');
    this.toastEl.style.opacity = `${Math.max(0, Math.min(1, alpha)).toFixed(2)}`;
    this.toastEl.classList.toggle('is-danger', /狂暴|充能|驚醒/.test(banner.text));
    if (this.toastTitleEl) this.toastTitleEl.textContent = banner.text;
    if (this.toastSubEl) {
      this.toastSubEl.textContent = banner.subtext || '';
      this.toastSubEl.classList.toggle('hidden', !banner.subtext);
    }
  }

  _bindEvents() {
    this.btnConfirmBriefing?.addEventListener('click', () => this.handlers.onConfirmBriefing?.());
    this.btnReplayReport?.addEventListener('click', () => this.handlers.onRestartStage?.());
    this.btnSelectReport?.addEventListener('click', () => this.handlers.onReturnStageSelect?.());
  }

  renderStageList(stages) {
    if (!this.stageListEl) return;
    this.stageListEl.innerHTML = '';
    for (const st of stages) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'stage-card';
      card.innerHTML = `
        <div class="stage-code">${st.code}</div>
        <div class="stage-name">${st.name}</div>
        <div class="stage-desc">${st.desc}</div>
        <div class="stage-cta">部署進入 →</div>
      `;
      card.addEventListener('click', () => this.handlers.onSelectStage?.(st.factory));
      this.stageListEl.appendChild(card);
    }
  }

  syncState(state) {
    this.overlaySelect?.classList.toggle('hidden', state !== 'STATE_STAGE_SELECT');
    this.overlayBriefing?.classList.toggle('hidden', state !== 'STATE_BRIEFING');
    this.overlayReport?.classList.toggle('hidden', state !== 'STATE_RESULT');

    const showHud = state === 'STATE_RECON' || state === 'STATE_DISPOSAL';
    this.hudTop?.classList.toggle('hidden', !showHud);
    this.hudBottom?.classList.toggle('hidden', !showHud);
    this.recFloating?.classList.toggle('hidden', !showHud);
  }

  showStamp({ text, theme = 'orange', subtext = '' }) {
    if (!this.stampOverlay || !this.stampBox) return;
    this.stampMain.textContent = text;
    this.stampSub.textContent = subtext;
    this.stampBox.className = `stamp-box stamp-${theme}`;
    this.stampOverlay.classList.remove('hidden');
    void this.stampBox.offsetWidth;
    this.stampBox.classList.add('stamp-animate');
  }

  hideStamp() {
    this.stampOverlay?.classList.add('hidden');
  }

  _getNoteSvg(icon) {
    if (icon === 'blast') {
      return '<svg class="note-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 15H4L12 3z"/><path d="M12 10v3.5"/><circle cx="12" cy="16" r="0.6" fill="currentColor"/></svg>';
    }
    if (icon === 'eye_off') {
      return '<svg class="note-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12s3.8-6 9-6 9 6 9 6-3.8 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.5"/><path d="M4 20L20 4"/></svg>';
    }
    if (icon === 'altars') {
      return '<svg class="note-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><polygon points="6,9 9,12 6,15 3,12"/><polygon points="18,9 21,12 18,15 15,12"/><rect x="9.5" y="4" width="5" height="5"/><path d="M12 5.2v2.6M10.7 6.5h2.6"/></svg>';
    }
    return '<svg class="note-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><polygon points="12,4 20,12 12,20 4,12"/></svg>';
  }

  _getBlueprintSvg(kind) {
    if (kind === 'implant') {
      return '<svg class="blueprint-svg" viewBox="0 0 120 44" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="44" y="10" width="32" height="24" rx="2"/><circle cx="60" cy="22" r="5"/><path d="M22 22h22M76 22h22M30 15h14M30 29h14M76 15h14M76 29h14"/><circle cx="20" cy="22" r="2"/><circle cx="100" cy="22" r="2"/></svg>';
    }
    if (kind === 'hammer') {
      return '<svg class="blueprint-svg" viewBox="0 0 120 44" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M16 22h62"/><path d="M20 19v6"/><rect x="78" y="8" width="22" height="28" rx="1"/><path d="M84 8v28M94 12v20"/></svg>';
    }
    if (kind === 'launcher') {
      return '<svg class="blueprint-svg" viewBox="0 0 120 44" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 20h66v7H34l-16 6V20z"/><path d="M84 19h14v9H84"/><circle cx="56" cy="23.5" r="4"/><path d="M46 27l-4 9M70 27l2 6"/></svg>';
    }
    return '<svg class="blueprint-svg" viewBox="0 0 120 44" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="60" cy="22" r="11"/><path d="M36 22h14M70 22h14M60 6v7M60 31v7"/></svg>';
  }

  showBriefing(data) {
    if (!data) return;
    this.briefingTitleEl.textContent = data.title || '先讀懂它';
    this.briefingAnomalyEl.textContent = data.anomalyName || '核心異常體';

    this.briefingNotesEl.innerHTML = (data.notes || [])
      .map(
        (n) => `
        <div class="brief-note-row">
          <span class="note-icon-wrap">${this._getNoteSvg(n.icon)}</span>
          <span class="note-code">${n.code}</span>
          <span class="note-text">${n.text}</span>
        </div>`
      )
      .join('');

    this.briefingLoadoutEl.innerHTML = (data.loadout || [])
      .map(
        (ld) => `
        <div class="loadout-card ${ld.rejected ? 'is-rejected' : ''}">
          <div class="loadout-blueprint" style="color:${ld.color || '#c8a048'}">
            ${this._getBlueprintSvg(ld.blueprint)}
            ${ld.rejected ? `<span class="rejected-stamp">${ld.rejectedText || '駁回'}</span>` : ''}
            ${ld.approved ? `<span class="approved-stamp">核准</span>` : ''}
          </div>
          <div class="loadout-body">
            <div class="loadout-head">
              <span class="loadout-slot" style="border-color:${ld.color || '#c8a048'}">${ld.slot}</span>
              <span class="loadout-name">${ld.name}</span>
            </div>
            <div class="loadout-gear">${ld.gear}</div>
          </div>
        </div>`
      )
      .join('');
  }

  showResult(payload, formatTime) {
    if (!payload) return;
    this.reportGradeEl.textContent = payload.grade || 'C';
    this.reportOutcomeEl.textContent = payload.label || '結算完成';
    this.reportNoteEl.textContent = payload.note || '';

    const totalKia = payload.totalKia ?? (payload.p1Kia + payload.p2Kia);
    this.reportStatsEl.innerHTML = `
      <div class="stat-box"><div class="stat-label">處置結果</div><div class="stat-value">${payload.won ? '收容／處置完成' : '任務失敗'}</div></div>
      <div class="stat-box"><div class="stat-label">任務總耗時</div><div class="stat-value">${formatTime(payload.elapsedTime)}</div></div>
      <div class="stat-box"><div class="stat-label">一隊／二隊累計減員</div><div class="stat-value">共 ${totalKia} 人（${payload.p1Kia} / ${payload.p2Kia}）</div></div>
      <div class="stat-box"><div class="stat-label">分隊陣亡明細</div><div class="stat-value">一隊 ${payload.p1Kia}・二隊 ${payload.p2Kia}</div></div>
    `;

    this.castTableBodyEl.innerHTML = (payload.cast || [])
      .map((member) => {
        const statusLabel =
          member.status === 'kia'
            ? '陣亡 (KIA)'
            : member.status === 'downed_buffer'
            ? '倒地失能'
            : member.status === 'extracted'
            ? '成功撤離'
            : member.status === 'evacuated'
            ? '重傷撤離'
            : '存活';
        const statusClass =
          member.status === 'kia' || member.status === 'downed_buffer'
            ? 'cast-kia'
            : member.status === 'evacuated'
            ? 'cast-evac'
            : 'cast-alive';
        const teamBadge =
          member.team === 1
            ? '<span class="cast-team-badge team-1">一隊</span>'
            : '<span class="cast-team-badge team-2">二隊</span>';
        return `
          <tr>
            <td>${teamBadge}</td>
            <td style="color:${member.color};font-weight:700;">${member.name}</td>
            <td>${member.role}</td>
            <td class="${statusClass}">${statusLabel}</td>
          </tr>`;
      })
      .join('');
  }
}
