# BEYOND EUCLID 1.1 · GEOMETRY REBORN — 实施记录

日期：2026-12-27（第二会话，用户取消交接限制后继续）。本文件记录 1.1 方案的实际实施结果。所有数字来自本机实际运行；未实施与未验证的项目明确列出。

## 0. 总览

| 阶段 | 状态 | 说明 |
| --- | --- | --- |
| Phase 0 审计 | 已完成 | 单元 118 → 136（spatial 16、beam 3 等新增）；README 测试数字同步 |
| Phase 1 底层 Bug | 已完成 | 测地线引导改用 `TubeBuffer`；门框归属模块化；可见副本去重 |
| Phase 2 空间窗口 | 已完成 | `src/spatial/` 六模块；二级副本按父门洞“眼点金字塔”裁剪，取代临时深度偏移 |
| Phase 3 双曲标杆 | 已完成（观察窗口为渲染目标实现，未做 stencil 与逐层显式上限） | 测地线束展品、观察窗口（RT 乒乓，远端 4.6 视点）、01 区新增两个研究任务（测地线束 / 远端观测窗口）、观察面板「测地线束」「参照尺」行 |
| Phase 4 拓扑玩法 | 已完成 | 03 路径记录/和乐 + 「看门识室」视线推断；05 「方向复原」路线选择 + 反向穿门支持 |
| Phase 5 统一与 QA | 部分完成 | 已做：e2e 加固与复跑、文档、部署；未做：坐标品牌类型、几何诊断统计总览、桌面/移动正式性能复测、docs/MATH·TESTING·CHECKLIST 逐条同步、全量 e2e 复跑、真人试玩 |

## 1. Phase 1：测量线、门框归属、副本去重

- `HyperbolicWorld.rebuildGeodesic()` 改用 `TubeBuffer`（37 环 × 4 边）：原地更新顶点，不再每帧 `MeshBuilder` + 重建 `BufferGeometry`。单测 `tests/tube-buffer.test.ts`（3）。
- `TopologySpace.visibleCopies()` 对 `(roomId, transform)` 去重：悖论区 A 深度 2 由 12 → 11 个副本。单测 `tests/portal-copies.test.ts`（3）。
- 门框边界归属移入 `src/spatial/SpatialBoundary.ts`（`FRAME`、`doorFrameRects`、`doorGlowRects`）：门框内表面内缩 0.02 m、竖框止于门楣，不与墙体门洞切面共面。

## 2. Phase 2：空间窗口与门洞孔径裁剪

- `SpatialMapping`（刚体映射辅助）、`SpatialWindow`（门洞窗口）、`SpatialVisibility`（**眼点金字塔**：从眼点出发、以门洞矩形为底的 4 个裁剪平面，原地更新）、`SpatialWindowRenderer`（每副本材质克隆 + 每帧刷新）、`SpatialBoundary`、`SpatialTraversal`（`crossingStep/trailMapping/loopMapping/describeRigidMotion`）。`Engine` 启用 `localClippingEnabled`。
- `PortalWorld.applyRoom()` 对 `depth ≥ 2` 的副本按其父副本对应门洞建立窗口并裁剪：同一 12×6×12 盒内的 `C (pAB1>pBC)` 与 `D (pAC>pCD)` 只在透过父门洞可见的区域内绘制；`polygonOffset` 临时方案已移除。`debugPose`：`clipped`（悖论 6、走廊 2）、`clipsValid`。
- 单测 `tests/spatial.test.ts`（16）：刚体性、窗口放置、金字塔保留/剔除（含离轴眼点与解析射线一致）、共面退化、门框归属、路径映射（A→B→A 与 `visibleCopies` 副本逐元素一致等）、双向 `tryCross`（`reverse` 标志与逆旋转）。

## 3. Phase 3：双曲标杆关卡

- **测地线束展品**：从出生点地面出发、张角 20° 的两条真实 H³ 测地线，r = 1/2/3 处用真实测地线作横档并放标志点。数学由 `tests/beam.test.ts` 验证：$d(r)=\operatorname{arcosh}(\cosh^2 r-\sinh^2 r\cos\theta)=2\operatorname{arsinh}(\sinh r\sin\frac{\theta}{2})$，r = 3 为 2.641 m（欧氏同角 1.042 m）。
- **观察面板新增行**：「测地线束 · 张角 20.0°」（r = 2、3 实测间距对欧氏直线 + 公式）、「参照尺」（内在 1.000 m 在当前图表中的长度 `1/λ`）。
- **观察窗口**（`HyperbolicWorld.renderObservationWindow`）：一块带金色边框的屏幕，材质贴图为 448×252（低画质 240×135）渲染目标；每两帧以固定的远端 H³ 等距视点（世界图表中 4.6 远、回望出生点）渲染同一场景到乒乓 RT 中，窗口在 RT 中显示上一帧，因此在窗口画面内会再出现窗口。远端渲染期间临时放宽雾距（清晰显示 4.6 处），之后恢复；`debugPose().obsFrames` 计数。`WorldHost.renderer` 提供给世界使用。
- **01 区新增两个研究任务**（报告归档后出现在 01，不计入 02–05 研究门槛）：
  - 「测地线束」：出生点按 E 记录引擎算出的 r = 3 间距，须与解析公式相差 ≤ 0.01 m。
  - 「远端观测窗口」：走到窗口前并让它进入视野（22° 内、距离 ≤ 3.2、`obsFrames > 0`）按 E 记录。
