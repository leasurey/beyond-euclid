# 游戏框架与双曲测距：本地交接

范围：在 Phase 1 后已有的 `src/game/` 和菜单草稿上继续。**本地开发版，未发布。** 原探索版的七个区域继续开放。这里的「完成」只指第一条测距任务，不是全游戏结局。

## 从入口玩到归档

1. 在 `beyond-euclid` 目录双击 `start.bat`，或运行 `npm.cmd run dev`。进入世界后向前走到光环下，按 E 或触屏「交互」启动研究终端。
2. 绕过圆台，走到 01 号门前交互。刚进入时站在返回环门内，先向前走。接近第一座光碑后采样。
3. 沿原路后退，等仪器显示环门与光碑距离接近且「已对齐」，交互放置中继器。仅仅等距不够。误差过大时会给出偏差或方向提示。
4. 继续远离环门，读数接近 3.00 时转身，对准环门后校准。通过环门或菜单返回枢纽，在圆台旁提交报告。再次交互，打开「实验日志」。
5. 每步都有三级按需提示（暂停菜单）。Tab 只辅助观察，解题不要求开启或输入公式。

## 存档约定

- `beyond-euclid.save.v2` 是当前游戏的单个本机存档。切区、发现、解题、提示与手动保存都会写入；另有每 15 秒活动时间及离开页面时的保存。暂停、档案和加载不累计活动时间。上次保存的视角、站位、区域装置和任务一起恢复，速度从零开始。
- `beyond-euclid.log.v1` 继续保留历次探索的到访统计与发现。没有 v2 时迁移一次；未识别或损坏的 v2 不会在进入菜单时被旧档覆盖。新游戏经确认后清空当前任务并保留设置、历次统计；主菜单「游戏设置 → 清除进度和记录」经确认清除两份数据。
- 浏览器禁止写入时，可在本次页面中继续，不会显示保存成功。不同浏览器、端口和域名不共享存档。开发服务器和预览服务器的数据也不共享。
- 双曲世界保存局部标架、世界及晶格变换；球面世界保存位置、标架与当前大圆的检验状态，只有继续行走才可能判定闭合。房间保存区位、路径和穿门信息；走廊保存圈数与携带向量；展厅保存旋转、截面与投影；对照台保存边长。恢复时对标架和设备值做校验，不通过时使用安全初值。

## 实现位置

- `src/app/App.ts`：启动/续玩、场景切换、输入、任务显示与按保存事件采集位姿。`src/worlds/World.ts` 定义 `capturePose`、`restorePose` 和交互接口。
- `src/game/Expedition.ts`：顺序任务及研究档案。`PuzzleSystem` 确保只结算一次。`HintSystem` 记录每步最高已用等级。`ProgressSystem` 支持条件解锁，本轮未限制原版区域的访问。
- `src/game/InteractionSystem.ts`：300 ms 冷却，按场景提供的距离选择范围内的最近可用对象。枢纽与双曲世界采用统一交互；其余区域保留原有几何装置和返回门逻辑。
- `src/worlds/HyperbolicWorld.ts` 从实际局部图表生成测量事件。中继器使用距离差及切向夹角，回波使用环门距离及视线。详见 [MATH.md §2.7](MATH.md)。测试验证球图中的欧氏中点、偏离连线的等距点、错误朝向都会被拒绝。

## 验证范围

- `npm.cmd test`：94 项通过（几何 46、拓扑 13、游戏 15、战役 8、测距路线 12）。包含版本迁移、损坏存档保护、写入失败、计时、解锁、三级提示、重复交互、测距误判及球面续走。
- `npm.cmd run build`：TypeScript 严格检查与 Vite 生产构建。
- Playwright 分批通过 26 个不同用例，含原桌面 18、移动视口 3，以及 `tests/e2e/game.desktop.spec.ts` 新增 5 个。新增流程覆盖入口、真实按键移动、终端、提示、手动保存、返回菜单、刷新续玩、测距和交报告，以及全部区域的状态恢复。空间测试有使用调试接口定位观察者，未直接写入解谜结果，不代表已由真人全程步行试玩。
- 复跑：先构建，再执行 `npm.cmd run test:e2e:only -- --reporter=line`。如只验证本轮任务与存档，改用 `npm.cmd run test:e2e:only -- game.desktop --reporter=line`。PowerShell 可预设 `$env:E2E_SHOTS='bohr/qa/test-results/phase2'` 避免覆盖仓库内的历史截图。

