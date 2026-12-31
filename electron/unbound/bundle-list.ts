/**
 * What the permission bundle (permission-bundle.ts) is about: its items and the switch of each, the page before she goes out, the lines after it, and the
 * session kept in the profile while she is out. Pure: nothing here turns anything on.
 */
import { ASSISTANT_NAME } from '../../shared/foundation/assistant-name';
import { senseRowOf } from '../../shared/unbound/sense-switches'; // a text sends the user to the panel only for what has a row there
export type BundleItem = 'camera' | 'images' | 'microphone' | 'screen' | 'listen' | 'face';
export const BUNDLE_ITEMS: readonly BundleItem[] = Object.freeze(['camera', 'images', 'microphone', 'screen', 'listen', 'face']);
/** Items whose switch outlives a restart (the others start off with every run). */
export const PERSISTENT_ITEMS: readonly BundleItem[] = Object.freeze(['face']);
/** I-159 A: which items may be turned on again while she is out: the face check only when its components are installed (turning it on otherwise starts a download, the user's own step). */
export function keptOnWhileOut(item: BundleItem, face: FaceReadiness): boolean { return item !== 'face' || face.installed; }
/** Re-opening one item that keeps going off (a missing component, a refusal) is tried this many times in a row, then left for the stay. */
export const REOPEN_TRIES = 3;

/** What the page lists. A different list asks again even after 「以后直接进，不再问」. */
export const BUNDLE_SIGNATURE = 'unbound-bundle-2:camera-pose,camera-images,microphone,screen,listen-music,face-check';

/**
 * The same list while your voice goes to the recognition address you filled in (识别方式「兼容接口地址」): 「以后直接进，不再问」 given while it stayed on
 * this computer does not cover that; one given here covers both.
 */
export const BUNDLE_SIGNATURE_AWAY = `${BUNDLE_SIGNATURE},voice-away`;
/** Whether the saved 「以后直接进，不再问」 covers this entry. */
export const askedBefore = (saved: string | null, voiceAway: boolean): boolean => saved === BUNDLE_SIGNATURE_AWAY || (saved === BUNDLE_SIGNATURE && !voiceAway);

export type BundleFacts = Record<BundleItem, boolean>;
export interface FaceReadiness { supported: boolean; installed: boolean; enrolled: number }

/** The facts the internal channel reads (electron/safety/agent-channel/app-tools.ts PerceptionFacts), at the bundle's levels. */
export function bundleFactsFrom(facts: { cameraPose?: boolean; cameraImages?: boolean; faceCheck?: boolean; microphone: boolean; screen: boolean; systemAudio: { music: boolean; movie: boolean }; systemAudioRhythmOnly?: boolean }): BundleFacts {
  return {
    camera: facts.cameraPose === true, // 「姿势识别」 (local only): what she needs to notice and look at you
    images: facts.cameraImages === true, // 「发图片」: she sees you, pictures go to Claude (a "别看" holds them and leaves this on)
    microphone: facts.microphone === true,
    screen: facts.screen === true,
    listen: facts.systemAudio.music === true || facts.systemAudio.movie === true || facts.systemAudioRhythmOnly === true, // 「和她一起听」, as its own switch reads it (only the rhythm counts as on: decisions 2-17)
    face: facts.faceCheck === true,
  };
}

/**
 * Which of the user's own switches an item is (electron/safety/agent-channel/bridge.ts PerceptionSwitches.set). 和她一起听: on is the
 * music cell, as its own switch does; off is every computer's-sound cell (which also stops the rhythm).
 */
export function bundleSwitch(item: BundleItem, on: boolean): { kind: 'camera_pose' | 'camera_images' | 'microphone' | 'screen' | 'system_audio' | 'face_check'; purposes: ('music' | 'movie')[] } {
  if (item === 'listen') return { kind: 'system_audio', purposes: on ? ['music'] : ['music', 'movie'] };
  return { kind: item === 'camera' ? 'camera_pose' : item === 'images' ? 'camera_images' : item === 'face' ? 'face_check' : item, purposes: [] };
}

