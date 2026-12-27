# HANDOFF — BEYOND EUCLID（研究任务版 + 1.1 Phase 0–4 部分）

最后更新：2026-12-27（第二会话末）。工作目录 `E:\gameme\beyond-euclid`（独立 git 仓库；不要动外层 `E:\gameme` IDEA LAB）。完整实施记录见 `docs/REBORN-1.1.md`。

## 1. 当前总目标与验收标准

按用户 1.1「GEOMETRY REBORN」方案继续：真实几何决定空间关系、渲染只负责呈现；不伪造数学与测试结果。已完成 Phase 0–2，Phase 3/4 部分完成，Phase 5 部分完成（详见 §4）。

## 2. 已完成改动清单

- 上一会话：战役主线 + 02–05 研究支线 + 06 几何核心 + 结局（04–06 见 `docs/PHASE-2.md`）。
- 1.1 第一轮（提交 `15e424c`）：`HyperbolicWorld.rebuildGeodesic` 改用 `TubeBuffer`；`TopologySpace.visibleCopies` 去重；`PortalWorld` 门框内缩 0.02 m（随后移入 `SpatialBoundary`）；toast 观察器 e2e 工具。
- 本会话新增：
  - `src/spatial/SpatialMapping.ts`、`SpatialWindow.ts`、`SpatialVisibility.ts`（眼点金字塔 4 裁剪平面）、`SpatialWindowRenderer.ts`（每副本材质裁剪 + 每帧刷新）、`SpatialBoundary.ts`（`FRAME`、`doorFrameRects`、`doorGlowRects`）、`SpatialTraversal.ts`（`crossingStep/trailMapping/loopMapping/describeRigidMotion(+Text)`）。
  - `src/worlds/PortalWorld.ts`：`applyRoom` 对 `depth ≥ 2` 副本按父门洞窗口裁剪（删除 polygonOffset 临时方案）；观察面板新增「路径记录 / 当前映射 / 最近闭环」；`debugPose` 增加 `clipped / clipsValid / path / loop`。
  - `src/worlds/HyperbolicWorld.ts`：测地线束展品（张角 20°，r = 1/2/3 横档与标志点）；观察面板新增「测地线束」「参照尺」行；`debugPose().geoUpdates`。
  - `src/core/Engine.ts`：`renderer.localClippingEnabled = true`。
  - 测试：`tests/spatial.test.ts`（12）、`tests/beam.test.ts`（2）；`tests/e2e/unbound.desktop.spec.ts` 改为“穿门直到阶段记录”容错流；`tests/e2e/paradox.desktop.spec.ts` 增加 `loop/clipped/clipsValid` 断言。
  - 文档：`docs/REBORN-1.1.md`（最终实施记录与遗留）、`README.md`（132 单元 / 34 e2e / `src/spatial` 与测试清单）。

## 3. 已运行验证与真实结果（最终构建）

- `tsc --noEmit` 通过；`vitest run` **132 / 132**（13 个文件）；`vite build` 通过。
- 浏览器实测（`bohr/qa/reborn_check.mjs`）：01 观察面板含测地线束（r = 3：2.641）与参照尺；03 `clipped = 6`、`clipsValid = 1`、30 draw calls、147 FPS（无头参考）；`errors: []`。
- e2e（最终构建）：`paradox.desktop` 1/1、`unbound.desktop` 1/1、`desktop.spec` -g「Tab opens the live observation panel…」「observation panel states honestly」2/2。
- 未在本构建复跑：`desktop.spec` 其余 16 项、`mobile.spec` 3、`survey.mobile`、`game.desktop` 5、`foyer.desktop`、`survey.desktop`、`return/beyond/core`。已知环境偶发：旧 `desktop.spec`「four laps」「walking through doorways」合并批次偶发、单独复跑通过；慢机器上一次按住可能跨两次穿门（05 任务按 `laps mod 4` 判定，结果不变）。

## 4. 未完成事项（下一步）

1. Phase 3 余项：仅观察的递归空间窗口（WebGLRenderTarget 复用池或 stencil 逐层，2–3 层上限；桌面/移动分开配置）、01 区“最终揭示”场景、01 任务链按六阶段重排。
2. Phase 4 余项：03 门洞视线推断谜题、05 多闭合路线 + 目标和乐谜题。
3. Phase 5 余项：坐标品牌类型（WorldChart/LiveChart/Poincaré/Tangent）、几何资源诊断总览、桌面/移动正式性能复测（`bohr/qa/perf.mjs`）、全量 e2e 复跑、`docs/MATH.md`/`TESTING.md`/`CHECKLIST.md` 同步、真人试玩与目视确认。

## 5. 关键约束与已排雷结论

- 只在 `E:\gameme\beyond-euclid` 提交；不改写历史；不动外层 IDEA LAB。推送用 `D:\boeraiagent\tmp\host\prod\brain\ghpush.ps1`（工作树 → 远端单次提交），轮询 Actions 后跑 `node bohr\qa\verify_live.mjs`。
- PowerShell 5.1；Playwright 分批 `-g` 运行（600 s 上限）。toast 存活 3.4 s、栈上限 2：断言用 `helpers.watchToasts/seenToasts`。
- 静态副本的孔径裁剪是“眼点金字塔”（对当前房间内的视点精确），不是递归渲染；递归层数由 `copyDepth` 固定。`debugTeleport` 落在门体中心会被推回；前厅战役开始限制约 1.45 s。
