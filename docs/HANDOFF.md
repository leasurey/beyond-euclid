# BEYOND EUCLID 项目交接文档（Phase 1 完成后）

> **续接提示**：本文是 Phase 1 的历史快照。主菜单、存档、研究终端和第一条双曲任务已在本地接入；请先读 [PHASE-2.md](PHASE-2.md)，不要按下文“尚无 `src/game/`”的旧状态重做。

> 交接时间：2026-12-26。本文档是给下一位执行者（Codex）的权威状态记录：**做了什么、没做什么、准备做什么、怎么接手**。
> 规则重申：不伪造测试结果、不隐藏未完成功能、不为了表面进度牺牲数学正确性；改代码前先读源码，先备份/先建可恢复节点。

---

## 1. 一分钟定位

| 项目 | 值 |
| --- | --- |
| 项目目录 | `E:\gameme\beyond-euclid`（**注意**：`E:\gameme` 本身是用户已完成的 IDEA LAB 仓库，`beyond-euclid/` 在其工作树中为未跟踪目录，**永远不要在 `E:\gameme` 里 `git add/commit`**） |
| 技术栈 | TypeScript(strict) · Three.js 0.188 · WebGL2/GLSL · Vite 7 · Vitest · Playwright（Edge 159 无头） |
| 本地 git | 分支 `main`，工作树干净，HEAD = `2363565`（Phase 1 稳定化提交）；上一条 `f52d44c`（V1.0 + 启动脚本） |
| 远端 | `https://github.com/leasurey/beyond-euclid`（公开），Pages 线上 `https://leasurey.github.io/beyond-euclid/`（工作流 `.github/workflows/deploy-pages.yml` 已验证 4 次运行成功） |
| 远端同步状态 | **远端 `main` = `dd5ac19`（内容等于本地 `f52d44c`）；本地 `2363565` 尚未推送**，原因与同步方法见 §6 |
| 备份 | `D:\beyond-euclid-backups\beyond-euclid-pre-game-20261226-220050.zip`（Phase 1 改动前的源码，54 项，0.17 MB）；基线代码可由 git 提交 `f52d44c` 恢复 |
| 当前测试基线 | 单元测试 **59/59 通过**；E2E **21/21 通过**（桌面 18 + 移动视口 3，Phase 1 改后已全部复跑，见 §4） |
| 构建 | `tsc --noEmit` 0 错误；`vite build` 通过（dist ≈ 697 kB JS / 22 kB CSS，gzip 191/5.4 kB） |
| 定位现状 | 仍是 **非欧几何可视化探索 Demo V1.0**：7 个空间可进入、行走、观察、记录、有数学面板；**尚无任何游戏化框架**（无主菜单/目标/谜题/存档/提示/剧情）——这是 Phase 2–6 的全部工作 |

启动：双击 `start.bat`（dev，:5173）或 `start-preview.bat`（build+preview，:4173）；或 `npm.cmd ci`、`npm.cmd run build`、`npm.cmd run test`、`npm.cmd run test:e2e`。URL 参数：`?area=<id>`、`?touch=1`、`?quality=low`。调试接口 `window.__beyondEuclid`（`state/pose/observation/gotoArea/teleport/press/keyDown/keyUp/setObserving/pause/resume/setCursorMode/setQuality/log/resetLog/rendererInfo`，`log()` 返回 JSON 字符串）。

---

## 2. 当前架构速查（接手先读这几个文件）

