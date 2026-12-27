import type { AreaId } from '../core/types';
import { AREAS, AREA_ORDER } from '../worlds/areas';
import { DiscoverySystem } from './DiscoverySystem';
import { GameState } from './GameState';
import { HintSystem } from './HintSystem';
import { LogManager } from './LogManager';
import { ProgressSystem } from './ProgressSystem';
import { PuzzleSystem } from './PuzzleSystem';
import type { PuzzleEvent, PuzzleResult } from './types';
import { foyer, rangeCheck, relayCheck, surveyStages, type Stage } from './Survey';

const stages: Stage[] = [
  {
    id: 'sync', area: 'nexus', title: '唤醒终端', goal: '走到中央光环下，启动中央终端',
    hints: {
      1: '抬头找大厅中央最亮的一对圆环。',
      2: '向圆环正下方的圆台靠近，直到出现交互提示。',
      3: '从起点向前走到圆台旁，按 E 或点「交互」启动终端。',
    },
    check: (event) => event.type === 'terminal',
  },
  {
    id: 'sample', area: 'expanding', title: '光碑采样', goal: '靠近正前方的第一座光碑并采样',
    hints: {
      1: '从枢纽绕过圆台，走进标有 01 的琥珀色门。',
      2: '进入后保持初始朝向，向前走，留意光碑的距离读数。',
      3: '光碑在起点正前方 1.95 处。距碑不超过 0.35 时按交互。迷路可从菜单返回枢纽重进。',
    },
    check: (event) => event.type === 'measure' && typeof event.beacon === 'number' && event.beacon >= 0 && event.beacon <= 0.35
      ? true : { solved: false, feedback: '信号太弱，再靠近第一座光碑。' },
  },
  {
    id: 'relay', area: 'expanding', title: '等距中继', goal: '在环门和光碑的测地中点放置中继器',
    hints: {
      1: '画面里的正中间，未必是路程的一半。比较到两端的实际距离。',
      2: '沿原路后退，使两端距离相等，而且环门与光碑在你两侧正相对。',
      3: '保持初始朝向，退到两边都接近 0.98，看到「已对齐」后交互。',
    },
    check: (event) => event.type === 'measure' && relayCheck(event.gate, event.beacon, event.alignment),
  },
  {
    id: 'range', area: 'expanding', title: '回波校准', goal: '离环门 3.00 处，回望环心并校准',
    hints: {
      1: '仪器只读你与起点间的最短距离，绕路不会增加读数。',
      2: '穿过光碑继续前进，距离读数接近 3.00 时停下，转身找环门。',
      3: '距环门 2.88 至 3.12 时原地转身，调整视角至显示「已瞄准」，然后交互。',
    },
    check: (event) => event.type === 'measure' && rangeCheck(event.gate, event.facing),
  },
  {
    id: 'report', area: 'nexus', title: '回传报告', goal: '返回中央光环，提交双曲测距报告',
    hints: {
      1: '报告要交给第一次启动的终端。',
      2: '走回出发的环门交互，或在菜单中选择「返回枢纽」。',
      3: '回到大厅中央圆台旁交互，即可归档测距报告。',
    },
    check: (event) => event.type === 'terminal',
  },
];

const campaignStages = [foyer, stages[0], ...surveyStages, stages[4]];

const sphereStages: Stage[] = [
  {
    id: 'sphere-route', area: 'return', title: '四站大圆', goal: '沿同一条大圆依次记录四个球面路标',
    hints: {
      1: '从 02 区出发点沿蓝色大圆前进，路标会按顺序出现。',
      2: '依次记录四分之一周、对跖点、四分之三周和回到出发点。',
      3: '每个路标靠近后按 E。顺序是 s = π/2、π、3π/2、2π。',
    },
    check: (event, context) => {
      const order = [1, 2, 3, 0];
      const count = context.progress?.sideProgress['sphere-route'] ?? 0;
      if (event.type !== 'sphere-marker' || typeof event.index !== 'number' || !Number.isInteger(event.index)
        || event.index < 0 || event.index > 3) return { solved: false, feedback: '靠近当前路标后再记录。' };
      if (event.index !== order[count]) return { solved: false, progress: 0, feedback: '顺序错误，按大圆的行进次序重新开始。' };
      const next = count + 1;
      return { solved: next === order.length, progress: next, feedback: `路标 ${next} / ${order.length} 已记录` };
    },
  },
  {
    id: 'sphere-loop', area: 'return', title: '回路锚定', goal: '完成一整圈真实大圆，并在闭合点放置回路锚',
    hints: {
      1: '从出发点继续沿原方向走，观察净转角而不是只看当前位置。',
      2: '只有同一大圆、单向走满 2π 且标架对齐才算闭合。',
      3: '回到出发点看到“闭合测地线完成”后，按 E 放置回路锚。',
    },
    check: (event) => event.type === 'sphere-loop' && event.closed === true && event.frameAligned === true
      ? true : { solved: false, feedback: '还没有完成一整圈对齐的大圆。' },
  },
  {
    id: 'sphere-choice', area: 'return', title: '对跖点选路', goal: '在对跖点选择仍位于原大圆的方向门',
    hints: {
      1: '三个方向门看起来都离对跖点一样近，比较它们与原大圆切线的关系。',
      2: '用测向面板选择沿蓝色大圆继续的门。',
      3: '在对跖点按 1，选择“沿大圆继续”。',
    },
    check: (event) => {
      if (event.type !== 'sphere-choice' || typeof event.choice !== 'number') return { solved: false, feedback: '走到对跖点，在对跖点选择一扇方向门。' };
      if (event.atAntipode !== true) return { solved: false, feedback: '方位门只在对跖点（路标 s = π）开启。' };
      return event.choice === 0 && event.onGreatCircle === true
        ? true
        : { solved: false, feedback: '这扇门偏离了原大圆，重新比较方向。' };
    },
  },
];

