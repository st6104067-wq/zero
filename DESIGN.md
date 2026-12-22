# 《零號現場處置員》固定規格與防跑偏守則（DESIGN.md）

> 本文件依據倉庫實際程式碼掃描結果撰寫，供本地與遠端多 AI 協作對齊。任何修改前請先完整閱讀本文件與 `PROGRESS.md`。

---

## 一、實際專案架構

### 根目錄與輔助檔案
- `index.html`：頁面骨架。電腦版定案採「純左右雙欄戰術台（方案 A）」——左側為主監控畫布區 `#viewport-pane > #monitor-bezel > #game-canvas`（滿高約 `96vh`、左上角極細半透明浮動 `#rec-floating`、底部刻度尺上緣 2.5 秒自動淡出 `#tactical-toast`）＋右側固定寬度集中戰術控台 `#hud-bottom`（含任務編號／標題、`AUDIO` / `RESET`、存活／階段提示、`progress-slot`、`boss-bar-wrap`、`SQUAD / THREAT / LINK / SIGNAL` 2×2 分段 LED 燈條、垂直 `#squad-cards`、極簡按鍵提示）。另含 `#overlay-select`、`#stamp-overlay`、`#overlay-briefing`（REVIEW / EQUIPMENT）、`#overlay-report`（CAST 結算表）。透過 `<script type="module" src="./js/main.js">` 啟動。
- `styles.css`：全域樣式與低調監控室覆寫層。背景 `#050608`、左側 `.monitor-bezel` 滿高 `96vh` 無上下厚外殼條；右側 `.hud-sidebar` 寬度 `272px`、無圓角深底 `#0a0c10`、內陰影暗角（`inset 0 0 64px`）。
- `serve.ps1`：本地 HTTP 開發伺服器腳本（解決 ES Modules 在 `file://` 被瀏覽器阻擋的問題）。
- `.gitignore`：Git 忽略清單。

### `js/` 模組清單（實際職責、關鍵狀態與已定案數值）
- `js/main.js`（650 行）：引擎入口與主迴圈。註冊 `STAGE_REGISTRY = [...STAGE_CHURCH_REGISTRY, ...DEFAULT_STAGE_REGISTRY]`；管理 `view`、`input`、`mouseScreenOffset`、`hitstopTimer`、`world` 抽象戰鬥介面、`resolveProjectiles()`、`applyStageCamera()`、`resizeCanvas()`、`buildSquadCards()`、`updateHUD()`、鍵盤事件（`1/2/3/Tab` 切換、`WASD` 移動、`Space` 滑步、`E` 技能/撿錘、`G` 試爆、`F` 確認撤離、`R` 重開、`Space/Enter` 確認簡報）。
- `js/config.js`（301 行）：共用常數與數值。
  - 世界尺寸：`WORLD_WIDTH = 1280`、`WORLD_HEIGHT = 760`、`PLAY_BOUNDS` 內縮 `46px`。
  - 滑步 `DASH_CONFIG`：`duration: 0.22`、`speed: 440`、`cooldown: 1.45`、`invulnDuration: 0.26`。
  - 一隊 `RECON_OPERATIVES`（3 人共用 `recon` 模板：鷹眼／夜梟／灰狼）：`maxHp: 100`、`maxAmmo: 30`、`reloadDuration: 1.4`、`speed: 162`、`radius: 14`、`attackDamage: 15`、`aiEvadeDuration: 1.6`、`downBufferDuration: 5.0`。
  - 二隊 `TEAM2_OPERATIVES`：
    - 雷鳴（`leiming`）：`maxHp: 118`、`maxAmmo: 30`、`speed: 178`、`radius: 14`、`attackDamage: 18`（對控場目標 2x）、`skillName: '側翼超載'`（`skillDuration: 3.8`、`skillCooldown: 8.5`）。
    - 盤石（`panshi`）：`maxHp: 225`、`speed: 146`、`radius: 15`、`shieldBlockRatio: 0.65`、`attackDamage: 20`、`skillName: '閃光盾擊'`（`skillCooldown: 6.5`、`flashRange: 148`、`blindDuration: 2.0`、`stunDuration: 1.4`、`wallStunDuration: 2.8`）。
    - 餃子（`jiaozi`）：`maxHp: 148`、`speed: 186`、`radius: 14`、`attackCooldown: 4.0`、`attackDamage: 46`、`burstMultiplier: 2.3`（`burstHpThreshold: 0.3`）、`hitstopDuration: 0.085`、`skillName: '封鎖線 / 收容'`（`skillCooldown: 7.0`、`barrierDuration: 6.5`、`captureDuration: 3.0`）。
  - 紅小怪 `MINION_CONFIG`：`maxHp: 60`、`radius: 16`、`speed: 104`、`attackDamage: 20`。
  - 核心異常體 `ANOMALY_CONFIG`：`radius: 23`、`phase2MaxHp: 960`、`capturableRatio: 0.25`、`berserkTimeLimit: 45.0`、`pounceDamage: 56`、`phase2PounceDamage: 46`、`phase2BerserkDamage: 62`。
