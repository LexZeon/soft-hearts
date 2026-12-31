// no-pet-ok-file: the companion window's existing names in the wiring's needs, the reply window's class and the ports
/**
 * She reads a reply while the user goes to the full screen or back (docs/claude/2026-12-26-night-readon.md): the real full-screen host, the real
 * small bubble's window class, the real reading plan, and the wiring's own text for the change of mode, the hide step and the two reading
 * handlers. Only Electron's windows are fake. Used by tests/read-on-across-full-screen.test.ts and by the compare page's timeline.
 * Reads as text: 'electron/wiring/voice-wiring.ts', 'electron/wiring/unbound-wiring.ts', 'electron/wiring/stage-cleanup-wiring.ts'.
 */
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';
import ts from 'typescript';
import type { UnboundWindowLike } from '../../electron/unbound/host';
import { companionHiddenStep } from '../../electron/stage/companion-hidden';
import { ReplySpeechStyles } from '../../electron/mood/speech-emotion';
import { CompletedReplySpeech } from '../../electron/voice/completed-reply-speech';
import { SpeechPlaybackActivity } from '../../electron/voice/speech-playback-activity';
import { setEarlyOn } from '../../shared/foundation/early-features';
import type { PetReplyUpdate } from '../../shared/foundation/pet-reply';
import { herHere, minimizedAway, windowPresenceFacts } from '../../shared/foundation/step-away';
import { UNBOUND_REQUESTS, type UnboundState } from '../../shared/unbound/scene';
import { BUBBLE_FOLLOW_KNOBS } from '../../shared/voice/bubble-follow/knobs';
import { connectReadOn, readingGoesOn, readingLeavesHome, readingMayMove } from '../../electron/wiring/read-on-wiring';
import { hostRig, settle } from './unbound-host-rig';
import { WIRING_PRELUDE, wiringFunction, wiringHandler, wiringNodes, wiringOption } from './wiring-source';

const CONTROLS = 8, COMPANION = 100;
const evaluable = (body: string) => ts.transpileModule(body, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
/** 声音's part of it: the plan's own functions and handlers, and what it connects for the switch. */
const voicePart = () => evaluable(WIRING_PRELUDE + '\n'
  + ['withCompletedPrefixProof', 'canBeginSpeechPlaybackActivity', 'replySurface', 'herHereNow', 'heldLineSpeakable', 'noteReadCancel', 'cancelCompletedReply', 'cancelReplyStyle'].map(name => wiringFunction(name)).join('\n')
  + '\n' + wiringNodes((node): node is ts.CallExpression => ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'connectReadOn').map(row => row.node.getText(row.ast) + ';').join('\n')
  + '\nreturn { next: (' + wiringHandler('nextReplySpeechSegment') + '), begin: (' + wiringHandler('beginSpeechPlaybackActivity') + '), end: (' + wiringHandler('endSpeechPlaybackActivity') + '), cancelCompletedReply };');
/** Unbound's step at each change of the mode, and 舞台's step when her small window is hidden: each in its own file, so in its own scope. */
const modePart = () => evaluable('return (' + wiringOption('unbound', 'modeChanged') + ');');
const hidePart = () => evaluable(wiringFunction('petHidden') + '\nreturn petHidden;');
const run = <T>(body: string, scope: Record<string, unknown>): T => new Function(...Object.keys(scope), body)(...Object.values(scope)) as T;

class FakeWindow extends EventEmitter {
  static next = COMPANION;
  visible = false; destroyed = false; url = ''; bounds = { x: 1100, y: 330, width: 400, height: 560 };
  readonly parent: FakeWindow | null; said: (channel: string) => void = () => {};
  readonly webContents: EventEmitter & Record<string, unknown> & { id: number };
  constructor(options?: { parent?: FakeWindow }) {
    super(); this.parent = options?.parent ?? null;
    this.webContents = Object.assign(new EventEmitter(), { id: FakeWindow.next++, mainFrame: { url: '', executeJavaScript: () => Promise.resolve(0) }, getURL: () => this.url, isDestroyed: () => this.destroyed,
      isCrashed: () => false, isDevToolsOpened: () => false, forcefullyCrashRenderer() {}, focus() {}, send: (channel: string) => { this.said(channel); }, setWindowOpenHandler() {} }) as unknown as typeof this.webContents;
  }
  isDestroyed() { return this.destroyed; } isVisible() { return this.visible; } isMinimized() { return false; } getOpacity() { return 1; } getParentWindow() { return this.parent; }
  isAlwaysOnTop() { return false; } setAlwaysOnTop() {} getBounds() { return { ...this.bounds }; } setBounds(value: typeof this.bounds) { this.bounds = { ...value }; } setIgnoreMouseEvents() {}
  loadURL(url: string) { this.url = url; (this.webContents.mainFrame as { url: string }).url = url; return Promise.resolve().then(() => { this.webContents.emit('did-finish-load'); }); }
  loadFile(file: string) { return this.loadURL(file); }
  showInactive() { this.visible = true; this.emit('show'); } show() { this.showInactive(); } focus() {}
  hide() { const was = this.visible; this.visible = false; if (was) this.emit('hide'); }
  destroy() { if (this.destroyed) return; this.destroyed = true; this.visible = false; this.emit('closed'); }
}
interface SmallBubble { update(value: PetReplyUpdate): unknown; dispose(): void; sync(): void; readonly words?: string; setLeaving?(leaving: () => boolean): void; followingText(): string | null }
function smallBubbleClass(): new (owner: unknown, linger: () => number) => SmallBubble {
  const filename = new URL('../../electron/brain/reply-window.ts', import.meta.url), localRequire = createRequire(filename), module = { exports: {} as Record<string, unknown> };
  const electron = { BrowserWindow: FakeWindow, ipcMain: Object.assign(new EventEmitter(), { handle() {}, removeHandler() {} }), screen: { getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1536, height: 912 } }) } };
  const code = transformSync(readFileSync(filename, 'utf8'), { loader: 'ts', format: 'cjs', target: 'es2022' }).code;
  new Function('require', 'module', 'exports', '__dirname', code)((name: string) => name === 'electron' ? electron : localRequire(name), module, module.exports, path.dirname(fileURLToPath(filename)));
  return module.exports.PetReplyWindow as new (owner: unknown, linger: () => number) => SmallBubble;
}