const paradoxStages: Stage[] = [
  {
    id: 'paradox-pair', area: 'paradox', title: '双门闭环', goal: '在序厅与回廊之间各走一次两扇不同的门，回到出发的房间',
    hints: {
      1: '序厅有不止一扇门通向同一间回廊。',
      2: '一扇出去、另一扇回来：北墙的门与东墙的门都通向回廊。',
      3: '从序厅北门进回廊，再从回廊南门回到序厅；这一次闭环由两扇不同的门组成。',
    },
    check: (event) => {
      if (event.type !== 'paradox-cycle' || event.length !== 2) return { solved: false, feedback: '需要一条穿过两扇门的闭环。' };
      return event.distinctPortals === true && event.distinctRooms === true && event.rooms === 2
        ? true
        : { solved: false, feedback: '两次穿的是同一扇门，或没有回到出发的房间。' };
    },
  },
  {
    id: 'paradox-triple', area: 'paradox', title: '三室闭环', goal: '走一条经过三个不同房间的闭环，回到出发的房间',
    hints: {
      1: '回廊北门的另一侧是镜像厅；镜像厅的东墙还有一扇回到序厅的门。',
      2: '序厅 → 回廊 → 镜像厅 → 序厅：每一段都用不同的门。',
      3: '从序厅北门进回廊，回廊北门进镜像厅，镜像厅东门回到序厅，闭环会自动记录。',
    },
    check: (event) => {
      if (event.type !== 'paradox-cycle' || event.length !== 3) return { solved: false, feedback: '需要一条经过三个不同房间的闭环。' };
      return event.distinctPortals === true && event.distinctRooms === true
        ? true
        : { solved: false, feedback: '闭环里有重复的门或重复的房间。' };
    },
  },
  {
    id: 'paradox-tour', area: 'paradox', title: '四室环游', goal: '依次穿过全部四个房间，从不同的门环游一周回到起点',
    hints: {
      1: '四个房间排成一个环：回廊 → 镜像厅 → 静默室 → 序厅。',
      2: '每一站都从北墙的门继续前行：序厅 → 回廊 → 镜像厅 → 静默室 → 序厅。',
      3: '按序厅、回廊、镜像厅、静默室的顺序走一圈，回到序厅时闭环自动记录。',
    },
    check: (event) => {
      if (event.type !== 'paradox-cycle' || event.length !== 4) return { solved: false, feedback: '需要一条穿过四个不同房间的闭环。' };
      return event.distinctPortals === true && event.distinctRooms === true && event.rooms === 4
        ? true
        : { solved: false, feedback: '闭环里有重复的门或房间，未经过全部四个房间。' };
    },
  },
  {
    id: 'paradox-sight', area: 'paradox', title: '看门识室', goal: '走到一扇门旁，透过门洞看清另一侧是哪一个房间，再按数字键选出它',
    hints: {
      1: '贴近一扇门（约 2.4 m 内），提示会列出三个房间名称；透过门洞用肉眼判断另一侧是哪一间。',
      2: '镜门（回廊北门）另一侧透出来的是静默室；序厅北门与东门另一侧都是回廊。',
      3: '站在门前看清门洞后的房间，按对应的数字键（1–3）提交答案。',
    },
    check: (event) => {
      if (event.type !== 'paradox-sight' || typeof event.choice !== 'string' || typeof event.seen !== 'string') {
        return { solved: false, feedback: '走到一扇门旁，透过门洞选择房间编号。' };
      }
      return event.choice === event.seen
        ? true
        : { solved: false, feedback: `透过 ${typeof event.portal === 'string' ? event.portal : '这扇门'} 看到的不是 ${event.choice}，再仔细看一次门洞后方的房间。` };
    },
  },
];

