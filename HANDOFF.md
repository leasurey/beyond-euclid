# HANDOFF — BEYOND EUCLID 研究任务游戏化（接手 Codex Phase-2 原型之后）

最后更新：2026-12-27。工作目录 `E:\gameme\beyond-euclid`（独立 git 仓库；不要动外层 `E:\gameme` IDEA LAB）。

## 1. 当前总目标与验收标准

把 V1.0 几何探索 Demo 做成为第一人称科幻探索解谜游戏（`EUCLID SPACE RESEARCH FACILITY`）：保留全部真实几何引擎；战役主线（前厅 → 终端 → 01 双曲测距 → 报告）+ 02–05 区研究支线 + 06 几何核心区终局与结局；不伪造测试结果、不伪造几何数据。验收：`tsc --noEmit`、`vitest run`、`vite build` 通过；相关 Playwright 用例（桌面/移动、真实按键）通过；README/docs 与代码一致；推送到 GitHub Pages 并在线复核。

## 2. 已完成改动清单（按提交）

- `bfe7c53`（Codex 原型，由本会话提交）：存档 v2、任务/提示/交互框架、主菜单与终端、01 双曲测距、`src/game/*`、`docs/PHASE-2.md`。
- `daf9028`（本会话）：
  - `src/worlds/SphericalWorld.ts`：02 支线实装（四站路标 `interactables`、回路锚、对跖点三扇方向门、返回门交互化、`actions.signal` 选择、共形比例静态环、`capturePose/restorePose/debugPose` 扩展）。
  - `src/game/Expedition.ts`：`sphere-choice` 要求 `atAntipode`；`debugSolve`；修正 `objective()` 过早返回；`activeFor` 按区支线组。
  - `src/app/App.ts`：`taskId` 跨区回落主线；`refreshTask/submit` 用 `activeFor`；数字键不再被 300 ms 冷却吞掉（只保护 E）；`debugGrant`。
  - `src/ui/UI.ts`：`setPrompt(null)` 清空文本；`src/game/PuzzleSystem.ts` 修正乱码回退文案；`tests/sphere-quest.test.ts`、`tests/e2e/return.desktop.spec.ts`。
- `983208c`（本会话）：03 悖论（`PortalWorld.submitParadoxCycle` + `PARADOX_TASK_LENGTH`，双门闭环/三室闭环/四室环游）、04 超维（`FourDWorld.interactables` 记录截面 + 返回门交互化，四面体→截角四面体→六棱柱，`BEYOND_TARGETS`）、`Expédition` 新阶段与日志、`tests/paradox-quest.test.ts`、`tests/beyond-quest.test.ts`、两个 e2e 规格。
- 本轮（05/06/结局）：
  - `src/worlds/PortalWorld.ts`：`submitCorridorHolonomy`（`unbound-lap` 事件：laps/order/angleDeg），在 `onCorridorLap` 末尾提交。
  - `src/worlds/UnknownWorld.ts`：`interactables`（圆台记录/启动核心、返回门），即时 `compute()` 后上报 `core-bench` / `core-ignite`。
  - `src/game/Expedition.ts`：`unboundStages`、`coreStages`、`sideQuests` 组、`lockReason('unknown')` 依赖 02–05 十一步归档、`pendingResearch()`、`complete` getter、新日志条目；`activeFor` 对锁定区域返回 undefined。
  - `src/ui/UI.ts`：`#ending` 模态框、`showEnding/hideEnding/isEndingOpen`、`onEndingContinue` 回调；`src/app/App.ts`：`openEnding/closeEnding`、Esc 关闭、模态帧处理、`complete` 尾注、`onEscape` 优先处理结局。
  - `tests/final-quest.test.ts`（4 项）、`tests/e2e/unbound.desktop.spec.ts`、`tests/e2e/core.desktop.spec.ts`；`tests/campaign.test.ts` 按 06 新锁更新一处断言。
  - 文档：`README.md`「研究任务线」、`docs/PHASE-2.md`（02/03/04/05/06 实装、验证与排雷）。