- 实测：`bohr/qa/reborn3_check.mjs` — 报告后进入 01 任务为 `beam`；出生点按 E → `window`；真实按键向前走 0.8 s 后提示「观察窗口 · 记录远端观测」；按 E → 任务完成（toast「完成 · 远端观测窗口」），`obsFrames = 175`，`errors: []`。截图 `bohr/qa/reborn/window-{front,near}.png`。
- 未做：stencil 逐层渲染与显式递归层数上限（乒乓 RT 为反馈递归，不设层数上限）、逐层降低分辨率、01 任务链按六阶段重新命名/重排（主线顺序不变，改为两段式主研究 + 两个新研究任务）。

## 4. Phase 4：拓扑玩法

- **03 路径记录与和乐**：每次穿门记录房间/门序列，闭环时用 `loopMapping` 合成刚体映射并分解为旋转轴、角度、平移；观察面板新增「路径记录」「当前映射」「最近闭环」。四室环游显示 `A → B → C → D → A：旋转 180.0° · 轴 (0, 1, 0) · 平移 (0, 0, 24) m（非平凡和乐）`。
- **03「看门识室」**：贴近任一扇门时提示列出三个候选房间，按 1–3 透过门洞选出另一侧；`seen` 由引擎给出（粘合确定的真实隔壁房间），选错有反馈。
- **05「方向复原」与双向穿越**：`TopologySpace.tryCross` 对自环门同时检测 `from`/`to` 两侧门洞（返回 `reverse`），`PortalWorld` 的墙边 `allow`/`nearDoor` 也识别 `to` 侧门洞，因此扭转门可以反向穿过（laps −1、携带向量 −90°）。任务链：扭转 90° → 方向复原（|laps| ≤ 3 且回到 0°；提示反向穿门一步抵消）→ 四圈闭合（|laps| ≥ 4 且 0°）。
- 单测：`tests/spatial.test.ts` 双向穿越 2 项；`tests/paradox-quest.test.ts` 看门识室 1 项；`tests/final-quest.test.ts` 05 三阶段 2 项；`tests/beam.test.ts` 01 任务 1 项。02–05 研究步数 13（core 门槛），全战役 21。
- e2e：`paradox.desktop` 1/1（3.0 min，含环游、路径/和乐断言、门洞选择与错误反馈）、`unbound.desktop` 1/1（47.8 s，含反向穿门与闭合）。

## 5. Phase 5：测试、部署与遗留

- `tsc --noEmit` 通过；`vitest run` **136 / 136**（13 个文件）；`vite build` 通过。
- 浏览器实测（`bohr/qa/reborn_check.mjs`，预览构建 + Edge 无头 ANGLE D3D11，1280×720）：01 观察面板含测地线束（r = 3：2.641）与参照尺；03 `clipped = 6`、`clipsValid = 1`、30 draw calls、147 FPS（无头参考）；`errors: []`。
- e2e 在最终构建上的结果见 §4；早前还通过了 `desktop.spec` 的观察面板两项。未在本构建复跑：`desktop.spec` 其余 16 项、`mobile.spec` 3、`survey.mobile`、`game.desktop` 5、`foyer.desktop`、`survey.desktop`、`return/beyond/core`。
- 已知环境偶发（与本次改动无关）：慢机器上一次按住可能跨两次穿门（05 任务按 `laps mod 4` 判定，e2e 已改为持续穿门直到阶段记录）。
- 未完成：坐标品牌类型（WorldChart/LiveChart/Poincaré/Tangent）、几何资源诊断总览（创建/释放/NaN 计数）、移动端与低画质专项配置、桌面/移动分开的正式性能复测、`docs/MATH.md`/`TESTING.md`/`CHECKLIST.md` 逐条同步、真人试玩与目视确认。

## 6. 已知限制（如实）

- 孔径裁剪是“眼点金字塔”静态副本方案：对当前房间内的视点是精确的，但不是逐层渲染目标/Stencil 递归；递归层数由 `copyDepth` 固定。
- 观察窗口是渲染目标乒乓反馈：窗口画面内的嵌套深度由反馈自然产生，不设显式层数上限；远端渲染临时放宽雾距，主视图的深度雾不变。
- 门框闪烁、窗口内容的修复依据是共面几何分析、数值探针（RT 中心像素、截图亮度统计）与单测，未做真人动态目视确认。
- 扭转门装饰框在扭转两侧并非 90° 对称（原设计遗留，仅装饰层），未改。