/** Check a recorded cross-section against the shape the active 04 task asks for. */
const sectionCheck = (event: PuzzleEvent, target: string) =>
  event.type === 'beyond-section' && event.shape === target
    ? true
    : {
        solved: false,
        feedback: `当前截形是「${typeof event.label === 'string' ? event.label : '未测量'}」，还不是「${target}」。调整旋转与 c 后再记录。`,
      };

const beyondStages: Stage[] = [
  {
    id: 'beyond-tetra', area: 'beyond', title: '截面 · 四面体', goal: '转动四维对象并移动截面，切出一个四面体（4 顶点 / 4 面）',
    hints: {
      1: '先按 R 停下自动旋转，再按 C 释放鼠标，就能拖动四维操控台上的滑块。',
      2: '把截面推离中心（c 接近 1.4），让超平面只削到超立方体的一个顶角。',
      3: '把转角设为 θxw 132°、θyw 36°、θzw 30°，c 设为 1.40；读数出现「四面体」后走到右侧截面前按 E 记录。',
    },
    check: (event) => sectionCheck(event, '四面体'),
  },
  {
    id: 'beyond-trunc', area: 'beyond', title: '截面 · 截角四面体', goal: '把四面体的四个角削去，切出一个截角四面体（12 顶点 / 8 面）',
    hints: {
      1: '方向不变，把截面从角上往中心移一点。',
      2: '保持 θxw 132°、θyw 36°、θzw 30°，把 c 从 1.40 移到 0.40 附近。',
      3: '读数显示「截角四面体（12 顶点 / 18 棱 / 8 面）」后，在右侧截面前按 E 记录。',
    },
    check: (event) => sectionCheck(event, '截角四面体'),
  },
  {
    id: 'beyond-hex', area: 'beyond', title: '截面 · 六棱柱', goal: '让截面穿过超立方体中心，切出一个六棱柱（12 顶点 / 18 棱 / 8 面）',
    hints: {
      1: '把 c 调到 0：超平面正好经过超立方体的中心。',
      2: '保持 θxw 132°、θyw 36°、θzw 30°，把 c 精确设为 0.00。',
      3: '读数显示「六棱柱（12 顶点 / 18 棱 / 8 面）」后，在右侧截面前按 E 记录。',
    },
    check: (event) => sectionCheck(event, '六棱柱'),
  },
];

/** 05: the twisted corridor closes the carried frame only after four crossings (4 × 90°). */
const unboundStages: Stage[] = [
  {
    id: 'unbound-turn', area: 'unbound', title: '扭转门 · 90°', goal: '穿过扭转门一次，让携带箭头相对初始方向转过 90°',
    hints: {
      1: '沿回环走廊一直向前走到尽头的扭转门；门框是正方形，穿过后会回到走廊的另一端。',
      2: '每穿过一次扭转门，携带的方向向量被粘合旋转 90°；观察面板的「与初始夹角」会随之改变。',
      3: '按住 Shift 沿走廊直行穿过扭转门一次，看到夹角 90° 时任务自动记录。',
    },
    check: (event) => event.type === 'unbound-lap' && typeof event.laps === 'number' && Math.abs(event.laps) >= 1
      && (event.order === 1 || event.order === 3) && typeof event.angleDeg === 'number' && Math.abs(event.angleDeg - 90) <= 15
      ? true
      : { solved: false, feedback: '箭头还没有相对初始方向转过 90°。' },
  },
  {
    id: 'unbound-return', area: 'unbound', title: '方向复原', goal: '不绕满四圈：选择路线让携带箭头先回到初始方向（反向穿门一步会抵消扭转）',
    hints: {
      1: '扭转门是双向的：从另一侧反向穿回去，粘合旋转 −90°，圈数 −1。',
      2: '站在走廊北端的扭转门前，朝门洞方向倒着走回去：夹角从 90° 回到 0°，圈数回到 0。',
      3: '背对走廊（面向北墙）按住 Shift+W 穿回扭转门一次，夹角回到 0° 且 |圈数| < 4 时任务自动记录。',
    },
    check: (event) => event.type === 'unbound-lap' && typeof event.laps === 'number' && Math.abs(event.laps) <= 3
      && event.order === 0 && typeof event.angleDeg === 'number' && event.angleDeg <= 15
      ? true
      : { solved: false, feedback: '箭头还没有回到初始方向。提示：反向穿门一步会把刚才的 90° 扭转抵消掉。' },
  },
  {
    id: 'unbound-closure', area: 'unbound', title: '和乐闭合', goal: '继续穿过扭转门，直到携带箭头回到初始方向（四圈闭合）',
    hints: {
      1: '沿同一个方向继续穿过扭转门：两圈 180°，三圈 270°，四圈 360°。',
      2: '保持同一个行进方向，不要中途折返，否则圈数会被抵消。',
      3: '再穿过扭转门三圈，当夹角回到 0°、面板显示 4 / 4 个环绕节点时任务自动记录。',
    },
    check: (event) => event.type === 'unbound-lap' && typeof event.laps === 'number' && Math.abs(event.laps) >= 4
      && event.order === 0 && typeof event.angleDeg === 'number' && event.angleDeg <= 15
      ? true
      : { solved: false, feedback: '箭头还没有回到初始方向（需要四圈闭合）。' },
  },
];

