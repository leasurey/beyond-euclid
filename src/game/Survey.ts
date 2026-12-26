import type { AreaId } from '../core/types';
import { CALIBRATION_DISTANCE, CALIBRATION_RADIUS } from '../geometry/SurveyRoute';
import type { PuzzleCheckResult, PuzzleDef } from './types';

export type Stage = PuzzleDef & { title: string; area: AreaId };
export const RELAY_ALIGNMENT = -Math.cos(0.1);
export const GATE_ALIGNMENT = Math.cos(0.25);
export const CONSOLE_RADIUS = 0.45;
export const SIGNAL_NAMES = ['岚', '潮', '星'];
export const CONSOLE_ORDER = [1, 2, 0];

const distance = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const cosine = (n: unknown): n is number => typeof n === 'number' && Math.abs(n) <= 1 + 1e-7;
const fail = (feedback: string): PuzzleCheckResult => ({ solved: false, feedback });
const EPS = 1e-9; // Preserve inclusive thresholds after chart changes and floating-point subtraction.

/** Identical tests for the instrument lights, interaction feedback and puzzle evaluation. */
export function relayCheck(a: unknown, b: unknown, alignment: unknown): PuzzleCheckResult {
  if (!distance(a) || !distance(b) || !cosine(alignment)) return fail('请重新测量两端的信号。');
  const error = Math.abs(a - b);
  if (error > 0.15 + EPS) return fail(`两端相差 ${error.toFixed(2)}，向距离较大的一端移动。`);
  if (alignment > RELAY_ALIGNMENT + EPS) return fail('偏离了连线，向两端之间的最短路径靠拢。');
  return { solved: true };
}

export function rangeCheck(gate: unknown, facing: unknown, ring: unknown = 0): PuzzleCheckResult {
  if (!distance(gate) || !cosine(facing) || !distance(ring)) return fail('请重新测量回波。');
  if (ring > CALIBRATION_RADIUS + EPS) return fail('还在校准环外，朝蓝色刻度环移动。');
  if (Math.abs(gate - CALIBRATION_DISTANCE) > 0.12 + EPS) {
    return fail(gate < CALIBRATION_DISTANCE ? '再远离环门一点。' : '走过头了，靠近环门一点。');
  }
  if (facing < GATE_ALIGNMENT - EPS) return fail('距离正确，转动视角对准环门。');
  return { solved: true };
}

export const foyer: Stage = {
  id: 'foyer', area: 'nexus', title: '光门实验', goal: '向前走，启动前厅控制台',
  hints: {
    1: '看向前方的金色光门。试着靠近它下方的台面。',
    2: '按住 W 或向上推左摇杆。进入控制台范围后会显示操作提示。',
    3: '在光门下按 E 或点「交互」。观察光门远去时的大小，再穿过打开的通道。',
  },
  check: (event) => event.type === 'foyer',
};

export const surveyStages: Stage[] = [
  {
    id: 'triangulate', area: 'expanding', title: '三碑测距', goal: '在起点按测地距离从近到远点亮三碑',
    hints: {
      1: '三座光碑的标靶一样大，但它们在球图中挤在边缘。试着比较仪器读数。',
      2: '回到环门内，按测距台上的数字键或点对应信号。选错时三盏灯一起复位。',
      3: '从近到远依次选择岚、潮、星，对应按键 3、1、2。',
    },
    check: (event, { progress }) => {
      if (event.type !== 'signal' || !distance(event.gate) || event.gate > CONSOLE_RADIUS) return fail('回到起点的环门内操作测距台。');
      const lengths = event.lengths;
      if (!Array.isArray(lengths) || lengths.length !== 3 || ![...lengths].every(distance)
          || new Set(lengths).size !== 3 || typeof event.index !== 'number' || !CONSOLE_ORDER.includes(event.index)) {
        return fail('信号不完整，请重新选择光碑。');
      }
      const count = progress?.signals ?? 0;
      const ordered = [...lengths].sort((a, b) => a - b);
      if (lengths[event.index] !== ordered[count]) {
        return { ...fail('顺序错误，已复位。先点亮最近的信号。'), progress: 0 };
      }
      return { solved: count === 2, progress: count + 1, feedback: `${SIGNAL_NAMES[event.index]} · 已点亮 ${count + 1} / 3` };
    },
  },
  {
    id: 'bridge', area: 'expanding', title: '两碑中继', goal: '走到岚与潮的测地中点，放置中继器',
    hints: {
      1: '到两座光碑一样远，未必就站在它们之间。还要让两碑正好位于相反方向。',
      2: '先对准两碑之间的蓝线并前进。接近蓝线时放慢脚步，沿线走向读数较大的光碑。',
      3: '用「测向」校正视角，向前走到蓝线，再次测向并沿线微调。两端相差不超过 0.15 且显示「已对齐」时交互。',
    },
    check: (event) => event.type === 'bridge' && relayCheck(event.a, event.b, event.alignment),
  },
  {
    id: 'calibrate', area: 'expanding', title: '环内回波', goal: '进入蓝色校准环，在 3.00 处回望起点',
    hints: {
      1: '留意新出现的蓝色刻度环。仪器测量你和起点之间的最短距离。',
      2: '对准校准环前进，进入环内后停下。原地转向金色十字标记。',
      3: '在环内、距起点 2.88 至 3.12 时用「测向」回望起点，显示「已瞄准」后交互。',
    },
    check: (event) => event.type === 'calibrate' && distance(event.ring) && rangeCheck(event.gate, event.facing, event.ring),
  },
];
