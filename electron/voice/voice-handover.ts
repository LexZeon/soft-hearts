/**
 * A character switch during a call (I-298, 换人物照旧不挂). The call goes
 * on, so VoiceChatHost opens a new capture for the new character at once; this file keeps the two things that need care around it:
 *
 * - `hold` / `arrived`: how long the switch is still going on (her model may take seconds to load). What the user says meanwhile is
 *   recognized as usual, but nothing is handed to anybody before the switch has settled.
 * - the captures she left (`leave`): words said before the switch were for the one who was there. They are never given to the new one and
 *   never lost: their recognition ends normally and the words go back to the user as a draft in the input box, told once the switch has
 *   settled (the windows clear their chat while it goes on).
 *
 * The microphone is not touched here. Hanging up forgets every left capture at once (`forget`): its audio is dropped unheard.
 * Electron-free; tests/call-character-switch.test.ts.
 */
import { runMs } from '../../shared/foundation/run-clock';
import type { VoicePcmReceipt, VoicePcmSubmission } from '../../shared/voice/voice-segments';
import { VOICE_OPEN_WAIT_MS } from '../../shared/voice/voice-segments';
import { validateWav } from '../senses';
import type { UtteranceGatePorts } from './utterance-gate';
import type { VoiceAppCapture } from './voice-chat-host-ports';

/** What was sounding when she was left: her echo in a clip from before is judged by it. */
export interface HerVoiceThen { voice: boolean; text: string }
interface Left { capture: VoiceAppCapture; her: HerVoiceThen; gone: AbortController; clips: number }
/** The user's sentence going on at the switch: at most four 15-second pieces are still taken for the one she left. */
const MAX_LATE_CLIPS = 4, MAX_LEFT = 4, MAX_DRAFT = 4000, SLOT_POLL_MS = 120;

export interface VoiceHandoverPorts {
  /** The switch has settled: the capture that waited for her is bound to her now. */
  arrive(): void;
  /** The words said before a switch, all so far, for the input box. */
  draft(capture: VoiceAppCapture, text: string): void;
  /** Recognizes one clip of a left capture (through every check a clip gets); '' when it held no words of the user. */
  hear(capture: VoiceAppCapture, wav: ArrayBuffer, signal: AbortSignal): Promise<string>;
  /** Such a clip could not be recognized: say so. */
  unheard(capture: VoiceAppCapture): void;
}

export class VoiceHandover {
  private holds = 0;
  private readonly waiting = new Set<() => void>();
  private readonly left = new Map<string, Left>();
  private readonly said = new Map<string, { capture: VoiceAppCapture; text: string; told: string }>();
  private last: Promise<void> | null = null;
  constructor(private readonly ports: VoiceHandoverPorts) {}

  /** A switch is going on. */
  get switching(): boolean { return this.holds > 0; }
  /** Recognition of left clips still going on: the next clip waits for it (one recognizer). */
  get busy(): Promise<void> | null { return this.last; }

  /** A switch begins; the returned call says it has settled (once). Switches inside one another settle together. */
  hold(): () => void {
    this.holds++;
    let open = true;
    return () => {
      if (!open) return;
      open = false;
      if (--this.holds) return;
      try { this.ports.arrive(); } finally {
        for (const id of [...this.said.keys()]) this.tell(id);
        for (const go of [...this.waiting]) go();
      }
    };
  }