/** 01 post-report research: the H³ landmark tasks (geodesic beam, remote observation window). */
const expandingStages: Stage[] = [
  {
    id: 'equidistant', area: 'expanding', title: '测地回声', goal: '在 01 区找到碑·壹与碑·贰之间回声平衡的测地中点，按 E 锚定',
    hints: {
      1: '看准星下方的回声仪：左右两条光带对应到碑·壹、碑·贰的距离，中央菱形表示你离它们的测地中点有多近。',
      2: '先沿两碑之间移动，让左右光带等高；再顺着中线走，直到中央菱形亮起。两碑之间的真空会发出微光，越靠近中点越清晰。',
      3: '先消掉左右强弱差，再走到两碑中间。当回声仪显示「回声重合」时按 E。双曲空间会压缩远处，两碑在画面里的正中点并不是真实中点。',
    },
    check: (event) => {
      if (event.type !== 'equidistant') return { solved: false, feedback: '走到两碑之间回声重合的位置，再按 E 锚定。' };
      const { d1, d2, mid } = event;
      if (typeof d1 !== 'number' || typeof d2 !== 'number' || typeof mid !== 'number') {
        return { solved: false, feedback: '回声读数无效。' };
      }
      return Math.abs(d1 - d2) <= 0.08 && mid <= 0.4
        ? true
        : { solved: false, feedback: `回声尚未重合：两侧差 ${Math.abs(d1 - d2).toFixed(2)}，离中点 ${mid.toFixed(2)}。先让两条光带等高，再沿中线靠近。` };
    },
  },
  {
    id: 'beam', area: 'expanding', title: '测地线束', goal: '在出生点旁记录测地线束在 r = 3 处的实测间距',
    hints: {
      1: '出生点地面上的两条彩色光线从同一点出发、张角 20°，越走越远；它们旁边立着带横档的实验柱。',
      2: '站在出生点圆环内（测地线束的起点），按 E 记录引擎算出的 r = 3 间距。',
      3: '按 E 后读数应约为 2.64 m（欧氏同角直线只有约 1.04 m）。',
    },
    check: (event) => {
      if (event.type !== 'beam-read') return { solved: false, feedback: '走到出生点的测地线束实验柱旁，按 E 记录读数。' };
      const d = typeof event.d3 === 'number' ? event.d3 : NaN;
      const expected = Math.acosh(Math.cosh(3) ** 2 - Math.sinh(3) ** 2 * Math.cos((20 * Math.PI) / 180));
      if (!Number.isFinite(d)) return { solved: false, feedback: '没有读到有效的测地线间距。' };
      return Math.abs(d - expected) <= 0.01 ? true : { solved: false, feedback: `读数 ${d.toFixed(3)} 与公式值 ${expected.toFixed(3)} 不符。` };
    },
  },
  {
    id: 'window', area: 'expanding', title: '远端观测窗口', goal: '走到观察窗口前、让它进入视野，按 E 记录窗口里显示的远端站点',
    hints: {
      1: '出生点左前方有一块带金色边框的屏幕：它显示的是 4.6 远的另一处视点实时渲染出的同一片空间。',
      2: '走到窗口前（约 2 m），让窗口位于视野中央。',
      3: '面向窗口按 E：画面里有渲染帧且窗口在 22° 视角内时任务自动记录。',
    },
    check: (event) => (event.type === 'window-observe' && event.inView === true
      ? true
      : { solved: false, feedback: '站到观察窗口前并让它进入视野，再按 E 记录。' }),
  },
];

/** 06 几何核心区: both readings must hold on the curvature bench before the core starts. */
const CORE_SUM_S_MIN = 260;
const CORE_SUM_H_MAX = 137;
const fmtDeg = (v: unknown): string => (typeof v === 'number' ? v.toFixed(1) : '—');
const benchMeets = (event: PuzzleEvent): boolean =>
  typeof event.sumE === 'number' && Math.abs(event.sumE - 180) <= 0.5
  && typeof event.sumS === 'number' && event.sumS >= CORE_SUM_S_MIN
  && typeof event.sumH === 'number' && event.sumH <= CORE_SUM_H_MAX;
const benchFeedback = (event: PuzzleEvent): string =>
  `当前读数：S³ ${fmtDeg(event.sumS)}° · H³ ${fmtDeg(event.sumH)}°。需要 S³ ≥ ${CORE_SUM_S_MIN}° 且 H³ ≤ ${CORE_SUM_H_MAX}°（把 L 调到 1.50 以上）。`;

