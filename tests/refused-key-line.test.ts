// A wrong key of a paid voice is said in the control window (2026-12-26): the window that reads is often the companion's, which stays quiet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { REFUSED_KEY_SAID, RefusedKeyNotice, refusedKeyVoice, type RefusedKeyVoice } from '../src/voice/refused-key-line';
import { synthesizeBailianSpeech, synthesizeFishSpeech } from '../electron/voice/tts';
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '../shared/voice/tts';

const config = (provider: 'fish' | 'bailian'): TtsConfig => ({ ...DEFAULT_TTS_CONFIG, provider, apiHost: 'https://fixture.example', region: 'r', apiKey: 'made-up-key', fishApiKey: 'made-up-key' });
async function hostSentenceFor(provider: 'fish' | 'bailian', status: number): Promise<string> {
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response('no', { status });
  try {
    await (provider === 'fish' ? synthesizeFishSpeech : synthesizeBailianSpeech)(config(provider), '你好。', new AbortController().signal, () => {});
    return '';
  } catch (error) { return (error as Error).message; }
  finally { globalThis.fetch = real; }
}

test('the host\'s own sentence for a refused key is recognised, and no other failure is', async () => {
  for (const status of [401, 403]) {
    assert.equal(refusedKeyVoice(await hostSentenceFor('fish', status)), 'fish', `fish ${status}`);
    assert.equal(refusedKeyVoice(await hostSentenceFor('bailian', status)), 'bailian', `bailian ${status}`);
  }
  for (const status of [402, 429, 500]) for (const provider of ['fish', 'bailian'] as const)
    assert.equal(refusedKeyVoice(await hostSentenceFor(provider, status)), null, `${provider} ${status}`);
});

test('Bailian refusing inside the stream is a refused key only when its code says so', async () => {
  const said = async (code: string) => {
    try {
      await synthesizeBailianSpeech(config('bailian'), '你好。', new AbortController().signal, () => {}, { fetch: async () =>
        new Response(`data: ${JSON.stringify({ code })}\n\n`, { headers: { 'content-type': 'text/event-stream' } }) });
      return '';
    } catch (error) { return (error as Error).message; }
  };
  for (const code of ['InvalidApiKey', 'AccessDenied']) assert.equal(refusedKeyVoice(await said(code)), 'bailian', code);
  for (const code of ['Arrearage', 'Throttling.RateQuota', 'InternalError', 'InvalidParameter']) {
    const message = await said(code);
    assert.match(message, /百炼语音/u, code);
    assert.equal(refusedKeyVoice(message), null, code);
  }
});

function windowOf(controls: boolean, on = true) {
  const said: string[] = [], sent: { keyRefused: RefusedKeyVoice }[] = [], listeners: (() => void)[] = [];
  const page = { visibilityState: 'visible' as DocumentVisibilityState, addEventListener: (_type: string, listener: () => void) => { listeners.push(listener); } };
  const notice = new RefusedKeyNotice({ on, controls: () => controls, say: line => said.push(line), send: message => sent.push(message), page: page as unknown as Document });
  return { notice, said, sent, show: (state: DocumentVisibilityState) => { page.visibilityState = state; for (const listener of listeners) listener(); } };
}
const WRONG = 'Drama 3 的 API Key 不对或已经失效，请到 fish.audio 的「API 密钥」页重新复制，填进朗读设置。';

test('the companion window sends it on and says nothing itself; the control window says it', () => {
  const companion = windowOf(false), controls = windowOf(true);
  assert.equal(companion.notice.failed(WRONG), false, 'its own quiet notice goes on as before');
  assert.deepEqual([companion.said, companion.sent], [[], [{ keyRefused: 'fish' }]]);
  controls.notice.heard(companion.sent[0]); companion.notice.heard(companion.sent[0]);
  assert.equal(controls.said.length, 1); assert.match(controls.said[0]!, /没有读出声/u); assert.deepEqual(companion.said, []);
  assert.equal(controls.notice.failed(WRONG), true, 'read in the control window: this line instead of 「操作没有完成」');
  assert.equal(controls.said.length, 2);
  assert.equal(controls.notice.failed('连不上 Fish Audio，请检查网络和代理设置。'), false);
  controls.notice.heard(true); controls.notice.heard({ prepare: true });
  assert.equal(controls.said.length, 2);
});

test('a hidden control window keeps it until it is looked at, and drops it when she was heard again', () => {
  const controls = windowOf(true);
  controls.show('hidden'); controls.notice.failed(WRONG);
  assert.deepEqual(controls.said, []);
  controls.show('visible'); controls.show('visible');
  assert.equal(controls.said.length, 1, 'once');
  controls.show('hidden'); controls.notice.failed(WRONG); controls.notice.sounded(); controls.show('visible');
  assert.equal(controls.said.length, 1);
});

test('until the user has decided it is off: a refused key goes the way every failed reading goes, and nothing passes between the windows', () => {
  assert.equal(REFUSED_KEY_SAID, false);
  const companion = windowOf(false, false), controls = windowOf(true, false);
  assert.equal(companion.notice.failed(WRONG), false); assert.equal(controls.notice.failed(WRONG), false);
  controls.notice.heard({ keyRefused: 'fish' });
  controls.show('hidden'); controls.notice.failed(WRONG); controls.show('visible');
  assert.deepEqual([companion.said, companion.sent, controls.said, controls.sent], [[], [], [], []]);
});

test('the reading window is wired to it', () => {
  const wiring = readFileSync('src/wiring/voice-wiring.ts', 'utf8');
  assert.match(wiring, /refusedKey\.failed\(message\) \|\| notify\(message, true\)/u);
  assert.match(wiring, /refusedKey\.heard\(event\.data\)/u);
  assert.match(wiring, /new RefusedKeyNotice\(\{ on: REFUSED_KEY_SAID \|\| earlyOn\('refused-key-said'\),/u);
});