export interface ReadOnWorldOptions {
  on: boolean;
  /** Which window reads: her small window (typed there) or the chat page. */
  reader?: 'companion' | 'controls';
  /** Her bubble shows each sentence as it sounds (the shipped way). */
  follow?: boolean;
  /** Reading aloud is switched off in settings (a plan of her reply is made all the same). */
  voiceOff?: boolean;
}
export type ReadOnWorld = Awaited<ReturnType<typeof readOnWorld>>;

export async function readOnWorld(options: ReadOnWorldOptions) {
  setEarlyOn(options.on ? ['read-on'] : []);
  const ID = 'reply', id = options.reader === 'controls' ? CONTROLS : -1;
  const companion = new FakeWindow(), controls = { webContents: { id: CONTROLS, send() {} }, isVisible: () => true, isMinimized: () => false, isDestroyed: () => false };
  companion.visible = true;
  const owner = id === CONTROLS ? CONTROLS : companion.webContents.id;
  const plans = new CompletedReplySpeech(undefined, { follow: () => options.follow !== false }), activity = new SpeechPlaybackActivity(), styles = new ReplySpeechStyles();
  activity.setScope('scope');
  const small = new (smallBubbleClass())(companion, () => 8_000), cancelled: string[] = [], mouth: boolean[] = [], call = { on: false }, modes: UnboundState[] = [];
  let host!: ReturnType<typeof hostRig>['host'], modeChanged!: (state: UnboundState) => void;
  type Wired = {
    next(owner: number, id: string, prior?: number): Promise<{ index: number; text: string; visibleText: string } | null>; begin(owner: number, id: string): Promise<string | null>; end(owner: number, id: string, lease: string): void;
    cancelCompletedReply(id?: string, by?: string): boolean };
  const rig = hostRig({ pet: () => companion as unknown as UnboundWindowLike as never, restored: () => small.sync(), modeChanged: state => { modes.push(state); modeChanged(state); } });
  host = rig.host;
  const speaking = host.speaking.bind(host); host.speaking = on => { mouth.push(on); speaking(on); };
  const wired = run<Wired>(voicePart(), { completedReplySpeech: plans, speechPlaybackActivity: activity, petReply: small, pet: companion, controls, unbound: host, windows: () => [companion, controls],
    store: { current: { voice: { enabled: !options.voiceOff } } }, speechScope: () => 'scope', replyRhythm: { withGap: <T>(piece: T) => piece }, voiceCall: Object.assign(call, { breath: () => null }), lastVisionSpeech: null, visionPresentation: null, lastAmbientSpeech: null,
    journalExtras: { reading: { unread() {} }, readCancel: { note: (by: string) => { cancelled.push(by); } } }, replySpeechStyles: styles, speechRuntime: { busy: false, cancelReply() {} }, syncFatigueActivity() {}, suspendAmbientSpeech() {}, broadcast() {},
    herHere, minimizedAway, windowPresenceFacts, BUBBLE_FOLLOW_KNOBS, connectReadOn, readingMayMove });
  const shared = { republishPetVisibility() {}, cancelProactiveVision() {}, cancelCompletedReply: wired.cancelCompletedReply };
  modeChanged = run(modePart(), { needs: () => shared, unbound: host, readingGoesOn, awakeFollows() {}, modeListeners: [], updateTray() {}, unboundEntry: null, unboundTyping: null, unboundCards: null, gamesPorts: null });
  const petHidden = run<(win: unknown, owner: 'pet', id: number) => void>(hidePart(), { companionHiddenStep, readingLeavesHome, cancelCompletedReply: (by: string) => { wired.cancelCompletedReply(undefined, by); },
    onScreen: () => true, stopSystemAudio() {}, petPointerInput: { reset() {} }, watchContinuity: null });
  small.setLeaving?.(readingLeavesHome);
  companion.on('hide', () => petHidden(companion, 'pet', companion.webContents.id));
  host.bubbleHold.connect({ follows: reply => plans.follows(reply), segmentEnd: (reply, index) => plans.segmentEnd(reply, index) });

  let fence: ReturnType<CompletedReplySpeech['beginCommit']> | null = null, written = '', whole = false, drawn = 0, count = 0, face = true;
  /** The user's message was taken: her reply is on its way. */
  const think = () => {
    fence ??= plans.beginCommit(owner, ID, 'scope');
    styles.begin(owner, ID, 'scope'); styles.complete(owner, ID, 'scope', { primary: 'calm', context: 'neutral' }, { instruction: 'calm', emotion: 'calm' });
  };
  /** The small window's page: it goes on filling its bubble while she is out (src/stage/PetUI.ts, told it is visible). */
  const page = () => small.update(!drawn ? { state: 'waiting', anchor: { x: 200, y: 210, radius: 110, visible: face } } : { text: written.slice(0, drawn), state: whole && drawn >= written.length ? 'complete' : 'streaming', anchor: { x: 200, y: 210, radius: 110, visible: face } });
  // A reading that was cancelled: the page shows the rest of the words at once (src/brain/reply-voice-cap.ts).
  companion.said = channel => { if (channel === 'desk:reply-speech-cancelled') { drawn = written.length; if (companion.visible) page(); } };
  const out = () => host.state === 'unbound';
  return {
    plans, styles, call, cancelled, modes, mouth, host, companion, small, wired, activity, settle,
    think,
    /** Her words arrive. */
    write(text: string, done = false) {
      if (!fence) think();
      written += text; plans.append(fence!, text); host.stream({ id: ID, kind: 'chat', type: 'delta', text });
      if (done) { whole = true; plans.record(owner, ID, 'scope', written, { prefix: true, fence: fence! }); host.stream({ id: ID, kind: 'chat', type: 'done', text: '' }); }
      if (options.follow === false) drawn = written.length;
      page();
    },
    /** The reading window asks for the next sentence; it is given one only when her bubble may carry it. */
    ask: (prior?: number) => wired.next(owner, ID, prior).catch((error: { publicMessage?: string }) => { if (error.publicMessage === '这轮角色语音已结束或尚未就绪。') return null; throw error; }), // a reading that was ended
    /** Her face goes out of the small window's picture, or is back: its bubble shows only at her face. */
    face(visible: boolean) { face = visible; page(); },
    /** That sentence starts to sound: the bubble she is at shows it. */
    async sound(index: number): Promise<{ stop(): void } | null> {
      const play = `p${++count}`, lease = await wired.begin(owner, play);
      if (typeof lease !== 'string') return null;
      host.speaking(true); plans.noteHeard(ID, index, 'start'); host.bubbleHold.heard(ID, index, 'start');
      drawn = Math.max(drawn, plans.segmentEnd(ID, index) ?? 0); page();
      return { stop: () => { host.speaking(false); wired.end(owner, play, lease); plans.noteHeard(ID, index, 'end'); host.bubbleHold.heard(ID, index, 'end'); } };
    },
    /** Into the full screen: her page there says she is on screen (or that she cannot come: `ok` false). */
    async enter(ok = true) {
      host.enter(); await settle();
      const answer = () => rig.handlers.get(UNBOUND_REQUESTS.ready)!(rig.windows.at(-1)!.event(), ok ? { ok: true, modelHeightM: 1.6, halfWidthM: 0.3 } : { ok: false, error: 'no page' });
      if (await answer()) await answer(); // told to stand elsewhere: she does, and says so again
      await settle();
      if (host.state !== (ok ? 'unbound' : 'normal')) throw new Error(`the full screen is ${host.state}`);
    },
    async exit() { host.exit(); await settle(); },
    /** What the bubble she is at shows: '' is "……", null is no bubble. */
    shows: () => out() ? host.readAloud.currentId === ID ? host.readAloud.textOf(ID) : null : small.followingText(),
    dispose() { host.quit(); small.dispose(); activity.dispose(); setEarlyOn([]); },
  };
}
