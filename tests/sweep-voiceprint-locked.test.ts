// 2026-11-26 sweep (docs/claude/2026-11-26-sweep-data-loss.md, item 1): a voiceprint that cannot be read right now (the system's secure
// storage is unavailable, or decrypting fails) is not "no voiceprint". Turning the switch off or on must not write the file over without it;
// the window is told it is there but locked. Real store in a temporary folder; only the secure storage is a stand-in (on/off, failing).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { VoiceprintHost } from '../electron/senses/voiceprint/host';
import { VoiceprintDataStore } from '../electron/senses/voiceprint/store';
import { FaceDataStore } from '../electron/senses/face/store';
import { voiceprintStatusText } from '../src/senses/VoiceprintPanel';

const secret = (mode: 'ok' | 'off' | 'failing' = 'ok') => ({
  isEncryptionAvailable: () => mode !== 'off',
  encryptString: (text: string) => Buffer.from('enc:' + Buffer.from(text, 'utf8').toString('hex')),
  decryptString: (bytes: Buffer) => { if (mode === 'failing') throw new Error('decrypt failed'); return Buffer.from(bytes.toString().slice(4), 'hex').toString('utf8'); },
});
const print = () => ({ centroid: new Float32Array(192).map((_, i) => Math.cos(i)), calibration: { reject: 0.2, accept: 0.5 }, clips: 6, seconds: 25, at: 1 });

function host(dir: string, mode: 'ok' | 'off' | 'failing') {
  const component = { installed: true, working: false, refresh: async () => true, installedBytes: 0, install: async () => {}, remove: async () => {},
    installedDir: () => path.join(dir, 'component'), installedFile: (to: string) => path.join(dir, 'component', to) };
  const views: unknown[] = [];
  const data = new VoiceprintDataStore(dir, secret(mode));
  const h = new VoiceprintHost({ store: component as never, data, fork: () => { throw new Error('no process in this test'); }, publish: view => views.push(view),
    recording: () => true, sharedRuntime: () => true, setTimer: () => 0, clearTimer: () => {} });
  return { host: h, data, views };
}

async function enrolled(dir: string) {
  await new VoiceprintDataStore(dir, secret('ok')).save({ enabled: true, print: print() });
  return (await readFile(path.join(dir, 'voiceprint.json'), 'utf8'));
}

for (const mode of ['off', 'failing'] as const) {
  test(`secure storage ${mode}: the switch going off and on keeps the saved voiceprint, and the window says it is there but locked`, async t => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'sweep-voiceprint-')); t.after(() => rm(dir, { recursive: true, force: true }));
    const before = await enrolled(dir);
    const r = host(dir, mode);
    await r.host.init();
    assert.equal(r.host.view().enrolled, null, 'it cannot be used while locked');
    assert.equal(r.host.view().locked, true, 'but the window is told one is saved');
    assert.match(voiceprintStatusText(r.host.view()), /打不开/, 'and the status line says so instead of "not recorded yet"');
    await r.host.setEnabled(false);
    await r.host.setEnabled(true);
    await r.host.setEnabled(false);
    const after = JSON.parse(await readFile(path.join(dir, 'voiceprint.json'), 'utf8'));
    assert.equal(after.print, JSON.parse(before).print, 'the encrypted voiceprint is still in the file, byte for byte');
    assert.equal(after.enabled, false, 'the switch itself was saved');
    const back = await new VoiceprintDataStore(dir, secret('ok')).load();
    assert.deepEqual(Array.from(back.print!.centroid), Array.from(print().centroid), 'once secure storage works again it is the same voiceprint');
  });
}

test('a delete while a switch save is under way is not undone by it (store operations run one after another)', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sweep-voiceprint-')); t.after(() => rm(dir, { recursive: true, force: true }));
  await enrolled(dir);
  const store = new VoiceprintDataStore(dir, secret('off'));
  const saving = store.save({ enabled: false, print: null });
  const deleting = store.deleteAll();
  await Promise.all([saving, deleting]);
  await assert.rejects(stat(path.join(dir, 'voiceprint.json')), 'deleted last: the file is gone');
});

test('the face check has the same rule: faces that cannot be decrypted now survive a switch save; a delete still removes them', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sweep-face-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const faces = [{ vector: new Float32Array(128).map((_, i) => Math.sin(i) / 8), source: 'enrol' as const, at: 1 }];
  await new FaceDataStore(dir, secret('ok')).save({ enabled: true, faces });
  for (const mode of ['off', 'failing'] as const) {
    const locked = new FaceDataStore(dir, secret(mode));
    const read = await locked.load();
    assert.deepEqual([read.faces.length, read.locked], [0, true], `${mode}: none usable, but said to be there`);
    await locked.save({ enabled: false, faces: [] }); // what the host saves when the switch goes off with nothing it could read
    const back = await new FaceDataStore(dir, secret('ok')).load();
    assert.equal(back.faces.length, 1, `${mode}: the enrolled face is still there`);
    assert.equal(back.enabled, false);
  }
  const store = new FaceDataStore(dir, secret('off'));
  await Promise.all([store.save({ enabled: true, faces: [] }), store.deleteAll()]);
  await assert.rejects(stat(path.join(dir, 'face-check.json')), 'deleted last: gone');
});

test('nothing saved, nothing kept: a save without a voiceprint writes only the switch (success path unchanged)', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sweep-voiceprint-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new VoiceprintDataStore(dir, secret('ok'));
  await store.save({ enabled: true, print: null });
  assert.deepEqual(JSON.parse(await readFile(path.join(dir, 'voiceprint.json'), 'utf8')), { version: 1, enabled: true });
  assert.deepEqual(await store.load(), { enabled: true, print: null }, 'no locked flag when nothing is saved');
  await store.save({ enabled: true, print: print() });
  const fresh = print(); fresh.centroid[0] = 0.25;
  await store.save({ enabled: true, print: fresh });
  assert.equal((await store.load()).print!.centroid[0], 0.25, 'a new voiceprint replaces the old one');
  await store.deleteAll();
  await store.save({ enabled: false, print: null });
  assert.deepEqual(await store.load(), { enabled: false, print: null }, 'after a delete nothing comes back');
});
