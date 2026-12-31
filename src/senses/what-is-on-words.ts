// The control window's words for what is on (the header's dot, the 「…」 menu, the privacy card, the home page's 感知 card), all from one list:
// shared/senses/what-is-on.ts (2026-12-30, docs/claude/2026-12-30-says-true.md). Each table is over every kind there is, so a new one has to be named here.
import { SOUND_LOST } from '../../shared/foundation/sound-lost-text';
import { soundLost, whatIsOn, type TakenIn, type WhatIsOnFacts } from '../../shared/senses/what-is-on';
import { uiText, uiTemplate } from '../foundation/ui-language';
import { CAMERA_LOCKED } from './CameraSharingPanel';

/** The short names the home card lists (the camera's two uses are one thing to the user there). */
export const SENSE_NAMES: Readonly<Record<TakenIn, string>> = Object.freeze({ microphone: '麦克风', screen: '屏幕', cameraImages: '摄像头', cameraPose: '摄像头', systemAudio: '电脑的声音' });
export function senseNames(on: readonly TakenIn[]): string[] { return [...new Set(on.map(kind => uiText(SENSE_NAMES[kind])))]; }
/** The home card's line. With nothing on it names every sense it speaks for. `lost`: the computer's sound is on but not heard (soundLost). */
export function senseCardLine(on: readonly TakenIn[], lost = false): string {
  if (lost) { const rest = on.filter(kind => kind !== 'systemAudio'); return rest.length ? `${senseCardLine(rest)} · ${uiText(SOUND_LOST)}` : uiText(SOUND_LOST); }
  return on.length ? uiTemplate`开着：${senseNames(on).join(uiText('、'))}` : uiText('麦克风、屏幕、摄像头、电脑的声音都关着');
}

/** One part of the header's line per kind; '' when another kind already says it (the camera's two uses are one part). */
const PARTS: Readonly<Record<TakenIn, (facts: WhatIsOnFacts, on: readonly TakenIn[]) => string>> = {
  microphone: facts => facts.runtime?.voiceInput === true ? uiText('语音输入') : uiText('麦克风'),
  screen: () => uiText('屏幕共享'),
  cameraImages: (facts, on) => camera(facts, on.includes('cameraPose') ? '摄像头发图片 + 姿势识别' : '摄像头发图片'),
  cameraPose: (facts, on) => on.includes('cameraImages') ? '' : camera(facts, '摄像头感知'),
  systemAudio: () => uiText('电脑的声音'),
};
const camera = (facts: WhatIsOnFacts, words: string) => uiText(words) + (facts.runtime?.locked === true ? uiTemplate`（${uiText(CAMERA_LOCKED)}）` : '');

export interface WhatIsOnWords {
  on: TakenIn[];
  /** The header's dot and the 「…」 menu. */
  line: string;
  /** The privacy card: what the pictures do, then whatever else is on. */
  card: string;
}
export function whatIsOnWords(facts: WhatIsOnFacts): WhatIsOnWords {
  const on = whatIsOn(facts), lost = soundLost(facts), told = lost ? on.filter(kind => kind !== 'systemAudio') : on, parts = told.map(kind => PARTS[kind](facts, on)).filter(Boolean);
  const and = (words: string) => lost ? [words, uiText(SOUND_LOST)].filter(Boolean).join(' · ') : words; // on but not heard: its own sentence, after what is
  const locked = facts.runtime?.locked === true, camera = on.includes('cameraImages') || on.includes('cameraPose');
  const pictures = on.includes('screen') ? uiText('屏幕共享已开启 · 你和她说话时带一张很小的屏幕图，叫她看或她想看清时发清楚的一张')
    : camera && locked ? uiText(CAMERA_LOCKED)
    : on.includes('cameraImages') ? uiText('摄像头发图片已开启 · 你和她说话时带一张很小的图，叫她看或她想看清时发清楚的一张')
    : camera ? uiText('摄像头感知开启中 · 画面只在本机处理，不保存、不上传') : uiText('屏幕与摄像头：共享关闭');
  // The first sentence is about pictures; with the screen shared it does not name the camera, so that is said after it too.
  const rest = told.filter(kind => kind === 'microphone' || kind === 'systemAudio' || (kind !== 'screen' && on.includes('screen'))).map(kind => PARTS[kind](facts, on)).filter(Boolean);
  return { on, line: and(parts.length ? uiTemplate`${parts.join(' · ')}已开启` : lost ? '' : uiText('输入与共享已关闭')), card: and(rest.length ? `${pictures} · ${uiTemplate`另外开着：${rest.join(uiText('、'))}`}` : pictures) };
}