```
src/main.ts → src/app/App.ts (boot + App 编排：区域淡出→dispose→build→进入、输入、帧循环、暂停/记录、调试 API)
src/core/      Engine(渲染器/自适应分辨率/统计) Input AudioEngine ExplorationLog SpaceMaterial(等距变换着色器材质) MeshBuilder TubeBuffer(新增) textures dispose types
src/geometry/  linalg EuclideanSpace HyperbolicSpace(+{4,3,5}蜂窝/立方体中心轨道) SphericalSpace(+600-cell) SphericalLoop(新增) FourD(+classifySection 新增) GeometrySpace
src/topology/  TopologySpace(房间/门/粘合矩阵/穿越/视野拷贝/环路/和乐)
src/worlds/    areas(注册表) NexusWorld HyperbolicWorld SphericalWorld PortalWorld(03/05) FourDWorld UnknownWorld World.ts(World/WorldHost 接口)
src/ui/        UI.ts styles.css
tests/         geometry.test.ts topology.test.ts；tests/e2e/{helpers.ts,desktop.spec.ts,mobile.spec.ts}
bohr/qa/       实测脚本(perf.mjs loadtime.mjs verify_live.mjs smoke.mjs probe.mjs h3walk.mjs shots.mjs) + perf.json + live-report.json + pw_*.log + e2e/ 截图
docs/          MATH.md TESTING.md CHECKLIST.md DEPLOYMENT.md HANDOFF.md
```

- 数学引擎与游戏逻辑边界：`geometry/*` 只依赖 `linalg`，不依赖 Three.js/UI；`topology/*` 不依赖 Three.js；Three.js 只在 `core/*`、`worlds/*`、`ui/*` 出现。**新游戏代码严禁复制一份双曲/球面/四维公式**，一律调用现有引擎函数并补单测。
- 渲染要点：GPU 等距变换通过 patch 过的 `MeshStandardMaterial/MeshBasicMaterial`（`onBeforeCompile`），**着色器只读 `position` 属性、忽略 modelMatrix**（`mesh.position/scale` 对 Space 材质无效）——这是 Phase 1 两个 bug 的根源；`SpaceUniforms` 由 `setSpaceView` 写入。H³ 有三套 uniforms：`this.uniforms`(U=g·worldT，世界图表烘焙几何)、`this.patchUniforms`(U=g·patchT，{4,3,5}晶格)、`this.viewUniforms`(U=g，实时图表几何=观察测地线)。
- `World` 接口（`src/worlds/World.ts`，动手前先读原文）：`info/scene/camera`、`build(host, progress)`、`onEnter()`、`update(dt, input, look, actions, _time) → FrameOutput{observation, prompt}`、`debugPose()`、`debugSetLook(yaw,pitch)`、`debugTeleport(forward,right)`、`dispose()`。交互模型目前很简单：World 在 `update` 中自行判断 `actions.interact` 并设置 `promptText`；`WorldHost` 提供 `isObserving/lowDetail/isCursorMode/wasPressed/toggleCursor/discover/toast/footstep/gotoArea` 等。**Phase 2 的交互系统/谜题系统需要在此之上扩展（建议：交互物注册表 + FrameOutput 返回邻近交互物 id）**。
- 探索记录：`src/core/ExplorationLog.ts`，localStorage key `beyond-euclid.log.v1`，`log()` 返回 `{version, startedAt, totalSeconds, areas{}, discoveries{}}`；Phase 2 的存档应新开版本化 key（如 `beyond-euclid.save.v2`）并做一次性迁移。

---

## 3. Phase 1 做了什么（仓库审查 + 六项问题核实与修复）

审查方式：阅读源码逐项核对，不沿用旧结论。**六项全部核实存在**，除第 4 项外都按"修正数学/渲染语义"处理，未删除任何功能，未改动技术栈与依赖（无新依赖）。

