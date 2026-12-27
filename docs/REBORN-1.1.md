# BEYOND EUCLID 1.1 · GEOMETRY REBORN — 实施记录

日期：2026-12-27（第二会话，用户取消交接限制后继续）。本文件记录 1.1 方案的实际实施结果。所有数字来自本机实际运行；未实施与未验证的项目明确列出。

## 0. 总览

| 阶段 | 状态 | 说明 |
| --- | --- | --- |
| Phase 0 审计 | 已完成 | 单元 118 → 132（新增 spatial 12、beam 2）；README 测试数字由 47/21 改为 132/34 |
| Phase 1 底层 Bug | 已完成 | 测地线引导改用 `TubeBuffer`；门框归属模块化；可见副本去重 |
| Phase 2 空间窗口 | 已完成 | `src/spatial/`（Mapping / Window / Visibility / WindowRenderer / Boundary / Traversal）；二级副本按父门洞“眼点金字塔”裁剪，取代临时深度偏移 |
| Phase 3 双曲标杆 | 部分完成 | 已做：测地线束展品 + 观察面板「测地线束」「参照尺」行 + 解析公式单测；未做：观察窗口（RT/stencil 递归视图）、最终揭示场景、01 任务链重排 |
| Phase 4 拓扑玩法 | 部分完成 | 已做：03 路径记录 / 当前映射 / 最近闭环和乐（刚体运动分解）与观察面板行；未做：03 门洞视线推断谜题、05 多闭合路线和乐谜题 |
| Phase 5 统一与 QA | 部分完成 | 已做：e2e 加固（toast 观察器、低速环境容错）、文档、部署；未做：坐标品牌类型、几何诊断统计总览、低画质/移动端专项配置、桌面/移动正式性能复测、全量 e2e 复跑（见 §5） |

## 1. Phase 1（承接上一轮）：测量线、门框归属、副本去重

- `HyperbolicWorld.rebuildGeodesic()` 改用 `TubeBuffer`（37 环 × 4 边）：只重写 `geoPoints` 并原地更新顶点，不再每帧 `MeshBuilder` + `dispose()` + 新建 `BufferGeometry`；`debugPose().geoUpdates` 计数。单测 `tests/tube-buffer.test.ts`（3）。
- `TopologySpace.visibleCopies()` 对 `(roomId, transform)` 去重：悖论区 A 深度 2 由 12 → 11 个副本，消除 `A via pAB1>pAB2` 与 `A via pAB2>pAB1` 的完全重复渲染。单测 `tests/portal-copies.test.ts`（3）。
- 门框边界归属移入 `src/spatial/SpatialBoundary.ts`（`FRAME` 常量、`doorFrameRects`、`doorGlowRects`）：门框内表面内缩 0.02 m、竖框止于门楣，不与墙体门洞切面共面；`PortalWorld.addWall/addWallBand` 使用之。

## 2. Phase 2：空间窗口与门洞孔径裁剪（本次新增）

模块（`src/spatial/`）：

- `SpatialMapping.ts`：刚体空间映射类型与辅助（`mapPoint` / `mapDirection` / `isRigidMotion`）。所有门洞矩阵均为刚体运动（旋转正交、det = +1），局部几何保持平坦 E³。
- `SpatialWindow.ts`：窗口（门洞）在房间图表中的矩形表示（中心、right/up/fwd、半宽半高），`makeWindow(door, mapping)` 与 `windowCorners`。
- `SpatialVisibility.ts`：**孔径金字塔**——从眼点出发、以窗口矩形为底的四个裁剪平面（`updateAperturePlanes`，零分配原地更新；眼点落在窗口平面时退化为棱柱极限），`insidePyramid` / `pyramidDistances` 用于校验。three.js 丢弃负距离片元，因此平面朝向取“窗口后方空间为正”。
- `SpatialWindowRenderer.ts`：为每个二级及更深副本克隆材质并挂接 4 个 `THREE.Plane`，每帧按眼点刷新；不改任何几何顶点与变换。`Engine` 显式启用 `renderer.localClippingEnabled = true`。
- `SpatialBoundary.ts`：门洞边界所有权（见 §1）。
- `SpatialTraversal.ts`：穿越记账——`crossingStep / trailMapping / loopMapping`（与 `visibleCopies` 组合顺序一致）与 `describeRigidMotion`（旋转轴 + 角度 + 平移，180° 用特征向量取轴）及其文本描述。

`PortalWorld.applyRoom()` 现在为每个 `depth ≥ 2` 的副本按其父副本的对应门洞建立窗口并裁剪。同一 12×6×12 盒内的 `C (pAB1>pBC)` 与 `D (pAC>pCD)` 因此各自只在“从眼点透过其父门洞可见”的区域内绘制——两个金字塔对同一眼点互不相交，z-fighting 与“镜门后看到 C 的 180° 副本”的问题一并消除；上一轮的 `polygonOffset` 临时方案已移除。`debugPose()` 增加 `clipped`（悖论 6、走廊 2）与 `clipsValid`。

单测 `tests/spatial.test.ts`（12）：刚体性（两套门洞表）、点/方向映射、窗口放置与角点、金字塔保持可见/剔除遮挡、与解析射线相交一致（含离轴眼点）、眼点共面退化与对象复用、门框内缩与灯带归属、路径映射（A→B→A 与 `visibleCopies` 副本逐元素一致：绕 y 旋转 180° + 平移 24 m；A→B→C→A 180°；四室环游 A→B→C→D→A 180° + (0,0,24)；走廊一圈 = 绕行进轴 90°，四圈 = 纯平移 112 m）。