const coreStages: Stage[] = [
  {
    id: 'core-bench', area: 'unknown', title: '核心 · 曲率校准', goal: `在曲率校准台把 L 调大，使 S³ 内角和 ≥ ${CORE_SUM_S_MIN}° 且 H³ 内角和 ≤ ${CORE_SUM_H_MAX}° 后记录`,
    hints: {
      1: '走到中央圆台旁操作 L 滑块：L 越大，球面三角形的盈余越多，双曲三角形的亏损越多。',
      2: '按 C 释放鼠标，把 L 从 1.20 往右拖到 1.50 或更大。',
      3: '把 L 调到 1.50 以上（例如 1.60），读数 S³ > 260°、H³ < 137° 后，在圆台旁按 E 记录。',
    },
    check: (event) => event.type === 'core-bench'
      ? (benchMeets(event) ? true : { solved: false, feedback: benchFeedback(event) })
      : { solved: false, feedback: '在曲率校准台记录当前的曲率三角形。' },
  },
  {
    id: 'core-ignite', area: 'unknown', title: '曲率核心 · 启动', goal: '在读数仍然达标的情况下，于中央圆台启动曲率核心',
    hints: {
      1: '不用改动滑块：只要读数仍满足 S³ ≥ 260° 与 H³ ≤ 137°，曲率核心就能启动。',
      2: '回到中央圆台旁（L 滑块所在的台子），按 E 交互。',
      3: '保持 L ≥ 1.50，在圆台旁按 E 启动曲率核心，结束本次旅程。',
    },
    check: (event) => event.type === 'core-ignite'
      ? (benchMeets(event) ? true : { solved: false, feedback: benchFeedback(event) })
      : { solved: false, feedback: '在中央圆台启动曲率核心。' },
  },
];

/** Research side quests, one group per area, active after the report is filed. */
const sideQuests: { area: AreaId; stages: Stage[] }[] = [
  { area: 'expanding', stages: expandingStages },
  { area: 'return', stages: sphereStages },
  { area: 'paradox', stages: paradoxStages },
  { area: 'beyond', stages: beyondStages },
  { area: 'unbound', stages: unboundStages },
  { area: 'unknown', stages: coreStages },
];

export interface EchoDef {
  area: AreaId;
  title: string;
  blurb: string;
  /** Puzzle ids that must be solved for this echo to stabilise. */
  required: readonly string[];
}

export interface EchoStatus extends EchoDef {
  done: boolean;
  active: boolean;
  step: number;
  steps: number;
  /** The stage the player currently works on in this area, if any. */
  stageId?: string;
}

/** The five echoes that hold the Fold together. 06 is the core, not an echo. */
export const ECHO_DEFS: readonly EchoDef[] = [
  { area: 'expanding', title: '测地回声', blurb: '双曲中点', required: ['equidistant'] },
  { area: 'return', title: '归返回响', blurb: '闭合大圆', required: sphereStages.map((stage) => stage.id) },
  { area: 'paradox', title: '悖论回响', blurb: '门洞回路', required: paradoxStages.map((stage) => stage.id) },
  { area: 'beyond', title: '维度回响', blurb: '四维截面', required: beyondStages.map((stage) => stage.id) },
  { area: 'unbound', title: '失序回响', blurb: '扭转和乐', required: unboundStages.map((stage) => stage.id) },
];

export class Expedition {
  readonly discoveries: DiscoverySystem;
  readonly hints: HintSystem;
  readonly logs: LogManager;
  readonly progress: ProgressSystem;
  private readonly puzzles: PuzzleSystem;

  constructor(readonly state: GameState) {
    this.discoveries = new DiscoverySystem(state);
    this.progress = new ProgressSystem(state);
    this.logs = new LogManager(state);
    this.puzzles = new PuzzleSystem(state);
    this.hints = new HintSystem(state, this.puzzles);
    for (const stage of [...stages, foyer, ...surveyStages, ...expandingStages, ...sphereStages, ...paradoxStages, ...beyondStages, ...unboundStages, ...coreStages]) {
      this.puzzles.register({ ...stage, onSolve: () => this.record(stage) });
    }
  }

  get active(): Stage | undefined {
    const route = this.state.campaign ? campaignStages : stages;
    return route.find((stage) => !this.puzzles.solved(stage.id));
  }

  /** Mainline tasks remain global. Area side quests appear only after the
   * report is archived and only while the player is in their target area. */
  activeFor(area: AreaId): Stage | undefined {
    const main = this.active;
    if (main) return main.area === area ? main : undefined;
    if (!this.state.campaign || !this.puzzles.solved('report')) return undefined;
    // a locked area shows no task (the geometric core opens only after the 02–05 research)
    if (this.lockReason(area)) return undefined;
    return sideQuests.find((group) => group.area === area)?.stages.find((stage) => !this.puzzles.solved(stage.id));
  }