| # | 问题 | 核实结论（证据） | 修复 |
| --- | --- | --- | --- |
| 1 | S³ 闭合测地线判定只靠 travel+距出生点 | `SphericalWorld.update` 旧条件 `travel > 5.6 && dSpawn < 0.3`：走到对跖点再原路返回（累计 2π、人在出生点）也会误判闭合 | 新增 `src/geometry/SphericalLoop.ts` 的 `SphericalLoopTracker`：同时校验 ① 全程留在起始确定的大圆平面（偏离 ≤ 0.02 rad）② 净转角 \|Θ\| = 2π ± 0.15 ③ 总路程−\|Θ\| ≤ 0.35（防折返）④ 回到本圈起点（≤ 0.15 rad）⑤ 到达时前向量与圆切向对齐（cos ≥ 0.995）；单步 > 0.5 rad 视为不连续并重启。接入 `SphericalWorld`（每帧喂入 `pBefore→p`、`this.f`），发现改用 `tracker.closed`，观察面板显示净转角/偏离/累计路程。 |
| 2 | H³ 视点重定位后辅助几何重复应用世界变换 | ① `geoMesh`（观察测地线）顶点建在**实时图表**（`H.project(geo.at())`）却用 `this.uniforms`(g·worldT) → 首次重置（\|u\|>0.3）后双重变换、测地线画错；② 3 个地标 marker 用 `OctahedronGeometry`+`marker.position.set(...)`，但着色器不读 modelMatrix → 标记一直画在图表原点（视点眼前），不是地标顶部 | 新增 `viewUniforms`(U=g) 给 `geoMesh`；标记改为把世界图表坐标 `translate` 烘焙进几何体并用 `this.uniforms` 着色（随 worldT 正确重定位），删除 `markerBase` 字段与每帧改 `position` 的代码。 |
| 3 | 扭转走廊横截面与 90° 粘合不兼容 | `buildTwistedCorridorTopology` 门洞 3×2.6 非正方形：`T = F_N·Ry(π)·Rz(π/2)·F_Sᵀ` 把宽高互换，矩形门洞映射到 2.6×3，接缝不闭合 | 门洞改为 **3×3 正方形**（`TopologySpace.UNBOUND_CORRIDOR` 注释说明原因）；`PortalWorld` 门框/穿门判定按 doorway 数据自适应，无需改。新增 3 条单测：正方形与外接、四角精确映到四角、并显式证明 3×2.6 矩形会被转出洞口。 |
| 4 | 4D 截面分类靠顶点数 | `FourDWorld.updateGeometry` 旧逻辑：`points<=6 → '四面体 / 三角截面（4 顶点）'`、`points===8 && c≈0 → 立方体`，其余"多面体截形"——既错误又会标签与实际不符。**另发现更深的问题**：`sliceAtW` 在超平面穿过顶点时同一顶点被面上两条边各报一次 → 产生 `[v,v]` 零长段，对角法向的正八面体截面（6 点/12 段）实际边界图 E=0 | `FourD.sliceAtW` 面内命中按 key 去重（修零长段）；新增 `sectionGraph()`/`classifySection(slice, offset)`：按真实边界图（V、E、度序列、连通分量、围长、Euler 面数）分类——四面体 / 四棱锥 / 三棱柱 / 八面体 / 平行六面体 / 立方八面体 / 截角四面体 / 六棱柱（同签名用围长区分）/ 其它通用描述；并区分 `empty`、`degenerate`（点、线段、平面多边形）。`FourDWorld` 改用 `classifySection`，读数与面板同步。 |
| 5 | WebGL 检查把 WebGL1 当回退 | `Engine.webglSupported()` 为 `getContext('webgl2') \|\| getContext('webgl')`；Three r163+ 仅 WebGL2 | 只探测 `webgl2`（探测后 `WEBGL_lose_context` 立即释放），`App.boot` 的提示改为明确要求 WebGL 2 并给出原因与建议；失败时仍显示可见提示，不静默失败。 |
| 6 | S³ 观察辅助几何每帧新建 BufferGeometry | `SphericalWorld.rebuildOverlay` 每帧 `new MeshBuilder()`、`mb.tube(...)`、`old.dispose()` | 新增 `src/core/TubeBuffer.ts`：固定拓扑（37 环×4 边）动态管道，每帧只重写 position 属性（`DynamicDrawUsage`），无效环自动折叠为退化环不重建拓扑；`SphericalWorld` 的 `overlayGeo` 改用它，`rebuildOverlay` 只调 `overlayTube.update()`。 |

新增文件：`src/geometry/SphericalLoop.ts`、`src/core/TubeBuffer.ts`、`docs/HANDOFF.md`。
修改文件：`src/worlds/SphericalWorld.ts`、`src/worlds/HyperbolicWorld.ts`、`src/worlds/FourDWorld.ts`、`src/geometry/FourD.ts`、`src/topology/TopologySpace.ts`、`src/core/Engine.ts`、`src/app/App.ts`、`tests/geometry.test.ts`、`tests/topology.test.ts`、`tests/e2e/desktop.spec.ts`。

