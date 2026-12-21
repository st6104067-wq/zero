// 關卡模組（實作標準關卡介面規範＋場景渲染插槽 getSceneSpec）
import {
  WALLS,
  ROOMS,
  DOORWAYS,
  FLOOR_DECOR,
  CEILING_LIGHTS,
  EXTRACTION_POINT,
} from './map.js';

export function createStageSec00() {
  return {
    id: 'SEC-00',
    title: '建築異常收容戰',
    _outcome: null,
    _contacted: false,

    // 關卡檔案標題與編號（傳入通用監控終端右上角）
    getMeta() {
      return {
        code: 'FILE // SEC-00',
        title: '建築異常收容戰',
      };
    },

    // 場景渲染插槽（主題配色＋建築佈局＋紅地毯／長椅／石柱／暖光光暈）
    getSceneSpec() {
      return {
        theme: {
          bgDeep: '#0B0F15',
          checkerDark: '#121923',
          checkerLight: '#17202D',
          checkerSize: 40,
          wallCore: '#0B121B',
          wallOuterLine: '#64748B',
          wallInnerLine: '#CBD5E1',
          wallGlow: 'rgba(148, 163, 184, 0.35)',
          warmLightColor: '#F5B731',
        },
        layout: {
          walls: WALLS,
          rooms: ROOMS,
          doorways: DOORWAYS,
          extractionZone: EXTRACTION_POINT,
          props: [
            ...FLOOR_DECOR,
            // 紅地毯、長椅與石柱裝飾範例
            { kind: 'carpet', x: 340, y: 342, w: 260, h: 76 },
            { kind: 'carpet', x: 690, y: 342, w: 280, h: 76 },
            { kind: 'bench', x: 470, y: 552, w: 72, h: 24 },
            { kind: 'bench', x: 1090, y: 552, w: 72, h: 24 },
            { kind: 'pillar', x: 346, y: 298, r: 12 },
            { kind: 'pillar', x: 730, y: 298, r: 12 },
            { kind: 'pillar', x: 346, y: 462, r: 12 },
            { kind: 'pillar', x: 730, y: 462, r: 12 },
          ],
          warmLights: CEILING_LIGHTS.map((lt) => ({
            x: lt.x,
            y: lt.y,
            color: lt.color === '#7DD3FC' ? '#F5B731' : lt.color,
            radius: 52,
          })),
        },
      };
    },

    // 頂部第二列關卡進度條插槽（回傳 I / II / III 與百分比）
    getProgressSlot(flow, ctx) {
      if (flow.state === 'STATE_RECON') {
        return {
          hidden: false,
          label: flow.hasContactedAnomaly ? '一隊撤離回防中' : '一隊隔間偵察',
          steps: 'I / III',
          percent: flow.hasContactedAnomaly ? Math.min(100, 33 + flow.extractHoldTimer * 33) : 20,
        };
      }
      if (flow.state === 'STATE_DISPOSAL') {
        const boss = ctx.enemyMgr.boss;
        const hpRatio = boss ? 1 - boss.hp / boss.maxHp : 1;
        return {
          hidden: false,
          label: ctx.enemyMgr.berserk ? '目標狂暴 — 就地處決' : '二隊現場處置',
          steps: ctx.enemyMgr.berserk ? 'III / III' : 'II / III',
          percent: Math.round(50 + hpRatio * 50),
        };
      }
      return { hidden: true };
    },

    onInit(ctx) {
      this._outcome = null;
      this._contacted = false;
      ctx.enemyMgr.reset();
      ctx.effects.showBanner(
        '第一階段 // 一隊偵察',
        '搜索並接觸異常體，至少 1 人退回「ENTRY / 撤離」停留 1 秒（或按 F）撤離',
        2.8
      );
    },

    getBriefingData(reconSummary) {
      const kia = reconSummary ? reconSummary.kiaCount : 0;
      const isSituationB = kia >= 2;
      return {
        stageId: this.id,
        title: isSituationB
          ? 'REVIEW // 警告：目標失控狂暴（情況 B）'
          : 'REVIEW // 一隊情報復盤（情況 A）',
        anomalyName: '核心異常體（FILE // UNKNOWN-00）',
        notes: [
          {
            code: '01',
            text: '常規步槍無法對核心異常體造成血量傷害，但命中可微幅擊退並打斷其 0.75 秒紅色撲擊前搖。',
          },
          {
            code: '02',
            text: '場內紅小怪可被一／二隊直接擊殺（死後轉為灰色標記）；建築牆體會完全遮蔽視線與彈道。',
          },
          {
            code: '03',
            text: isSituationB
              ? `一隊陣亡 ${kia} 人（≥2 人），目標進入極度狂暴，收容裝置失效，指揮部授權二隊直接擊斃。`
              : `一隊陣亡 ${kia} 人（≤1 人），壓低目標至 25% 以下後，可由「餃子」靠近按 E 活捉收容（S 級）。`,
          },
        ],
        loadout: [
          {
            slot: '1',
            name: '雷鳴',
            color: '#F5B731',
            gear: '遠程壓制步槍 / E：側翼超載（對眩暈・致盲・牽制目標 2 倍傷害）',
          },
          {
            slot: '2',
            name: '盤石',
            color: '#38BDF8',
            gear: '前排防暴盾（正面吸傷 65%）/ E：閃光盾擊（近距離打斷與撞牆眩暈）',
          },
          {
            slot: '3',
            name: '餃子',
            color: '#EF4444',
            gear: '無火藥重擊突進（4.0s 冷卻，2.3x 爆發＋Hitstop）/ E：電子封鎖線或 25%↓ 活捉',
          },
          {
            slot: 'X',
            name: '重型榴彈砲申請',
            color: '#94A3B8',
            gear: '建議直接爆破整層樓板以節省處置時間（財務部評估損害過高）',
            rejected: true, // 示範紅色斜角印章「駁回」樣式
          },
        ],
      };
    },

    onDisposalStart(ctx, reconSummary) {
      this._outcome = null;
      const p1Kia = reconSummary ? reconSummary.kiaCount : 0;
      ctx.enemyMgr.startPhase2(p1Kia, ctx.effects, ctx.audio);
    },

    onUpdate(dt, ctx) {
      ctx.enemyMgr.update(
        dt,
        ctx.input,
        ctx.squad,
        ctx.effects,
        ctx.audio,
        null,
        (outcome) => {
          this._outcome = outcome;
        },
        ctx.world
      );

      if (ctx.enemyMgr.exposedAnomaly && !this._contacted) {
        this._contacted = true;
        ctx.effects.showBanner(
          '已接觸異常體！立即撤離',
          '至少 1 名一隊成員退回左側「ENTRY / 撤離」停留 1 秒（或按 F）觸發撤離',
          3.0
        );
      }

      return { contacted: this._contacted };
    },

    checkWinCondition() {
      if (!this._outcome) return null;
      if (this._outcome === 'captured') {
        return {
          won: true,
          outcome: 'captured',
          label: '活捉收容',
          note: '成功回收完整活體樣本，獲得最高 S 級評價！',
        };
      }
      if (this._outcome === 'killed_sample_lost') {
        return {
          won: true,
          outcome: 'killed_sample_lost',
          label: '直接擊斃（止損處決）',
          note: '未能回收活體樣本',
        };
      }
      return {
        won: true,
        outcome: 'killed_berserk',
        label: '就地處決（狂暴失效）',
        note: '收容裝置過載失效，已依授權擊斃狂暴目標。',
      };
    },
  };
}

export const STAGE_REGISTRY = [
  {
    id: 'SEC-00',
    code: 'FILE // SEC-00',
    name: '建築異常收容戰',
    desc: '暗灰藍棋盤格・雙層冷灰藍細線牆・紅地毯／長椅／石柱・暖光光暈',
    factory: createStageSec00,
  },
];
