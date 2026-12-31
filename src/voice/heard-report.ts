/**
 * What her voice tells the window about a reply as it plays (src/voice/VoiceOutput.ts): a sentence began, ended or had nothing to say (I-165,
 * for her bubble; only with the host's segment index), or a reply read whole became audible (2026-12-21, for the host's reading ledger).
 * A failing listener never breaks playback.
 */
import type { SegmentSpeechRequestContext, VoiceOutputOptions } from './voice-output-types';

export function reportHeard(options: Pick<VoiceOutputOptions, 'onSegmentHeard' | 'onWholeHeard'>, context: SegmentSpeechRequestContext | undefined, phase: 'start' | 'end' | 'skip'): void {
  const { replyId, segmentIndex } = context ?? {};
  if (!replyId) return;
  try {
    if (segmentIndex !== undefined) options.onSegmentHeard?.({ replyId, segmentIndex, phase });
    else if (phase === 'start') options.onWholeHeard?.(replyId);
  } catch { /* presentation only */ }
}
