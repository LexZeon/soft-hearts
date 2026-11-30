// I-252 (decisions 2-18): like the voiceprint (2026-11-26 sweep, item 1), faces that are saved but cannot be opened now (the system's secure
// storage is unavailable or decrypting fails) are told to the window: the view says `locked`, the status line says so in both languages
// instead of "not enrolled yet". Real store in a temporary folder; only the secure storage is a stand-in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { FaceCheckHost } from '../electron/senses/face/host';
import { FaceDataStore } from '../electron/senses/face/store';
import { faceStatusText } from '../src/senses/FaceCheckPanel';
import { parseFaceCheckView, sameFaceCheckView, type FaceCheckView } from '../shared/senses/face-check';
import { setUiLanguage } from '../src/foundation/ui-language';

const secret = (mode: 'ok' | 'off' | 'failing') => ({
  isEncryptionAvailable: () => mode !== 'off',
  encryptString: (text: string) => Buffer.from('enc:' + Buffer.from(text, 'utf8').toString('hex')),
  decryptString: (bytes: Buffer) => { if (mode === 'failing') throw new Error('decrypt failed'); return Buffer.from(bytes.toString().slice(4), 'hex').toString('utf8'); },
});
const faces = () => [{ vector: new Float32Array(128).map((_, i) => Math.sin(i) / 8), source: 'enrol' as const, at: 1 }];

async function started(dir: string, mode: 'ok' | 'off' | 'failing') {
  const host = new FaceCheckHost({ store: null, data: new FaceDataStore(dir, secret(mode)), fork: () => { throw new Error('no process in this test'); },
    frames: { cameraOn: () => false, grab: async () => null }, publish: () => {} });
  await host.init();
  return host;
}
const dirOf = async (t: { after(fn: () => unknown): void }) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'i252-face-')); t.after(() => rm(dir, { recursive: true, force: true }));
  await new FaceDataStore(dir, secret('ok')).save({ enabled: true, faces: faces() });
  return dir;
};
const on = (view: FaceCheckView): FaceCheckView => ({ ...view, enabled: true, phase: 'ready' });

for (const mode of ['off', 'failing'] as const) {
  test(`secure storage ${mode}: the window is told the faces are there but locked, and the status line says so`, async t => {
    const host = await started(await dirOf(t), mode);
    assert.equal(host.view().enrolled, 0, 'they cannot be used while locked');
    assert.equal(host.view().locked, true);
    const line = faceStatusText(on(host.view()));
    assert.match(line, /打不开/);
    assert.doesNotMatch(line, /还没登记/);
  });
}

test('secure storage working: no locked flag, and an empty store is "not enrolled", not locked', async t => {
  const ok = await started(await dirOf(t), 'ok');
  assert.equal(ok.view().locked, undefined);
  assert.equal(ok.view().enrolled, 1);
  const empty = await mkdtemp(path.join(os.tmpdir(), 'i252-face-')); t.after(() => rm(empty, { recursive: true, force: true }));
  const none = await started(empty, 'off');
  assert.equal(none.view().locked, undefined);
  assert.match(faceStatusText(on(none.view())), /还没登记/);
});

test('deleting the face data clears the locked note', async t => {
  const host = await started(await dirOf(t), 'off');
  assert.equal(host.view().locked, true);
  const view = await host.deleteData();
  assert.equal(view.locked, undefined);
});

test('the locked line has an English text (and goes back to Chinese)', async t => {
  const view = on({ ...(await started(await dirOf(t), 'off')).view() });
  setUiLanguage('en');
  try { assert.match(faceStatusText(view), /^Your face was enrolled before, but this computer's secure storage cannot open it right now/); }
  finally { setUiLanguage('zh-CN'); }
});

test('the view with locked passes the parser in the window (only when true) and a change of it is a change of the view', async t => {
  const locked = (await started(await dirOf(t), 'off')).view();
  assert.deepEqual(parseFaceCheckView(locked), locked);
  assert.equal(parseFaceCheckView({ ...locked, locked: false }), null);
  const plain = { ...locked }; delete plain.locked;
  assert.deepEqual(parseFaceCheckView(plain), plain);
  assert.equal(sameFaceCheckView(locked, plain), false);
  assert.equal(sameFaceCheckView(plain, { ...plain }), true);
});
