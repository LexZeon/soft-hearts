/**
 * 2026-12-21: what the full-screen senses panel shows for each sense, as the host
 * answers it (electron/unbound/sense-switches.ts), and the plain words for it. Closed words only cross the bridge; the panel never assumes
 * a state: it draws what came back.
 */
import { MIC_DEFAULT_CHANGED } from '../foundation/mic-default-text';
import { SOUND_LOST } from '../foundation/sound-lost-text';
import type { SenseSwitchItem, WatchTogetherLook } from '../senses';

export type SenseRow = 'microphone' | 'camera' | 'screen' | 'audio';
export const SENSE_ROWS: readonly SenseRow[] = Object.freeze(['microphone', 'camera', 'screen', 'audio']);

/** What each row switches, as entering opens it: the camera is both 「姿势识别」 and 「发图片」. The face check has no row (it is under 「声音与感知」). */
export const SENSE_ROW_ITEMS: Readonly<Record<SenseRow, readonly SenseSwitchItem[]>> = Object.freeze({ microphone: ['microphone'], camera: ['camera', 'images'], screen: ['screen'], audio: ['listen'] });
/** The row an item is switched in, null when the panel has none: no text may then send the user there. */
export const senseRowOf = (item: SenseSwitchItem): SenseRow | null => SENSE_ROWS.find(row => SENSE_ROW_ITEMS[row].includes(item)) ?? null;

/** Why it did not open (the row is off), or what is missing while it is on. */
export type SenseWhy = 'needs-component' | 'preparing' | 'unavailable' | 'device' | 'changed' | 'failed'
  | 'held' | 'no-pictures' | 'pictures-only' | 'no-words' | 'no-sound';
export interface SenseSwitchLook {
  row: SenseRow;
  on: boolean;
  /** Off because the user turned it off while she was out: the app does not turn it on again. */
  byYou: boolean;
  why: SenseWhy | null;
  /** Switched on and the device is not open yet (the panel says 正在打开 until it is). Only ever set when true. */
  opening?: true;
}

/** One line under the row: the true reason and what to do. No line for a pair that cannot happen. */
export const SENSE_WHY_LINES: Readonly<Record<SenseRow, Partial<Record<SenseWhy, string>>>> = Object.freeze({
  microphone: {
    'needs-component': '没打开：本机识别组件还没下载。到控制窗口「声音与感知 → 语音输入」点「下载」，好了再点一次。',
    preparing: '没打开：本机识别组件还在下载或安装，好了再点一次。',
    unavailable: '没打开：这台电脑用不了本机识别。到控制窗口「声音与感知 → 语音输入」可以改用兼容接口地址。',
    device: '没打开：这个麦克风用不了（被别的程序占着、没连上，或 Windows 没允许）。换一个来源再点一次。',
    changed: MIC_DEFAULT_CHANGED,
    failed: '没打开。等几秒再点一次；还不行就重启软件。',
  },
  camera: {
    'needs-component': '认姿势没打开：本机识别组件还没下载。到控制窗口的「声音与感知 → 姿态与视线感知」点「下载」。',
    preparing: '认姿势没打开：本机识别组件还在下载或安装，好了再开一次。',
    unavailable: '认姿势没打开：本机识别没能准备好。重启软件再试。',
    device: '没打开：这个摄像头用不了（被别的程序占着、没连上，或 Windows 没允许）。换一个来源再点一次。',
    failed: '没打开。等几秒再点一次；还不行就重启软件。',
    held: '你说了先别看，画面现在不发给她。想让她看，跟她说一声。',
    'no-pictures': '只在这台电脑上认姿势，画面不发给她。关掉再打开，两样一起开。',
    'pictures-only': '她能看到画面，认姿势没开。关掉再打开，两样一起开。',
  },
  screen: {
    device: '没打开：拿不到屏幕画面。换一个来源再点一次。',
    failed: '没打开。等几秒再点一次；还不行就重启软件。',
  },
  // Without the local recognizer the sound still opens (only the rhythm), so that is never why it is off.
  audio: {
    device: '没打开：接不上电脑的声音。换一个来源再点一次。',
    failed: '没打开。等几秒再点一次；还不行就重启软件。',
    'no-words': '只跟着节奏，听不到词：听词要用本机识别。到控制窗口「声音与感知 → 语音输入」下载或选它。',
    'no-sound': SOUND_LOST,
  },
});