## 续接回归（2026-12-27）

- 修复 `HyperbolicWorld` 报告阶段的交互遮挡：无限半径的“返回起点”测向辅助不再抢占近处环门，完成校准后可以按 E 返回枢纽。
- 移动端 HUD 的空提示容器保留 1 px 占位，窄横屏在提示淡出后仍保持稳定布局。
- `npm.cmd test` 94/94、`npm.cmd run build` 通过；真实键鼠桌面战役 `survey.desktop` 1/1 通过（约 1.3 分钟），移动战役 `survey.mobile` 1/1 通过（约 46 秒）。

## 尚未完成

本轮是可玩原型。与 Phase 3 草案不同，第一项是实地采样而非三碑排序，中继取环门和第一座光碑为端点，校准用距离区间而非额外的实体环。尚未加入独立前厅、分区锁门、其余区域的剧情解谜、最终联动和结局。未验证真人游玩时长、真机触控及新版本性能；未提交或推送。继续开发时请在此子仓库操作，不要在外层 IDEA LAB 仓库暂存文件。

## 02 区支线实装（接手 Codex 后，2026-12-27）

主线结算后的 02 研究支线（`sphere-route` / `sphere-loop` / `sphere-choice`）原先只有任务定义，没有世界侧交互，现已实装并验证。

- `src/worlds/SphericalWorld.ts`：新增 `readonly interactables`（路标记录、回路锚、对跖点方向门、返回门）。路标按大圆次序 π/2 → π → 3π/2 → 2π 记录，只有下一个应记录的路标可用，误按不会重置；回路锚仅当 `SphericalLoopTracker` 已判定闭合且标架对齐后、在出发点 1.2 rad 内出现；三扇方向门位于对跖点 0.46 rad 处（1 号沿原大圆切向，2、3 号在切平面内各偏转 1.26 rad），数字键 1/2/3 或靠近后按 E 选择。世界图表中的对跖点路标环、方向门环与锚环按共形比例 `chartRadius` 静态建好，方向门只在 `sphere-choice` 阶段可见。原有返回门改为交互对象，并在 `sphere-route`、`sphere-loop` 阶段静音，避免抢占 E。`capturePose` / `restorePose` 与 `debugPose` 增加锚点状态（`anchor`）与距对跖点距离（`toAntipode`）。
- `src/game/Expedition.ts`：`sphere-choice` 现在要求 `atAntipode`（观察者距对跖点 ≤ 0.6 rad）；新增仅测试用的 `debugSolve`，沿正常结算路径（`solvePuzzle` + `onSolve` + `updateTask` + 保存）预置已完成阶段；删除 `objective()` 中过早返回“已归档”的分支，跨区时继续给出枢纽与 01 号门的指引。
- `src/app/App.ts`：`taskId` 在没有区域支线时回落到主线阶段（修复在 01 区完成校准后 HUD 任务变成 `complete` 的问题）；`submit` 与 `refreshTask` 使用 `activeFor(worldId) ?? active`；数字键选择不再经过 300 ms 交互冷却（快速改选方向门不再丢键），冷却只保护 E；调试接口新增 `debugGrant`。
- `src/ui/UI.ts`：`setPrompt(null)` 同时清空提示文本，隐藏元素上不再残留过期提示。
- `src/game/PuzzleSystem.ts`：修正未注册谜题的回退文案编码损坏（`未知谜题。`）。
- 新增 `tests/sphere-quest.test.ts`（7 项：大圆次序与误按重置、锚点须为测量闭合、对跖点选门、跨区目标、`debugSolve` 幂等与持久化）与 `tests/e2e/return.desktop.spec.ts`（1 项：真实按键记录 4 个路标、Shift+W 走满 2π、回到环上放置锚、对跖点选错门被拒后选对）。

