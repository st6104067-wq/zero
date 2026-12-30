// 獨立「基本遊戲流程狀態機（Game Flow State Machine）」模組
// 與角色 AI、UI 繪圖、關卡特殊規則完全解耦（零 DOM 依賴）
// 僅透過標準關卡介面呼叫關卡模組：
//   - stage.onInit(ctx)
//   - stage.getBriefingData()
//   - stage.checkWinCondition()
//   - stage.onUpdate(dt, ctx)
//   - （選用）stage.onDisposalStart(ctx, reconSummary)

export const GAME_STATES = {
  STAGE_SELECT: 'STATE_STAGE_SELECT',
  RECON: 'STATE_RECON',
  BRIEFING: 'STATE_BRIEFING',
  DISPOSAL: 'STATE_DISPOSAL',
  RESULT: 'STATE_RESULT',
};

const EXTRACT_HOLD_DURATION = 1.0; // 入口撤離區停留 1 秒確認撤離
const STAMP_DURATION = 1.45; // 斜角印章演出停留秒數

export class GameFlowStateMachine {
  constructor(callbacks = {}) {
    this.state = GAME_STATES.STAGE_SELECT;
    this.stage = null;
    this.stageFactory = null;
    this.callbacks = callbacks;

    this.elapsedTime = 0;
    this.hasContactedAnomaly = false;
    this.extractHoldTimer = 0;
    this.stampTimer = 0;
    this.pendingNextState = null;

    this.reconSummary = null;
    this.fallenTeam1Markers = []; // 保留一隊陣亡者的原地標記（帶入二隊階段）
    this.team1Roster = [];
    this.team2Roster = [];
    this.resultPayload = null;
  }

  isSimulationRunning() {
    if (this.pendingNextState) return false;
    return this.state === GAME_STATES.RECON || this.state === GAME_STATES.DISPOSAL;
  }

  startStage(stageFactory, ctx) {
    this.stageFactory = stageFactory;
    this.stage = stageFactory();
    this.elapsedTime = 0;
    this.hasContactedAnomaly = false;
    this.extractHoldTimer = 0;
    this.stampTimer = 0;
    this.pendingNextState = null;
    this.reconSummary = null;
    this.fallenTeam1Markers = [];
    this.team1Roster = [];
    this.team2Roster = [];
    this.resultPayload = null;

    ctx.effects.reset();
    ctx.squad.initPhase1();
    if (this.stage && typeof this.stage.onInit === 'function') {
      this.stage.onInit(ctx);
    }

    this._setState(GAME_STATES.RECON);
  }

  restartStage(ctx) {
    if (typeof window !== 'undefined') window.__ALL_AI_DEMO = false;
    if (this.stageFactory) {
      this.startStage(this.stageFactory, ctx);
    }
  }

  returnToStageSelect() {
    if (typeof window !== 'undefined') window.__ALL_AI_DEMO = false;
    this.pendingNextState = null;
    this.stampTimer = 0;
    this.resultPayload = null;
    this._setState(GAME_STATES.STAGE_SELECT);
    if (this.callbacks.onStageSelect) {
      this.callbacks.onStageSelect();
    }
  }

  // 按 F 鍵僅撤離「當前玩家操控且正身處撤離區內的該名隊員」，絕不連帶拖走其他隊友
  tryConfirmExtract(ctx) {
    if (this.state !== GAME_STATES.RECON || this.pendingNextState) return false;
    if (!this.hasContactedAnomaly) return false;
    const activeOp = ctx.squad.active;
    if (!activeOp || !ctx.squad.isOperativeInZone(activeOp, ctx.extractionPoint)) return false;

    ctx.squad.extractOperative(activeOp, ctx.effects, ctx.audio);
    this._checkReconPhaseEnd(ctx);
    return true;
  }

