/**
 * One microphone clip on its way to words (moved from electron/voice/voice-chat-host.ts on 2026-12-21, its 40 KB limit): the voiceprint
 * check, recognition, her name while she only listens for it, the interruption gate, the clip's tone. Returns the user's words, or ''.
 * A clip said before a character switch (`left`, electron/voice/voice-handover.ts) goes through the same checks, but nothing of it counts
 * for the one who is there now, and the pipeline giving it up does not stop its recognition; hanging up does.
 */
import type { StageSentence } from './spoken-to-stage';
import type { UserTone } from '../../shared/senses';
import type { VoiceConversationPayload } from '../../shared/voice/voice-conversation';
import { wavSamples } from '../senses';
import { gateClip } from './utterance-gate';
import { unmarked, type OnWayClip } from './voice-call/add-on';
import { mayBeHers } from './voice-segment-runtime';
import { INTERRUPT_KNOBS } from '../../shared/behaviors/interrupt/knobs';
import type { VoiceAppCapture, VoiceChatHostPorts } from './voice-chat-host-ports';
import type { GateVerdict } from '../../shared/behaviors/interrupt/judge';
import { leftGate, type HerVoiceThen } from './voice-handover';
import { shortNod } from '../../shared/behaviors/call-listen/nod';

/** Taken for the user's by its loudness, and yet word for word how she begins, three characters or more: her voice comes through here that loud. */
const provedHers = (way: OnWayClip | null, verdict: GateVerdict): boolean => !!way?.sure && !way.alone && verdict.chars >= INTERRUPT_KNOBS.minChars && (verdict.match ?? 0) >= INTERRUPT_KNOBS.echoMatchRatio;
/** Words, as opposed to the punctuation-only text a recognizer returns for noise. */
const HAS_WORDS = /[\p{L}\p{N}]/u;

/** A key of its own for each sentence given back: the window reads one key's text as growing (src/voice/VoiceDraftInput.ts). */
let unsent = 0;
const unsentKey = () => `unsent-${++unsent}`;

export interface HearClipNeeds {
  ports: Pick<VoiceChatHostPorts, 'screen' | 'transcribe' | 'wake' | 'gate' | 'toneOf' | 'unheard' | 'addOn'>;
  /** Settled as the clip was sent: it is someone else's on stage (./spoken-to-stage.ts). */
  stage?: StageSentence | null;
  /** The clip's capture is the open one. */
  current(): boolean;
  /** The clip's capture was left by a character switch. */
  left(): { signal: AbortSignal; her: HerVoiceThen } | undefined;
  event(event: VoiceConversationPayload): void;
  tone(tone: UserTone | null): void;
}

/**
 * The window's word that her voice may be in a clip, made at the host's own door: whoever hands clips in cannot leave it out (left out, her echo is an
 * ordinary line of the user's). Null: an ordinary clip. Anything unreadable: not sure.
 */
export function markClip(ports: Pick<VoiceChatHostPorts, 'gate' | 'addOn'>, said: unknown): OnWayClip | null {
  if (said === undefined || said === null) return null;
  let hers = '', lines = '';
  try { hers = ports.gate?.herText?.() ?? ''; lines = ports.gate?.herLines?.() ?? ''; } catch { /* the sound alone tells */ }
  return { ...(ports.addOn?.mark?.(said, hers) ?? unmarked(said, hers)), ...(lines ? { herLines: lines } : {}) };
}

