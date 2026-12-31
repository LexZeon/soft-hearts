// Renderer wiring, T-790 分级倾听 (on by default since 2026-12-14, the user's choice: shared/behaviors/graded-listening/knobs.ts; record
// docs/claude/2026-12-13-t790-graded-listening.md): the cues for her listening from what this window already sees, handed to the window
// stage's optional `listenCue` (the window stage only, read the way `beginCursorPoll` is). The companion window only.
//   - her chat box: a key while it has text ('typing'), emptied ('typing-cleared'), Enter or the form sent with text ('sent'). Only whether
//     the box is empty is read, never what is in it;
//   - the voice conversation (shared/voice/voice-conversation.ts): a row is a turn the interrupt judge passed ('voice-turn', I-204); a held
//     clip or a clip with no words ('voice-held'); a draft or the call's voice activity ('voice-possible'); her reply's start, end, cancel;
//   - the typed reply's stream: done ('reply-done'), an error or a stop ('cancel'); a chat reset ('reset').
// With the stage diagnostics flag (the smokes' and the capture tools' URL flag, src/stage/stage-pace.ts) a small trial handle is put on the
// page for an in-app capture of the prototype (`__gradedListeningTrial`; the first comparison was headless, scripts/dev/t790/): the switch in
// memory, a cue, the readout, and a steady test beat for the music path (the stage's own setMusicEnabled / setMusicSample, as the computer's
// sound would give them). Nothing here runs on import.
import type { StageSurface } from '../stage';
import { readStageFlags } from '../stage';
import type { CallInputEvent } from '../senses';
import type { VoiceConversationEvent } from '../../shared/voice';
import type { ListenCue } from '../../shared/behaviors/graded-listening/interface';
import { voiceCue } from '../../shared/behaviors/graded-listening/voice-cue';
import { isPet } from './shell-wiring'; // no-pet-ok: the existing name of the companion window flag

interface ListeningStage { listenCue?(cue: unknown): void; listenHold?(state: unknown): void; setListening?(on: boolean): void; listenReadout?(): unknown }

let read: () => StageSurface | null | undefined = () => null;
const cue = (value: ListenCue) => { try { (read() as (StageSurface & ListeningStage) | null | undefined)?.listenCue?.(value); } catch { /* the stage never breaks the chat */ } };

/** The companion window's cues (called once from stage-wiring.ts wireInputGates). `stage`: read at each cue (the stage can be remade). */
export function wireListening(stage: () => StageSurface | null | undefined): void {
  if (!isPet) return; // no-pet-ok: the existing companion window flag
  read = stage;
  const box = () => document.getElementById('chat-input') as HTMLTextAreaElement | null;
  document.addEventListener('input', event => { const input = box(); if (input && event.target === input) cue(input.value.trim() ? 'typing' : 'typing-cleared'); }, true);
  document.addEventListener('compositionupdate', event => { if (event.target === box()) cue('typing'); }, true);
  document.addEventListener('keydown', event => {
    const input = box();
    if (input && event.target === input && event.key === 'Enter' && !event.shiftKey && !event.isComposing && input.value.trim()) cue('sent');
  }, true);
  document.addEventListener('submit', event => { const input = box(); if (input && event.target instanceof Element && event.target.contains(input) && input.value.trim()) cue('sent'); }, true);
  window.desktop.onVoiceConversation(listenVoice);
  window.desktop.onStream(event => { if (event.kind !== 'chat') return; if (event.type === 'done') cue('reply-done'); else if (event.type === 'error') cue('cancel'); });
  window.desktop.onChatReset(() => cue('reset'));
  if (readStageFlags(typeof location === 'undefined' ? '' : location.search).diagnostics) installTrial();
}

export function listenVoice(event: VoiceConversationEvent): void { const value = voiceCue(event); if (value) cue(value); }
/** A call's voice activity (src/senses/MediaInput.ts onCallEvent): someone may be speaking. */
export function listenCallEvent(event: CallInputEvent): void { if (event.type === 'voiced') cue('voice-possible'); }

/** I-250: in a call she fell silent for you, goes on, or was stopped (src/voice/voice-call/call-yield.ts): her head tilts a little. */
export function listenHold(state: unknown): void { try { (read() as (StageSurface & ListeningStage) | null | undefined)?.listenHold?.(state); } catch { /* the stage never breaks the call */ } }

/** A steady 120 BPM test beat at 30 Hz, the shape the computer's sound analysis gives (only for the capture's music path). */
export function trialBeat(frame: number, at: number): Parameters<StageSurface['setMusicSample']>[0] {
  const kick = frame % 15 === 0, after = frame % 15 === 1;
  return { time: at, rms: kick ? 0.4 : after ? 0.22 : 0.14, low: kick ? 0.8 : after ? 0.3 : 0.1, mid: 0.2 + Math.sin(frame / 20) * 0.1, high: 0.1 };
}

function installTrial(): void {
  let timer: ReturnType<typeof setInterval> | null = null, frame = 0;
  const stage = () => read() as (StageSurface & ListeningStage) | null | undefined;
  const api = Object.freeze({
    set: (on: unknown) => { stage()?.setListening?.(on === true); },
    cue: (value: unknown) => { stage()?.listenCue?.(value); },
    readout: () => stage()?.listenReadout?.() ?? null,
    /** `song`: a capture's samples from 0 s, played in real time (a synthetic song's, docs/claude/2026-12-23-music-body.md); absent: the steady beat. */
    line: () => stage()?.getMusicChoiceLine?.() ?? null,
    music: (on: unknown, song?: readonly Parameters<StageSurface['setMusicSample']>[0][]) => {
      const s = stage();
      if (timer) { clearInterval(timer); timer = null; }
      if (!s) return;
      s.setMusicEnabled(on === true);
      if (on === true && Array.isArray(song)) {
        const start = performance.now() / 1000; let next = 0;
        timer = setInterval(() => { const at = performance.now() / 1000 - start; while (next < song.length && song[next]!.time <= at) stage()?.setMusicSample({ ...song[next]!, time: start + song[next++]!.time }); }, 8);
      } else if (on === true) { frame = 0; timer = setInterval(() => { stage()?.setMusicSample(trialBeat(frame, performance.now() / 1000)); frame++; }, 1000 / 30); }
    },
  });
  Object.defineProperty(window, '__gradedListeningTrial', { value: api, configurable: true });
}
