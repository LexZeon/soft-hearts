// 「允许记录」 turned off at the very moment something is on its way back from the bin (docs/claude/2026-12-25-bin-left.md, 3): the answer is asked again when the
// store's own turn comes, so what the switch just deleted is not written back after it. Real stores in a temporary folder, made-up data.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { forgetRecoverably, restoreRecoverably, type RecoverableForgetPorts } from '../electron/memory/recoverable-forget';
import { createRecycleHost, profileExtraPorts, recycleRegistry } from '../electron/memory/recycle-wiring';
import type { ExchangePort } from '../electron/memory/recycle/one-step';
import { captureFiles } from '../electron/memory/recycle/ports';
import { restoreMovingIfUnchanged, takeDiary } from '../electron/memory/recycle/items-wiring';
import { userProfileScopeId } from '../electron/memory/user-profile';
import type { MovingMemoryStore } from '../electron/memory/moving-memory/store';
import { withDirectory, world, type World } from './helpers/i144-world';
import { steadyClock } from './helpers/steady-clock';

steadyClock(); // the steps of a test here belong to one moment, however busy the computer is

const there = (file: string) => access(file).then(() => true, () => false);
const ports = (w: World, on: () => boolean): RecoverableForgetPorts => ({ providerScopes: () => [w.scope(w.kept).providerScope], chat: w.stores.memory as never,
  profiles: w.stores.profiles!, bin: w.stores.bin, profileExtras: profileExtraPorts(recycleRegistry(w.stores), w.stores), recording: on });
const ROWS = [['her-note', 'her-note', '她的笔记'], ['moving-memory', 'moving-memory', '最打动她的一件事'], ['upcoming-plans', 'upcoming', '她记得的计划']] as const;

for (const [row, file, name] of ROWS) for (const back of [false, true])
  test(`a whole profile on its way back · ${row}: turned off just before its turn${back ? ', and a newer one was there' : ''}, it is not written`, async () => withDirectory(async directory => {
    const w = await world(directory), scope = w.scope(w.kept), sid = userProfileScopeId(scope), target = path.join(directory, 'user-profiles', `${file}-${sid}.json`); let on = true;
    try {
      const original = await readFile(target);
      w.stores.profiles!.closeScope(scope);
      const id = (await forgetRecoverably(w.kept, '小桃', ['profile'], ports(w, () => on))).entries[0]!.id;
      if (back) { await writeFile(target, original.toString('utf8').replace('}', ' }')); if (row === 'moving-memory') await w.stores.movingMemory!.store.oneStep(scope, async () => ({ touched: true })); }
      const armed = ports(w, () => on), port = armed.profileExtras![row]!, before = w.stores.bin.summaries(w.kept).length;
      const wanted: ExchangePort = { look: port.look, exchange: async (...args) => {
        on = false; // the click: the switch is off and its deletion went into the store's queue first
        await writeFile(target, '{}').then(() => port.exchange(scope, { files: { [`user-profiles/${file}-${sid}.json`]: Buffer.from('{}').toString('base64') } }, null));
        return port.exchange(...args);
      } };
      armed.profileExtras = { ...armed.profileExtras, [row]: wanted };
      await assert.rejects(restoreRecoverably(id, armed), new RegExp(`其余的已经放回。「允许记录」关着，.*${name}.*还留在回收站里`, 'u'));
      await w.flush();
      assert.equal(await there(target), false, 'what the switch deleted stays deleted');
      assert.ok(w.stores.bin.summaries(w.kept).some(item => item.id === id), 'the entry still has it');
      assert.ok(w.stores.bin.summaries(w.kept).length <= before + 1);
      on = true;
      await restoreRecoverably(id, ports(w, () => on)); await w.flush();
      assert.deepEqual(await readFile(target), original, 'on again: the next try brings it');
    } finally { await w.dispose(); }
  }));

test('a chat on its way back: turned off before the turn of the thing that moved her, that comes all the same (kept, unread)', async () => withDirectory(async directory => {
  const w = await world(directory), scope = w.scope(w.kept), store = w.stores.movingMemory!.store as MovingMemoryStore; let on = true;
  try {
    w.stores.upcomingStore = { recording: () => on } as never;
    const rel = `user-profiles/moving-memory-${userProfileScopeId(scope)}.json`, file = path.join(directory, ...rel.split('/')), before = await captureFiles(directory, [rel]);
    const text = store.current(scope)!.text, emptied = JSON.stringify({ ...JSON.parse(await readFile(file, 'utf8')), versions: [] }) + '\n';
    await writeFile(file, emptied);
    const step = store.oneStep.bind(store);
    const held = mock.method(store, 'oneStep', ((target: typeof scope, run: never) => { on = false; return step(target, run); }) as never);
    await restoreMovingIfUnchanged(w.stores, scope, before!);
    held.mock.restore();
    assert.ok((await readFile(file, 'utf8')).includes(text));
  } finally { await w.dispose(); }
}));

test('all days of the diary on their way back: turned off once the days are in, the counts wait in the bin and come at the next try', async () => withDirectory(async directory => {
  const w = await world(directory), scope = w.scope(w.kept), profiles = w.stores.profiles!; let on = true;
  try {
    w.stores.upcomingStore = { recording: () => on } as never;
    const host = createRecycleHost({ bin: w.stores.bin, stores: () => w.stores, currentScope: () => scope, characterName: () => '小桃', providerScopes: id => w.ports().providerScopes(id),
      cardExists: () => true, restoreMemoryPart: () => Promise.reject(Error('not here')), change: (_kind, _id, run) => run() });
    const { rps, feeding } = w.stores, games = () => rps!.recycleCopy(w.kept), fed = () => feeding!.recycleCopy(w.kept);
    await profiles.activate(scope); const days = profiles.view().diary.length, had = [games(), fed()];
    await host.recycled(() => takeDiary(w.stores, scope, '*', true), async () => { await profiles.clearDiary(profiles.view().revision); rps!.forget(w.kept); feeding!.forget(w.kept); return true; }, went => went);
    const id = host.view().entries.find(item => item.part === 'diary-all')!.id, part = profiles.restorePart.bind(profiles);
    const held = mock.method(profiles, 'restorePart', (async (...args: Parameters<typeof part>) => { const result = await part(...args); on = false; return result; }) as never);
    await assert.rejects(host.restore(id), /日记已经放回。「允许记录」关着，猜拳和喂食的记录还留在回收站里/u);
    assert.deepEqual([games(), fed()], [null, null]);
    held.mock.restore(); on = true;
    await profiles.activate(scope); assert.equal(profiles.view().diary.length, days);
    await host.restore(id); await w.flush();
    assert.deepEqual([games(), fed()], had);
    await profiles.activate(scope); assert.equal(profiles.view().diary.length, days, 'no day twice');
  } finally { await w.dispose(); }
}));