/** The face check's view (shared/senses/face-check.ts) → what the bundle needs to know. */
export function faceReadinessFrom(view: { phase: string; enrolled: number } | null | undefined): FaceReadiness {
  if (!view || view.phase === 'unsupported') return { supported: false, installed: false, enrolled: 0 };
  return { supported: true, installed: view.phase === 'idle' || view.phase === 'starting' || view.phase === 'ready', enrolled: Math.max(0, view.enrolled | 0) };
}

// ---- the page -----------------------------------------------------------------------------------------------------------

export interface BundleDialog { title: string; message: string; detail: string; checkbox: string; confirm: string; cancel: string }
type Translate = (text: string, params?: Record<string, string>) => string;
const same: Translate = (text, params = {}) => text.replace(/\{(\w+)\}/g, (marker, name: string) => params[name] ?? marker);

export const BUNDLE_LINES: Readonly<Record<BundleItem, string>> = Object.freeze({
  camera: '摄像头（姿势识别）：看你在不在、有没有看她，她会注意到你、抬头看你。只在这台电脑上识别，画面不离开电脑、不保存；认出来的结果会用一句话告诉她。',
  images: `摄像头（发图片）：她能通过摄像头看到你，看你时画面会发给 ${ASSISTANT_NAME}。只在她出来时开着，回到小窗就恢复成你进来前的样子。`,
  microphone: '麦克风：你可以直接开口跟她说话。你的声音在本机转成文字，录音不保存。',
  screen: '屏幕：她能看看你在做什么。',
  listen: '电脑的声音：和你一起听歌、看剧。',
  face: '认出是不是你：用摄像头在这台电脑上认你的脸，看到不是你时她会知道。它的开关在控制窗口的「声音与感知 → 认出是不是你」里。',
});
/** The microphone's line while 识别方式 is the address the user filled in: the recording leaves this computer. */
export const MICROPHONE_AWAY_LINE = '麦克风：你可以直接开口跟她说话。识别方式是「兼容接口地址」：录音会发到你填的识别服务地址转成文字，应用不保存录音。';
/** Short names, for "these did not open". */
export const BUNDLE_NAMES: Readonly<Record<BundleItem, string>> = Object.freeze({
  camera: '摄像头（姿势识别）', images: '摄像头（发图片）', microphone: '麦克风', screen: '屏幕', listen: '电脑的声音', face: '认出是不是你',
});
export const BUNDLE_COPY = Object.freeze({
  title: '让她出来',
  message: '让她出来，在你的电脑上生活',
  intro: '她会离开桌宠小窗，站到屏幕后面的世界里。为了让她在你的电脑上生活，下面这些会一起打开：',
  on: '（已经开着）',
  faceNotInstalled: '（认脸组件还没下载。这里不会替你下载，这一项先不开；想用的话在控制窗口的「声音与感知 → 认出是不是你」里打开它）',
  faceNotEnrolled: '（你还没登记自己的脸，登记之前它什么都不做）',
  stayedOff: '（你上次关掉了它，这次也先不开；想开的话，她出来后右键点她打开）',
  stayedOffElsewhere: '（你上次关掉了它，这次也先不开；想开的话，到控制窗口的「声音与感知 → 认出是不是你」里打开）',
  introUnsure: '她会离开桌宠小窗，站到屏幕后面的世界里。你以前关掉过哪些，没能读出记录，所以下面写着“这次先不开”的，不会替你打开：',
  unsure: '（你以前关没关掉它，没能读出记录，这次先不开；想开的话，她出来后右键点她打开）',
  unsureElsewhere: '（你以前关没关掉它，没能读出记录，这次先不开；想开的话，到控制窗口的「声音与感知 → 认出是不是你」里打开）',
  restoreUnsure: '开着的，不想开哪一样，右键点她单独关掉，也可以直接跟她说；你关掉的不会自己再打开，下次出来也先不开，直到你再打开。回到小窗时，没动过的恢复成你进来前的样子，你亲手开关过的照你选的。',
  restore: '她在外面时，这些会开着。麦克风、摄像头、屏幕、电脑的声音，不想开哪一样，右键点她单独关掉，也可以直接跟她说；你关掉的不会自己再打开，下次出来也先不开，直到你再打开。回到小窗时，没动过的恢复成你进来前的样子，你亲手开关过的照你选的。',
  untouched: `花钱的语音（百炼）、${ASSISTANT_NAME} 任务执行和密钥不会因为这里打开；你本来开着的朗读，照常用。`,
  back: '随时按 Ctrl+Alt+U、点托盘或控制窗口里的「回到小窗」，她就回来。',
  typing: '想打字：点一下她，或按 Ctrl+Alt+T，她头边会出现输入框；回车发出去，Esc 关掉。',
  checkbox: '以后直接进，不再问',
  confirm: '让她出来',
  cancel: '取消',
  openedNote: '这次打开了：{items}。想关哪一样，右键点她；回小窗后恢复。',
  openedNoteElsewhere: '这次打开了：{items}。想关哪一样，右键点她（「认出是不是你」在控制窗口的「声音与感知 → 认出是不是你」里关）；回小窗后恢复。',
  keptOffNote: '{items}你之前关掉了，这次没有打开。',
  unsureNote: '你以前关掉过哪些，没能读出记录，所以这几样没有替你打开：{items}。想开哪一样，右键点她打开。',
  unsureNoteElsewhere: '你以前关掉过哪些，没能读出记录，所以这几样没有替你打开：{items}。想开哪一样，右键点她打开（「认出是不是你」在控制窗口的「声音与感知 → 认出是不是你」里开）。',
  notOpenedTitle: '她出来了',
  notOpened: '这几样没打开：{items}。可能缺少本机组件，或者还没设置好；可以在控制窗口的「声音与感知」里看看。',
  failedTitle: '她没能出来',
  failedSenses: '这次没有替你打开摄像头、麦克风、屏幕或电脑的声音（它们只在她出来以后才开）；你自己原来开着的，照旧开着。',
});