/** Why 「和她一起看」 cannot give her the words (known before the click), or that the last click did not open it. */
export type WatchWhy = 'needs-component' | 'preparing' | 'unavailable' | 'not-local' | 'failed';
/** 「和她一起看」 as the panel draws it: the eye button's facts, why the words cannot come, and whether the screen is on only because of it. */
export interface PanelWatchLook extends WatchTogetherLook { why?: WatchWhy | null; broughtScreen?: boolean; listening?: boolean }
/**
 * She already watches along because 「屏幕」 and 「电脑的声音」 (with words) are both on: the watching engine runs on exactly those two
 * (electron/wiring/senses-listen-wiring.ts watchConditions). 和她一起看's own click could then stop nothing, so the row offers none and
 * says where to stop it. Not when this button brought the screen (its off takes the screen off again), nor while the words are lost.
 */
export const watchFollows = (look: PanelWatchLook): boolean => look.seeing && look.listening === true && look.hearing !== 'off' && look.hearing !== 'error' && !look.broughtScreen;
export const WATCH_WHY_LINES: Readonly<Record<WatchWhy, string>> = Object.freeze({
  'needs-component': '台词听不了：本机识别组件还没下载。到控制窗口「声音与感知 → 语音输入」点「下载」，好了再点「打开」。',
  preparing: '台词听不了：本机识别组件还在下载或安装，好了再点「打开」。',
  unavailable: '台词听不了：这台电脑用不了本机识别。',
  'not-local': '台词听不了：听台词要用本机识别，你现在选的是兼容接口地址。到控制窗口「声音与感知 → 语音输入」改选「本机自带识别」，再点「打开」。',
  failed: '没打开。等几秒再点一次；还不行就重启软件。',
});
const WATCH_TEXT = Object.freeze({
  hearing: '在看画面，也在听台词。', starting: '在看画面；台词还没听到，正在准备…', paused: '在看画面；你说话或她朗读时，台词先停一下。',
  lost: '在看画面，但没能听到台词。点「重新接上」再接一次。', screenOnly: '只在看画面，台词没在听。点「打开」也听台词。',
  followed: '上面的「屏幕」和「电脑的声音」开着，她就在跟着看、也听得到台词。想停，关掉其中一项。', dialogueOnly: '在听台词，画面没在看。点「打开」也看画面。',
  screenOff: '屏幕你关掉了。点「打开」会把屏幕和台词一起打开。', off: '点「打开」，她看你的屏幕，也听视频里的台词、读正在播放的标题。',
});
/** She sees the screen and the words are on (whichever switch turned them on) but do not come through: one click connects them again. */
export const watchLost = (look: WatchTogetherLook): boolean => look.seeing && look.hearing === 'error';
/**
 * She is watching along on the two rows above whether or not the words come through (the engine takes pictures while the screen and the words are
 * switched on): the row must not read 关着 while its line says she sees the picture.
 */
export const watchingAlong = (look: PanelWatchLook): boolean => watchFollows(look) || (!look.on && watchLost(look));
/** The line under 「和她一起看」. `screenOffByYou`: the user turned the screen off out here. */
export function watchLine(look: PanelWatchLook, screenOffByYou: boolean): string {
  if (watchLost(look)) return WATCH_TEXT.lost;
  if (!look.on && look.why) return WATCH_WHY_LINES[look.why];
  if (watchFollows(look) && look.hearing === 'hearing') return WATCH_TEXT.followed;
  if (look.seeing) return look.hearing === 'off' ? WATCH_TEXT.screenOnly : look.hearing === 'hearing' ? WATCH_TEXT.hearing : look.hearing === 'paused' ? WATCH_TEXT.paused : WATCH_TEXT.starting;
  return screenOffByYou ? WATCH_TEXT.screenOff : look.dialogue ? WATCH_TEXT.dialogueOnly : WATCH_TEXT.off;
}
export const WATCH_LINES: readonly string[] = [...Object.values(WATCH_TEXT), ...Object.values(WATCH_WHY_LINES)];

const WHYS: readonly SenseWhy[] = ['needs-component', 'preparing', 'unavailable', 'device', 'changed', 'failed', 'held', 'no-pictures', 'pictures-only', 'no-words', 'no-sound'];
export const isSenseRow = (value: unknown): value is SenseRow => SENSE_ROWS.includes(value as SenseRow);
/** The host's answer, checked row by row; null when it is not one (then the panel says it does not know). */
export function parseSenseSwitches(value: unknown): SenseSwitchLook[] | null {
  if (!Array.isArray(value) || value.length !== SENSE_ROWS.length) return null;
  const looks: SenseSwitchLook[] = [];
  for (const entry of value) {
    const v = entry as Partial<SenseSwitchLook> | null;
    if (!v || !isSenseRow(v.row) || typeof v.on !== 'boolean' || typeof v.byYou !== 'boolean' || (v.why !== null && !WHYS.includes(v.why as SenseWhy)) || (v.opening !== undefined && v.opening !== true)) return null;
    looks.push({ row: v.row, on: v.on, byYou: v.byYou, why: v.why as SenseWhy | null, ...(v.opening ? { opening: true as const } : {}) });
  }
  return looks;
}