## 3. Phase 3：双曲标杆关卡（部分完成）

- **测地线束展品**（`HyperbolicWorld` 静态几何，引擎采样）：从出生点地面出发、张角 20° 的两条真实 H³ 测地线（`H.exp` 步进，共形半径按 `(r_intr·(1−|u|²))/2` 兑换），在 r = 1, 2, 3 处用真实测地线作“横档”并放标志点——可见两条射线越走越远。数学由 `tests/beam.test.ts`（2）验证：$d(r)=\operatorname{arcosh}(\cosh^2 r-\sinh^2 r\cos\theta)=2\operatorname{arsinh}(\sinh r\sin\frac{\theta}{2})$，r = 3 时 2.641 m（欧氏同角 1.042 m），且分离比随 r 单调增大。
- **观察面板新增行**（每帧引擎计算）：「测地线束 · 张角 20.0°」给出 r = 2, 3 的真实间距与欧氏同角直线对照及公式；「参照尺」给出内在 1.000 m 在当前图表中的长度 `1/λ`，并注明图表长度与内在长度的区别。
- 浏览器实测：01 观察面板包含上述两行，`r = 3：2.641` 显示正确。

未完成：仅观察不穿越的递归观察窗口（render target / stencil）、最终“空间远比想象庞大”的揭示场景、01 任务链按六阶段重排。

## 4. Phase 4：拓扑玩法（部分完成）

- **03 路径记录与和乐**（`PortalWorld`）：每次穿门记录房间/门序列，闭环时用 `loopMapping` 合成该环路的刚体映射并分解为旋转轴、角度与平移。观察面板新增「路径记录」「当前映射」「最近闭环」三行，例如四室环游显示 `A → B → C → D → A：旋转 180.0° · 轴 (0, 1, 0) · 平移 (0, 0, 24) m（非平凡和乐）`。`debugPose()` 增加 `path` 与 `loop`。
- e2e：`tests/e2e/unbound.desktop.spec.ts` 与 `tests/e2e/paradox.desktop.spec.ts` 在最终构建复跑通过；后者新增 `loop` 含「旋转 180.0° / 非平凡和乐」、`clipped = 6`、`clipsValid = 1` 断言。

未完成：03 的“看门后空间推断连接关系”谜题（需结合观察窗口做更有层次的视线设计）、05 的“多闭合路线 + 目标和乐方向”谜题（当前仍为四圈闭合 + 90° 记录）。

## 5. Phase 5：测试、部署与遗留

- `tsc --noEmit` 通过；`vitest run` **132 / 132**（13 个文件）；`vite build` 通过。
- 浏览器实测（`bohr/qa/reborn_check.mjs`，预览构建 + Edge 无头 ANGLE D3D11，1280×720）：01 观察模式移动 2×0.9 s → `geoUpdates = 644`、`recenters = 10`；观察面板含测地线束与参照尺行；03 `clipped = 6`、`clipsValid = 1`、30 draw calls、147 FPS（无头参考）；`errors: []`。截图 `bohr/qa/reborn/{expanding-obs,paradox,paradox-west,unbound}.png`。
- e2e（最终构建）：`paradox.desktop` 1/1（2.4 min）、`unbound.desktop` 1/1（1.8 min）、`desktop.spec` -g「Tab opens the live observation panel with engine-computed H³ values」「observation panel states honestly」2/2（2.1 min）。
- 早前发现并已加固的测试问题：(a) toast 仅存活 3.4 s、栈上限 2 → 用例改用 `helpers.watchToasts/seenToasts`（MutationObserver）断言；(b) 03 的 `submitParadoxCycle` 移到发现提示之后，完成 toast 位于栈顶；(c) 05 用例改为“持续穿门直到阶段记录”，容忍慢机器上按键延迟导致一次按住跨两次穿门（任务按 `laps mod 4` 判定，结果不变）。
- 未在本构建复跑：`desktop.spec` 其余 16 项、`mobile.spec` 3、`survey.mobile`、`game.desktop` 5、`foyer.desktop`、`survey.desktop`、`return/beyond/core` 各 1。已知环境偶发（与本次改动无关）：旧 `desktop.spec`「four laps」「walking through doorways」在合并批次中偶发失败、单独复跑通过。
- 未完成：坐标品牌类型（WorldChart/LiveChart/Poincaré/Tangent）、几何资源诊断总览（创建/释放/NaN 计数）、移动端与低画质专项配置、桌面/移动分开的正式性能复测、`docs/MATH.md`/`TESTING.md`/`CHECKLIST.md` 逐条同步、真人试玩与目视确认（门框与裁剪后的二级房间）。

## 6. 已知限制（如实）

- 孔径裁剪是“眼点金字塔”静态副本方案：它让每个更深副本只在通过其父门洞可见的区域内绘制，对当前房间内的视点是精确的；但它不是逐层渲染目标/Stencil 递归，递归层数仍由 `copyDepth`（悖论 2、走廊 3）固定，移动端与低画质没有独立的递归上限配置。
- 门框闪烁的修复依据是共面几何分析、边界归属结构与去重，仍未做真人动态目视确认。
- 扭转门装饰框在扭转两侧并非 90° 对称（原设计遗留，仅装饰层），未改。
- 测地线束展品是静态几何（世界图表内固定位置），不随重铺移动（与环门、灯柱一致）。
