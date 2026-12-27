# BEYOND EUCLID 1.1 · GEOMETRY REBORN — Phase 0–1 记录

日期：2026-12-27。本文件记录 1.1 改造方案的 Phase 0（审计与根因）与 Phase 1（底层 Bug 修复）的实际结果，以及 Phase 2–5 的待办边界。所有数字来自本机实际运行；未运行的项目明确标注。

## 0. 仓库与测试数字核对（Phase 0）

| 项目 | 核对结果 |
| --- | --- |
| 起点 | 本地 `main` = `6890dbd`（工作树干净）；远端 `main` = `4af1b84`（2026-12-27 经 REST 脚本推送，树内容与本地一致） |
| 单元测试 | `vitest run`：**11 个文件、118 个用例通过**（原记录 112 + 新增 `tube-buffer` 3、`portal-copies` 3） |
| 端到端 | `tests/e2e/` 共 **34** 个用例（桌面 30 + 移动视口 4），11 个 spec 文件 |
| 文档偏差 | `README.md` 仍写 V1.0 的 47 单元 / 21 端到端 → 已改为 118 / 34；`docs/TESTING.md` 明确标注为 V1.0 基线，未改 |

## 1. 测量线动态几何（问题 A：已修复）

**根因（源码 + 运行实测）**：`src/worlds/HyperbolicWorld.ts` 的 `rebuildGeodesic()` 在每次观察者移动或图表重定心后（`if (this.geoDirty || moved)`）新建 `MeshBuilder`，生成 37 环 × 4 边的管状网格，随后 `this.geoMesh.geometry.dispose()` 并 `mb.build()` 赋值为全新的 `BufferGeometry`——每帧重新分配顶点/索引缓冲并重建 GPU 资源。仓库已有的 `src/core/TubeBuffer.ts`（固定拓扑、原地重写顶点）未被使用。

**修复**：

- `HyperbolicWorld` 新增 `geoTube: TubeBuffer`（`GEO_RINGS = 37`，4 边），在 `build()` 中创建一次并直接作为 `geoMesh.geometry`。
- `rebuildGeodesic()` 只把 37 个投影采样点写入复用的 `geoPoints` 数组，调用 `geoTube.update(geoPoints, radiusAt)` 原地更新顶点；半径公式 `(0.008·(1−r²))/2` 与环放置约定与 `MeshBuilder.tube` 完全一致（单测逐顶点比对）。
- `TubeBuffer.update` 对非有限点折叠到上一个有效环（零半径），整条无效时归零，不改变拓扑，因此采样失败不会导致几何重建或出现 NaN。
- `debugPose()` 增加 `geoUpdates` 计数，`dispose()` 仍释放同一个几何。
- 单测 `tests/tube-buffer.test.ts`（3 项）：环放置与 `MeshBuilder.tube` 一致；多次更新复用同一 geometry / attribute / Float32Array / index 存储且结果等于新建缓冲；无效环折叠、全无效归零。
- 浏览器实测（`bohr/qa/reborn_check.mjs`，`vite preview` + Edge 无头 ANGLE D3D11）：01 区开启观察面板后按住 W 两次各 0.9 s，`geoUpdates` 共 644 次、`recenters` 10 次，控制台与页面错误为空。

## 2. 拓扑门洞：门框共面与可见副本（问题 B：部分修复，根因已定位）

诊断方法：`tests/portal-copies.test.ts` 把结论固化为可重复的断言（用 `THREE.Matrix4` 按渲染端同一约定变换房间包围盒与门洞中心），而不是只做源码推断。

**定位到的三处共面/重叠问题**：

1. **同一房间内门框与墙洞切面共面同向**（`PortalWorld.addWall`）：门框竖框 `u∈[u0−hw−0.18, u0−hw]`、门楣 `y∈[y0+hh, y0+hh+0.18]` 的内表面与墙体门洞切面（`u=u0∓hw`、`y=y0+hh`、`dn∈[−t,0]`）完全共面且朝向相同 → 门洞侧壁/顶面 z-fighting。这就是“门框闪烁”的直接几何来源。
2. **完全重复的可见副本**：`TopologySpace.visibleCopies('A', 2)` 原返回 12 个副本，其中 `A via pAB1>pAB2` 与 `A via pAB2>pAB1` 是两个不同路径组合出的同一房间、同一刚体变换（同一 12×6×12 盒），整间房被绘制两次且深度完全相同 → 所有表面 z-fighting。
3. **不同链的二级副本占据同一盒**：`C via pAB1>pBC` 与 `D via pAC>pCD` 的包围盒完全相同（12×6×12）。这是平坦流形经和乐非单射展开的固有结果，而现有静态副本不做门洞孔径裁剪，两个壳都必须存在。

**修复**：

