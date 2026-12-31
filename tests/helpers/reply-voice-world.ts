// The host side of one reply on its way to her voice (docs/claude/2026-12-21-reading-settled.md): the real handlers of electron/wiring (as
// text, tests/helpers/wiring-source.ts), the real sentence plan, voice styles, reading journal and ledger, around a fake bubble and a fake
// window. What a window does is a call here; the two ways the 20:21:48 reply differs from the others (no sentence end while it streamed, and
// a companion page that is dead) are `deadCompanion` and the text given to `say`.
import ts from 'typescript';
import { WIRING_PRELUDE, wiringFunction, wiringHandler } from './wiring-source';
import { ReplyRhythmHost } from '../../electron/brain/reply-rhythm-host';
import { CompletedReplySpeech } from '../../electron/voice/completed-reply-speech';
import { CompletedPrefixProof } from '../../electron/voice/completed-prefix-proof';
import { BUBBLE_FOLLOW_KNOBS } from '../../shared/voice/bubble-follow/knobs';
import { ReplySpeechStyles } from '../../electron/mood/speech-emotion';

const compiled = ts.transpileModule(WIRING_PRELUDE + '\n' + ['withCompletedPrefixProof', 'cancelCompletedReply', 'cancelReplyStyle', 'noteReadCancel', 'replySurface', 'herOnScreen'].map(name => wiringFunction(name)).join('\n')
  + '\nreturn {' + Object.entries({ next: 'nextReplySpeechSegment', ready: 'acknowledgeReplySpeechReady', cancelled: 'cancelReplySpeech' }).map(([key, name]) => `${key}:(${wiringHandler(name)})`).join(',') + ',cancel:cancelCompletedReply};',
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;

export const flush = async () => { for (let i = 0; i < 25; i++) await Promise.resolve(); };
export const CONTROLS = 8, COMPANION = 7, SCOPE = 'scope';

/** Her bubble: up (its text, '' = "……") or gone (null). */
class Bubble {
  text: string | null = '';
  private readonly proof = new CompletedPrefixProof({ snapshot: () => ({ text: this.text ?? '', revision: 1, ownerCurrent: true, ready: this.text !== null }), following: () => this.text,
    current: () => this.text !== null, waitExact: async () => this.text !== null });
  show(text: string | null): void { this.text = text; this.proof.changed(); }
  followingText(): string | null { return this.text; }
  waitForCompletedPrefix(...args: Parameters<CompletedPrefixProof['wait']>) { return this.proof.wait(...args); }
  isCompletedPrefixCurrent(text: string) { return this.text === text; }
  isPresentationCurrent(text: string) { return this.text === text; }
}

export interface HostCalls {
  next(owner: number, id: string, prior?: number): Promise<{ index: number; text: string } | null>;
  ready(owner: number, id: string): Promise<boolean>;
  cancelled(owner: number, id: string, by?: unknown): void;
  cancel(id?: string, by?: string): boolean;
}

export function replyVoiceWorld(journalExtras: unknown, breath: () => Promise<false> | null = () => null) {
  const plans = new CompletedReplySpeech(undefined, { follow: () => true }), styles = new ReplySpeechStyles(), bubble = new Bubble();
  const sent: Array<[number, string, unknown]> = [], state = { voiceOn: true, scope: SCOPE };
  const win = (id: number, visible: boolean) => ({ webContents: { id, send: (channel: string, value: unknown) => { sent.push([id, channel, value]); }, isDestroyed: () => false, isCrashed: () => false }, isDestroyed: () => false, isVisible: () => visible, isMinimized: () => false });
  const pet = win(COMPANION, true), controls = win(CONTROLS, true); // no-pet-ok: the wiring's own name for the companion window
  const env: Record<string, unknown> = { completedReplySpeech: plans, replySpeechStyles: styles, replyRhythm: new ReplyRhythmHost(), voiceCall: { breath }, petReply: bubble, pet, controls, windows: () => [pet, controls], // no-pet-ok: the wiring's own names
    speechScope: () => state.scope, speechRuntime: { cancelReply() {}, stop() {} }, store: { current: { get voice() { return { enabled: state.voiceOn }; } } }, unbound: { state: 'normal' }, journalExtras,
    broadcast: (channel: string, value: unknown) => { sent.push([0, channel, value]); }, suspendAmbientSpeech() {}, BUBBLE_FOLLOW_KNOBS, windowCancelCause: (by: unknown) => by === null ? undefined : by };
  const host = new Function(...Object.keys(env), compiled)(...Object.values(env)) as HostCalls;
  let fence: object = {};
  return { plans, styles, bubble, sent, state, host, windows: { controls, companion: pet }, // no-pet-ok: the wiring's own name
    fence: () => fence,
    /** The turn is accepted: her voice for it is frozen, and nothing is written yet. */
    accept(id: string, owner = CONTROLS) {
      styles.begin(owner, id, SCOPE); fence = plans.beginCommit(owner, id, SCOPE);
      styles.freeze(owner, id, SCOPE, { primary: 'calm', context: 'neutral' }, { instruction: 'her voice', emotion: 'calm' });
    },
    say(...parts: string[]) { for (const part of parts) plans.append(fence, part); },
    /** What the typed chat does today when the reply is whole. */
    record(id: string, text: string, owner = CONTROLS) { return plans.record(owner, id, SCOPE, text, { prefix: true, fence }); },
  };
}