**测试预期变更（如实记录，非隐藏错误）**：
- E2E "S³ 闭合测地线"旧用例用 `debugTeleport(2π)` 一步跳回——在新语义下传送不是"走出的闭合测地线"，故改写为**真实按键行走**：`Shift+W` 按住并用 `waitForFunction(pose().loop === 1)` 抓检测瞬间（此时 `toSpawn < 0.2`、`travel ∈ 2π ± 0.5`），再断言 `log.discoveries['return-loop']`。断言未放宽为"只看邻居"。
- 单测"w = 1 退化"更正：实测 `sliceAtW` 在 w=1 恰好返回立方体面（8 点/12 棱），修正后的去重逻辑下它正确分类为"平行六面体"而非退化——测试据实改为断言该结果，并保留 `empty`/`degenerate` 分支代码。

---

## 4. 测试与性能现状（Phase 1 改后复跑）

- 单元测试：`npm.cmd test` → **2 文件 59/59 通过**（新增 12 条：截面图分类 4、S³ 闭合验证 5、走廊接缝兼容 3）。
- 类型检查/构建：`tsc --noEmit` 0 错；`vite build` 通过。
- E2E（Edge 159 无头 + ANGLE D3D11，真实键鼠/指针事件，`vite preview` 产物；因单次命令上限 10 分钟按 `-g` 分块，每次全新启动）：**21/21 通过**
  - `pw_p1a.log` S³ 3 条中的 2 条通过（loop 用例旧版因传送不计闭合而失败→改写后 `pw_p1d.log` 1 passed 43.5 s）；
  - `pw_p1e.log` H³ 2 + 4D 切片控制 1 → 3 passed（4.0 m）；
  - `pw_p1f.log` 4D 面板 1 + 走廊四圈 1 + Unknown 1 → 3 passed（3.0 m）；
  - `pw_p1g.log` 入口/七区/门 4 → 4 passed（3.0 m）；
  - `pw_p1h.log` Paradox 2 + 暂停/记录 1 + 观察按钮 1 + 低画质 1 → 5 passed（5.3 m）；
  - `pw_p1m.log` mobile 3 → 3 passed（2.1 m）。
  - 合计 2+1+3+3+4+5+3 = 21。控制台 `console.error`/`pageerror` 断言仍为 0。
- 性能：**Phase 1 后未重测**。V1.0 基线（`bohr/qa/perf.json`，1280×720，Intel HD 620，解除垂直同步上限，中位 FPS）：Nexus 116 / 01 H³ 117（高画质 246 172 tri）/ 低画质 136 / 02 S³ 161 / 03 90 / 04 71 / 05 103 / 06 121；切换耗时 0.90–1.52 s（`loadtime.mjs`）。重测命令：先 `npm.cmd run build` 再 `node bohr\qa\perf.mjs`（脚本自带 preview 启动逻辑，见文件头）。

---

## 5. 未完成清单（如实）

**Phase 1 收尾未做的小事**
- 文档未同步：`README.md`、`docs/MATH.md`、`docs/TESTING.md`、`docs/CHECKLIST.md` 仍是 V1.0 内容（未写入 Phase 1 六项修复与新测试数；MATH.md 的 4D 截面分类、S³ 闭合判定、走廊门洞尺寸段落需更新）。
- 修复后的 H³ 地标标记/测地线引导只在无头 E2E 面板断言层面验证过，**未人工目视/重新截图**；走廊门洞变高（3×3）后的画面未目视检查。
- `pw_p1*.log` 与 `e2e-p1*.json` 尚未整理进 `docs/TESTING.md`。
- 本地提交未推送远端（§6）。