- `js/map.js`（380 行）：預設建築平面圖（`WALLS`、`ROOMS`、`DOORWAYS`、`EXTRACTION_POINT = { x: 108, y: 380, radius: 46 }`）、圓形滑牆碰撞 `resolveCircleWallsWithHit()` / `moveCircleAlongWalls()`、電子封鎖線阻擋 `resolveCircleBarrier()`、射線視線判定 `segmentHitsWall()` / `isVisibleToSquad()` / `castVisionPolygon()`、可動態切換地圖 `setActiveMap()` / `resetDefaultMap()` 與穿門尋路 `getSteerPoint()`（含教堂四區 `vestibule / nave / prayer / sanctum` 導航）。
- `js/camera.js`（261 行）：通用動態鏡頭 `CameraSystem`。支援 `mode: 'follow' | 'room_snap' | 'locked'`、平滑阻尼跟隨、滑鼠準心微幅偏移 `mouseLead`、邊界 Clamp、`triggerCameraShake(intensity, duration)`、`focusTarget(x, y, duration, opts)` 與 `screenToWorld()` / `worldToScreen()` 座標轉換。
- `js/game_flow.js`（331 行）：獨立流程狀態機 `GameFlowStateMachine`。五態：`STATE_STAGE_SELECT`、`STATE_RECON`、`STATE_BRIEFING`、`STATE_DISPOSAL`、`STATE_RESULT`。關鍵規則：個人獨立撤離計時 `EXTRACT_HOLD_DURATION = 1.0`（或按 `F` 只撤離當前在區內的操作角色）、過場斜角印章 `STAMP_DURATION = 1.45`、保存一隊陣亡座標 `fallenTeam1Markers`、透過標準介面 `onInit / getBriefingData / onDisposalStart / onUpdate / checkWinCondition` 呼叫關卡模組。
- `js/squad.js`（374 行）：小隊狀態與編制 `SquadManager`。負責 `initPhase1()` / `initPhase2()`、`switchTo()` / `cycleActive()`、個人撤離 `extractOperative()`、換彈計時、目前仍保留 `sanity` 更新（第 49、272–283、346 行）、倒地緩衝 `downed_buffer` 與柔和分離。戰鬥與 AI 委派給 `character_combat.js` 與 `character_ai.js`。
- `js/character_combat.js`（484 行）：角色戰鬥模板 `CHARACTER_ARCHETYPES`、慣性滑牆移動 `updateOperativeMotion()`、滑步 `triggerDash()` / `updateDashStep()`、主攻擊 `executePrimaryAttack()`（步槍彈道/換彈、盤石揮盾、餃子徒手突進重擊＋爆發＋Hitstop）、測試爆裂物 `triggerTestExplosive()`（`G` 鍵）、技能 `executeSkill()`（側翼超載／閃光盾擊／電子封鎖線或 25%↓ 收容讀條）與受傷減傷 `applyIncomingDamage()`。目前第 131、448 行仍讀取／扣除 `op.sanity`。
- `js/character_ai.js`（339 行）：角色 AI 行為 `computeOperativeAI()`。四種風格：`recon`（未遇敵巡邏偵察，遇敵邊退邊點射撤回入口）、`leiming`（中遠距游走，控場集中輸出）、`panshi`（站 Boss 與後排之間舉盾卡位、近距離自動閃光盾擊）、`jiaozi`（平時側後方待命，僅在眩暈／硬直／105px 內威脅／祭壇目標時出手）。
- `js/enemy.js`（666 行）：敵人與 Boss 管理 `EnemyManager`。管理紅小怪（活紅／死灰）、核心異常體暴露／追擊／`telegraph` 前搖／`pouncing` 撲擊（已綁定 `_isValidPounceTarget()` 物理距離、視線與朝向驗證，取消隔空秒殺）、撞牆眩暈（`2.8s` + `35` 傷害）、情況 A（25%↓ 可活捉）與情況 B（一隊陣亡 ≥ 2 或二隊逾 `45s` 極度狂暴）。
- `js/effects.js`（393 行）：純視覺與投射物狀態管理 `EffectsManager`。管理 `tracerLines`、`muzzleFlashes`、`groundCracks`、`dustPuffs`、`barriers`、`deadMinions`、`floatingLabels`、`speechBubbles`、`afterimages`、`particles`、`breachDebris`、`projectiles`、`radarPings`、`scanWaves`、`flashCones`、`meleeSlashes`、`banner` 與螢幕震動。
- `js/audio.js`（195 行）：Web Audio API 即時合成音效引擎 `SoundEngine`（無外部音檔依賴）。
- `js/ui_renderer.js`（1529 行）：通用 Canvas 渲染器 `TacticalRenderer` 與 DOM 終端控制器 `TacticalTerminalUI`。
  - 場景插槽 `setSceneSpec({ theme, layout })`，支援 `solid` 實心牆＋AO、棋盤格地板、裝飾物（`carpet / bench / pillar / pillar_oct / vent / desk / crate / cross_stele / magic_circle / chain_line / candelabra / door_arrow`）、視野迷霧 `fogCanvas` 與扇形光錐。
  - 幹員繪製半徑已縮小為 `r = 13.5`（操作中）/ `12`（非操作中），但第 726–732 行仍繪製舊版極細理智條，且多處保留 `shadowBlur` 發光（`8~22`）。
  - 終端外框：掃描線、暗角與四角黃橘色取景框 `┌ ┐ └ ┘`（`#F5B731`）。
  - DOM 介面：選關、斜角印章、黑底 REVIEW / EQUIPMENT（含倫理委員會「核准」與紅色斜角「駁回」印章）、CAST 結算表、上方細條 `#tactical-toast`。
