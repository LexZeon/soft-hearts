// A switch looked at before a wait is looked at again before anything is handed over or saved (Codex T-1982).
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { OurThingsStore } from '../electron/initiative/give/store';
import { LeftWithHerHost } from '../electron/initiative/left-with-her/host';
import { LeftWithHerStore } from '../electron/initiative/left-with-her/store';
import { HER_READING, VoiceKeepHost } from '../electron/voice';
import { VoiceKeepRecorder } from '../electron/voice/voice-keep/recorder';
import { setEarlyOn } from '../shared/foundation/early-features';
import { leftWithHerOn } from '../shared/initiative/left-with-her';
import { ourThing } from '../shared/initiative/our-things';

const temps: string[] = [];
const temp = async () => { const dir = await mkdtemp(path.join(tmpdir(), 'sh-off-')); temps.push(dir); return dir; };
after(async () => { setEarlyOn([]); for (const dir of temps) await rm(dir, { recursive: true, force: true }); });

async function letters() {
  const file = path.join(await temp(), 'left-with-her.json');
  await writeFile(file, JSON.stringify({ version: 1, characters: { gene: { letters: [{ id: 'l1', at: 1, text: '今天很怕', hers: true }], untold: [{ id: 'e1', kind: 'left', letter: 'l1', at: 1, sealedAt: 1 }] } } }));
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const store = new LeftWithHerStore(() => file, { read: async from => { await gate; return readFile(from, 'utf8'); } });
  const host = new LeftWithHerHost(store, { on: leftWithHerOn, characterId: () => 'gene', english: () => false, alone: () => true, bin: null });
  setEarlyOn(['left-with-her']);
  return { host, release };
}

test('a letter: switched off while its file is first read, nothing of it is in that turn', async () => {
  const kept = await letters();
  const open = kept.host.turn('gene', false); kept.release();
  assert.notEqual((await open).line, '', 'left on, she is told');
  const off = await letters();
  const turn = off.host.turn('gene', false), view = off.host.view();
  setEarlyOn([]); off.release();
  assert.equal((await turn).line, '');
  assert.equal(await view, undefined);
});

test('a letter: off and on again meanwhile is another opening, told on the next turn', async () => {
  const world = await letters(), turn = world.host.turn('gene', false);
  setEarlyOn([]); world.host.switched(); setEarlyOn(['left-with-her']); world.host.switched(); world.release();
  assert.equal((await turn).line, '');
  assert.notEqual((await world.host.turn('gene', false)).line, '');
});

async function voice() {
  const dir = await temp();
  const host = new VoiceKeepHost({ profileDirectory: dir, available: () => true, now: () => 1_800_000_000_000, character: () => ({ id: 'card-1', name: '阿棠' }), confirmClear: async () => true, openFolder: () => {} });
  await host.setOn(true);
  const begin = () => { const tee = host.recorder.begin(HER_READING, { provider: 'bailian', voiceId: 'v', text: '好' })!; tee.audio(Buffer.alloc(480, 7).toString('base64')); return tee; };
  const waves = async () => (await readdir(path.join(dir, 'voice-keep'), { recursive: true }).catch(() => [] as string[])).filter(name => name.endsWith('.wav')).length;
  return { host, begin, waves };
}

test('her voice: the sentence being made when keeping is switched off is not saved, and what was saved stays', async () => {
  const world = await voice();
  world.begin().done(); await world.host.recorder.idle();
  assert.equal(await world.waves(), 1);
  const made = world.begin();
  await world.host.setOn(false); made.done(); await world.host.recorder.idle();
  assert.equal(await world.waves(), 1);
});

test('her voice: off and on again while a sentence is made, and off while its write waits, save nothing', async () => {
  const world = await voice(), made = world.begin();
  await world.host.setOn(false); await world.host.setOn(true); made.done(); await world.host.recorder.idle();
  assert.equal(await world.waves(), 0);
  world.begin().done(); await world.host.setOn(false); await world.host.recorder.idle();
  assert.equal(await world.waves(), 0);
});

test('her voice: a sentence that ends after the switch went off is not even handed to the store', () => {
  let on = true, handed = 0;
  const recorder = new VoiceKeepRecorder({ available: () => true, on: () => on, character: () => null, now: () => 1, event: () => {}, store: { keep: async () => { handed++; return 0; } } });
  const tee = recorder.begin(HER_READING, { provider: 'bailian', voiceId: 'v', text: '好' })!;
  tee.audio(Buffer.alloc(4, 7).toString('base64'));
  on = false; tee.done();
  assert.equal(handed, 0);
});

test('a fed snack: recording switched off while the record waits its turn keeps nothing', async () => {
  const dir = await temp(), store = new OurThingsStore({ directory: () => dir });
  let recording = true;
  const thing = ourThing({ id: 'fed-1', at: 1, dir: 'fed', kind: 'snack', name: '糖', line: '', loved: false })!;
  const added = store.add('gene', thing, null, () => recording);
  recording = false;
  assert.equal(await added, null);
  assert.deepEqual(store.list('gene'), []);
});
