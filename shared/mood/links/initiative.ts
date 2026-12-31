/** 她主动的事。 */
import type { MoodLink } from './types';

const OLD = '接线测试还没写（读数照 I-306 总查的表）';

export const INITIATIVE_LINKS: readonly MoodLink[] = [
  { id: 'urge', name: '冲动层：什么时候开口、开什么口、有没有人接', at: ['shared/behaviors/impulse', 'electron/initiative/impulse'],
    reads: ['D', 'O', 'E', 'N', 'C', 'A', 'B', 'M', 'personality'], writes: ['O', 'D', 'C'], scale: 'baseline', unprobed: OLD,
    moments: ['spoke-answered', 'spoke-unanswered', 'invite-declined'] },
  { id: 'inner-loop', name: '内心循环', at: ['electron/initiative/inner-loop', 'shared/behaviors/inner-rhythm'], reads: ['D', 'O', 'E', 'N', 'C', 'label'], writes: [], scale: 'raw',
    why: '说不说得出去由冲动层结算（urge）', unprobed: OLD },
  { id: 'boredom-timing', name: '无聊节奏', at: ['shared/behaviors/boredom-timing'], reads: ['label', 'A', 'M', 'B', 'personality'], writes: ['B'], scale: 'weak', unprobed: OLD },
  { id: 'opening-choice', name: '开口挑哪件事', at: ['shared/behaviors/opening-choice'], reads: ['label', 'B', 'M', 'personality'], writes: [], scale: 'weak', why: '结果经冲动层（urge）', unprobed: OLD },
  { id: 'interaction-budget', name: '互动余额', at: ['shared/behaviors/interaction-budget', 'electron/initiative/interaction-budget'], reads: ['label', 'personality'], writes: [], scale: 'weak',
    why: '只管次数', unprobed: OLD },
  { id: 'moments', name: '认出的时刻：等看时候的话、闹铃、提醒', at: ['shared/behaviors/moments', 'shared/behaviors/alarms', 'electron/initiative/moments'], reads: [], writes: [], scale: 'none',
    why: '看时间和在场；不要回应的话不结算（urge）' },
  { id: 'said-words', name: '状态原话：用户说过、她留着的话（默认关）', at: ['electron/initiative/said-words', 'shared/initiative/said-words'], reads: [], writes: [], scale: 'none',
    why: '只把用户的原话和时间递给她，留不留、算不算过去由她写，程序不看心情替她定，留着和划掉也不改心情；她因此说不说、怎么说，照旧在内心循环和冲动层里读心情、结算（inner-loop、urge）。坐到旁边的样子在 quiet-look，记进心情在 quiet-together' },
  { id: 'left-with-her', name: '寄放她这：用户封好交给她的信（默认关）', at: ['electron/initiative/left-with-her', 'shared/initiative/left-with-her'], reads: [], writes: [], scale: 'none',
    why: '只告诉她有这么一封信、拿回去了还是扔了，不看心情；现成的心情事件里没有合适的，先不加（记录里有提议）；她回的那句话照旧由聊天那条路读、改心情' },
  { id: 'wait-answer', name: '等你回答，忍住没说', at: ['electron/initiative/moments/wait-answer.ts'], reads: ['D', 'O', 'E', 'N', 'C'], writes: ['D', 'C'], scale: 'raw', unprobed: OLD,
    moments: ['spoke-unanswered'] },
  { id: 'upcoming', name: '记得的安排主动问', at: ['shared/behaviors/upcoming', 'electron/memory/upcoming'], reads: ['H'], writes: [], scale: 'raw',
    why: '她还委屈着就先不问；问出口归冲动层结算（urge）' },
  { id: 'self-look', name: '她自己看你一眼', at: ['electron/initiative/self-look', 'shared/behaviors/self-look'], reads: ['D', 'O', 'E', 'N', 'C', 'B', 'M'], writes: ['O', 'E', 'M'],
    scale: 'baseline', unprobed: OLD, moments: ['look-present', 'look-smile'] },
  { id: 'her-folder', name: '她的文件夹：留东西、特别的日子', at: ['electron/initiative/her-folder', 'shared/behaviors/keepsake'], reads: [], writes: ['C', 'D', 'O'], scale: 'none',
    why: '看日期和情境', moments: ['keepsake', 'special-day'] },
  { id: 'own-time', name: '自己的时间、写信（默认关）', at: ['electron/initiative/own-time', 'shared/behaviors/own-time'], reads: ['label', 'personality'], writes: [], scale: 'weak',
    why: '写回随“积累”那一步做', unprobed: OLD },
  { id: 'her-day', name: '她的一天（默认关）', at: ['shared/behaviors/her-day'], reads: [], writes: [], scale: 'none', why: '开启前另出方案' },
  { id: 'watch-along', name: '陪看评论和看屏幕', at: ['shared/behaviors/watch-along', 'shared/behaviors/watch-timeline'], reads: ['label'], writes: [], scale: 'weak',
    why: '经结果（chat-appraisal）；一起看本身见 watched', unprobed: OLD },
  { id: 'mood-judge', name: '心情调整员（默认关）', at: ['shared/behaviors/mood-judge', 'electron/mood/mood-judge'], reads: ['D', 'O', 'E', 'N', 'C'], writes: ['D', 'O', 'E', 'N', 'C'], scale: 'raw',
    unprobed: OLD, provedBy: { file: 'tests/i027-mood-judge.test.ts', title: 'MoodHost: pats come with their contact' } },
  { id: 'reactions', name: '每条消息后的小反应', at: ['shared/behaviors/reactions', 'electron/mood/reactions', 'src/unbound/window-mode/window-reactions.ts'], reads: ['D', 'O', 'E', 'N', 'C', 'A', 'B', 'M', 'label'], writes: ['D', 'E'],
    scale: 'baseline', unprobed: OLD, provedBy: { file: 'tests/i037-reactions.test.ts', title: 'haiku answers: its picks play' } },
];