  /** The five echoes of the Fold and how far the player has restored each one. */
  echoes(): EchoStatus[] {
    return ECHO_DEFS.map((def) => {
      const doneCount = def.required.filter((id) => this.puzzles.solved(id)).length;
      const done = doneCount === def.required.length;
      const reportFiled = this.puzzles.solved('report');
      return {
        ...def,
        done,
        // 06 is the core; echoes live in 01–05 after the first report is filed.
        active: this.state.campaign && reportFiled && !done,
        step: doneCount,
        steps: def.required.length,
        stageId: done ? undefined : this.activeFor(def.area)?.id,
      };
    });
  }

  echoStatus(area: AreaId): EchoStatus | null {
    return this.echoes().find((echo) => echo.area === area) ?? null;
  }

  echoCount(): number {
    return this.echoes().filter((echo) => echo.done).length;
  }

  echoTotal(): number {
    return ECHO_DEFS.length;
  }

  /** Next echo the player can work on, in area order. */
  nextEcho(): EchoStatus | null {
    return this.echoes().find((echo) => !echo.done && this.lockReason(echo.area) === null)
      ?? this.echoes().find((echo) => !echo.done)
      ?? null;
  }

  lockReason(area: AreaId): string | null {
    if (!this.state.campaign || area === 'nexus') return null;
    if (!this.puzzles.solved('foyer')) return '先启动前厅控制台';
    if (!this.puzzles.solved('sync')) return '先启动中央终端';
    if (area === 'expanding') return null;
    if (!this.puzzles.solved('calibrate')) return '完成 01 区的回波校准';
    if (area !== 'return' && !this.puzzles.solved('report')) return '回到终端提交报告';
    if (area === 'unknown') {
      // The core opens only after all five echoes (01 geodesic midpoint + 02–05 chains) are restored.
      const remaining = this.pendingResearch();
      if (remaining > 0) return `折界尚未闭合：先在 01–05 区找回五枚回声（还剩 ${remaining} 步）`;
    }
    return null;
  }

  /** Unsolved echo steps across 01–05 (used by the 06 core gate). */
  private pendingResearch(): number {
    let remaining = 0;
    for (const def of ECHO_DEFS) {
      for (const id of def.required) if (!this.puzzles.solved(id)) remaining++;
    }
    return remaining;
  }

  /** True when every required stage of the current route is solved (optional 01 exhibits excluded). */
  get complete(): boolean {
    if (!this.state.campaign) return stages.every((stage) => this.puzzles.solved(stage.id));
    const required = [
      ...campaignStages.map((stage) => stage.id),
      ...ECHO_DEFS.flatMap((echo) => [...echo.required]),
      ...coreStages.map((stage) => stage.id),
    ];
    return required.every((id) => this.puzzles.solved(id));
  }

  enter(area: AreaId): void {
    if (this.lockReason(area)) return;
    const info = AREAS[area];
    this.state.unlockArea(area, false);
    this.state.setArea(area, undefined, false);
    this.logs.add({ id: `map:${area}`, category: 'map', title: `${info.index} · ${info.cn}`, text: info.tagline, area }, false);
    this.logs.add({ id: `geometry:${area}`, category: 'geometry', title: info.geometryLabel, text: info.model, area }, false);
    this.updateTask();
    this.state.save('area-change');
  }

  objective(area: AreaId): string {
    const stage = this.activeFor(area);
    const main = this.active;
    if (main) {
      if (main.area === area) return main.goal;
      if (area === 'nexus') {
        if (main.id === 'report') return '返回大厅中央光环，提交双曲测距报告';
        if (main.area === 'nexus') return main.goal;
        return this.state.campaign ? `沿金色箭头绕过圆台，进入 01 号门 · ${main.title}` : '绕过圆台，进入琥珀色的 01 号门';
      }
      if (main.area === 'nexus') {
        return main.id === 'report' ? '回到 01 的环门，返回枢纽提交测距报告' : `返回枢纽 · ${main.title}`;
      }
      return '返回枢纽，进入 01 号门继续测距';
    }
    if (this.state.campaign) {
      if (stage && stage.area === area) return stage.goal;
      if (this.puzzles.solved('core-ignite')) return '折界已重新开启 · 可继续探索未读空间';
      const echo = this.echoStatus(area);
      if (echo?.done) {
        return `回声已稳定 · ${echo.title}已归位，前往下一处空间`;
      }
      if (area === 'unknown') {
        return this.lockReason('unknown') ? '五枚回声尚未归位 · 返回枢纽查看下一站' : '校准三重曲率，让曲率核心重新运转';
      }
      const next = this.nextEcho();
      if (next) return `回声 ${this.echoCount()} / ${this.echoTotal()} · 下一站：${AREAS[next.area].index} ${AREAS[next.area].cn}`;
      return '五枚回声已齐 · 返回枢纽，进入 06 曲率核心';
    }
    return '双曲测距报告已归档 · 可继续自由探索所有区域';
  }

