# HANDOFF — BEYOND EUCLID（研究任务版 + 1.1 Phase 0–1）

最后更新：2026-12-27（第二个会话末）。工作目录 `E:\gameme\beyond-euclid`（独立 git 仓库；不要动外层 `E:\gameme` IDEA LAB）。

## 1. 当前总目标与验收标准

把 V1.0 几何探索 Demo 做成第一人称科幻探索解谜游戏（`EUCLID SPACE RESEARCH FACILITY`），并按用户 1.1「GEOMETRY REBORN」方案重构：先修渲染/测量底层 Bug，再建统一空间映射与递归观察窗口，把 01 双曲空间做成标杆关卡，再改 03/05 拓扑玩法。保留真实几何引擎，不伪造数学、不伪造测试结果。验收：`tsc`、`vitest`、`vite build` 通过；改动涉及的 Playwright 用例通过；交付文档（Bug 报告、数学、关卡设计、性能、线上验证、交接）。

## 2. 已完成改动清单

### 上一会话（已完成并部署，远端 `4af1b84` / 本地 `6890dbd`）

- 战役主线（前厅 → 终端 → 01 双曲测距 → 报告）+ 02–05 区域研究支线 + 06 几何核心区（02–05 共 11 步全部归档后解锁）+ 结局画面 `#ending`；`src/game/Expedition.ts`（`unboundStages`、`coreStages`、`sideQuests`、`pendingResearch`、`complete`、`lockReason('unknown')`）、`PortalWorld.submitCorridorHolonomy`、`UnknownWorld.interactables`、`UI.showEnding/hideEnding`、`App.openEnding/closeEnding`。1.1 之前单元 112、e2e 34。

### 本会话（1.1 Phase 0–1）

- `src/worlds/HyperbolicWorld.ts`：动态测地线引导改用 `src/core/TubeBuffer.ts`（`GEO_RINGS = 37`，4 边，`geoTube.update(geoPoints, radiusAt)` 原地重写顶点；不再每帧 `MeshBuilder` + `dispose()` + 新建 `BufferGeometry`）；`debugPose().geoUpdates`；`dispose()` 释放同一几何。
- `src/topology/TopologySpace.ts`：`visibleCopies()` 对 `(roomId, transform)` 去重（1e-4 取整）——悖论区 A depth 2 由 12 → 11 个副本，消除 `A via pAB1>pAB2` 与 `A via pAB2>pAB1` 的完全重复渲染。
- `src/worlds/PortalWorld.ts`：
  - `applyRoom()` 按副本序号调用 `biasCopyDepth/biasMaterial`：材质克隆缓存（`uuid:rank`），`polygonOffset=true, factor=0, units=rank*4`，不改几何与变换；解决共享同一 12×6×12 盒的 `C(pAB1>pBC)` 与 `D(pAC>pCD)` 之间的 z-fighting（低序号稳定胜出）。
  - `addWall()` 门框边界归属重划：竖框到 `u0∓hw±0.02`、门楣底面到 `y0+hh−0.02`、竖框止于门楣；门框内表面比墙体门洞切面靠前 0.02 m（消除同向共面 z-fighting）。`addWallBand()` 竖框灯带同步内缩 0.02。开孔尺寸（3×3 扭转门、2.4×3.2 门）不变。
  - `onParadoxCross()`：`submitParadoxCycle` 挪到一次性发现提示之后（toast 栈上限 2，完成 toast 保持在顶）。
- 测试：`tests/tube-buffer.test.ts`（3）、`tests/portal-copies.test.ts`（3，含门洞对齐不变量、同盒副本受限断言）；`tests/e2e/helpers.ts` 新增 `watchToasts/seenToasts`；`tests/e2e/paradox.desktop.spec.ts` 用其替换瞬态 toast 断言。
- 文档：`docs/REBORN-1.1.md`（Phase 0/1 根因、修复、验证、限制、Phase 2–5 待办）；`README.md` 测试数字改 118 单元 / 34 端到端并更新目录清单；`bohr/qa/reborn_check.mjs` 浏览器实测脚本与 `bohr/qa/reborn/*.png` 截图。

## 3. 已运行验证与真实结果（本构建）

