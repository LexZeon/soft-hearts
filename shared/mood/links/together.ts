/** 陪着你和身边的事。 */
import type { MoodLink } from './types';

const W = 'src/unbound/window-mode/';
const M = 'electron/mood/mood-moments.ts';
const OLD = '接线测试还没写（读数照 I-306 总查的表）';
const WRITES = '事情发生了就写，不看当下';

export const TOGETHER_LINKS: readonly MoodLink[] = [
  { id: 'hurt', name: '委屈 H：被伤到以后记得住，哄得好（默认关）', at: ['shared/foundation/mood-hurt.ts', 'electron/brain/speak-only/second-read.ts'], reads: ['C', 'E', 'O', 'personality'], writes: ['H', 'D', 'O', 'E', 'N', 'C'],
    scale: 'baseline', provedBy: { file: 'tests/mood-hurt.test.ts', title: 'coaxing her with warm words makes it pass' } },
  { id: 'wants', name: '在意 W：她希望你多陪陪她，自己说吃醋或好奇才有（默认关）', at: ['shared/foundation/mood-wants.ts', 'electron/mood/wants-host.ts'], reads: ['O', 'C', 'M', 'personality'], writes: ['W', 'D', 'O', 'E', 'C'],
    scale: 'baseline', provedBy: { file: 'tests/wants-you.test.ts', title: 'coaxed: a short pat takes most of it, then closeness and ease come up a little; easier when she is close to you' } },
  { id: 'knows-others', name: '她知道你和别的角色聊过，只有名字和大约多久（默认关）', at: ['shared/behaviors/knows-others', 'electron/brain/knows-others'], reads: [], writes: [], scale: 'none',
    why: '给她的是一句事实，按心情给或不给就是替她决定；她怎么看它、心里动了多少，由她自己的话说出来，照吃醋和好奇写（wants）' },
  { id: 'body-acts', name: '转一圈、指给你看（默认关）', at: ['src/unbound/body-acts', 'electron/unbound/body-acts.ts'], reads: ['D', 'O', 'E', 'N', 'C', 'A', 'B', 'M', 'personality'],
    writes: ['D', 'O', 'E', 'N', 'C'], scale: 'baseline', moments: ['body-spin', 'body-point', 'body-missed', 'body-praised', 'body-answered', 'body-unanswered'] },
  { id: 'reads-you', name: '关于你的笔记里「哪里拿不准、什么让你安心」（默认关）', at: ['shared/behaviors/reads-you'], reads: [], writes: [], scale: 'none',
    why: '写的是你，她高兴还是难过都不该改写你；她读懂你之后心里的动静照聊天评分写（chat-appraisal）' },
  { id: 'secret-signal', name: '只有你们懂的暗号（默认关）', at: ['shared/behaviors/secret-signal', 'electron/initiative/secret-signal', W + 'window-secret.ts'], reads: ['O', 'C', 'A', 'M', 'H', 'personality'], writes: ['O', 'C'], scale: 'baseline',
    moments: ['secret-signal', 'secret-signal-care'] },
  { id: 'watch-together', name: '一起看的时候：她看得怎么样、想不想开口（默认关）', at: ['shared/behaviors/watch-together', 'electron/wiring/watch-together-wiring.ts'],
    reads: ['D', 'O', 'E', 'N', 'C', 'A', 'B', 'personality'], writes: ['D', 'O', 'E', 'N'], scale: 'baseline', moments: ['watch-lively', 'watch-settle', 'watch-shared'] },
  { id: 'watched', name: '看完一起看', at: ['electron/mood/company.ts'], reads: [], writes: ['O', 'E'], scale: 'none', why: WRITES, moments: ['watched'] },
  { id: 'quiet-together', name: '她坐在你旁边，你们有一阵谁都没说话（默认关）', at: ['electron/mood/company.ts'], reads: [], writes: ['O', 'C', 'M'], scale: 'none',
    why: '坐不坐下由她自己写，满没满十分钟没说话是事实；' + WRITES, moments: ['quiet-together'] },
  { id: 'her-things', name: '她自己哼歌、发呆、想事情', at: ['electron/mood/company.ts', W + 'window-her-life.ts', W + 'window-her-wait.ts'], reads: ['label'], writes: ['E', 'C', 'D'], scale: 'weak',
    unprobed: OLD, moments: ['own-humming', 'own-daydream', 'own-thinking'] },
  { id: 'fling', name: '小窗被猛甩', at: ['shared/behaviors/touch-response/fling.ts', 'electron/stage/pet-window-drag.ts'], reads: [], writes: ['N', 'C', 'E'], scale: 'none', why: WRITES, moments: ['shaken'] }, // no-pet-ok: the existing file name
  { id: 'back', name: '你回到电脑前', at: [M], reads: [], writes: ['O', 'D'], scale: 'none', why: '按离开多久定大小', moments: ['back'] },
  { id: 'wave', name: '接住你的挥手、哈欠、伸懒腰', at: ['shared/behaviors/pose-uses', 'electron/mood/pose-reactions'], reads: ['label'], writes: ['O'], scale: 'weak', unprobed: OLD,
    moments: ['waved'] },
  { id: 'music', name: '听歌反应、认出歌、跳舞', at: [M, 'shared/behaviors/user-activity', W + 'window-music.ts', W + 'music-yield'], reads: ['label', 'A', 'personality'], writes: ['D', 'E', 'N', 'O'],
    scale: 'weak', unprobed: OLD, moments: ['dance', 'song', 'music-lift', 'music-settle', 'music-enjoy', 'music-moved', 'music-recognize'] },
  { id: 'music-body', name: '听歌时整个人跟着歌走，歌完了抬头看你（默认关）', at: ['src/stage/music-body', W + 'window-music-body.ts'], reads: ['D', 'O', 'E', 'N', 'C', 'A', 'M', 'personality'], writes: ['O'],
    scale: 'baseline', moments: ['music-ending'] },
  { id: 'diary', name: '写日记', at: [M], reads: [], writes: ['C'], scale: 'none', why: WRITES, moments: ['diary'] },
  { id: 'camera-look', name: '全屏里你拉近看她，她自己走近或退半步（默认关）', at: ['shared/unbound/camera-view', 'electron/unbound/camera-view'], reads: ['D', 'O', 'E', 'N', 'C', 'A', 'M'], writes: [], scale: 'baseline',
    why: '镜头是用户的，动镜头不给分；她走近后用户回应了，才由全屏生活的 peek-answered 结算' },
  { id: 'close', name: '全屏里凑近、亲、抱', at: ['electron/unbound/close-moments.ts', 'shared/unbound/close-moments'], reads: ['D', 'O', 'E', 'N', 'C', 'A', 'B', 'M', 'H', 'label', 'personality'], writes: ['O', 'D', 'E', 'C'], scale: 'baseline',
    moments: ['kiss', 'hug', 'peek-answered'] },
  { id: 'forehead', name: '闭上眼，把额头抵过来（默认关）', at: ['shared/unbound/close-moments/forehead'], reads: ['O', 'E', 'N', 'C', 'A', 'M', 'H', 'label', 'personality'],
    writes: ['O', 'E', 'C', 'M'], scale: 'baseline', moments: ['forehead'] },
  { id: 'her-need', name: '她也需要你', at: ['electron/mood/her-needs'], reads: ['D', 'O', 'E', 'label', 'personality'], writes: ['D', 'O', 'E'], scale: 'baseline', unprobed: OLD,
    provedBy: { file: 'tests/her-needs-host.test.ts', title: 'soothing by patting and a snack adds up' } },
];
