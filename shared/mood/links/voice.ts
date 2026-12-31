/** 说话和声音。 */
import type { MoodLink } from './types';

const OLD = '接线测试还没写（读数照 I-306 总查的表）';
const WRITES = '事情发生了就写，不看当下';
const SOUND = '只改她怎么说、什么声音，没有新的事发生在她身上';

export const VOICE_LINKS: readonly MoodLink[] = [
  { id: 'chat-appraisal', name: '聊天评分', at: ['electron/mood/mood-chat.ts'], reads: ['D', 'O', 'E', 'N', 'C'], writes: ['D', 'O', 'E', 'N', 'C', 'B', 'M'], scale: 'raw',
    unprobed: OLD },
  { id: 'reply-mood-words', name: '心情从她的话里透出来（默认关）', at: ['electron/mood/mood-words.ts', 'electron/mood/mood-word-notes.ts'], reads: ['D', 'O', 'E', 'N', 'C', 'A', 'B', 'M', 'label'], writes: [], scale: 'baseline', why: SOUND },
  { id: 'hurt-words', name: '她委屈时给她看的那句话（会委屈打开时才有；几种写法 SOFT_HEARTS_HURT_WORDS）', at: ['electron/mood/hurt-words.ts'], reads: ['H'], writes: [], scale: 'raw', why: '只改她怎么说；你回了什么，照聊天评分写回委屈（hurt）' },
  { id: 'whole-reading-tone', name: '整段朗读带语气（系统声、乐器声）', at: ['electron/mood/speech-emotion.ts', 'src/voice/reply-tones.ts', 'shared/behaviors/instrument-voice', 'shared/behaviors/instrument-mood'],
    reads: ['label', 'A'], writes: [], scale: 'weak', why: SOUND },
  { id: 'kept-care', name: '担心和安慰的语气保留十分钟', at: ['electron/mood/recent-care.ts'], reads: ['label'], writes: [], scale: 'weak', why: SOUND },
  { id: 'voice-call', name: '通话的应声和通话里的话', at: ['shared/behaviors/voice-call'], reads: ['D', 'O', 'E', 'C', 'A', 'personality'], writes: [], scale: 'baseline',
    why: '一轮的评分照聊天写（chat-appraisal）', unprobed: OLD },
  { id: 'call-pace', name: '通话里接话的快慢', at: ['shared/behaviors/voice-call/pace.ts'], reads: ['D', 'N', 'C', 'A'], writes: [], scale: 'baseline',
    why: '只改等多久和开口前那口气；音调归语气（whole-reading-tone），通话本身写的归 call-moments' },
  { id: 'call-moments', name: '通话本身的四个时刻：接起来、聊了好一会儿、被打断、她正说着你挂了', at: ['electron/voice/voice-call/mood-events.ts'], reads: [], writes: ['D', 'O', 'E', 'N', 'C'],
    scale: 'none', why: WRITES, moments: ['call-started', 'call-long', 'call-cut', 'call-dropped', 'call-nod'] },
  { id: 'call-listen', name: '通话里你开口，她头歪多少、隔多久接着说（实验功能）', at: ['shared/behaviors/call-listen', 'src/unbound/window-mode/window-ear-tilt.ts'], reads: ['D', 'O', 'N', 'C', 'A', 'personality'], writes: [], scale: 'baseline',
    why: '只改她听你说的样子和隔多久接着说；你应声本身写的归 call-moments' },
  { id: 'pause-talk', name: '停停说说（默认关）', at: ['shared/behaviors/pause-talk'], reads: ['D', 'O', 'E', 'N', 'C'], writes: [], scale: 'raw', why: SOUND },
  { id: 'stage-chime', name: '台上谁接话', at: ['electron/brain/stage-chat'], reads: ['D', 'O', 'E', 'N', 'C'], writes: [], scale: 'raw', why: '接话本身不写；说出的话照聊天写' },
  { id: 'reply-linger', name: '气泡停多久', at: ['shared/behaviors/reply-linger'], reads: ['label', 'personality'], writes: [], scale: 'weak', why: SOUND, unprobed: OLD },
  { id: 'text-first', name: '文字为主时凑近看', at: ['shared/behaviors/text-first'], reads: ['D'], writes: [], scale: 'baseline', why: '看一眼归 self-look', unprobed: OLD },
  { id: 'long-chat', name: '一段长对话、开场白', at: ['shared/behaviors/long-chat'], reads: [], writes: [], scale: 'none', why: '只管对话怎么接' },
  { id: 'interrupt', name: '谁能打断她', at: ['shared/behaviors/interrupt'], reads: [], writes: [], scale: 'none', why: '认声音和来源' },
  { id: 'call-devices', name: '通话用的声音设备', at: ['shared/behaviors/call-devices'], reads: [], writes: [], scale: 'none', why: '设备的事' },
  { id: 'call-duck', name: '你开口她先放低声音', at: ['shared/behaviors/call-duck'], reads: [], writes: [], scale: 'none', why: '只看声音' },
  { id: 'voice-loudness', name: '她的响度', at: ['shared/behaviors/voice-loudness'], reads: [], writes: [], scale: 'none', why: '响度是你定的' },
  { id: 'instrument-melody', name: '乐器声的旋律（试听中）', at: ['shared/behaviors/instrument-melody'], reads: ['personality'], writes: [], scale: 'weak', why: SOUND, unprobed: OLD },
  { id: 'busy-chat', name: '聊得密时开口上限放宽', at: ['shared/behaviors/busy-chat'], reads: [], writes: [], scale: 'none', why: '只数消息' },
  { id: 'she-hears', name: '她自己听懂你想改哪项设置（默认关）', at: ['shared/behaviors/she-hears'], reads: [], writes: [], scale: 'none', why: '递哪张卡不该随她的心情变；她怎么接这句话本来就照心情说' },
];
