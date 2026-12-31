// A Drama 3 request that cannot have left this computer is not money spent (docs/claude/2026-12-23-drama-3-spending-counted.md, review):
// a key that no header can carry, and a connection closed while its encryption was still being set up. Both used to be counted, twice
// each with the retry, so a month's limit filled with sentences nobody was ever sent. Real fetch against local stand-ins; no real key.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type AddressInfo, type Socket } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { FishBudget } from '../electron/voice/fish-voice-host';
import { fishVoiceSynthesizer } from '../electron/voice/fish-retry';
import { synthesizeFishSpeech, TtsError, validateTtsConfig } from '../electron/voice/tts';

async function spend(t: { after(run: () => unknown): void }, key: string, url: () => string) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'fish-unsent-'));
  const budget = new FishBudget({ directory: () => directory, now: () => new Date('2026-12-24T10:00:00') });
  t.after(async () => { await budget.flush(); await rm(directory, { recursive: true, force: true }); });
  let calls = 0;
  const synth = fishVoiceSynthesizer(budget, (c, text, signal, emit, options) => synthesizeFishSpeech(c, text, signal, emit, options,
    { fetch: ((_: unknown, init?: RequestInit) => { calls++; return fetch(url(), init); }) as typeof fetch }), { wait: async () => true });
  const error = await synth(validateTtsConfig({ provider: 'fish', fishApiKey: key }), '嗯，我在。', new AbortController().signal, () => {})
    .then(() => null, (e: unknown) => e as TtsError);
  return { error, calls, view: budget.view() };
}

// Pasted with a label, a zero-width space, a line break, a control character: none of these can be written into a header.
for (const [name, key] of [['a Chinese label', '密钥：abc'], ['a zero-width space', 'abc\u200b'], ['a line break', 'ab\nc'], ['a control character', 'ab\u0001c']] as const)
  test(`a key with ${name} is refused as a key, never counted`, async t => {
    const { error, view } = await spend(t, key, () => 'http://127.0.0.1:9/');
    assert.equal(error?.failure, 'auth');
    assert.match(error!.publicMessage, /API Key/u);
    assert.equal(view.spentMicroUsd, 0);
    assert.equal(view.bytes, 0);
  });

test('a connection closed before it was encrypted carried nothing: not counted', async t => {
  const sockets = new Set<Socket>();
  const server = createServer(socket => { sockets.add(socket); socket.once('data', () => socket.end()); });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { for (const socket of sockets) socket.destroy(); server.close(); });
  const { error, calls, view } = await spend(t, 'not-a-key', () => `https://127.0.0.1:${(server.address() as AddressInfo).port}/`);
  assert.equal(error?.failure, 'network');
  assert.equal(calls, 2, 'still tried once more');
  assert.equal(view.spentMicroUsd, 0);
});