- `js/stage_default.js`（224 行）：示範關卡 `FILE // SEC-00 建築異常收容戰`（實作標準關卡介面）。
- `js/stage_01_church.js`（2214 行）：目前預設第一關 `FILE // #004 異界行動 #02 — 墮天使`（《聖骸教堂》）。
  - 垂直四區地圖：前廳（`ENTRY: 640, 668, r: 40`）→ 中廊＋左右側室 → 祈禱廳（兩排八角石柱＋4 座指引燈 `GUIDING_LAMP_DEFS`，`maxHp: 22`）→ 祭壇密室（墮天使 `ANGEL_HOME: 640, 88`，祭壇 I/II/III `maxHp: 130 / 150 / 165` 各自獨立於 Boss HP）。
  - 鏡頭設定：`zoom: 1.3`、`mode: 'follow'`、`bounds: { minX: 72, maxX: 1208, minY: 0, maxY: 760 }`。
  - 專屬美術：`buildChurchArtCache()` 繪製暖暗棕紅中央矩形地磚、紅地毯暗金滾邊、牆體 45° 斜線紋理、壁龕骨架與對稱石棺；`drawCandleCluster()` 繪製 5～7 點燭台群；雙層同心法陣與 5 條環狀金屬鎖鏈。
  - 核心機制：炸藥使祭壇「充能 +30%」、墮天使於三座祭壇全毀前鎖死 `SANCTUM_BOSS_BOUNDS`（全毀後解除密室限制並進入 `FREED_ANGEL_CONFIG` 脫困 4 招慢節奏技能組：穿牆理智波紋＋分段弱化／餃子完全免疫、單根巨型蓄力黑羽、揮翅近戰扇形、地上 1px 紅圈定點 AOE）、破城大錘（持有人陣亡掉落可按 `E` 接手；非餃子打祭壇 III 傷害 `34`、持槌預設自動轉 AI 護衛模式並蓄力 `HAMMER_CHARGE_DURATION = 2.0`s、受傷打斷硬直 `0.6`s、頂層常駐實體大槌渲染）、一隊保留直視理智流失（`TEAM1_GAZE_DRAIN`）與 `[失控]` 叛變友傷邏輯（二隊餃子具母體植入體完全免疫理智攻擊）；墮天使 HP 歸零後鎖定操作播放牧師走入喊「阿門。」＋白金擴散波紋＋「已收容」印章收尾過場。