### 验证（本次接手后实际运行）

- `tsc --noEmit` 通过；`vitest run` 101/101 通过；`vite build` 通过。
- Playwright（最终构建，分批）：`desktop.spec` 18/18、`mobile.spec` 3/3、`game.desktop` 5/5、`foyer.desktop` 1/1、`survey.desktop` 1/1、`survey.mobile` 1/1、`return.desktop` 1/1，共 30 项通过。
- 说明：`return.desktop` 的主线完成状态由 `debugGrant` 预置（走正常结算路径），支线本身的交互全部为真实按键；`survey.desktop` 是全键盘步行。未做真人完整时长、真机触控与性能复测。

## 03 / 04 区支线实装（2026-12-27 续）

- **03 悖论**（`PortalWorld`，`kind === 'paradox'`）：`onParadoxCross` 在检测到闭环时先调用 `submitParadoxCycle`，只在当前任务要求的环长与该次实测环长一致时上报（`paradox-pair` 2 步、`paradox-triple` 3 步、`paradox-tour` 4 步）。事件携带实测的房间数与门数（`rooms` / `portals` / `distinctRooms` / `distinctPortals` / `closedAt`）。任务检查要求各步用不同的门与房间；从同一扇门原路返回被拒并给出反馈。房间与门洞逻辑、发现条目不变。
- **04 超维**（`FourDWorld`）：新增 `interactables`（“记录当前截形”位于右侧截面展台，半径 3.2；“返回枢纽”改为交互对象）。记录事件 `beyond-section` 携带 `classifySection` 实时给出的 `shape`（去掉括号计数的基名）、`label`、顶点 / 棱 / 面数与 `c`。三个阶段依次要求 **四面体 → 截角四面体 → 六棱柱**，同一对角朝向下把 `w′ = c` 从 1.40 内移到 0.40 再到 0.00 即可依次得到（`tests/beyond-quest.test.ts` 直接用几何引擎验证该配方；提示与终版文案一致）。错误截形会在 toasts 中点名当前形状。`debugPose` 增加 `sliceBase` / `sliceState` / `sliceFaces` / `auto`。实验台面板、旋转、投影与持久化不变。
- `Expedition`：支线改为按区组织的 `sideQuests`（`return` / `paradox` / `beyond`），三个区都在报告归档后并行开放；新增 `paradoxStages`（双门闭环、三室闭环、四室环游）与 `beyondStages`，新增日志 `puzzle:paradox-pair`、`puzzle:paradox-triple`、`experiment:paradox`、`puzzle:beyond-tetra`、`puzzle:beyond-trunc`、`experiment:beyond`。
- 新增 `tests/paradox-quest.test.ts`（4 项）、`tests/beyond-quest.test.ts`（3 项）、`tests/e2e/paradox.desktop.spec.ts`（真实按键穿门完成 2 / 3 / 4 环，2.7 分钟）与 `tests/e2e/beyond.desktop.spec.ts`（停自动旋转、拖滑块、到截面展台记录三种截形，2.1 分钟）。
- 验证：`tsc --noEmit` 通过；`vitest run` 108/108；`vite build` 通过；新 e2e 各 1/1；`desktop.spec` 相关 6 项（七个空间、门外环检测、拓扑观察、Z/X/F/R、4D 观察、L 滑杆）与 `observation panel states honestly` 复跑通过。

## 05 和乐 / 06 几何核心与结局（2026-12-27 续）

