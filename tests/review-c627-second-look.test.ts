// Review c627, second look: a page whose character cannot be told for a moment, and sliders that stayed the character's before.
// 1) 「新对话」 pressed while a switch settles: who is on stage is hidden for that moment, and her profile stayed closed (nothing kept, the page
// dead) until the next switch. The real conversation host, profile store and wiring functions. 2) 「她的反应倾向」: after a switch the sliders are the
// new character's, and what was moved for the one before never reaches her. Made-up data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { CompanionService } from '../electron/brain/companion';
import { ContextLock } from '../electron/brain/context-lock';
import { memoryProviderScope } from '../electron/foundation/memory-provider-scope';
import { UserProfileManagement } from '../electron/memory/user-profile-management';
import { userProfileScopeId, UserProfileStore } from '../electron/memory/user-profile';
import { createReactions } from '../electron/mood/reactions/wiring';
import { DISPOSITION_IDS } from '../shared/behaviors/reactions/dispositions';
import type { ReactionDispositionsView } from '../shared/behaviors/reactions/views';
import type { ProviderConfig } from '../shared/foundation/settings';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { ProfileViewGate } from '../src/memory/ProfileViewGate';
import { ReactionDispositionsPanel } from '../src/mood/ReactionsPanel';
import { wireConversationKey } from '../electron/wiring/conversation-key-wiring';
import { wiringFunction, wiringHandler } from './helpers/wiring-source';

const provider: ProviderConfig = { kind: 'claude', baseUrl: 'http://127.0.0.1:1/v1', model: '' };
const wired = <T>(text: string, env: Record<string, unknown>): T => {
  const js = ts.transpileModule(`const it = (${text.replace(/^export /u, '')});`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  return new Function(...Object.keys(env), `${js}\nreturn it;`)(...Object.values(env)) as T;
};

for (const when of ['while the conversation moves to her', 'while her profile opens'] as const) for (const unreadable of [false, true]) {
  test(`「新对话」 pressed ${when} (${unreadable ? 'her profile cannot be read' : 'her profile is fine'}): her page opens all the same`, async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'c627-second-')), profiles = path.join(directory, 'user-profiles');
    const companion = new CompanionService(directory, () => {}), told: any[] = [];
    let card = 'a';
    const b = userProfileScopeId({ characterId: 'b', providerScope: memoryProviderScope(provider) });
    const store = new UserProfileStore(profiles);
    const management = new UserProfileManagement(store, page => { told.push(page); }, () => {
      try { const scope = companion.currentScope(); return scope.characterId === card ? scope : null; } catch { return null; }
    });
    try {
      await companion.load(); wireConversationKey(companion, () => management.publishCurrent()); await companion.context('a', provider, 'A');
      if (unreadable) { await mkdir(profiles, { recursive: true }); await writeFile((store as any).file(b), '{not a profile'); }
      const noop = () => {}, needs: any = { companion, voiceHost: {}, revokeVoice: noop, stopSystemAudio: noop, clearVisionContext: noop, speechRuntime: { stop: noop }, clearReplySpeech: noop, refreshVisionContext: noop };
      const open = wired<() => Promise<void>>(wiringFunction('activateUserProfile'), { needs, userProfileManagement: management, textMemorialHost: null });
      const newConversation = wired<() => Promise<void>>(wiringHandler('newConversation'), { needs, companion, userProfileManagement: management, proactiveSpeechGate: { cancel: noop }, pending: new Map() });
      await open();
      management.suspendScope(); card = 'b'; // the switch, in the host's order
      const moved = companion.context('b', provider, 'B');
      let pressed = when === 'while the conversation moves to her' ? newConversation() : null;
      await moved; const opened = open();
      if (!pressed) { for (let i = 0, had = told.length; i < 20 && told.length === had; i++) await null; pressed = newConversation(); }
      await opened; await open(); await pressed;
      const last = told.at(-1);
      assert.equal(last?.scopeId, b, 'the window knows whose page it is'); assert.equal('unreadable' in last, unreadable);
      assert.equal(!!management.get(), !unreadable, 'what she may keep is kept');
      management.assertPage(b); assert.throws(() => management.assertPage(null));
      const settled = await Promise.race([management.settled().then(() => true), new Promise(resolve => setImmediate(() => resolve(false)))]);
      assert.equal(settled, true, 'nothing on the page waits for ever');
    } finally { management.dispose(); await companion.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
  });
}

test('the page stays hers through a change of the conversation, also when something of hers is written or the page is read just then', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'c627-deleted-'));
  const companion = new CompanionService(directory, () => {}), window = new ProfileViewGate(), told: any[] = [];
  const management = new UserProfileManagement(new UserProfileStore(path.join(directory, 'user-profiles')), page => { told.push(page); window.event(page); }, () => { try { return companion.currentScope(); } catch { return null; } });
  try {
    await companion.load(); wireConversationKey(companion, () => management.publishCurrent());
    await companion.context('a', provider, 'A'); await management.activate(companion.currentScope());
    const id = userProfileScopeId(companion.currentScope()), read = wired<() => Promise<any>>(wiringHandler('getUserProfile'), { companion, userProfileManagement: management });
    assert.equal(window.view?.scopeId, id);
    let snapshot!: Promise<unknown>; const from = told.length;
    const gone = companion.forgetCurrentMemories(async () => {
      const sequence = window.sequence; snapshot = read().then(page => window.snapshot(sequence, page)); // the page is opened just then
      management.publishCurrent(); // her diary for the day is written just then
      assert.equal(management.page(), null, 'who is on stage is not known for that moment'); assert.throws(() => management.assertPage(id));
    });
    const next = companion.newConversation(); await gone; await next; await snapshot;
    assert.equal(window.view?.scopeId, id, 'the page is not left empty'); management.assertPage(window.page);
    assert.deepEqual(told.slice(from).map(page => page?.scopeId ?? null), [id], 'told once it is known, never that it is nobody\'s');
  } finally { management.dispose(); await companion.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
});