  /** Resolves once no switch is going on; rejects when `signal` aborts first (the user hung up, or she was left as well). */
  arrived(signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      const done = () => { this.waiting.delete(go); signal.removeEventListener('abort', stop); };
      const go = () => { if (!this.switching) { done(); resolve(); } }, stop = () => { done(); reject(signal.reason); };
      this.waiting.add(go); signal.addEventListener('abort', stop, { once: true });
      if (signal.aborted) stop(); else go();
    });
  }

  /** The first turn after a switch waits while another reply is still running (hers is stopping; someone else on stage may be talking). */
  async slot(take: () => boolean, signal: AbortSignal, waitMs = VOICE_OPEN_WAIT_MS): Promise<boolean> {
    for (const until = runMs() + waitMs; !signal.aborted; await new Promise(resolve => setTimeout(resolve, SLOT_POLL_MS))) {
      if (take()) return true;
      if (runMs() > until) return false;
    }
    throw signal.reason;
  }

  /** `capture` belongs to the character who was there: `current` is its clip being recognized now, `waiting` the clips behind it. */
  leave(capture: VoiceAppCapture, her: HerVoiceThen, current: Promise<unknown> | null, waiting: readonly ArrayBuffer[]): void {
    const entry: Left = { capture, her, gone: new AbortController(), clips: 0 };
    this.left.set(capture.binding.captureSessionId, entry);
    while (this.left.size > MAX_LEFT) this.drop(this.left.keys().next().value!);
    if (current) this.queue(() => current.then(() => {}, () => {}));
    for (const wav of waiting) this.hear(entry, wav);
  }
  /** The signal of a left capture (aborted when it is forgotten) and what was sounding then; undefined for any other capture. */
  of(capture: VoiceAppCapture): { signal: AbortSignal; her: HerVoiceThen } | undefined {
    const entry = this.left.get(capture.binding.captureSessionId);
    return entry?.capture === capture ? { signal: entry.gone.signal, her: entry.her } : undefined;
  }
  /** This window's capture was left by a switch: its messages may still arrive. */
  isLeft(sender: number, captureSessionId: unknown): boolean {
    return typeof captureSessionId === 'string' && this.left.get(captureSessionId)?.capture.sender === sender;
  }
  /** The rest of the sentence that was going on at the switch, from the window. */
  submit(sender: number, value: VoicePcmSubmission): VoicePcmReceipt {
    const entry = this.left.get(value.captureSessionId);
    if (!entry || entry.capture.sender !== sender) return { state: 'rejected', reason: 'wrong-scope' };
    let wav: ArrayBuffer;
    try { wav = validateWav(value.wav).slice(0); } catch { return { state: 'rejected', reason: 'invalid-audio' }; }
    if (wav.byteLength > 480044) return { state: 'rejected', reason: 'invalid-audio' };
    if (++entry.clips > MAX_LATE_CLIPS) return { state: 'rejected', reason: 'overflow' };
    if (!value.onWay || value.onWay.sure === true || value.onWay.over === true || value.onWay.beside === true) this.hear(entry, wav); // (else it may be the voice of the one who left)
    return { state: 'queued', groupId: 'left', segmentId: 'left', captureSeq: value.captureSeq };
  }
  /** Words of a left capture: kept for the draft, told now unless the switch is still going on. */
  heard(capture: VoiceAppCapture, text: string): void {
    const id = capture.binding.captureSessionId, clean = text.trim();
    if (!clean) return;
    const said = this.said.get(id) ?? { capture, text: '', told: '' };
    said.text = (said.text ? said.text + '\n' + clean : clean).slice(0, MAX_DRAFT);
    this.said.set(id, said);
    if (!this.switching) this.tell(id);
  }
  /** Hung up (or the microphone closed): what was not recognized yet is dropped at once; words already recognized stay the user's. */
  forget(): void { for (const id of [...this.left.keys()]) this.drop(id); }

  private tell(id: string): void {
    const said = this.said.get(id);
    if (!said || said.told === said.text) return;
    said.told = said.text;
    if (!this.left.has(id)) this.said.delete(id);
    this.ports.draft(said.capture, said.text);
  }
  private drop(id: string): void {
    this.left.get(id)?.gone.abort(); this.left.delete(id);
    const said = this.said.get(id);
    if (said && said.told === said.text) this.said.delete(id);
  }
  private hear(entry: Left, wav: ArrayBuffer): void {
    this.queue(async () => {
      if (entry.gone.signal.aborted) return;
      try { const text = await this.ports.hear(entry.capture, wav, entry.gone.signal); if (!entry.gone.signal.aborted) this.heard(entry.capture, text); }
      catch { if (!entry.gone.signal.aborted) this.ports.unheard(entry.capture); }
    });
  }
  private queue(work: () => Promise<void>): void {
    const mine: Promise<void> = (this.last ?? Promise.resolve()).then(work).catch(() => {}).then(() => { if (this.last === mine) this.last = null; });
    this.last = mine;
  }
}

/** The interruption gate for a clip said before the switch: an echo of either voice is none of the user's words; it neither interrupts nor counts for the one who is there now. */
export function leftGate(gate: UtteranceGatePorts, her: HerVoiceThen): UtteranceGatePorts {
  const now = herVoiceNow(gate);
  return { herVoice: () => her.voice || now.voice, herText: () => (now.voice && now.text ? her.text + '\n' + now.text : her.text), ...(gate.continuous ? { continuous: owner => gate.continuous!(owner) } : {}), ...(gate.knobs ? { knobs: gate.knobs } : {}) };
}
export function herVoiceNow(gate: UtteranceGatePorts | undefined): HerVoiceThen {
  try { return { voice: gate?.herVoice?.() === true, text: gate?.herText?.() ?? '' }; } catch { return { voice: false, text: '' }; }
}