- **05 失序之境**（`PortalWorld`，`kind === 'corridor'`）：`onCorridorLap` 末尾调用 `submitCorridorHolonomy`，按实测 `laps`、`order = laps mod 4` 与携带向量夹角 `angleDeg = acos(a·a₀)` 组成 `unbound-lap` 事件，只在当前任务要求的状态成立时上报（`unbound-turn`：|laps| ≥ 1、奇数阶、夹角 90° ± 15°；`unbound-closure`：|laps| ≥ 4、四阶、夹角 ≤ 15°）。提交放在发现提示之后，使“完成”toast 保持在最上层。负圈数（反向穿门）同样按夹角判定。
- **06 几何核心区**（`UnknownWorld`）：新增 `interactables`（中央圆台 “记录曲率三角 / 启动几何核心” 半径 3.0，返回门改为交互对象）。交互时即时调用 `compute()` 重新计算三个引擎的内角和，把 `L / sumE / sumS / sumH` 写入 `core-bench` / `core-ignite` 事件。阶段要求 E³ 恒为 180°（±0.5°）、S³ ≥ 260°、H³ ≤ 137°；经引擎实测 L = 1.50 时 S³ 261.91° / H³ 136.06°，L = 1.20 时 230.16° / 147.82°，提示与验收区间一致。
- `Expedition`：新增 `unboundStages`（扭转门 90°、和乐闭合）与 `coreStages`（曲率校准、启动核心），加入按区支线组；**06 号门在战役中锁定，直到 02–05 的全部 11 步研究归档**（`lockReason('unknown')` 返回“先在 02–05 区完成研究任务（还剩 N 步）”，每完成一步自动重算解锁）。`activeFor` 对仍锁定的区域不返回任务；新增 `complete` 取全部支线是否归档，决定“研究任务已全部归档”尾注。新增日志 `puzzle:unbound-turn`、`experiment:unbound`、`puzzle:core-bench`、`experiment:core`。
- **结局**（`UI` + `App`）：`core-ignite` 结算时打开研究完成模态框 `#ending`（显示已归档任务数、到访空间、发现数与用过提示的任务数），提供「继续探索」（Esc 亦可关闭）与「返回主菜单」；期间输入禁用、指针锁定释放、帧循环按模态处理。主菜单重新进入时会关闭该模态框。
- 新增 `tests/final-quest.test.ts`（4 项，含用真实引擎验证 L = 1.50 / 1.20 的阈值）、`tests/e2e/unbound.desktop.spec.ts` 与 `tests/e2e/core.desktop.spec.ts`（均以真实按键穿门 / 拖滑块 / 按 E 记录；主线与 02–05 步骤通过 `debugGrant` 走正常结算路径预置）。`tests/campaign.test.ts` 中“报告后全部区域解锁”的断言按新规则更新为 06 仍需完成 02–05 研究。
- 验证（最终构建）：`tsc --noEmit` 通过；`vitest run` **112/112**；`vite build` 通过。Playwright 最终构建上复跑通过：新用例 `return` / `paradox` / `beyond` / `unbound` / `core` 各 1/1，`foyer` 1/1，`survey.desktop` 1/1，`game.desktop` 5/5，移动端 4/4（`mobile` 3 + `survey.mobile` 1），旧 `desktop.spec` 18/18（分批运行）。其中 `desktop.spec` 的“四圈”和“穿门 2 环 / 3 环”在机器负载高时各出现过一次超时/多数一圈的偶发失败，单独复跑与最终复跑均通过（`dt` 上限 0.1 s，逻辑未改）。
- 排雷：枢纽前厅在战役开始时把观察者限制在前厅范围内，前厅投影室升起后（约 1.45 s）才解除；E2E 中若在升起前瞬移到远处会被夹回，需等待约 1.7 s。另：`debugTeleport` 恰好落在某些门体中心时会被碰撞推回出生点，测试站位应偏离门体中心。

## 尚未完成与部署记录

`docs/MATH.md`、`docs/TESTING.md`、`docs/CHECKLIST.md` 尚未逐条同步本轮新增的 02–06 任务与结局；未做真人全流程试玩时长、真机触控与性能复测。继续开发时请在此子仓库操作，不要在外层 IDEA LAB 仓库暂存文件。

2026-12-27：本构建已推送到 `leasurey/beyond-euclid`（REST 推送 → 远端提交 `f64f850`，195 个文件与本地 `git ls-files` 一致），GitHub Pages 部署工作流成功；`node bohr\qa\verify_live.mjs` 无报错，线上 `assets/index-C3x57wC0.js` 与本地 `dist` 相同且包含 05/06/结局文案。
