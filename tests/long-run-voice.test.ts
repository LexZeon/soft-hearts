import test from 'node:test';
import assert from 'node:assert/strict';
import { VoiceInputPipeline } from '../electron/voice/voice-input-pipeline';
import type { VoiceConversationSession } from '../electron/voice/voice-conversation-session';
import { encodeWav } from '../src/senses/MediaInput';

/**
 * The microphone left open for a whole evening (a call, or voice input that was never switched off): docs/claude/2026-12-25-night-longrun.md.
 * One capture, hundreds of things said and as many sounds nobody could make words of. Every line is answered, and what is kept of the
 * lines before stays small.
 */
const turns = () => new Promise<void>(resolve => { setImmediate(resolve); });

function listening() {
  const answered: string[] = [], faults: string[] = [], drafts: string[] = [];
  let next = '';
  const pipeline = new VoiceInputPipeline({
    transcribe: async () => next,
    dispatch: async leg => { answered.push(leg.inputText); return { status: 'complete', coveredThroughSeq: leg.throughSeq, hasAppraisal: false }; },
    userRow: () => undefined, reply: () => undefined, settlement: () => undefined, stopTts: () => undefined, cancelled: () => undefined,
    fault: value => { faults.push(value.stage); return undefined; }, rejectedDraft: value => { drafts.push(value.text); return undefined; },
  });
  const binding = pipeline.open(1, 'evening');
  let captureSeq = 0;
  const hear = async (text: string) => {
    next = text;
    const receipt = pipeline.submit(1, { captureSessionId: binding.captureSessionId, captureSeq: ++captureSeq, wav: encodeWav(new Float32Array(1600).fill(0.1)) });
    assert.equal(receipt.state, 'queued', `clip ${captureSeq} is taken`);
    pipeline.finishSpeaking(1, binding.captureSessionId);
    for (let i = 0; i < 4; i++) await turns();
  };
  return { pipeline, hear, answered, faults, drafts };
}

test('long run: the microphone open all evening, every line is answered (the 129th used to be refused and listening ended)', async () => {
  const h = listening();
  for (let i = 1; i <= 300; i++) {
    await h.hear(`line ${i}`);
    assert.equal(h.answered.length, i, `line ${i} reached her; faults: ${h.faults.join(', ')}; handed back: ${h.drafts.join(', ')}`);
  }
  assert.deepEqual([h.faults, h.drafts], [[], []]);
  assert.equal(h.answered[299], 'line 300');
  h.pipeline.dispose();
});

test('long run: coughs and typing without words do not use up the evening either', async () => {
  const h = listening();
  for (let i = 1; i <= 300; i++) await h.hear('');
  await h.hear('are you there');
  assert.deepEqual([h.answered, h.faults, h.drafts], [['are you there'], [], []]);
  h.pipeline.dispose();
});

test('long run: what is kept of the lines before is bounded, and a line that was closed lately is still refused', async () => {
  const h = listening();
  for (let i = 1; i <= 300; i++) await h.hear(`line ${i}`);
  const { session } = h.pipeline.snapshot();
  assert.equal(session.openGroups, 0);
  assert.ok(session.closedGroups <= 128, `${session.closedGroups} closed lines remembered`);
  const inside = h.pipeline as unknown as { knownGroups: Set<string>; session: VoiceConversationSession };
  assert.ok(inside.knownGroups.size <= 128, 'known lines');
  const { epoch } = session, groupId = [...inside.knownGroups].at(-1)!.slice(epoch.length + 1);
  assert.deepEqual(inside.session.acceptFinal({ epoch, groupId, segmentId: 'late', seq: 1, text: 'once more' } as Parameters<VoiceConversationSession['acceptFinal']>[0]),
    { state: 'rejected', reason: 'closed-group' });
  h.pipeline.dispose();
});