- 相容轉匯空殼：`js/ai_teammate.js`（轉匯 `character_ai.js`）、`js/renderer.js`（轉匯 `ui_renderer.js`）、`js/ui_flow.js`（轉匯 `ui_renderer.js`）。

---

## 二、絕對禁區

- 禁止在其他關卡隨意添加未要求的「恐懼度」或「理智值」數值與條狀 UI。**（例外：`js/stage_01_church.js` 聖骸教堂關卡保留專屬的直視掉理智機制 `TEAM1_GAZE_DRAIN` 與對應理智條 UI，不可移除。）**
- 禁止加入普通平民圓點。
- 禁止加入小兵收容機制。
- 禁止在場內物件掛上常駐亮白底框文字標籤（僅靠近或懸停時以深黑半透明細框顯示）。
- 禁止退回高飽和霓虹色塊與過曝粗大 `shadowBlur` 發光。

---

## 三、視覺基準（對標《零號處置組・報告#004》聖骸教堂）

- **低飽和建築藍圖感**：牆外無效區 `#0c1015` 配極淡 45° 斜線剖面線；室內低對比深藍灰棋盤格石磚；牆體纖細冷灰藍雙線。
- **暖冷光影**：五點式梅花暖燭光簇（`#fff5dc` 微點＋柔和暖琥珀徑向光暈）；低飽和酒紅地毯配暗金滾邊；物件皆帶底部深色投影。
- **角色與終端外殼**：半透明深黑圓底＋銳利 `2px` 外環＋實心箭頭＋右側細引線緊湊數值框；四角暗金取景標、下緣刻度尺、下方磨砂深黑 `SQUAD` / `THREAT` / `LINK` / `SIGNAL` 分段 LED 燈條。

---

## 四、四階段視覺與 VFX 升級路線

1. **第 1 份**：底層美術、光影與終端外殼
2. **第 2 份**：平滑縱向運鏡、地板區域浮水印、角色標記與進出場波紋
3. **第 3 份**：戰鬥 VFX（曳光彈道、火花、細線警戒/鎖定波紋環、破壞衝擊波與碎石）
4. **第 4 份**：斜角戰術印章、暗化過場簡報/藍圖卡、高光小名片與暗底結算表

---

## 五、多 AI 協作與 Git 工作規範

- 每次開工前必須先執行 `git pull`，並完整閱讀 `DESIGN.md` 與 `PROGRESS.md`。
- 手機／遠端修改一律開新 Git 分支作業，不要直接動 `main` 分支。
- 每次收工前必須更新 `PROGRESS.md`，列出改動檔案清單，確認無誤後 `commit` 並 `push`。