**Phase 2–6 全部未开始（这是游戏化改造的主体）**
- 阶段二 游戏基础框架：GameState、存档（自动/手动/继续/新游戏/重置，带版本号与迁移）、关卡/目标/谜题/进度/发现/提示系统、交互系统抽象、HUD、主菜单、暂停菜单改造。当前**没有任何 `src/game/` 代码**。
- 阶段三 启动区 + 中央研究枢纽 + 「无限回廊」垂直切片（H³ 三谜题递进 A 发现异常距离 → B 理解路径/距离规律 → C 利用双曲特性抵达目标；研究终端、三级提示、关卡完成反馈、存档恢复、可玩通全流程）。
- 阶段四 球面/拓扑/四维三区各自的玩法与谜题（每区 ≥3 递进，结构不复刻）。
- 阶段五 主线叙事、区域解锁、日志收集、几何核心区最终谜题（需至少两种机制联动）与结局。
- 阶段六 打磨：UI/UX、音效、移动端适配与真机验证、性能重测与低画质策略、全流程 E2E、部署。
- 已知技术局限（继承 V1.0，需在游戏中规避或明说）：H³ 世界绝对坐标 > ~30 精度下降（面板已改用局部量）；H³ 晶格是球半径 4.34 的有限片段靠精确对称重铺延续；H³ 光照是在共形图表里的欧氏光照（近似）；04 区截面只画骨架无填充面、无四维深度排序、只有 3 个旋转平面、只沿 w′ 轴截；05 区仅一条走廊回路；真机/Safari/Firefox 未测；自适应分辨率未在本机触发；Space 跳跃未实现（无重力物理，界面未提示）。
- 交互/谜题扩展所需能力缺口：无通用交互物注册表（World 内硬编码 prompt）；`WorldHost` 无 puzzles/save/objectives 通道；`ExplorationLog` 只记发现与到访；`debugTeleport` 是唯一的自动化位移手段（E2E 需新增"逐步行走/传送到精确位姿"类调试 API 时要同步更新 `helpers.ts` 类型 `Api`）。

---

## 6. 环境与操作注意（Windows 本机，接手必读）