  _checkReconPhaseEnd(ctx) {
    // 還有任何存活且未撤離的隊員留在場上時，繼續進行 STATE_RECON
    if (ctx.squad.activeOnFieldCount() > 0) return false;

    // 場上已無可行動隊員：無人救援的倒地緩衝成員結算為陣亡 (KIA)
    for (const op of ctx.squad.operatives) {
      if (op.status === 'downed_buffer') {
        op.status = 'kia';
        op.hp = 0;
        op.downBufferTimer = 0;
      }
    }

    const extracted = ctx.squad.extractedCount();
    if (extracted > 0) {
      this._triggerReconExtract(ctx);
    } else {
      this._enterResult(ctx, {
        won: false,
        outcome: 'recon_failed',
        label: '偵察失敗',
        note: '一隊全員陣亡，未能帶回異常體情報。',
        failedPhase: 1,
      });
    }
    return true;
  }

  // 在 STATE_BRIEFING 確認簡報後進入 STATE_DISPOSAL
  confirmBriefing(ctx) {
    if (this.state !== GAME_STATES.BRIEFING || this.pendingNextState) return false;
    this._enterDisposal(ctx);
    return true;
  }

  _setState(next) {
    this.state = next;
    if (this.callbacks.onStateChange) {
      this.callbacks.onStateChange(next, this);
    }
  }

  _triggerReconExtract(ctx) {
    // 撤離成功時記錄一隊存活人數、陣亡名單與陣亡者原地座標
    const roster = ctx.squad.getRosterSnapshot();
    this.team1Roster = roster;
    this.fallenTeam1Markers = roster
      .filter((m) => m.status === 'kia')
      .map((m) => ({ x: m.x, y: m.y, name: m.name, team: 1 }));

    const extractedCount = roster.filter((m) => m.status === 'extracted').length;
    const aliveCount = extractedCount + roster.filter((m) => m.status === 'evacuated').length;
    const kiaCount = roster.filter((m) => m.status === 'kia').length;
    this.reconSummary = {
      aliveCount,
      extractedCount,
      kiaCount,
      evacCount: roster.filter((m) => m.status === 'evacuated').length,
      roster,
    };

    ctx.audio?.playSealSuccess();
    this.pendingNextState = GAME_STATES.BRIEFING;
    this.stampTimer = STAMP_DURATION;
    if (this.callbacks.onStamp) {
      this.callbacks.onStamp({ text: '撤離', theme: 'red', subtext: `成功撤離 ${extractedCount} / 3・陣亡 ${kiaCount}` });
    }
  }

  _enterBriefing() {
    const briefingData =
      this.stage && typeof this.stage.getBriefingData === 'function'
        ? this.stage.getBriefingData(this.reconSummary)
        : { title: '情報復盤', notes: [], loadout: [] };

    this._setState(GAME_STATES.BRIEFING);
    if (this.callbacks.onBriefing) {
      this.callbacks.onBriefing(briefingData, this.reconSummary);
    }
  }

  _enterDisposal(ctx) {
    // 清空一隊殘留存活實體（保留 fallenTeam1Markers 原地標記），二隊統一從建築入口進場
    ctx.squad.initPhase2();
    if (this.stage && typeof this.stage.onDisposalStart === 'function') {
      this.stage.onDisposalStart(ctx, this.reconSummary);
    }
    this._setState(GAME_STATES.DISPOSAL);
  }

  _enterResult(ctx, { won, outcome, label, note, failedPhase = null, stampSubtext = '' }) {
    if (this.state === GAME_STATES.DISPOSAL) {
      this.team2Roster = ctx.squad.getRosterSnapshot();
    } else if (this.state === GAME_STATES.RECON) {
      // 偵察失敗（一隊全員倒地／陣亡）時，仍在倒地待援緩衝的成員一併結算為陣亡
      this.team1Roster = ctx.squad.getRosterSnapshot().map((m) =>
        outcome === 'recon_failed' && m.status === 'downed_buffer'
          ? { ...m, status: 'kia' }
          : m
      );
      this.team2Roster = [];
    }

    const p1Kia = this.team1Roster.filter((m) => m.status === 'kia').length;
    const p2Kia = this.team2Roster.filter((m) => m.status === 'kia').length;
    const grade = !won
      ? 'C'
      : outcome === 'captured'
      ? 'S'
      : outcome === 'killed_sample_lost'
      ? p1Kia + p2Kia <= 1 && this.elapsedTime <= 85
        ? 'A'
        : 'B'
      : p1Kia + p2Kia <= 2
      ? 'B'
      : 'C';

    this.resultPayload = {
      won,
      outcome,
      label,
      note,
      grade,
      failedPhase,
      elapsedTime: this.elapsedTime,
      p1Kia,
      p2Kia,
      totalKia: p1Kia + p2Kia,
      cast: [...this.team1Roster, ...this.team2Roster],
    };

    if (won) ctx.audio?.playSealSuccess();
    else ctx.audio?.playDefeat();

    this.pendingNextState = 'SHOW_CAST';
    this.stampTimer = STAMP_DURATION;
    if (this.callbacks.onStamp) {
      this.callbacks.onStamp({
        text: won ? '已收容' : '失敗',
        theme: won ? 'orange' : 'red',
        subtext: stampSubtext || label,
      });
    }
  }