  submit(area: AreaId, event: PuzzleEvent): PuzzleResult | null {
    const stage = this.activeFor(area);
    if (!stage || stage.area !== area) return null;
    const result = this.puzzles.evaluate(stage.id, event);
    if (!result.solved && stage.id === 'triangulate' && result.progress !== undefined) {
      this.state.setSignals(result.progress);
    }
    if (stage.id === 'sphere-route' && result.progress !== undefined) {
      this.state.setSideProgress(stage.id, result.progress, false);
      this.state.save('puzzle');
    }
    return result;
  }

  private record(stage: Stage): void {
    if (this.state.campaign) {
      for (const area of AREA_ORDER) if (!this.lockReason(area)) this.state.unlockArea(area, false);
      if (stage.id === 'triangulate') {
        this.state.setSignals(0, false);
        this.discoveries.discover('survey-compression', { area: 'expanding', title: '三座等大的光碑',
          text: '岚、潮、星距环门分别为 1.95、2.95、3.85。越靠近球图边界，同样长的路程在图上越短。' }, false);
      }
    }
    this.logs.add({ id: `puzzle:${stage.id}`, category: 'puzzle', title: stage.title, text: stage.goal, area: stage.area }, false);
    if (stage.id === 'report') {
      this.logs.add({ id: 'experiment:range', category: 'experiment', title: '01 · 双曲测距报告', area: 'expanding',
        text: this.state.campaign
          ? '岚、潮、星依次点亮。中继器位于岚与潮之间，两束信号等长、方向相反。在距起点 3.00 的校准环内，回望起点收到了回波。02 区归返之境已开放。'
          : '环门至光碑的测地距离为 1.95，中继器将它等分。回波在距环门 3.00 处重新锁定。图上的距离会压缩，测距仪读的是实际路程。' }, false);
    }
    if (stage.id === 'beam') {
      this.logs.add({ id: 'experiment:beam', category: 'experiment', title: '01 · 测地线束报告', area: 'expanding',
        text: '从同一点以 20° 张角出发的两条 H³ 测地线，在 r = 3 处相距 2.641 m，而欧氏同角直线只相距 1.042 m：负曲率让测地线以 sinh 速率分离，d(r) = 2 arsinh(sinh r · sin(θ/2))。' }, false);
    } else if (stage.id === 'window') {
      this.logs.add({ id: 'experiment:window', category: 'experiment', title: '01 · 远端观测窗口', area: 'expanding',
        text: '观察窗口只负责显示：它用 H³ 等距变换把视点搬到 4.6 远的另一处，窗口里的画面连同窗口自身由同一套引擎实时渲染，所以窗口内部还会再出现窗口。' }, false);
    } else if (stage.id === 'equidistant') {
      this.logs.add({ id: 'experiment:equidistant', category: 'experiment', title: '01 · 等距点', area: 'expanding',
        text: '到两碑测地距离相等的点集就是两碑测地连线的垂直平分“线”；站到连线上再沿连线走到中点，两距离同时等于连线长度的一半。双曲视图会压缩远处，所以图表上的中点不是真实中点。' }, false);
    } else if (stage.id === 'sphere-route') {
      this.discoveries.discover('return-sequence', { area: 'return', title: '四站大圆记录',
        text: '四个路标沿同一条大圆依次位于 π/2、π、3π/2 和 2π。球面上的回路在出发点闭合。' }, false);
    } else if (stage.id === 'sphere-loop') {
      this.discoveries.discover('return-anchor', { area: 'return', title: '回路锚',
        text: '真实大圆完成一周，净转角、单调路程、起点位置和到达切线同时通过检验。' }, false);
    } else if (stage.id === 'sphere-choice') {
      this.logs.add({ id: 'experiment:sphere', category: 'experiment', title: '02 · 球面归返报告', area: 'return',
        text: '四站路标按测地距离记录，闭合大圆在对跖点选择了仍位于原大圆的方向门。' }, false);
    } else if (stage.id === 'paradox-pair') {
      this.logs.add({ id: 'puzzle:paradox-pair', category: 'puzzle', title: '03 · 双门闭环', area: 'paradox',
        text: '序厅北门与东门都通向同一间回廊；从一扇出去、另一扇回来，两扇不同的门在序厅闭合。' }, false);
    } else if (stage.id === 'paradox-triple') {
      this.logs.add({ id: 'puzzle:paradox-triple', category: 'puzzle', title: '03 · 三室闭环', area: 'paradox',
        text: '序厅 → 回廊 → 镜像厅 → 序厅，三扇不同的门回到出发的房间。' }, false);
    } else if (stage.id === 'paradox-tour') {
      this.logs.add({ id: 'experiment:paradox', category: 'experiment', title: '03 · 拓扑闭环报告', area: 'paradox',
        text: '两门闭环、三室闭环与四室环游都在局部平坦的欧氏房间中完成。环路与和乐来自门洞的粘合方式，不是曲率。' }, false);
    } else if (stage.id === 'paradox-sight') {
      this.logs.add({ id: 'puzzle:paradox-sight', category: 'puzzle', title: '03 · 看门识室', area: 'paradox',
        text: '透过门洞看到的永远是刚体粘合后的那一侧房间：序厅北门与东门后是回廊，镜门后是静默室，静默室西门后是序厅。' }, false);
    } else if (stage.id === 'beyond-tetra') {
      this.logs.add({ id: 'puzzle:beyond-tetra', category: 'puzzle', title: '04 · 截面：四面体', area: 'beyond',
        text: '超平面只削到超立方体的一个顶角时，截面是四面体（4 顶点 / 6 棱 / 4 面）。' }, false);
    } else if (stage.id === 'beyond-trunc') {
      this.logs.add({ id: 'puzzle:beyond-trunc', category: 'puzzle', title: '04 · 截面：截角四面体', area: 'beyond',
        text: '把截面从角上内移，四面体的四个顶点被削成三角形，截面由 4 个三角形与 4 个六边形围成（截角四面体）。' }, false);
    } else if (stage.id === 'beyond-hex') {
      this.logs.add({ id: 'experiment:beyond', category: 'experiment', title: '04 · 四维截面报告', area: 'beyond',
        text: '同一朝向下把 w′ = c 从 1.40 移到 0.40 再到 0.00，截面依次是四面体、截角四面体、六棱柱。截面形状取决于超平面的方向与位置，而不是四维对象本身。' }, false);
    } else if (stage.id === 'unbound-turn') {
      this.logs.add({ id: 'puzzle:unbound-turn', category: 'puzzle', title: '05 · 扭转门 · 90°', area: 'unbound',
        text: '穿过一次扭转门，携带的方向向量被粘合旋转了 90°；相机本身不滚动。' }, false);
    } else if (stage.id === 'unbound-return') {
      this.logs.add({ id: 'puzzle:unbound-return', category: 'puzzle', title: '05 · 方向复原', area: 'unbound',
        text: '从另一侧反向穿过扭转门一次，粘合旋转 −90° 抵消了之前的 90°：0° 既是空路径、也是回路两端的互逆和乐。' }, false);
    } else if (stage.id === 'unbound-closure') {
      this.logs.add({ id: 'experiment:unbound', category: 'experiment', title: '05 · 拓扑和乐报告', area: 'unbound',
        text: '四圈之后 4 × 90° = 360°，携带向量回到初始方向；和乐以 4 为阶，来自走廊两端的扭转粘合而不是曲率。' }, false);
    } else if (stage.id === 'core-bench') {
      this.logs.add({ id: 'puzzle:core-bench', category: 'puzzle', title: '曲率核心 · 三重校准', area: 'unknown',
        text: '同一 L 下：E³ 内角和恒为 180°；S³ 超过 260°；H³ 低于 137°。内角和 − π 等于面积乘以曲率（Gauss–Bonnet）。' }, false);
    } else if (stage.id === 'core-ignite') {
      this.logs.add({ id: 'experiment:core', category: 'experiment', title: '曲率核心 · 折界闭合', area: 'unknown',
        text: '双曲测距（H³ 亏损）、球面归返（S³ 盈余与对跖点）、拓扑闭环（平坦房间的环路）、四维截面（w′ = c 的形状族）与扭转和乐（4 阶）在同一核心对照。曲率决定三角形内角和，粘合决定环路与和乐；五枚回声全部归位。' }, false);
    }
    this.updateTask();
  }

  /**
   * Test-only helper: settle stages through the normal settlement path so E2E tests can
   * set up a campaign state (e.g. a filed report) without replaying the whole main line.
   * Never called by gameplay; the side quest's own interactions still use real input.
   */
  debugSolve(ids: readonly string[]): void {
    for (const id of ids) {
      if (!this.puzzles.has(id) || this.state.hasSolvedPuzzle(id)) continue;
      this.state.solvePuzzle(id, false);
      const definition = this.puzzles.get(id);
      definition?.onSolve?.({ state: this.state, progress: this.state.current.progress });
    }
    this.updateTask();
    this.state.save('manual');
  }

  private updateTask(): void {
    const stage = this.active;
    this.progress.setMainline(stage?.id ?? 'complete', false);
    if (stage) this.logs.add({ id: `task:${stage.id}`, category: 'task', title: stage.title, text: stage.goal, area: stage.area }, false);
  }
}