- `tsc --noEmit`：通过；`vitest run`：**118 / 118 通过**（11 个文件）；`vite build`：通过。
- 浏览器实测（`bohr/qa/reborn_check.mjs`，`vite preview` + Edge 无头 ANGLE D3D11，1280×720）：01 观察模式按住 W 两次各 0.9 s → `geoUpdates = 644`、`recenters = 10`，`errors: []`；03 渲染 18 draw calls / 1500 三角形 / 125 FPS（无头参考值），截图 `bohr/qa/reborn/paradox.png` 门框与门洞正常。
- e2e（本构建）：`unbound.desktop` 1/1；`paradox.desktop` 1/1（加固后）；`desktop.spec` 的「walking through doorways」「Tab opens the live observation panel with engine-computed H³ values」各 1/1；「four laps」在合并批次中再次出现负载偶发（第 4 圈记成 5 圈），单独复跑 1.1 min 通过。
- 未在本构建复跑：`desktop.spec` 其余 15 项、`mobile.spec` 3、`survey.mobile`、`game.desktop` 5、`foyer.desktop`、`survey.desktop`、`return/beyond/core`。
- 未验证：真人目视门框动态闪烁；真机触控；1.1 构建的正式性能（桌面/移动分开）。

## 4. 未完成事项与下一步第一条指令

按用户 1.1 方案（`docs/REBORN-1.1.md` 第 4 节）：
1. **Phase 2**：新建 `src/spatial/`（SpatialMapping / SpatialWindow / SpatialWindowRenderer / SpatialTraversal / SpatialVisibility / SpatialBoundary），先做门洞孔径裁剪（裁剪平面或 stencil，显式开启 stencil），解决静态副本同盒问题：目前 A 经西侧门 → C 的北门（镜门）看到的是 C 的 180° 副本而非 D 房；再评估逐层递归（2–3 层）。
2. **Phase 3** 双曲标杆关卡：测地线束分离实验（$d(r)=\operatorname{arcosh}(\cosh^2 r-\sinh^2 r\cos\theta)$）、固定内在长度参照物 + 观察面板「内在长度 / 投影显示长度 / 共形因子」对照、仅观察不穿越的观察窗口、最终揭示场景；重排 01 任务链。
3. **Phase 4**：03 门洞视线推断 + 路径记录（A→B→C→A、复合变换、和乐角）；05 多闭合路线和乐谜题。
4. **Phase 5**：坐标品牌类型（WorldChart/LiveChart/Poincaré/Tangent）、几何诊断统计、低画质/移动端配置、正式性能复测、全量 e2e 回归、文档同步（MATH/TESTING/CHECKLIST）、部署与线上复核。

## 5. 关键约束与已排雷结论

- 只在 `E:\gameme\beyond-euclid` 提交；禁止 `git push --force` 或改写历史；不动 `E:\gameme` IDEA LAB。远端推送用 REST 脚本 `D:\boeraiagent\tmp\host\prod\brain\ghpush.ps1`（以当前工作树生成单次提交，父提交为远端 main 头；推前先 `git status` 确认工作树干净），随后轮询 `https://api.github.com/repos/leasurey/beyond-euclid/actions/runs?per_page=1` 并跑 `node bohr\qa\verify_live.mjs`。
- PowerShell 5.1（无 `pwsh`），`.ps1` 用 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File`；用 `npm.cmd` / `.\node_modules\.bin\*.cmd`；Playwright 分批 `-g` 运行（600 s 上限）。
- 环境慢导致两类已知偶发：旧 `desktop.spec`「four laps」（第 4 圈记成 5 圈）与「walking through doorways」在合并批次中偶发失败、单独复跑通过；toast 仅存活 3.4 s 且栈上限 2，断言需用 `helpers.watchToasts` 记录而不是事后读取 `#toasts`。
- 前厅在战役开始时会限制观察者约 1.45 s（E2E 瞬移需先等 ~1.7 s）；`debugTeleport` 落在门体中心会被碰撞推回（06 门站位用 (−27,−15)）；`InteractionSystem` 300 ms 冷却只作用于 E。
- 门框/副本现状：重复副本已去除、同盒副本由深度偏移稳定；彻底正确需 Phase 2 的门洞孔径裁剪。扭转门装饰框在扭转两侧非 90° 对称（原设计遗留）。
- 静态副本几何数据全部来自 `TopologySpace` 的刚体门洞变换（单测验证门洞中心重合 < 1e-6）；任何“看起来对”的改动都不能修改几何顶点去凑效果。
