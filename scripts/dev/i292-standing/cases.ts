/** I-292: the scenes the numbers, the renders and the tests play (pure: no node, no DOM). */
import type { StandScript } from './loop';
import type { Dispositions } from '../../../shared/behaviors/motion-style/knobs';

const CALM = { primary: 'calm', values: { D: 50, O: 50, E: 50, N: 50, C: 50, A: 0.2, B: 10, M: 10 } };
const mood = (primary: string, over: Record<string, number>) => () => ({ primary, values: { ...CALM.values, ...over } });
/** The cursor wanders slowly near her while you read or work (three slow sines: no pattern her look could be credited to). */
const wander = (t: number) => ({ x: 0.18 * Math.sin(t / 7.3) + 0.1 * Math.sin(t / 3.1), y: 0.12 + 0.08 * Math.sin(t / 5.7) });

/** One exchange of 34 s: quiet, you type, you send, she thinks, she says three sentences, she is done, quiet again. */
export const CHAT: StandScript = {
  seconds: 34, pointer: wander, mood: () => CALM,
  typing: [[5, 11]], sent: [11], waiting: [[11.1, 14.6]], preparing: [[14.2, 14.8]], speaking: [[14.8, 17.6], [18.3, 21.2], [22, 24.6]],
  beats: [{ at: 15.4, word: 'smile-warm' }, { at: 18.8, word: 'tilt' }, { at: 22.6, word: 'nod' }],
};
/** The parts of CHAT by what is going on (s), for the numbers. */
export const CHAT_PARTS = { quiet: [0.5, 5], listening: [6.5, 11], thinking: [12, 14.6], speaking: [15.5, 24.6], after: [27, 34] } as const;

export const STAND_SCENES: Readonly<Record<string, StandScript>> = Object.freeze({
  quiet: { seconds: 600, pointer: wander, mood: () => CALM },
  chat: CHAT,
  sad: { seconds: 120, pointer: wander, mood: mood('sad', { D: 30, O: 42, E: 32, N: 34, C: 62, M: 65 }) },
  happy: { seconds: 120, pointer: wander, mood: mood('happy', { D: 75, O: 62, E: 58, N: 70, C: 42 }) },
  close: { seconds: 120, pointer: wander, mood: mood('calm', { O: 85, E: 65, C: 40 }) },
  distant: { seconds: 120, pointer: wander, mood: mood('calm', { O: 22, E: 42, C: 60 }) },
});
/** The same exchange in another mood of hers (a scene's name: sad, happy, close, distant; calm: CHAT itself). */
export const chatIn = (name: string): StandScript => ({ ...CHAT, mood: name === 'calm' ? CHAT.mood : STAND_SCENES[name].mood });
const at = (over: Partial<Dispositions>): Dispositions => ({ shy: 50, clingy: 50, lively: 50, soothable: 50, volatile: 50, restrained: 50, ...over });
/** Two characters for the compare page: made up, nobody's card. */
export const CHARACTERS = Object.freeze({
  neutral: { label: '都是 50', dispositions: at({}) },
  lively: { label: '活泼、黏人', dispositions: at({ lively: 88, clingy: 78, volatile: 70, restrained: 22 }) },
  reserved: { label: '克制、害羞', dispositions: at({ lively: 18, restrained: 88, shy: 80, volatile: 30, clingy: 35 }) },
});
export type CharacterId = keyof typeof CHARACTERS;