export function hearClip(needs: HearClipNeeds, capture: VoiceAppCapture, wav: ArrayBuffer, outer: AbortSignal, /** Begun as her voice began (./voice-call/add-on.ts). */ mark: OnWayClip | null = null): Promise<string> {
  const way = mark?.beside ? null : mark; // an ordinary clip but for its words, which may be hers
  const { ports, current, left } = needs, live = () => current() || !!left();
  // It is only heard for the call it was said in: hung up, or nothing sure left behind at a character switch, and it is let go unheard.
  const over = (): boolean => { try { return !!way && (left() ? mayBeHers(way) : !!ports.addOn?.stands && ports.addOn.stands(way, capture.owner) !== true); } catch { return true; } };
  if (over()) return Promise.resolve('');
  if (!left()) try { ports.addOn?.clip?.(way); } catch { /* the window's own wait ends it */ }
  const clip = new AbortController(), signal = clip.signal;
  const stop = () => { const kept = left()?.signal; if (kept && !kept.aborted) kept.addEventListener('abort', () => clip.abort(), { once: true }); else clip.abort(); };
  outer.addEventListener('abort', stop, { once: true }); if (outer.aborted) stop();
  const screened = ports.screen ? ports.screen(capture.owner, wav).catch(() => 'pass' as const) : Promise.resolve('pass' as const);
  // I-250: someone else's sentence is over: she need not wait for a verdict that never comes (「打电话时更会听」 off: nothing is told, as before).
  const notYours = () => { try { if (current() && !signal.aborted && (mark?.talk || ports.gate?.attentive?.(capture.owner))) needs.event({ type: 'held', other: true }); } catch { /* she goes on by herself */ } return ''; };
  const recognized = screened.then(verdict => verdict !== 'pass' ? notYours() : ports.transcribe(capture.owner, wav, signal, live).then(async heard => {
    // Unbound v1 step 3: listening for her name (no call on): words without it are dropped here, before anything shows them.
    // (A clip with no words is dropped quietly too: no "在听但不出字" note while she only listens for her name.)
    if (ports.wake && !await ports.wake(capture.owner, heard).catch(() => false)) return '';
    if (over()) return '';
    let text = heard;
    const before = left();
    if (before) { // it never stops the one who is there: her voice comes back up if she was speaking (I-177 batch 2)
      if (!signal.aborted) needs.event({ type: 'held' });
      return HAS_WORDS.test(text) && !signal.aborted && (!ports.gate || gateClip(leftGate(ports.gate, before.her), capture.owner, text, wav).pass) ? text : '';
    }
    let verdict: GateVerdict | undefined;
    // only a clear sentence (or a stop command) interrupts her; fillers, fragments and noise heard as "嗯" are held.
    if (ports.gate && HAS_WORDS.test(text) && current() && !signal.aborted && !(verdict = gateClip(ports.gate, capture.owner, text, wav, mark)).pass) { needs.event({ type: 'held', ...(verdict.held === 'echo' && !shortNod(text) ? { echo: true as const } : {}), ...(provedHers(way, verdict) ? { hers: true as const } : {}) }); return ''; } // I-177 batch 2: the window's duck lets her go on
    if (verdict?.pass && verdict.say) text = verdict.say;
    // 2026-12-26: someone else on stage is being talked to: the sentence is hers (./spoken-to-stage.ts), with no turn of the first one's.
    if (HAS_WORDS.test(text) && current() && !signal.aborted && needs.stage?.(text, current, meant => needs.event({ type: 'draft', groupId: unsentKey(), text, left: true, unsent: true, ...(meant ? { meant } : {}) }))) { needs.event({ type: 'held', taken: true }); return ''; }
    if (HAS_WORDS.test(text) && current() && !signal.aborted) {
      // I-100: this clip's tone (closed value) waits for the voice turn that carries it.
      let tone: UserTone | null = null;
      try { tone = ports.toneOf?.(wav) ?? null; } catch { tone = null; }
      needs.tone(tone);
    }
    // a clip that came back with no words used to vanish here. Say so (the capture stays open) and note it.
    if (HAS_WORDS.test(text) || !current() || signal.aborted) return text;
    if (way) { needs.event({ type: 'held', echo: true }); return ''; } // a cough as her voice began, or she herself: nobody was waiting to be heard
    let peakDb: number | undefined;
    try { let peak = 0; for (const sample of wavSamples(wav)) peak = Math.max(peak, Math.abs(sample)); peakDb = peak > 0 ? 20 * Math.log10(peak) : -120; } catch { /* the note goes without a level */ }
    try { ports.unheard?.('empty', peakDb); } catch { /* a note never changes voice input */ }
    needs.event({ type: 'unheard', failure: 'empty' });
    return '';
  }));
  // I-197: speech that began before her voice but came to no line (noise, held, refused, failed) no longer keeps the add-on window open.
  const settle = () => { if (!left()) try { ports.addOn?.settled(); } catch { /* the window's own wait ends it */ } };
  return recognized.then(text => { if (!HAS_WORDS.test(text)) settle(); else if (!left()) ports.addOn?.words?.(); return text; }, error => { settle(); throw error; });
}
