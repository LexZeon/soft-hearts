// Review c641 5 (docs/claude/2026-12-24-review-c641-settings.md): "take the settings as they are now, change a field, write the whole of it back" undid
// whatever another writer had put on the settings' queue in between. The store has one way to write: a change of the settings as they are at its turn.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { AssetRegistry } from '../electron/foundation/assets';
import { atomicWriteFile } from '../electron/foundation/atomic-file';
import { SettingsStore } from '../electron/settings/settings';
import { publicSettings, rescueFromTray, shownOrHidden, withoutTriedMotion, withPickedMotion } from '../electron/settings';
import { fittedPetScale, petRecovery, petViewSettings, sizedPetBounds } from '../electron/stage/pet-view'; // no-pet-ok: the settings field
import { MutationQueue } from '../electron/foundation/mutation-queue'; // no-pet-ok: the existing file and function names
import { togglePress } from '../electron/stage/see-her';
import { wireChatModelFallback } from '../electron/wiring/chat-model-fallback-wiring';
import { noteImpliedModelRefusal, resetChatModelFallback } from '../electron/brain/chat-model-fallback';
import { isMotionLayer, withMotionLayer } from '../shared/actions';
import { DEFAULT_SETTINGS } from '../shared/settings';
import type { AppSettings, AssetRef } from '../shared/foundation/settings';
import { wiringFunction, wiringHandler } from './helpers/wiring-source';

const clip = (name: string): AssetRef => ({ path: `D:\\homes\\one\\${name}`, url: `mmd-asset://${'a'.repeat(32)}/${name}`, name });

