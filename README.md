# BEYOND EUCLID — 非欧几何自由探索世界

一座枢纽，六个研究区域。第一人称步行、观察、发现；距离、测地线、方向输运、空间连接全部由 TypeScript 几何引擎实时计算。

- **在线体验（GitHub Pages）**：<https://leasurey.github.io/beyond-euclid/>
- 技术栈：TypeScript（strict）· Three.js · WebGL2 / GLSL · Vite · HTML/CSS · Vitest · Playwright
- 平台：桌面浏览器优先（Edge / Chrome），移动端触控界面（横屏更佳）；`vite build` 产物为纯静态站点，无登录、无后端、无分析脚本。

## 本地开发版：研究任务线

从主菜单点击「研究任务」进入战役：在枢纽前厅启动控制台 → 启动中央研究终端 → 进入 **01** 号门完成双曲测距（光碑采样、等距中继、回波校准）→ 回到终端提交报告。也可以不接任务，在主菜单选择「自由探索」进入全部区域。

报告归档后，**02–05** 区各有一段研究支线，可以任意顺序完成：

- **02 归返之境**：沿大圆依次记录四个路标 → 亲手走满 2π 并在出发点放置回路锚 → 在对跖点三扇方向门中选出仍在原大圆的那一扇。
- **03 悖论之境**：用门洞走出两门闭环（A ⇄ B 两扇不同的门）、三室闭环（A → B → C → A）与四室环游（A → B → C → D → A）。
- **04 维度之外**：在四维实验台按 R 停转自动旋转，拖动旋转与截面滑块，切出并记录四面体、截角四面体与六棱柱三种截面。
- **05 失序之境**：穿过扭转门一次得到 90° 的携带转角，再沿同一方向走满四圈让箭头回到初始方向。

02–05 的十一步研究任务全部归档后，枢纽的 **06** 号门开放：在曲率实验台把 L 调到 S³ 内角和 ≥ 260° 且 H³ ≤ 137°，记录并启动几何核心，出现研究完成画面。

- **Esc → 获取提示**：每步最多三级。任务不要求打开 Tab 观察面板。
- **Esc → 保存进度 / 返回主菜单**：本机单存档。也会在切换区域、完成任务、发现新结构、切到后台及每 15 秒活动时间自动保存。再次打开同一浏览器、同一站点后点「继续探索」。
- **研究档案**：查阅各区域到访情况、发现和实验结果。新游戏会询问是否覆盖当前任务与位置；清空全部记录请从主菜单进入游戏设置。
- 这是本地开发进度，线上链接不一定包含以上改动。详见 [本轮交接与测试说明](docs/PHASE-2.md)。

## 七个空间

| # | 名称 | 几何 / 模型 | 你能做什么 | 状态 |
| --- | --- | --- | --- | --- |
| 0 | THE NEXUS 枢纽 | 欧氏 E³ 大厅，六座门 | 走到门前按 E 进入任一空间；看功能说明牌 | 已完成 |
| 01 | THE EXPANDING 扩张之境 | 真三维双曲空间 H³（$K=-1$）：双曲面模型计算，庞加莱球显示，{4,3,5} 蜂窝参考晶格（周期重铺） | 向远处走，空间指数级展开；找到 3 座光碑；测地圆周长 2π·sinh r；观察模式下实时给出坐标、范数校验、共形因子、到目标的真实测地距离 | 已完成 |
| 02 | THE RETURN 归返之境 | 真三维球面空间 S³（$K=+1$）：ℝ⁴ 中的单位 3-球面，600-cell 骨架，球极投影显示 | 沿大圆一直走 2π 回到出发点；π/2、π（对跖）、3π/2 路标；卦限球面三角 90°×3 | 已完成 |
| 03 | THE PARADOX 悖论之境 | 拓扑连接实验：4 个欧氏房间、6 扇刚体粘合门（局部几何平坦 $K=0$，非曲率几何） | 穿门发现"同一条路走进不同房间"，走到 A→B→A 或 A→B→C→A 会检测到 2 环 / 3 环 | 已完成 |
| 04 | THE BEYOND 维度之外 | 欧氏展厅里的四维超立方体：4D 旋转、三维投影（正交/透视）、三维截面 | 拖动 4D 旋转角与截面位置；F 切换投影、R 停止旋转、Z/X 移动截面；对比"四维对象 / 三维投影 / 三维截面"三者 | 部分完成 |
| 05 | THE UNBOUND 失序之境 | 扭转走廊：平坦欧氏几何 + 90° 扭转粘合；和乐来自拓扑而非曲率 | 在视线方向不变的情况下走一圈，看携带的箭头偏转 90°；4 圈后箭头复位 | 部分完成 |
| 06 | THE UNKNOWN 未知之境 | 实验区：E³ / S³ / H³ 三台引擎对同一构造的三角形实时对照 | 拖动滑块改变直角边长度 L，看三种内角和如何分化（180° / >180° / <180°） | 实验性 |