## 3. 已运行验证与真实结果（最终构建）

- `.\node_modules\.bin\tsc.cmd --noEmit`：通过（exit 0）。
- `.\node_modules\.bin\vitest.cmd run`：**112/112 通过**（9 个文件）。
- `.\node_modules\.bin\vite.cmd build`：通过。
- Playwright 最终构建（Edge headless，分批 `-g`）：`return` 1/1、`paradox` 1/1、`beyond` 1/1、`unbound` 1/1、`core` 1/1、`foyer` 1/1、`survey.desktop` 1/1、`game.desktop` 5/5、移动 `mobile` 3/3 + `survey.mobile` 1/1、旧 `desktop.spec` 18/18。
- 已知偶发：旧 `desktop.spec` 的「four laps」与「walking through doorways」在高负载下各失败过一次（分别多走一圈 / 未出现 cycle3 发现），单独复跑与最终复跑通过；`dt` 上限 0.1 s，相关逻辑本轮未改。
- 已推送并线上复核：经 REST 脚本把工作树提交为远端 `f64f850`（195 个 blob，与本地 `git ls-files` 一一对应，无缺失），Pages 工作流 `completed/success`；`node bohr\qa\verify_live.mjs` exit 0、`errors` 与 `failedRequests` 均为空；线上 `index.html` 引用的 `assets/index-C3x57wC0.js` 与本地 `dist` 一致，bundle 内含「几何核心已启动」「研究任务已全部归档」「扭转门 · 90°」。
- 未验证：真人完整试玩时长、真机触控、当前构建的性能复测。

## 4. 未完成事项与下一步第一条指令

1. 同步 `docs/MATH.md`、`docs/TESTING.md`、`docs/CHECKLIST.md`（新增 02–06 任务、结局、锁定规则、测试数字 112 单元 + 30 个 Playwright 用例）。
2. 重新测量性能（`node bohr\qa\perf.mjs`，先 `vite build` + preview）并记录到文档。
3. 可选打磨：结局画面截图核对、移动端关卡提示排布、把 `debugGrant` 限定在测试查询参数下。
4. 如远端需要与本地 git 历史对齐：`git fetch origin; git reset --soft origin/main`（本地历史含 5 个本地提交，远端为 REST 脚本生成的单次提交，树内容一致）。

## 5. 关键约束与已排雷结论

- 只在 `E:\gameme\beyond-euclid` 内提交；禁止 `git push --force` 或改写历史；不动 `E:\gameme` IDEA LAB。
- 诚实性：`debugGrant` 只走正常结算路径预置测试状态，支线交互全部为真实按键；E2E 中 `debugTeleport` 仅用于站位，不代表真人步行。提示/文案中的数值（L=1.50 阈值、截面配方 (132°,36°,30°)）由单元测试用几何引擎验证。
- PowerShell 5.1（无 `pwsh`），`.ps1` 需 `powershell.exe -ExecutionPolicy Bypass -File`；用 `npm.cmd` / `.\node_modules\.bin\*.cmd`；Playwright 分批运行（600 s 上限），`$env:E2E_SHOTS` 可避免覆盖仓库截图；不要杀用户的 msedge。
- 排雷：前厅在战役开始时限制观察者约 1.45 s 后才解除（E2E 瞬移需等待约 1.7 s）；`debugTeleport` 落在门体中心会被碰撞推回出生点（站位偏离门中心，如 06 门用 (−27,−15)）；提示文本在无焦点时已清空，旧断言读 `#prompt-text` 不会再拿到过期文本；`InteractionSystem` 300 ms 冷却只作用于 E，不作用于 1/2/3 选择键。
- 存档：`beyond-euclid.save.v2` 单档；`debugGrant` 新增的阶段 id 都会进入 `solvedPuzzles`。