test('the switch lock is free at once with nothing under way, and else when the newest change has settled, also a failed one', async () => {
  const lock = new ContextLock(), order: string[] = [];
  await lock.free();
  const first = lock.bump(), second = lock.bump(); const free = lock.free().then(() => { order.push('free'); });
  await lock.settle(first, async () => { order.push('first'); }); await null;
  await assert.rejects(lock.settle(second, async () => { order.push('second'); throw Error('disk'); })); await free;
  assert.deepEqual(order, ['first', 'second', 'free']);
});

// ---------------------------------------------------------------- the sliders of 角色页

class El {
  children: El[] = []; className = ''; id = ''; value = ''; textContent = ''; disabled = false; type = ''; min = ''; max = ''; step = ''; htmlFor = { add() {} };
  onclick?: () => void; oninput?: () => void; onchange?: () => void;
  constructor(readonly ownerDocument: any) {}
  append(...nodes: El[]) { this.children.push(...nodes); } replaceChildren(...nodes: El[]) { this.children = nodes; } setAttribute() {}
  all(): El[] { return [this, ...this.children.flatMap(child => child.all())]; }
}
const six = (n: number) => Object.fromEntries(DISPOSITION_IDS.map(id => [id, n]));
const view = (characterId: string, n: number) => ({ characterId, values: six(n), stored: true, derived: six(50), items: DISPOSITION_IDS.map(id => ({ id, label: id, hint: id })) }) as unknown as ReactionDispositionsView;
const turn = () => new Promise<void>(resolve => setImmediate(resolve));

function sliders() {
  const doc: any = { activeElement: null, createElement: () => new El(doc), defaultView: null }, root = new El(doc), sent: [unknown, string][] = [], errors: string[] = [];
  let stage = 'a', shown!: (id: string) => void, answer: ((ok: boolean) => void) | null = null, hold = false;
  const values: Record<string, number> = { a: 80, b: 20 };
  const panel = new ReactionDispositionsPanel(root as never, {
    get: async () => view(stage, values[stage]!),
    set: (moved, characterId) => { sent.push([moved, characterId]); return hold ? new Promise((resolve, reject) => { const of = stage; answer = ok => ok ? resolve(view(of, 99)) : reject(Error('disk')); }) : Promise.resolve(view(characterId, 99)); },
    shown: callback => { shown = callback; return () => {}; }, error: message => { errors.push(message); },
  });
  const slider = () => root.all().find(node => node.id === 'reaction-disposition-shy')!;
  return { doc, panel, sent, errors, slider, reset: () => root.all().find(node => node.id === 'reaction-dispositions-reset')!, hold: () => { hold = true; }, answer: async (ok: boolean) => { answer!(ok); await turn(); },
    switchTo: async (id: string) => { stage = id; shown(id); await turn(); } };
}

test('after a switch the sliders are the new character\'s, also the one that was being held; what was moved for the one before is not hers', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const w = sliders(); await turn();
  assert.equal(w.slider().value, '80');
  const held = w.slider(); w.doc.activeElement = held; held.value = '95'; held.onchange!();
  await w.switchTo('b'); t.mock.timers.tick(1000); await turn();
  assert.deepEqual(w.sent, [], 'moved on the page before: never sent for her');
  assert.equal(w.slider().value, '20'); assert.notEqual(w.slider(), held);
  w.slider().value = '30'; w.slider().onchange!(); t.mock.timers.tick(1000); await turn();
  assert.deepEqual(w.sent, [[{ shy: 30 }, 'b']], 'what is moved now says whose it is');
  w.panel.dispose();
});

test('a late answer or failure of the one before is not shown on the next one\'s sliders', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const ok of [true, false]) {
    const w = sliders(); await turn(); w.hold(); w.reset().onclick!();
    assert.deepEqual(w.sent, [[null, 'a']]);
    await w.switchTo('b'); await w.answer(ok);
    assert.equal(w.slider().value, '20'); assert.deepEqual(w.errors, []);
    w.panel.dispose();
  }
});

test('the host keeps sliders for the character they were moved for, and for nobody else', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'c627-sliders-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let here = 'a';
  const mood = { get: () => ({ characterId: here, parameters: DEFAULT_MOOD_PARAMETERS }), isTestMoodActive: () => false, setReactionPort() {}, reactionBlush: () => ({ done: true }), lift() {} };
  // no-pet-ok: the existing name of the wiring's port (electron/mood/reactions/wiring.ts)
  const app = createReactions({ directory: () => directory, defaultEnabled: false, mood: () => mood as never, persona: () => '', petVisible: () => true, available: () => true, actions: () => null, stage: () => true, ask: async () => '{}' } as never);
  await app.load();
  const handlers = new Map<string, (...args: any[]) => any>();
  app.register((name, run) => { handlers.set(name, run); });
  const set = handlers.get('setReactionDispositions')!;
  assert.equal(set(1, { shy: 90 }, 'a').values.shy, 90);
  here = 'b';
  for (const whose of ['a', null, undefined, '']) for (const value of [{ shy: 10 }, null]) assert.throws(() => set(1, value, whose), /换了角色/u, String(whose));
  assert.equal(app.dispositionsView().stored, false);
  here = '';
  for (const whose of ['a', null, undefined, '']) assert.throws(() => set(1, { shy: 10 }, whose), /还没有角色/u);
  await app.dispose();
});