状态含义与本版已知边界见 **[docs/CHECKLIST.md](docs/CHECKLIST.md)**（逐项列出"已完成 / 部分完成 / 未完成 / 实验性"及原因）。

## 操作

| 操作 | 桌面 | 触控 |
| --- | --- | --- |
| 移动 | W / A / S / D（或方向键） | 左下虚拟摇杆 |
| 视角 | 鼠标（点击画面后锁定指针；未锁定时按住拖拽亦可） | 右侧视角区拖动 |
| 加速 | Shift | 推满摇杆 |
| 交互 / 穿门 | E | 右下"交互"按钮 |
| 几何观察面板 | Tab（或右上"几何观察"按钮） | 右上"几何观察"按钮 |
| 暂停 / 设置 | Esc（或右上"菜单"按钮） | 右上"菜单"按钮 |
| 探索记录 | 右上"探索记录"按钮（或暂停菜单） | 同左 |
| 自由光标（操作面板滑块） | C 键（再按 C 或点击画面回到锁定） | 直接触摸 |
| 04 区专用 | F 投影模式、R 自动旋转、Z / X 移动截面 | 面板按钮与滑块 |

界面默认沉浸：数学辅助（面板、目标测地线、叠加几何、目标标记）只在观察模式显示。移动端默认隐藏冗长文字，保留摇杆/视角区/交互按钮。可选环境音（WebAudio 合成，无外部素材）在首次交互后启动。

## 本地运行

要求 Node ≥ 20（本机实测 Node 24）。Windows 上使用 `npm.cmd` / `npx.cmd`。

**一键启动（Windows）**：双击项目根目录的 `start.bat`（开发服务器 `http://127.0.0.1:5173`，自动打开浏览器；缺少依赖时会先执行 `npm install`）；或双击 `start-preview.bat`（先构建 `dist/` 再以 `http://127.0.0.1:4173` 预览生产构建）。关闭命令行窗口或按 Ctrl+C 即停止服务。

```powershell
cd E:\gameme\beyond-euclid
npm install
npm run dev        # 开发服务器 http://127.0.0.1:5173
npm run build      # tsc --noEmit && vite build → dist/
npm run preview    # 预览构建产物 http://127.0.0.1:4173
npm test           # Vitest 单元测试（132 个，13 个文件）
npm run test:e2e   # 构建 + Playwright 端到端（34 个；需系统 Edge/Chrome，可用 EDGE_PATH 指定）
```

URL 参数：`?area=expanding|return|paradox|beyond|unbound|unknown|nexus` 直接进入某区；`?touch=1|0` 强制触控/非触控界面；`?quality=low`。

调试接口（自动化测试使用）：在控制台访问 `window.__beyondEuclid`（`state()`、`pose()`、`gotoArea(id)`、`setLook`、`teleport`、`press`、`setQuality`、`log` 等）。

## 目录

```
index.html                 入口（canvas#stage、UI 容器、内联 favicon）
src/main.ts                启动 → boot()
src/app/App.ts             编排：区域切换（淡出→释放→构建→进入）、输入、帧循环、暂停/记录、调试 API
src/game/                  GameState · SaveManager · Expedition · 进度/交互/谜题/发现/提示/日志
src/core/                  Engine(WebGL/自适应分辨率/统计) · Input · AudioEngine · ExplorationLog
                           SpaceMaterial(GPU 等距变换材质) · MeshBuilder · textures · dispose · types
src/geometry/              linalg · EuclideanSpace · HyperbolicSpace(+{4,3,5}蜂窝、立方体中心轨道) · SphericalSpace(+600-cell) · FourD · GeometrySpace
src/topology/              TopologySpace（房间、门、粘合变换、穿越、视野拷贝、环路）
src/spatial/               SpatialMapping · SpatialWindow · SpatialVisibility · SpatialWindowRenderer ·
                           SpatialBoundary · SpatialTraversal（空间映射、门洞窗口与孔径裁剪、路径和乐）
src/worlds/                areas(注册表) · NexusWorld · HyperbolicWorld · SphericalWorld · PortalWorld(03/05) · FourDWorld · UnknownWorld
src/ui/                    UI.ts（HUD/面板/菜单/记录/触控）· styles.css
tests/                     geometry · topology · game · campaign · survey-route · sphere/paradox/beyond/final-quest
                           · portal-copies · tube-buffer · spatial · beam（Vitest，共 132 个）
tests/e2e/                 desktop · mobile · game.desktop · foyer.desktop · survey.desktop/mobile ·
                           return · paradox · beyond · unbound · core（Playwright，共 34 个）
bohr/qa/                   实测脚本与记录（perf.json、pw_*.log、e2e 截图、reborn_check.mjs）
docs/                      MATH.md · TESTING.md · CHECKLIST.md · DEPLOYMENT.md · PHASE-2.md · REBORN-1.1.md
.github/workflows/         deploy-pages.yml（typecheck + 单测 + 构建 → GitHub Pages）
```

