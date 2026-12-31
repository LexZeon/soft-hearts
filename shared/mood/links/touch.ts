/** 碰她（点、拉、摸、捏、喂、牵手、递东西、猜拳）。 */
import type { MoodLink } from './types';

const W = 'src/unbound/window-mode/';
const OLD = '接线测试还没写（读数照 I-306 总查的表）';

export const TOUCH_LINKS: readonly MoodLink[] = [
  { id: 'touch-answer', name: '点和拉：挑脸、小反应、写回', at: ['shared/behaviors/touch-response', 'electron/mood/touch', W + 'window-touch-face.ts'],
    reads: ['D', 'O', 'E', 'N', 'C', 'A', 'B', 'M', 'H'], writes: ['O', 'N', 'C', 'B'], scale: 'baseline', unprobed: OLD,
    provedBy: { file: 'tests/mood-together.test.ts', title: 'a click or a pull eases boredom 3' } },
  { id: 'tap-move', name: '点一下身体怎么动', at: ['shared/behaviors/touch-response/tap-move.ts', W + 'window-tap-move.ts', W + 'window-stage-inputs.ts'],
    reads: ['O', 'E', 'M'], writes: [], scale: 'baseline', why: '写回归点击本身（touch-answer）' },
  { id: 'pull-follow', name: '拉她跟不跟', at: ['shared/behaviors/pull', W + 'window-pull.ts'],
    reads: ['D', 'O', 'N', 'C', 'A'], writes: [], scale: 'baseline', why: '写回归拉本身（touch-answer）', unprobed: OLD },
  { id: 'touch-effect', name: '摸头、捏脸、喂食受不受用', at: ['shared/behaviors/touch-feed-effect', W + 'window-pinch.ts'],
    reads: ['label', 'A', 'personality'], writes: ['O', 'E', 'B', 'M'], scale: 'weak', unprobed: OLD,
    },
  { id: 'feed-cue', name: '吃相和声音', at: ['shared/behaviors/feed-cue'], reads: ['label', 'A', 'personality'], writes: [], scale: 'weak',
    why: '写回归喂食本身（touch-effect）', unprobed: OLD },
  { id: 'taste-face', name: '尝出味道的脸', at: ['shared/behaviors/taste-face', W + 'window-taste.ts'], reads: ['D', 'O', 'A', 'personality'], writes: [],
    scale: 'baseline', why: '喂食识别已经写过（feed-taste）' },
  { id: 'feed-recognition', name: '认出喂的是什么', at: ['electron/senses/feed-recognition'], reads: [], writes: ['D', 'E'], scale: 'none',
    why: '按认出的食物和口味写，不看当下', provedBy: { file: 'tests/i019-feed-recognition.test.ts', title: 'a recognized snack: one look, the mood shift' } },
  { id: 'hair-pinch', name: '捏头发：挑脸、受用、写回', at: ['src/stage/hair-pinch.ts', 'src/mood/hair-hold.ts'],
    reads: ['D', 'O', 'E', 'N', 'C', 'A', 'B', 'M'], writes: ['O', 'E', 'B', 'M'], scale: 'baseline' }, // 捏脸同一条路：touch-answer 挑脸，touch-effect 写回
  { id: 'press-hair', name: '脸颊上的头发挡住捏脸，和手指按', at: [W + 'window-press-hair.ts'], reads: [], writes: [], scale: 'none', why: '纯物理；力度不入账是定过的' },
  { id: 'body-hold', name: '身体占用表', at: ['shared/behaviors/body-hold', W + 'window-body.ts', W + 'window-busy.ts'], reads: [], writes: [], scale: 'none',
    why: '只排动作的先后' },
  { id: 'hands', name: '牵手、击掌、拉钩', at: ['shared/behaviors/hands', 'electron/initiative/hands'], reads: ['D', 'O', 'N', 'C', 'A'], writes: ['O', 'C', 'E', 'D'],
    scale: 'baseline', unprobed: OLD, moments: ['held-hands', 'high-five'] },
  { id: 'half-gesture', name: '半个暗号（分开时伸一半，回来合上）', at: ['shared/behaviors/hands/half.ts', 'electron/initiative/hands/half.ts'],
    reads: ['D', 'O', 'A', 'M', 'H', 'label', 'personality'], writes: ['O', 'D', 'M'], scale: 'baseline', moments: ['half-parting', 'half-return'] },
  { id: 'give', name: '递东西给你', at: ['shared/behaviors/give', 'electron/initiative/give'], reads: ['O', 'M', 'N', 'C', 'D', 'A'], writes: ['O', 'D'],
    scale: 'baseline', unprobed: OLD, moments: ['gave-taken'] },
  { id: 'rps', name: '猜拳', at: ['electron/initiative/rps', W + 'window-games.ts'], reads: ['label', 'D'], writes: ['D', 'O', 'E'], scale: 'weak',
    unprobed: OLD, provedBy: { file: 'tests/rps-host.test.ts', title: 'the mood event is the existing positive chat event with its own topic' } },
];