- `visibleCopies` 增加 `(roomId, transform)` 去重（变换按 1e-4 取整），悖论区 `A` depth 2 由 12 → 11 个节点，重复副本消失；走廊 3 层嵌套（90°×3）无重复不受影响。
- `PortalWorld.applyRoom` 按副本绘制顺序添加材质级深度偏移：`polygonOffset=true, factor=0, units=rank×4`（rank 为去重后的节点序号，0 号当前房间不偏移；材质按 `uuid:rank` 克隆缓存，**不改任何几何顶点与变换**）。问题 3 的两个壳不再闪烁，低序号副本稳定胜出。
- `addWall` 重划门洞边界归属：门框内表面整体内缩 0.02 m（竖框到 `u0∓hw±0.02`、门楣底面到 `y0+hh−0.02`），竖框止于门楣消除自身重叠；门框内表面因此位于墙体切面之前 0.02 m，遮住切面。`addWallBand` 的竖框灯带同步贴到新内表面。门洞开孔尺寸（3×3 扭转门、2.4 宽门）不变，穿越与扭曲粘合逻辑不受影响。

**验证**：单测 `tests/portal-copies.test.ts`（3 项）——去重后无重复键且被删节点确为 `pAB2>pAB1`；所有新增副本与其父副本沿对应门洞矩形中心重合（误差 < 1e-6），覆盖悖论 4 个起点与走廊 3 层；记录并断言仅剩 1 对同盒二级副本。浏览器实测：03 区渲染 18 draw calls / 1500 三角形，`bohr/qa/reborn/paradox.png` 截图门框、门槛、门楣与远景房间正常，控制台错误为空。

**尚未解决（如实）**：

- 共享同一盒的 `C (pAB1>pBC)` 与 `D (pAC>pCD)` 静态并存：深度偏移让画面稳定，但站在 A 经西侧门 → C 的北门（镜门）看到的是 C 的 180° 副本而不是 D 房间（房间主题色不符）。彻底修复需要每个门洞的孔径裁剪/递归渲染（Phase 2 `spatial/` 模块）。
- 门框闪烁的修复依据是共面几何分析与去重/偏移，**尚未做真人目视确认**（无头静态截图不能证明动态帧间不闪烁）。
- 扭转门的门框在扭转两侧并非 90° 对称（原设计遗留，仅装饰层），未改。

## 3. 本轮新增验证汇总

- `tsc --noEmit`：通过。
- `vitest run`：**118 / 118 通过**（11 个文件）。
- `vite build`：通过。
- 浏览器实测（`bohr/qa/reborn_check.mjs`，脚本因依赖无头 Edge 与预览服务器，属一次性实测而非套件）：01 / 03 / 05 进入与渲染正常，`errors: []`，01 测地线原地更新计数 644，03 帧率 125 FPS（无头、Intel HD 620、1280×720，仅作参考不是正式性能报告）。
- 回归（本构建上实际复跑，其余套件未在本构建复跑）：
  - `tests/e2e/unbound.desktop.spec.ts`：1/1 通过。
  - `tests/e2e/paradox.desktop.spec.ts`：先在“完成 · 四室环游”toast 断言上失败两次——任务状态已为 `complete`，但 toast 存活 3.4 s、堆叠上限 2 条，慢机器上检查时已过期。把提交挪到发现提示之后（与 05 一致，使完成 toast 位于栈顶），并在该用例里用 `MutationObserver` 记录 toast 文本（`helpers.watchToasts/seenToasts`）后 1/1 通过；该记录同时证明完成 toast 确实弹出过。
  - `tests/e2e/desktop.spec.ts` -g「walking through doorways」通过；-g「four laps」在合并批次中再次出现已知的负载偶发（第 4 圈记成 5 圈），单独复跑 1.1 min 通过；-g「Tab opens the live observation panel with engine-computed H³ values」通过。
  - 未在本构建复跑：`desktop.spec.ts` 其余 15 项、`mobile.spec.ts` 3 项、`survey.mobile`、`game.desktop` 5 项、`foyer.desktop`、`survey.desktop`、`return/paradox/beyond/core`（`core` 未受本轮改动影响，03/05 的 e2e 已覆盖门洞穿越与四圈）。

## 4. Phase 2–5 待办（按方案顺序）

1. **Phase 2 递归空间窗口**（`src/spatial/`）：SpatialMapping / SpatialWindow / SpatialWindowRenderer / SpatialTraversal / SpatialVisibility / SpatialBoundary；先做门洞孔径裁剪（用每门洞的裁剪平面或 stencil），解决第 2 节遗留的同盒副本问题；再评估 stencil 逐层递归（显式构造 renderer 时启用 stencil）。
2. **Phase 3 双曲标杆关卡**：测地线束分离实验（真实公式 $d(r)=\operatorname{arcosh}(\cosh^2 r-\sinh^2 r\cos\theta)$）、固定内在长度参照物 + 观察面板“内在长度 / 投影显示长度 / 共形因子”对照、递归观察窗口（只观察不穿越）、最终空间揭示。
3. **Phase 4 拓扑关卡重构**：门洞视线推断（依赖 Phase 2 的孔径裁剪）、路径记录界面（A → B → C → A、当前复合变换与和乐角）、05 区多闭合路线和乐谜题。
4. **Phase 5 统一与 QA**：坐标品牌类型（WorldChart / LiveChart / Poincaré / Tangent）、动态几何诊断统计（创建/释放次数、NaN 计数、重定心次数）、低画质与移动端配置、性能复测（桌面/移动分开记录）、真人试玩与可读性评估、文档全套同步。
