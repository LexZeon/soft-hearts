// Only synthetic bytes. Look at the two files before the next event-loop turn, then
// let the pending reads return: neither a late card write nor a second undo is allowed.
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';
import { CharacterCardStore } from '../electron/cards/character-cards';
import { GeneInstallationStore } from '../electron/cards/gene-preinstalled-card';
import { lastWrites } from '../electron/foundation/at-once';
import { atomicWriteFile } from '../electron/foundation/atomic-file';
import { ModelTrials, ModelRelinkRefused } from '../electron/stage/model-trial';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { withDirectory } from './helpers/convert-fixture';
import { steadyClock } from './helpers/steady-clock';

steadyClock(); // the steps of a test here belong to one moment, however busy the computer is

for (const point of ['digest', 'missing', 'preset'] as const)
  test('session end during model move: ' + point, async t => withDirectory(async directory => {
    const cards = new CharacterCardStore(directory, 'fixture');
    await cards.load({ preinstalledGene: true, freshProfile: true });
    const original = cards.getActive().id;
    const old = path.join(directory, 'old.pmx'), file = path.join(directory, 'new.pmx');
    await writeFile(old, 'fixture bytes');
    const owner = await cards.adoptModel({ kind: 'create', name: 'Alice' }, { modelPath: old, modelName: 'old.pmx' });
    await cards.activate(original);
    await rename(old, file);
    const asset = (url: string) => ({ url, name: url, path: url });
    const before = { model: asset('previous'), motion: asset('previous motion'), motionLayers: undefined };
    const picked = asset(file), settings = path.join(directory, 'trial.json'), record = path.join(directory, 'characters.json');
    const bytes = readFileSync(record, 'utf8');
    await writeFile(settings, JSON.stringify({ model: picked, motion: null }));
    let undos = 0, refused = false;
    const inspect = () => ({ refused, undos, same: readFileSync(record, 'utf8') === bytes, saved: JSON.parse(readFileSync(settings, 'utf8')) });
    let atExit: ReturnType<typeof inspect> | undefined;
    const stop = () => {
      if (lastWrites.ending) return;
      lastWrites.begin();
      queueMicrotask(() => process.nextTick(() => { atExit = inspect(); }));
    };
    const late: Promise<unknown>[] = [];
    const run = lastWrites.run.bind(lastWrites);
    t.mock.method(lastWrites, 'run', <T>(read: () => Promise<T>, now: () => T) =>
      run(() => { const pending = read(); late.push(pending); return pending; }, now));
    if (point === 'missing') {
      const list = cards.modelCards.bind(cards);
      t.mock.method(cards, 'modelCards', (digest: boolean) => { queueMicrotask(stop); return list(digest); });
    }
    if (point === 'preset') {
      const read = GeneInstallationStore.prototype.read;
      t.mock.method(GeneInstallationStore.prototype, 'read', function (this: GeneInstallationStore) { queueMicrotask(stop); return read.call(this); });
    }
    const trials = new ModelTrials({ now: () => picked, queue: work => work(), changed() {},
      keep: async () => {
        const save = cards.adoptModel({ kind: 'bind', id: owner.id, movedFrom: old }, { modelPath: file, modelName: picked.name });
        if (point === 'digest') queueMicrotask(stop);
        await save;
      },
      back: async (prior, refusedAsset) => {
        undos++;
        const restored = ModelTrials.rollback({ ...structuredClone(DEFAULT_SETTINGS), model: picked, motion: null, motionLayers: undefined }, prior, refusedAsset);
        await atomicWriteFile(settings, JSON.stringify({ model: restored.model, motion: restored.motion }));
      } });
    try {
      trials.start(picked, before);
      const answer = trials.outcome(picked.url).catch(error => { refused = error instanceof ModelRelinkRefused; });
      trials.heard({ asked: picked.url, on: picked.url });
      await answer;
      await Promise.allSettled(late);
      await new Promise<void>(resolve => setImmediate(resolve));
      const expected = { refused: true, undos: 1, same: true, saved: { model: before.model, motion: before.motion } };
      assert.deepEqual(atExit, expected);
      assert.deepEqual(inspect(), expected);
      assert.equal(cards.getActive().id, original);
    } finally {
      t.mock.restoreAll();
      (lastWrites as unknown as { ended: boolean }).ended = false; // a fresh session for the next case
    }
  }));
