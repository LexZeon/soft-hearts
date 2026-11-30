// The control window's one voiceKeep handler, as a pure function so the "registered everywhere" rule can be tested without Electron.
// Why: the control window asks { op: 'get' } at start on every build (src/settings/voice-keep-panel.ts hides itself on { available: false }),
// so a build without the tool must still ANSWER (here: "not here") instead of leaving the call without a handler, which logged
// "No handler registered for 'desk:voiceKeep'" on every packaged start (docs/claude/2026-11-24-voice-keep.md, 2026-11-27 section).
import type { VoiceKeepRequest, VoiceKeepView } from '../../../shared/voice';
import { NOT_HERE } from './host';

export function voiceKeepIpcHandler(here: () => boolean, keeper: () => { handle(request: VoiceKeepRequest): Promise<VoiceKeepView | null> | VoiceKeepView | null } | null):
  (request: VoiceKeepRequest) => Promise<VoiceKeepView | null> | VoiceKeepView | null {
  return request => {
    if (!here()) return NOT_HERE; // stable or packaged: nothing is touched, the window stays hidden
    return keeper()?.handle(request) ?? null;
  };
}