  update(dt, ctx) {
    // 印章過場倒數（暫停模擬，時間到後自動推進下一畫面）
    if (this.pendingNextState) {
      this.stampTimer -= dt;
      if (this.stampTimer <= 0) {
        const next = this.pendingNextState;
        this.pendingNextState = null;
        if (this.callbacks.onHideStamp) this.callbacks.onHideStamp();
        if (next === GAME_STATES.BRIEFING) {
          this._enterBriefing();
        } else if (next === 'SHOW_CAST') {
          this._setState(GAME_STATES.RESULT);
          if (this.callbacks.onResult) {
            this.callbacks.onResult(this.resultPayload);
          }
        }
      }
      return;
    }

    if (this.state === GAME_STATES.RECON) {
      this.elapsedTime += dt;
      ctx.squad.update(dt, ctx.input, ctx.world);
      const stageUpdate = this.stage.onUpdate(dt, ctx);
      if (stageUpdate && stageUpdate.contacted) {
        this.hasContactedAnomaly = true;
      }
      ctx.effects.update(dt, ctx.playBounds);
      ctx.resolveProjectiles();

      // 個人獨立撤離判定：每位存活隊員各自累計在撤離區內的停留時間
      if (this.hasContactedAnomaly) {
        let maxTimer = 0;
        for (const op of ctx.squad.operatives) {
          if (op.status !== 'alive') continue;
          if (ctx.squad.isOperativeInZone(op, ctx.extractionPoint)) {
            op.extractTimer = (op.extractTimer || 0) + dt;
            if (op.extractTimer >= EXTRACT_HOLD_DURATION) {
              ctx.squad.extractOperative(op, ctx.effects, ctx.audio);
              continue;
            }
          } else {
            op.extractTimer = Math.max(0, (op.extractTimer || 0) - dt * 1.5);
          }
          if (op.extractTimer > maxTimer) maxTimer = op.extractTimer;
        }
        this.extractHoldTimer = maxTimer;
      } else {
        this.extractHoldTimer = 0;
      }

      // 若場上已無任何存活且未撤離的隊員，才結束 STATE_RECON
      if (this._checkReconPhaseEnd(ctx)) {
        return;
      }
      return;
    }

    if (this.state === GAME_STATES.DISPOSAL) {
      this.elapsedTime += dt;
      const inputLocked = Boolean(this.stage?.isInputLocked?.());
      if (!inputLocked) {
        ctx.squad.update(dt, ctx.input, ctx.world);
      }
      this.stage.onUpdate(dt, ctx);
      ctx.effects.update(dt, ctx.playBounds);
      if (!inputLocked) {
        ctx.resolveProjectiles();
      }

      // 失敗條件：二隊全員陣亡
      if (ctx.squad.allLost()) {
        this._enterResult(ctx, {
          won: false,
          outcome: 'disposal_failed',
          label: '處置失敗',
          note: '二隊全員失能，異常體突破封鎖。',
          failedPhase: 2,
        });
        return;
      }

      // 勝利條件：交由關卡模組標準介面回報
      const winCheck = this.stage.checkWinCondition();
      if (winCheck && winCheck.won) {
        this._enterResult(ctx, {
          won: true,
          outcome: winCheck.outcome,
          label: winCheck.label,
          note: winCheck.note,
          stampSubtext: winCheck.stampSubtext || '',
        });
      }
    }
  }
}