/** A real store; `held` puts a change of the volume on its queue whose write waits until `release`. */
async function world(t: TestContext) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-one-way-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let release = () => {}, gate: Promise<void> | null = null;
  const store = new SettingsStore(directory, { isEncryptionAvailable: () => false, encryptString: () => Buffer.alloc(0), decryptString: () => '' }, new AssetRegistry(),
    async (file, data) => { const wait = gate; gate = null; await wait; await atomicWriteFile(file, data); });
  await store.load();
  const start = store.current;
  await store.update(current => ({ ...current, motion: clip('was.vmd'), motionLayers: { gesture: clip('wave.vmd'), expression: null } }));
  return { store, start, disk: async () => JSON.parse(await readFile(path.join(directory, 'settings.json'), 'utf8')) as AppSettings,
    held: () => { gate = new Promise(resolve => { release = resolve; }); return store.update(current => ({ ...current, voice: { ...current.voice, volume: 0.37 } })); }, release: () => release() };
}
const run = (code: string, names: Record<string, unknown>) => new Function(...Object.keys(names),
  ts.transpileModule(`return (${code});`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText)(...Object.values(names)) as (...args: unknown[]) => Promise<unknown>;

type Bench = Awaited<ReturnType<typeof world>>;
/** What each handler needs beside the store, as the wiring gives it. */
const NEEDS = ({ store }: Bench) => {
  const ports = { store, mutate: (operation: () => Promise<unknown>) => operation(), sync() {}, publicSettings, broadcast() {}, fitSettingsScale: (value: AppSettings) => value,
    unbound: null, pet: null, controls: null, t: (text: string) => text }; // no-pet-ok: the wiring's existing name
  return { ...ports, needs: ports };
};
/** Every place of the host that writes the settings and can be run on its own, as it is written. */
const WRITERS: readonly { name: string; ask(world: Bench): Promise<unknown>; done(now: AppSettings): boolean }[] = [
  { name: 'the tray gives the mouse back', ask: ({ store }) => rescueFromTray(store, null, null), done: now => !now.pet.clickThrough }, // no-pet-ok: the settings field
  { name: 'the tray hides her', ask: w => run(wiringFunction('togglePet').replace(/^async function togglePet/, 'async function'), { ...NEEDS(w), togglePress, companionSeen: () => true, bringHer() {}, shownOrHidden })(), done: now => !now.pet.visible }, // no-pet-ok: existing names
  { name: 'the small window keeps its view', ask: w => run(wiringHandler('savePetView'), { ...NEEDS(w), petViewSettings })(1, { camera: { ...DEFAULT_SETTINGS.camera, yaw: 25 } }), done: now => now.camera.yaw === 25 }, // no-pet-ok: existing names
  { name: 'the inner loop\'s switch', ask: w => run(wiringHandler('setInnerLoop'), { ...NEEDS(w), innerLoopHost: { loop: { cancel() {} }, view: () => null } })(!w.store.current.innerLoop), done: now => now.innerLoop !== DEFAULT_SETTINGS.innerLoop },
  { name: 'a motion layer taken off', ask: w => run(wiringHandler('clearMotionLayer'), { ...NEEDS(w), isMotionLayer, withMotionLayer, motionSelectionGeneration: 0, motionLibrary: { cancel() {} } })('gesture'), done: now => now.motionLayers?.gesture === null && now.motion?.name === 'was.vmd' },
  { name: 'the preinstalled model', ask: w => run(wiringHandler('useBundledModel'), { ...NEEDS(w), DEFAULT_SETTINGS, whileSheChanges: (_host: unknown, change: () => unknown) => change(), motionSelectionGeneration: 0, motionLibrary: { cancel() {} },
    bundledAssets: { getDefaultAssets: async () => ({ model: clip('gene.pmx'), motion: null }) }, adoptCharacterForModel: async () => undefined })(), done: now => now.model?.name === 'gene.pmx' && now.motionLayers === undefined },
];
for (const writer of WRITERS) test(`${writer.name}: what another writer had put on the queue before it stays`, async t => {
  const w = await world(t), other = w.held(), asked = writer.ask(w);
  await new Promise(resolve => setImmediate(resolve)); w.release();
  await Promise.all([other, asked]);
  for (const now of [w.store.current, await w.disk()]) assert.equal(now.voice.volume, 0.37);
  assert.ok(writer.done(w.store.current), 'and its own change is there');
});

test('she is brought back to the middle: her place and size go to their defaults, everything else is what was stored last', async t => {
  const w = await world(t), other = w.held();
  let recovered!: ReturnType<typeof petRecovery>; // no-pet-ok: the existing function name
  const asked = w.store.update(current => (recovered = petRecovery(current, { x: 0, y: 0, width: 1920, height: 1040 })).settings); // no-pet-ok: the existing function name
  w.release(); await Promise.all([other, asked]);
  assert.deepEqual([w.store.current.voice.volume, recovered.settings.voice.volume], [0.37, 0.37]);
});

test('hiding is what the press asked for, not a flip of what is stored by then', async t => {
  const { store } = await world(t);
  const hidden = store.update(current => shownOrHidden(current, false)); // she was hidden from the chat at the same moment
  await Promise.all([hidden, store.update(current => shownOrHidden(current, false))]);
  assert.equal(store.current.pet.visible, false); // no-pet-ok: the settings field
});

test('an install cancelled late puts the old motion back, unless another one was picked meanwhile', () => {
  const before = { ...structuredClone(DEFAULT_SETTINGS), motion: clip('was.vmd') };
  for (const layer of [undefined, 'gesture', 'pose']) {
    const tried = withPickedMotion(before, layer, clip('new.vmd')), louder = { ...tried, voice: { ...tried.voice, volume: 0.37 } };
    assert.deepEqual(withoutTriedMotion(louder, tried, before), { ...before, motionLayers: undefined, voice: louder.voice }, String(layer));
    const other = withPickedMotion(tried, undefined, clip('mine.vmd'));
    assert.equal(withoutTriedMotion(other, tried, before), other);
  }
});

test('Claude Code refused the implied model: a model picked a moment before the change is written stays the choice', async t => {
  const w = await world(t);
  resetChatModelFallback(); t.after(resetChatModelFallback);
  const told: unknown[] = [];
  wireChatModelFallback({ store: () => w.store, mutate: operation => operation(), published: settings => told.push(settings), log() {} });
  const picked = w.store.update(current => ({ ...current, provider: { ...current.provider, model: 'sonnet' } }));
  assert.equal(noteImpliedModelRefusal('', new Error('There is an issue with the selected model (opus). It may not exist.')), true);
  await picked; await w.store.update(current => current);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([w.store.current.provider.model, told], ['sonnet', []]);
});

test('there is no "write this whole value", and nobody assigns what is stored', async t => {
  const { store } = await world(t);
  assert.equal('persist' in store, false);
  assert.equal(Object.getOwnPropertyDescriptor(SettingsStore.prototype, 'current')?.set, undefined);
  // @ts-expect-error the old way does not compile: a caller cannot hand over a whole value it made earlier
  void (() => store.persist(store.current));
  // @ts-expect-error nor assign it
  assert.throws(() => { store.current = structuredClone(DEFAULT_SETTINGS); }, TypeError);
  // @ts-expect-error a value where the change belongs
  void (() => store.update(store.current));
  await store.hold(current => ({ ...current, persona: 'for this run' }));
  assert.equal(store.current.persona, 'for this run');
});

test('a window drag that ends while a new size is on its way keeps the new size (the written scale is the one at its turn)', async t => {
  const w = await world(t);
  await w.store.update(current => ({ ...current, pet: { ...current.pet, scale: 1, size: { width: 400, height: 560 } } })); // no-pet-ok: the settings field
  const mutations = new MutationQueue(), area = { x: 0, y: 0, width: 1920, height: 1040 }, bounds = { x: 10, y: 10, width: 500, height: 600 };
  const finish = run(wiringFunction('finishPetWindowOperation').replace(/^async function finishPetWindowOperation/, 'async function'), { ...NEEDS(w), mutate: (op: () => Promise<unknown>) => mutations.run(op), // no-pet-ok: existing name
    needs: { ...NEEDS(w).needs, mutate: (op: () => Promise<unknown>) => mutations.run(op), pet: { isDestroyed: () => false, setBounds() {} } }, // no-pet-ok: the wiring's existing name
    windowOperationRevision: 0, petWindowDrag: { stop: () => ({ operation: 'resize', bounds }) }, screen: { getDisplayMatching: () => ({ workArea: area }) }, // no-pet-ok: existing name
    rememberCompanionPlace() {}, fittedPetScale, sizedPetBounds }); // no-pet-ok: existing names
  const other = w.held(), smaller = w.store.update(current => ({ ...current, pet: { ...current.pet, scale: 0.8 } })); // no-pet-ok: the settings field
  const done = finish(); // the new size is asked for and not on disk yet
  await new Promise(resolve => setImmediate(resolve)); w.release();
  await Promise.all([other, smaller, done]);
  assert.deepEqual([w.store.current.pet.scale, w.store.current.pet.size], [0.8, { width: 500, height: 600 }]); // no-pet-ok: the settings field
});

/**
 * The old way, as far as the text shows it, in the host: a change of the settings that does not start from what it is given (no parameter,
 * `store.current` read inside, or a name in it that was taken from the settings outside), a whole form made from them handed to `save`, or a
 * field of them assigned in place.
 */
export function snapshotWrites(text: string, file = 'x.ts'): string[] {
  const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true), found: string[] = [];
  const stored = /\bstore!?\.current\b|\.settings\(\)/;
  /** Names declared in the functions around `from` (not in their other inner functions) whose value was taken from the stored settings. */
  const taken = (from: ts.Node) => {
    const names = new Set<string>(), around = new Set<ts.Node>();
    for (let node: ts.Node = from.parent; node; node = node.parent) around.add(node);
    const look = (node: ts.Node) => {
      if (node === from || (ts.isFunctionLike(node) && !around.has(node))) return;
      if (ts.isVariableDeclaration(node) && node.initializer && stored.test(node.initializer.getText(ast))) {
        if (ts.isIdentifier(node.name)) names.add(node.name.text);
        else for (const element of node.name.elements) if (ts.isBindingElement(element)) names.add(element.name.getText(ast));
      }
      ts.forEachChild(node, look);
    };
    for (const node of around) if (ts.isFunctionLike(node)) ts.forEachChild(node, look);
    return names;
  };
  const uses = (node: ts.Node, names: Set<string>): string | undefined => ts.isIdentifier(node) && names.has(node.text)
    && !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) && !(ts.isPropertyAssignment(node.parent) && node.parent.name === node)
    ? node.text : ts.forEachChild(node, child => uses(child, names));
  const visit = (node: ts.Node) => {
    if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
      && /^(?:[\w!.]*\.)?(?:store!?\.current|settings\(\))[!?]?\./.test(node.left.getText(ast))) found.push(node.getText(ast).slice(0, 80));
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
      && /^(?:this\.|needs\.|ports\.|w\.)*(?:store|settings|ports)(?:\(\))?!?$/.test(node.expression.expression.getText(ast))) {
      const method = node.expression.name.text, change = node.arguments[0];
      if (method === 'save' && change && stored.test(change.getText(ast))) found.push(node.getText(ast).slice(0, 80));
      if ((method === 'update' || method === 'hold') && change && ts.isArrowFunction(change)) {
        const name = uses(change.body, new Set([...taken(change)].filter(one => !READ_BEFORE.includes(`${path.basename(file)}: ${one}`))));
        if (!change.parameters.length || stored.test(change.body.getText(ast))) found.push(node.getText(ast).slice(0, 80));
        else if (name) found.push(`${name} was read before the turn: ${node.getText(ast).slice(0, 60)}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(ast); return found;
}
/** Read before the turn on purpose: what her card brought (every writer of the model waits in the same queue), a record used only when none is
 * stored by then, and an answer the change itself overwrites. */
const READ_BEFORE = ['cards-sync-wiring.ts: model', 'cards-sync-wiring.ts: modelChanged', 'preset-instrument-follow-step.ts: record',
  'preset-instrument-follow-step.ts: base', 'chat-model-fallback-wiring.ts: followed'];
test('every change of the settings starts from the settings it is given', async () => {
  assert.equal(snapshotWrites('store.update(() => ({ ...old, a: 1 })); store!.update(current => ({ ...store!.current, a: 1 })); ports.update(now => ({ ...ports.settings() })); store.update(current => current);').length, 3);
  for (const old of ['async function f() { const s = store.current; await store.update(current => ({ ...s, a: 1 })); }',
    'async function f() { const { pet } = needs.store.current; await mutate(() => needs.store.update(current => ({ ...current, pet }))); }', // no-pet-ok: the settings field
    'async function f() { await store.save({ ...store.current, a: 1 }); }', 'function f() { store.current.pet.visible = false; }']) // no-pet-ok: the settings field
    assert.equal(snapshotWrites(old).length, 1, old);
  const root = path.resolve(import.meta.dirname, '..', 'electron'), found: string[] = [];
  for (const name of await readdir(root, { recursive: true })) if (name.endsWith('.ts')) for (const hit of snapshotWrites(await readFile(path.join(root, name), 'utf8'), name)) found.push(`${name}: ${hit}`);
  assert.deepEqual(found, []);
});