- Shell 是 **PowerShell 5.1**（无 `pwsh` 可执行）；会话内禁止执行 `.ps1`（ExecutionPolicy），需要时用 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File <path>`。
- 调 npm/npx/vitest/playwright 一律用 `.cmd` 垫片：`npm.cmd`、`npx.cmd`、`.\node_modules\.bin\tsc.cmd / vitest.cmd / vite.cmd / playwright.cmd`。
- 工具单命令硬超时 **600 s**：E2E 必须分块（`-g "<test regex>"`，`--reporter=line`，日志重定向到 `bohr/qa/pw_*.log`）；`--reporter=line` 时 JSON 不落盘，配置里的 json/html reporter 仅在默认 reporter 下生效。不要用后台 `Start-Process` 跑完整测试（调用结束即被杀）。
- 浏览器：Playwright 配置用 `executablePath`（默认 `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`，可用 `EDGE_PATH`/`CHROME_PATH` 覆盖）+ GPU 参数 `--ignore-gpu-blocklist --enable-gpu --enable-webgl --use-gl=angle --use-angle=d3d11 --disable-frame-rate-limit`（SwiftShader 回退极慢，不作性能结论）。**不要杀用户自己的 msedge 进程**。
- 无头环境下调试：`window.__beyondEuclid` 是唯一入口；`press(code)` 派发 window keydown/keyup；指针锁在无头下会挡住 DOM 点击（UX 用例已按"先按钮后 Esc"排序规避）。
- **网络**：`api.github.com` 可达，`github.com` 的 git(HTTPS) 连接被重置/超时（2026-12-26 实测）。因此本地提交无法 `git push`。可用脚本 `D:\boeraiagent\tmp\host\prod\brain\ghpush.ps1`（`gh` 凭据 + REST：Contents API 种子提交 + Git Data blobs/tree/commit + PATCH `refs/heads/main`，树由 `git ls-files` 构建；空仓库需先种子）把当前本地工作树推到远端。每次推送都会触发部署工作流（`gh run list -R leasurey/beyond-euclid` 轮询，约 1.5 分钟；线上验证 `node bohr\qa\verify_live.mjs`，输出 `bohr/qa/live-report.json`）。
- 远端 SHA 与本地不一致：远端 `main` 的每个提交由 API 重建，SHA 与本地不同但树内容一致。网络恢复后：`git fetch origin; git reset --soft origin/main; git push -u origin main` 即可恢复普通推送（不会丢改动，因为本地 `f52d44c` 与远端 `dd5ac19` 树相同，`2363565` 是增量）。**不得强推/删远程分支/改历史**。
- `gh` 登录账号 `leasurey`；Pages `build_type=workflow`、`https_enforced=true`；CI 只跑 `npm ci → tsc → vitest → vite build → deploy`，**不跑 Playwright**。

---

## 7. 准备做什么（Phase 2–6 实施计划，含建议文件与判定口径）

### Phase 2 游戏基础框架（建议先做，全部新增 `src/game/`，尽量不侵入 `geometry/*`）
1. `src/game/types.ts`：`SaveData`、`Progress`、`PuzzleDef`、`ObjectiveDef`、`HintLevel`、`LogEntry`、`Interactable`。
2. `src/game/SaveManager.ts`：key `beyond-euclid.save.v2`；结构 `{version:2, savedAt, area, player:{area, pose}, progress:{unlockedAreas[], solvedPuzzles[], discoveries[], logs[], mainline}, settings, timers}`；自动保存（切区/解谜/发现/每 15 s）、手动保存、继续、新游戏、重置；读取旧 `beyond-euclid.log.v1` 做迁移；任何字段缺失走默认值不崩溃；版本号不匹配有明确迁移/拒绝路径。
3. `src/game/GameState.ts`（纯数据运行时，无 Three 依赖）；`src/game/ProgressSystem.ts`（区域解锁、主线阶段、设施功能恢复）；`src/game/PuzzleSystem.ts`（配置化谜题：`id/goal/hints[3]/check(event or world state)/onSolve`）；`src/game/DiscoverySystem.ts`（包装 `host.discover`，落盘）；`src/game/HintSystem.ts`（三级提示，玩家主动请求才显示，记录已用提示等级）；`src/game/LogManager.ts`（研究终端六栏：空间发现/几何档案/实验日志/任务记录/区域地图/谜题记录，全部由进度驱动，非静态百科）。
4. 交互抽象：`WorldHost` 增加 `game` 通道（`emit(event)` 或 `interactable(id)`），`World` 暴露 `interactables: Interactable[]`（id、世界位置、半径、提示文案、是否启用、`onInteract`）；App 统一做距离判断 + `actions.interact` 派发 + 冷却（~0.3 s）防重复。04/05/06 的现有按键/滑块交互保留为"几何装置"类交互物。
5. UI：主菜单（开始探索/继续游戏/研究档案/游戏设置/关于）、HUD（当前任务一行 + 交互提示 + 记录提示，不常驻数学读数）、暂停菜单（继续/当前任务/研究记录/设置/返回主菜单）、研究终端界面；保留现有 Tab 观察面板为"几何观察（可选辅助）"，不设为通关前置。
6. 测试：为 GameState/PuzzleSystem/SaveManager 写 Vitest 单测（状态迁移、存取往返、版本迁移、解锁条件）；E2E 增加"入口→主菜单→新游戏→移动→交互→暂停→返回主菜单→继续恢复"基础流程。

### Phase 3 垂直切片「无限回廊」（10–15 分钟可玩）
- 启动区（新建 `src/worlds/StartWorld.ts` 或复用 Nexus 前厅）：操作引导、一次控制台交互、第一个异常现象（H³ 入口的光门在画面里"缩成一点"）、打开通往枢纽的门。
- 枢纽改造：地图、终端、进度、区域门（未解锁区域门显示锁定原因）；`LevelManager` 控制解锁。
- H³ 三谜题（草案，全部用引擎真实距离判定，不引入新数学）：
  - A 发现异常距离：三座等尺寸信标（现有光碑 1.95/2.95/3.85）——在控制台按**真实测地距离由近到远**激活；错误→红灯+重置；正确→点亮+发现入库（线索：铭牌"按真实测地距离排序"，读数来自观察面板）。
  - B 理解规律：在 A、B 两信标之间放置中继器——判定 `|d(M,A) − d(M,B)| ≤ 0.15` 且 `⟨log_M(A) 方向, log_M(B) 方向⟩ ≤ −cos(0.1)`（M 在过 A、B 的测地线上）；图表欧氏中点不满足（非线性参数化）→ 必须靠行走与面板距离比对；错误反馈给出偏差值。
  - C 运用特性：抵达"距出发点 3.0 的校准环"（`|dStart − 3.0| ≤ 0.12` 且面向环心）并激活 → 解锁下一区域；用"距出发点"读数/里程计完成。
- 研究终端 + 三级提示 + 解谜反馈音效 + 存档恢复；新增 E2E：从主菜单新游戏开始，依次完成 A/B/C 与终端阅读，刷新页面后继续游戏仍保留进度。

### Phase 4 三区玩法（每区独立结构）
- 02 S³：A 沿大圆依次经过并记录 4 个路标（π/2、π、3π/2、2π，序列与真实距离判定）；B 完成一次**真闭环**（复用 `SphericalLoopTracker`，判定瞬间要求标架对齐）并在闭环点放置"回路锚"；C 对跖点选择：三个方向门中只有返回出发点的那个使剩余距离最小（用 `S.distance` 判定）；禁止用"靠近出生点"替代。
- 03 拓扑：A 区分 2 环/3 环（用 `roomTrail/portalTrail` 现有检测）；B 携带标记穿越 3 环回到 A 并报告遇到的房间序列（粘合关系是谜面）；C 找到"不存在的门"：某目标房间只能经特定环路到达（用图的环路秩/测地路径判定）。
- 04 四维：A 调出"八面体"截面（`classifySection` 名称判定）；B 调出"截角四面体"且只允许旋转不移动截面（考察 4D 旋转改变法向）；C 由目标截面反推旋转角窗口（多解允许，只判截形+det=1）。全部用视觉/读数反馈，不要求输入四维坐标。
- 05 扭转走廊：在 4 圈内让携带向量与目标门上的标记方向一致（和乐角判定）；核心区可复用"扭转参数"。
- 06 核心：最终谜题要求至少两种机制联动（例：H³ 校准环给出的距离参数 = 走廊扭转圈数；或 4D 截形决定 S³ 上的对跖点门选择），并给出明确结局文本与主线完成状态。

### 验收与纪律
- 三项反向验收（去掉非欧引擎谜题仍可解／必须读公式／只走看无目标反馈）在每阶段自检并写入报告。
- 每阶段完成：跑相关单测 + 受影响 E2E 分块 + `tsc` + `vite build` + 提交（清晰提交信息）；未完成项写入文档，不冒充完成。
- 任何新数学能力先进 `src/geometry/` 并配单测；游戏逻辑不得自带第二套双曲/球面/四维公式。
- 单测只增不弱；修改既有断言必须写明原因（参考 Phase 1 的两处变更）。

---

## 8. 给 Codex 的起手清单（建议顺序）

1. `git -C E:\gameme\beyond-euclid log --oneline -5; git status` 确认干净、HEAD=`2363565`。
2. 读 `src/worlds/World.ts`、`src/core/types.ts`、`src/app/App.ts`、`src/worlds/HyperbolicWorld.ts`（字段与 update 结构）、`src/ui/UI.ts`（DOM 结构）、`docs/MATH.md`、`docs/CHECKLIST.md`。
3. `npm.cmd test`（应 59/59）→ `npm.cmd run build` → 抽一条 E2E 验证环境（如 `-g "entry screen boots"`）。
4. 先做 Phase 2 的 `SaveManager` + `GameState` + `PuzzleSystem` 单测（纯逻辑，最快建立可验证骨架），再接 UI 与 H³ 垂直切片。
5. 每完成一个阶段：更新 `docs/TESTING.md`/`docs/CHECKLIST.md`/`README.md`（或新建 `docs/PHASE-*.md`），提交；需要上线上时用 §6 的 API 推送脚本并等部署成功。
6. 若遇到与既有数学/架构冲突，按"数学正确、边界清晰、可测试"优先，停下来记录冲突与方案，不要静默绕开。