## 数学与诚实性

- 模型与公式、GPU 渲染推导、离散化与近似、数值边界：**[docs/MATH.md](docs/MATH.md)**。
- 四层严格分离：度量 / 微分几何（含导航） / 拓扑 / 投影。`SpacePoint`、`TangentVector` 与 `Three.Vector3` 不混用：前两者是 4 维流形点与切向量，后者只在生成显示网格时出现。
- H³/S³ 的每一步位移都在流形上积分（指数映射 + 平行移动）；屏幕方向由"过球心的射线即测地线"保证。不存在"欧氏移动冒充非欧运动"。
- 拓扑区（03、05）在 HUD、门牌、观察面板都标注"拓扑连接实验 · 局部几何欧氏 E³（平坦），非曲率几何"；05 区的 90° 和乐来自扭转粘合，相机从不滚转。
- 04 区只做投影、旋转、截面，不假装四维行走；06 区状态为实验性。
- 观测面板的数值全部每帧由引擎计算（范数校验实时显示 −1.000000 / 1.000000，内角和、环路秩、det R、和乐角等）。不存在的功能不出现在界面里；做不到的边界写入 `docs/MATH.md` 与 `docs/CHECKLIST.md`。

## V1.0 历史测试与实测摘要

以下数字仅描述原探索版。本地任务版的测试范围和未测项见 [PHASE-2.md](docs/PHASE-2.md)。

- 单元测试 **47 / 47 通过**（`tests/geometry.test.ts` 37、`tests/topology.test.ts` 10）。
- 端到端 **21 / 21 通过**（桌面 18 + 移动视口触控模拟 3；真实键盘/指针事件，真实浏览器 Edge 159 无头 + ANGLE D3D11 核显）。
- 控制台报错：全部用例 `console.error` 与 `pageerror` 为 0。
- 性能（1280×720，Intel HD Graphics 620，解除垂直同步上限，中位帧率）：Nexus 116、01 117（高画质，246k 三角形）/ 136（低画质）、02 161 / 140、03 90、04 71、05 103、06 121 FPS；全部区域高于 60 FPS 目标，renderScale 保持 1.0。
- 未测项（如实）：真实手机帧率、Safari/Firefox、带垂直同步设备上的精确帧率、自适应分辨率在本机未触发。
- 详情：**[docs/TESTING.md](docs/TESTING.md)**。

## 部署

GitHub Pages 工作流见 `.github/workflows/deploy-pages.yml`，步骤与验证记录见 **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)**。仓库为公开仓库（`leasurey/beyond-euclid`），`build_type=workflow`。静态构建使用相对 `base: './'`，也可部署到任意静态托管。

## 参考与致谢

本项目为从零原创实现；以下公开资料提供了思路与对照（仅作参考，不含其代码或素材）：

- A. Giovagnini, *Hyperbolic VR*（USI 学士项目论文，双曲空间 VR 的渲染与导航）— <https://www.pdf.inf.usi.ch/papers/bachelor_projects/alessio_giovagnini.pdf>
- T. Kopczyński, *RogueViz*（Rogue/HyperRogue 的可视化引擎，双曲网格动态重铺的工程范例）— <https://roguetemple.com/z/hyper/rogueviz.php>
- H. Segerman, *XR geometry*（四维与球面多胞体的可视化思路）— <https://www.segerman.org/XR.html>
- *3-dimensional.space — S³ geometries*（球极投影与 600-cell 的展示参考）— <https://3-dimensional.space/geometries/sph/>
- *Order-5 cubic honeycomb*（{4,3,5} 蜂窝的 Coxeter 群 [4,3,5] 构造）— <https://en.wikipedia.org/wiki/Order-5_cubic_honeycomb>

依赖：Three.js（MIT）。其余数学（双曲面模型、庞加莱球、球极投影、Gauss–Bonnet、Coxeter 群、600-cell、超立方体与截面、坐标变换群）为公开的标准数学内容，在 `src/geometry/` 与 `docs/MATH.md` 中给出公式与实现。