/**
 * An entry the user confirmed ended before she was out (docs/claude/2026-11-19-unbound-entry-load.md): what happened (the host's
 * reason) and where the senses stand. The bundle only turns on once she is out, so a failed entry has turned nothing on.
 */
export function failedNotice(reason: string | null, translate: Translate = same): { title: string; detail: string } {
  const senses = translate(BUNDLE_COPY.failedSenses);
  return { title: translate(BUNDLE_COPY.failedTitle), detail: reason ? `${translate(reason)}\n\n${senses}` : senses };
}

/** The notice after entering when something did not open (null: everything asked for is on). */
export function notOpenedNotice(outcome: BundleOutcome, translate: Translate = same): { title: string; detail: string } | null {
  if (!outcome.notOpened.length) return null;
  const items = outcome.notOpened.map(item => translate(BUNDLE_NAMES[item])).join(translate('、'));
  return { title: translate(BUNDLE_COPY.notOpenedTitle), detail: translate(BUNDLE_COPY.notOpened, { items }) };
}

/**
 * I-159 D: the one line beside her after entering: what this entry really turned on (the ones that were
 * already on, or did not open, are not named), and what stays off because the user turned it off before. Null when neither. With 「以后直接进，不再问」 ticked there is no page,
 * so this line is how the user finds out.
 */
export function openedNote(outcome: BundleOutcome, translate: Translate = same): string | null {
  const names = (items: BundleItem[]) => items.map(item => translate(BUNDLE_NAMES[item])).join(translate('、'));
  const parts = [outcome.opened.length ? translate(outcome.opened.every(senseRowOf) ? BUNDLE_COPY.openedNote : BUNDLE_COPY.openedNoteElsewhere, { items: names(outcome.opened) }) : '',
    outcome.keptOff.length ? translate(BUNDLE_COPY.keptOffNote, { items: names(outcome.keptOff) }) : '',
    outcome.unsure?.length ? translate(outcome.unsure.every(senseRowOf) ? BUNDLE_COPY.unsureNote : BUNDLE_COPY.unsureNoteElsewhere, { items: names(outcome.unsure) }) : ''].filter(Boolean);
  return parts.length ? parts.join(translate(' ')) : null;
}

