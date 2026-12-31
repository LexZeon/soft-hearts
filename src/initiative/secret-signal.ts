/**
 * 只有你们懂的暗号, companion window (docs/claude/2026-12-23-secret-signal.md): the host's answer cue. The stage plays her body; her agreed line comes
 * at its moment in the ordinary bubble, with her own instrument (made in this window: free, whatever voice reads her replies). No model is asked.
 * A line that has not come yet is dropped when you start to talk to her, she is hidden, or somebody else stands there now (the words are
 * hers and yours only): it is never said late, and never by another. The host hears whether it came out, so she is told only what she did.
 */
import { readSecretSignalCue, secretLineId, type ReactionStageReply, type SecretSignalCue } from '../../shared/mood';

export interface SecretSignalPorts {
  /** The bubble is hers now (no reply running, nothing typed, the window shown). */
  free(): boolean;
  /** Whose words this window says now (the character's id). */
  who(): string;
  /** Tells the host what became of her line. */
  report(reply: ReactionStageReply): void;
  /** Her body (the stage's playReaction). */
  body(cue: SecretSignalCue): ReactionStageReply['result'] | string;
  show(id: string, text: string, expectsSpeech: boolean): void;
  voiceOn(): boolean;
  /** Her instrument; settles when it is over. */
  sound(text: string): Promise<void>;
  ended(id: string): void;
  wait?(run: () => void, ms: number): void;
}

/** null: not one of these cues (the stage takes it as before). */
export function answerSecretSignal(value: unknown, ports: SecretSignalPorts): ReactionStageReply['result'] | null {
  if ((value as { kind?: unknown } | null)?.kind !== 'secret') return null;
  const cue = readSecretSignalCue(value);
  if (!cue) return 'invalid';
  if (!ports.free()) return 'busy';
  const who = ports.who();
  if (ports.body(cue) !== 'played') return 'busy';
  if (cue.line.trim()) (ports.wait ?? ((run, ms) => { setTimeout(run, ms); }))(() => { // no line: her gesture alone (you are being quiet together)
    if (ports.who() !== who || !ports.free()) { ports.report({ id: secretLineId(cue.id), result: 'busy' }); return; }
    const voice = ports.voiceOn();
    ports.show(cue.id, cue.line, voice);
    ports.report({ id: secretLineId(cue.id), result: 'played' });
    if (voice) void ports.sound(cue.line).catch(() => { /* the bubble has said it */ }).finally(() => ports.ended(cue.id));
  }, cue.lineAt * 1000);
  return 'played';
}
