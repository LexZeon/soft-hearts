// 声音's wiring: what a window asks of a voice call that is on (I-091 像打语音电话一样和她聊天: its devices, talking over her, her short sounds).
// Moved out of electron/wiring/voice-wiring.ts unchanged on 2026-12-23 (docs/claude/2026-12-23-review-c626-gate.md: that file stays under the
// 40 KB limit) and called from its register. Seeing and switching the call stay there: the agent channel reuses those two. No module-level
// side effects.
import type { CallDeviceJudge } from '../voice/call-device-judge';
import type { VoiceCallHost } from '../voice/voice-call/host';
import type { CallVadBridge } from '../voice/voice-call/vad';
import type { PartIpc } from './ipc-wiring';
import { ownerFor } from './shell-wiring';

export function registerVoiceCallIpc(ipc: PartIpc, links: { voiceCall: VoiceCallHost; callVad: CallVadBridge; callDeviceJudge: Pick<CallDeviceJudge, 'ask'> }): void {
  const { host, scopedHost } = ipc, { voiceCall, callVad, callDeviceJudge } = links;
  scopedHost('callDevicesAsk', (_sender, devices) => callDeviceJudge.ask(devices), false); // I-177 batch 2: either window's call (stripped names; the call never waits)
  scopedHost('voiceCallFiller', (sender, last) => voiceCall.filler(ownerFor(sender), last), false);
  scopedHost('voiceCallFillerClips', sender => voiceCall.clips(ownerFor(sender)), false);
  scopedHost('prepareVoiceCallFillers', (sender, voiceKey) => voiceCall.prepare(ownerFor(sender), voiceKey), false);
  host('keptCallFillers', (characterId, clear) => voiceCall.keptClips(String(characterId), clear === true)); // the character page's button (control window only)
  scopedHost('voiceCallVad', (sender, pcm, reset) => callVad.probe(ownerFor(sender), pcm, reset), false); // I-099
  scopedHost('voiceCallTurn', (sender, pcm) => callVad.probeTurn(ownerFor(sender), pcm), false); // I-099/I-100: does the turn sound finished (Smart Turn)
}