/** The page's text from what is on now and where the voice goes. Lines only: no setting is read here. */
export function bundleDialog(facts: BundleFacts | null, face: FaceReadiness, translate: Translate = same, off: readonly BundleItem[] = [], unsure: readonly BundleItem[] = [], voiceAway = false): BundleDialog {
  const lines: string[] = [];
  let unknown = false;
  for (const item of BUNDLE_ITEMS) {
    if (item === 'face' && !face.supported) continue;
    let note = '';
    if (facts?.[item]) note = translate(BUNDLE_COPY.on);
    else if (off.includes(item)) note = translate(senseRowOf(item) ? BUNDLE_COPY.stayedOff : BUNDLE_COPY.stayedOffElsewhere);
    else if (unsure.includes(item)) { note = translate(senseRowOf(item) ? BUNDLE_COPY.unsure : BUNDLE_COPY.unsureElsewhere); unknown = true; }
    else if (item === 'face' && !face.installed) note = translate(BUNDLE_COPY.faceNotInstalled);
    else if (item === 'face' && face.enrolled === 0) note = translate(BUNDLE_COPY.faceNotEnrolled);
    lines.push(`· ${translate(item === 'microphone' && voiceAway ? MICROPHONE_AWAY_LINE : BUNDLE_LINES[item])}${note}`);
  }
  const detail = [translate(unknown ? BUNDLE_COPY.introUnsure : BUNDLE_COPY.intro), '', ...lines, '', translate(unknown ? BUNDLE_COPY.restoreUnsure : BUNDLE_COPY.restore), translate(BUNDLE_COPY.untouched), translate(BUNDLE_COPY.typing), translate(BUNDLE_COPY.back)].join('\n');
  return { title: translate(BUNDLE_COPY.title), message: translate(BUNDLE_COPY.message), detail, checkbox: translate(BUNDLE_COPY.checkbox),
    confirm: translate(BUNDLE_COPY.confirm), cancel: translate(BUNDLE_COPY.cancel) };
}

// ---- the session ----------------------------------------------------------------------------------------------------------

/** Saved while she is out (profile file, electron/unbound/entry-store.ts): enough to put things back after a crash. */
export interface BundleSession {
  signature: string;
  /** Items that were off and were turned on by the bundle. */
  attempted: BundleItem[];
  /** Each attempted item's value right after turning on (false: it did not open). */
  baseline: Partial<Record<BundleItem, boolean>>;
  /** Items the user switched by hand while she was out: they keep what the user chose. */
  touched: BundleItem[];
}

export const isBundleItem = (value: unknown): value is BundleItem => typeof value === 'string' && (BUNDLE_ITEMS as readonly string[]).includes(value);
/** A saved session, checked (closed shape; anything else counts as none). */
export function parseBundleSession(value: unknown): BundleSession | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).sort().join() !== 'attempted,baseline,signature,touched') return null;
  if (typeof v.signature !== 'string' || v.signature.length > 200) return null;
  if (!Array.isArray(v.attempted) || !v.attempted.every(isBundleItem) || !Array.isArray(v.touched) || !v.touched.every(isBundleItem)) return null;
  if (!v.baseline || typeof v.baseline !== 'object' || Array.isArray(v.baseline)) return null;
  const baseline: Partial<Record<BundleItem, boolean>> = {};
  for (const [key, flag] of Object.entries(v.baseline as Record<string, unknown>)) {
    if (!isBundleItem(key) || typeof flag !== 'boolean') return null;
    baseline[key] = flag;
  }
  return { signature: v.signature, attempted: [...new Set(v.attempted)], baseline, touched: [...new Set(v.touched)] };
}

export interface BundleOutcome {
  alreadyOn: BundleItem[];
  opened: BundleItem[];
  /** Tried, still off (a missing component, the recognizer not set up…). */
  notOpened: BundleItem[];
  /** Not tried (the face check without its components). */
  skipped: BundleItem[];
  /** Not turned on because the user turned it off while she was out, this time or before. */
  keptOff: BundleItem[];
  /** Not turned on because it is not known whether the user had turned it off (absent: none). */
  unsure?: BundleItem[];
}
