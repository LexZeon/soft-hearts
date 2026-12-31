// I-298, the window's end of a character change in a call (src/wiring/voice-chat-wiring.ts): the capture that left is told to the microphone
// and to the call at once, even while her conversation is still being filled in. The real startVoiceInput runs with its imports stood in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { anything, importStubbed } from './helpers/stubbed-wiring';

test('a capture that moved to the character there now reaches the microphone and the call at once, before the chat is ready', async () => {
  const told: [string, unknown][] = [], waiting: (() => void)[] = [];
  let listener: ((event: unknown) => void) | null = null;
  const desktop = anything();
  desktop.onVoiceConversation = (heard: (event: unknown) => void) => { listener = heard; };
  Object.assign(globalThis, { window: Object.assign(anything(), { desktop }), document: anything(), HTMLTextAreaElement: class {} });

  let holdOf: { delayMs(): number } | null = null;
  const wiring = await importStubbed('src/wiring/voice-chat-wiring.ts', { with: {
    isPet: false, // no-pet-ok: the window-kind flag the wiring imports
    chatRefill: { run: (work: () => void) => { waiting.push(work); } }, // her conversation is not filled in yet
    TalkYield: class { constructor(ports: { delayMs(): number }) { holdOf = ports; } }, windowAudio: Object.assign(anything(), { delayMs: 280 }),
    MediaInput: class { receiveVoiceMove(event: unknown) { told.push(['microphone', event]); } },
    CallControls: class { advisor = null; init() {} voiceMoved(event: unknown) { told.push(['call', event]); } },
  } });
  await wiring.startVoiceInput();
  assert.ok(listener, 'the window listens to the voice conversation');
  assert.equal((holdOf as { delayMs?(): number } | null)?.delayMs?.(), 280, 'T held: how late her last sound comes is this window\'s own output\'s (src/senses/hold-to-talk.ts)');

  const moved = { type: 'revoked', owner: 'controls', epoch: 'e1', next: { captureSessionId: 'c2', epoch: 'e2' } };
  (listener as (event: unknown) => void)(moved);
  assert.deepEqual(told, [['microphone', moved], ['call', moved]]);
  assert.equal(waiting.length, 1, 'the rest waits for her conversation');

  (listener as (event: unknown) => void)({ type: 'delta', owner: 'controls', epoch: 'e2', replyId: 'r', text: 'x' });
  assert.equal(told.length, 2, 'only a move is told ahead of the chat');
});
