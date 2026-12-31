// The window that held the microphone hands its failures to the line the control window shows, and takes their details back once voice input
// is on again (src/wiring/voice-chat-wiring.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { anything, importStubbed } from './helpers/stubbed-wiring';
import { MIC_DEFAULT_CHANGED } from '../shared/senses/audio-capture';
import { micGone } from '../src/senses/mic-stopped-line';

test('a failure of the listening microphone reaches the mic-stopped line, and is one that turning it on mends', async () => {
  const told: string[] = [], notified: unknown[][] = [], settled: string[] = [];
  let onError: ((message: string) => void) | null = null, toast: ((line: string) => void) | null = null, mended: (() => void) | null = null;
  Object.assign(globalThis, { window: Object.assign(anything(), { desktop: anything() }), document: anything(), HTMLTextAreaElement: class {} });
  const wiring = await importStubbed('src/wiring/voice-chat-wiring.ts', { with: {
    isPet: true, // no-pet-ok: the window-kind flag the wiring imports
    micGone, notify: (...args: unknown[]) => { notified.push(args); }, immersiveNotice: { settle: (from: string) => { settled.push(from); } },
    browserMicStoppedNotice: (_anchor: unknown, say: (line: string) => void, _runtime: unknown, back: () => void) => { toast = say; mended = back; return (failure: string) => { told.push(failure); }; },
    AudioReadingClient: class { constructor(_host: unknown, options: { onError(message: string): void }) { onError = options.onError; } init() {} },
    MediaInput: class {}, CallControls: class { advisor = null; init() {} },
  } });
  await wiring.startVoiceInput();
  assert.ok(onError);
  (onError as (message: string) => void)(MIC_DEFAULT_CHANGED);
  assert.deepEqual(told, [MIC_DEFAULT_CHANGED]);
  (toast as unknown as (line: string) => void)(MIC_DEFAULT_CHANGED);
  assert.deepEqual(notified.map(args => args[3]), ['mic', 'mic'], 'the window that held it and the window told of it');
  (mended as unknown as () => void)();
  assert.deepEqual(settled, ['mic']);
});
