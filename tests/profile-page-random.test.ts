// Review c625, second look: the profile page under random switching between four characters. The page, the host's profile management and the
// wiring's handlers for names, alarms and the milestone are the real ones; between them every message waits in a queue, in order, as IPC does; the switch runs in the host's own order (her profile is let go,
// the card changes, the conversation follows, her profile opens, and only then the window's cards hear of it). Two of the four have a profile file
// that cannot be read. Every word carries whose it is. Made-up data, a seeded generator.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { registerHooks } from 'node:module';
import ts from 'typescript';
import { ARCHIVE_SHOWN_CHARACTER } from '../shared/memory/archive';
import { isCardMilestoneRequest } from '../shared/cards/card-milestone';
import { isSecretSignalsRequest } from '../shared/mood';
import { isSaidWordsRequest } from '../shared/initiative';
import { UserProfileManagement } from '../electron/memory/user-profile-management';
import { userProfileScopeId, type UserProfileStore } from '../electron/memory/user-profile';
import { wiringFunction, wiringHandler } from './helpers/wiring-source';

registerHooks({ load: (url, context, next) => url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context) });
const { UserProfilePanel } = await import('../src/memory/UserProfilePanel');

class El {
  children: El[] = []; className = ''; textContent = ''; value = ''; disabled = false; hidden = false; checked = false; type = ''; rows = 0; maxLength = 0;
  style: Record<string, string> = {}; dataset: Record<string, string> = {}; attrs: Record<string, string> = {}; onclick?: () => void; oninput?: () => void; onchange?: () => void;
  constructor(readonly tag: string, readonly ownerDocument: unknown = null) {}
  append(...nodes: (El | string)[]) { this.children.push(...nodes.filter((node): node is El => typeof node !== 'string')); }
  replaceChildren(...nodes: El[]) { this.children = nodes; }
  setAttribute(key: string, value: string) { this.attrs[key] = value; } addEventListener() {} removeEventListener() {} focus() {}
  all(): El[] { return [this, ...this.children.flatMap(child => child.all())]; }
}
const doc = { createElement: (tag: string) => new El(tag, doc) } as unknown as Document;
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const random = (seed: number) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

/** A piece of the wiring, run with these names in its scope. */
const codes = new Map<string, string>();
function wired<T>(text: string, env: Record<string, unknown>): T {
  if (!codes.has(text)) codes.set(text, ts.transpileModule(`const made = ${text};\nreturn made;`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText);
  return new Function(...Object.keys(env), codes.get(text)!)(...Object.values(env)) as T;
}
const PIECES = Object.fromEntries([...['getRelationshipNickname', 'setRelationshipNickname', 'getNicknameTable', 'addHerNickname', 'removeHerNickname'].map(name => [name, wiringHandler(name)]),
  ...['registerHerAlarms', 'cardMilestoneCall', 'registerCharacterArchive'].map(name => [name, wiringFunction(name)])]) as Record<string, string>;

const WHO = ['甲', '乙', '丙', '丁'] as const;
type Who = typeof WHO[number];
const BROKEN: readonly Who[] = ['丙', '丁'];
const scopeOf = (who: string) => userProfileScopeId({ characterId: who, providerScope: 'p' });
const whose = (scopeId: string | null): Who | null => WHO.find(who => scopeOf(who) === scopeId) ?? null;

function world(seed: number) {
  let panel: InstanceType<typeof UserProfilePanel> | undefined;
  const next = random(seed), pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
  let serial = 0;
  const own = Object.fromEntries(WHO.map(who => [who, { nick: `${who}叫你` as string | null, names: [`${who}名`], alarms: [{ id: `${who}a`, when: '', note: `${who}的心事` }, { id: `${who}b`, when: '', note: `${who}的事` }], said: [{ id: `${who}d`, at: 1, words: `${who}说的话` }, { id: `${who}e`, at: 2, words: `${who}还说过` }], signals: [{ id: `${who}c`, input: 'tap2', means: `${who}的暗号`, say: '好', at: 1, used: 0 }], reached: true,
    entries: [{ id: `${who}e`, text: `${who}记得`, kind: 'fact', source: { quote: `${who}听到` } }], diary: [{ date: '2026-11-01', text: `${who}日记`, writtenAt: 1 }], reviews: [{ kind: 'week', key: '2026-11-02', text: `${who}回顾`, writtenAt: 1 }],
    note: { text: `${who}眼中的你`, writtenAt: 1, editedByUser: false } }])) as Record<Who, any>;
  // ---- the two queues, first in first out; `between` holds the host's own waits.
  const toPage: (() => void)[] = [], toHost: (() => void)[] = [], between: (() => void)[] = [];
  const wait = () => new Promise<void>(resolve => { between.push(resolve); });
  // ---- the host
  let card: Who = '甲', talks: Who = '甲', opened: Who | null = null, generation = 0, revision = 0, switching = false;
  const store = {
    activate: async (scope: { characterId: string }) => { opened = null; const who = scope.characterId as Who; generation++; revision = 0; await wait(); if (who === '丁') return null; if (BROKEN.includes(who)) throw Error('unreadable'); if (talks !== who) return null; opened = who; return store.view(); },
    view: () => opened ? { scopeId: scopeOf(opened), generation, revision, enabled: true, entries: structuredClone(own[opened].entries), diary: structuredClone(own[opened].diary), upcoming: [], reviews: structuredClone(own[opened].reviews) } : null,
    deactivate: () => { opened = null; }, dispose: () => {},
    editEntry: (id: string, edit: { text: string; kind: string }) => change(() => { const entry = own[opened!].entries.find((item: any) => item.id === id); if (entry) Object.assign(entry, edit); }),
    deleteEntry: (id: string) => change(() => { own[opened!].entries = own[opened!].entries.filter((item: any) => item.id !== id); }),
    editDiary: (_date: string, text: string) => change(() => { own[opened!].diary[0].text = text; }),
    editReview: (_kind: string, _key: string, text: string) => change(() => { own[opened!].reviews[0].text = text; }),
  };
  const change = async (run: () => void) => { const who = opened, at = generation; await wait(); if (next() < 0.25) throw Error('disk'); if (opened !== who || at !== generation) throw Error('gone'); revision++; run(); return store.view(); };
  let heard!: (view: unknown) => void, cardsHeard: ((state: { activeId: string }) => void)[] = [];
  const profiles = new UserProfileManagement(store as unknown as UserProfileStore, view => { const sent = structuredClone(view); toPage.push(() => heard(sent)); },
    () => talks === card ? { characterId: talks, providerScope: 'p' } as never : null);
  const goTo = async (who: Who) => {
    if (switching) return; switching = true;
    if (who !== card) { profiles.suspendScope(); await wait(); card = who; await wait(); talks = who; }
    await profiles.activate({ characterId: talks, providerScope: 'p' } as never);
    toPage.push(() => { for (const fn of cardsHeard) fn({ activeId: who }); });
    switching = false;
  };
  // ---- the bridge: a request leaves the page at once and reaches the host later; the answer waits in the same queue as the host's news.
  const wrong: string[] = [], request = new AsyncLocalStorage<{ name: string; from: Who | null }>();
  /** `lands`: what a request changes and with which words; checked where it lands against the page it was sent from. */
  const call = (name: string, run: (...args: any[]) => unknown, writes = false) => (...args: any[]) => new Promise((resolve, reject) => {
    const from = whose((panel as any)?.scopeId ?? null); if (writes) sent.set(from ?? '-', epoch());
    toHost.push(() => { void request.run({ name, from }, async () => {
      try {
        const value = structuredClone(await run(...args)); toPage.push(() => resolve(value));
      } catch (problem) { const text = `${name}〔${from}〕${(problem as Error).message}`; toPage.push(() => reject(Error(text))); }
    }); });
  });
  const sent = new Map<string, number>(), epoch = () => ((panel as any)?.scopeEpoch ?? 0) as number;
  /** A write is about to happen for this character. */
  const lands = (who: Who, words = '') => {
    const landing = request.getStore()!;
    if (landing.from !== who) wrong.push(`${landing.name}: from ${landing.from ?? 'nobody'}'s page, written for ${who}`);
    for (const other of WHO) if (other !== who && words.includes(other)) wrong.push(`${landing.name}: 「${words}」 written for ${who}`);
  };
  const disk = async () => { await wait(); if (next() < 0.25) throw Error('disk'); };
  const milestone = (who: Who) => ({ name: `${who}单`, notYet: '还没签收', reached: '已签收', done: own[who].reached, date: null });
  // The handlers as the wiring has them (electron/wiring/), over a relationship file that is slow and sometimes fails.
  const relationship = {
    ensure: wait, nickname: (who: Who) => own[who].nick, herNicknames: (who: Who) => [...own[who].names],
    setNickname: async (who: Who, value: string | null) => { lands(who, value ?? ''); await disk(); return own[who].nick = value; },
    addHerNickname: async (who: Who, name: string) => { lands(who, name); await disk(); own[who].names.push(name); return 'saved'; },
    removeHerNickname: async (who: Who, name: string) => { lands(who, name); await disk(); own[who].names = own[who].names.filter((item: string) => item !== name); },
  };
  const env: Record<string, unknown> = {
    companion: { mood: { get: () => ({ characterId: talks }) }, relationship }, needs: { characterCards: { getActive: () => ({ id: card, name: `${card}本名` }) } }, userProfileManagement: profiles, assertShownPage: (page: unknown) => profiles.assertPage(page),
    broadcast: () => {}, characterCards: { getActive: () => ({ id: card }) }, recycleSingle: async (_take: unknown, remove: () => Promise<unknown>) => remove(), recycleStores: () => null, takeNickname: () => null, takeHerNickname: () => null, takeCardMilestone: () => null,
    herAlarms: { list: () => ({ on: true, items: own[talks].alarms }), cancel: (id: string) => { lands(talks); own[talks].alarms = id === 'all' ? [] : own[talks].alarms.filter((item: any) => item.id !== id); } },
    // 状态原话 (electron/initiative/said-words/host.ts pageCall): the same call, its own action
    isSaidWordsRequest, saidWordsCall: async (q: { strike?: string; page?: unknown }) => { if (q.strike === undefined) await profiles.settled(); else { profiles.assertPage(q.page); lands(talks); own[talks].said = own[talks].said.filter((item: any) => item.id !== q.strike); } return { on: true, items: own[talks].said }; },
    // 暗号 (electron/initiative/secret-signal/host.ts pageCall): on the same call, with its own action
    isSecretSignalsRequest, secretSignalsCall: async (q: { forget?: string; page?: unknown }) => { if (q.forget === undefined) await profiles.settled(); else { profiles.assertPage(q.page); lands(talks); own[talks].signals = own[talks].signals.filter((item: any) => item.id !== q.forget); } return { on: true, items: own[talks].signals }; },
    moments: null, describeTrigger: () => '', isObjectNoteRequest: () => false, isCardMilestoneRequest, cardMilestoneRequest: async (_request: unknown, of: { id: Who }) => { lands(of.id); await disk(); own[of.id].reached = false; return milestone(of.id); },
    CharacterArchiveReader: class { constructor(private readonly ports: { shown(): Promise<Who> }) {} async read(q: { characterId: string }) { const who = q.characterId === ARCHIVE_SHOWN_CHARACTER ? await this.ports.shown() : q.characterId as Who; await wait(); return { characterId: who, milestone: milestone(who) }; } },
  };
  env.cardMilestoneCall = wired(PIECES.cardMilestoneCall!, env);
  const handlers: Record<string, (...args: any[]) => unknown> = {}, ipc = { host: (name: string, run: (...args: any[]) => unknown) => { handlers[name] = run; } };
  wired<(ipc: unknown) => void>(PIECES.registerHerAlarms!, env)(ipc); wired<(...args: unknown[]) => void>(PIECES.registerCharacterArchive!, env)(ipc, { store: {}, ...(env.needs as object) }, () => profiles.settled());
  const handler = (name: string, writes = false) => call(name, wired<(...args: any[]) => unknown>(PIECES[name]!, env), writes);
  const api = {
    getUserProfile: call('profile', () => profiles.page()),
    onUserProfileChanged: (fn: (view: unknown) => void) => { heard = fn; return () => {}; },
    setUserProfileEnabled: async () => { throw Error('unused'); }, clearUserDiary: call('diary', () => { throw Error('disk'); }, true), deleteUserDiary: call('diary', () => { throw Error('disk'); }, true), deleteUserReview: call('review', () => { throw Error('disk'); }, true),
    editUserProfile: call('entry', q => { lands(whose(q.scopeId)!, q.edit.text); return profiles.edit(q); }, true), deleteUserProfile: call('entry', q => profiles.delete(q), true),
    editUserDiary: call('diary', q => { lands(whose(q.scopeId)!, q.text); return profiles.editDiary(q); }, true), editUserReview: call('review', q => { lands(whose(q.scopeId)!, q.text); return profiles.editReview(q); }, true),
    getRelationshipNickname: handler('getRelationshipNickname'), setRelationshipNickname: handler('setRelationshipNickname', true),
    getNicknameTable: handler('getNicknameTable'), addHerNickname: handler('addHerNickname', true), removeHerNickname: handler('removeHerNickname', true),
    herAlarms: (request: any) => call('herAlarms', handlers.herAlarms!, request.action === 'secret-signals' ? request.forget !== undefined : request.action === 'said-words' ? request.strike !== undefined : request.action !== 'view')(request), getCharacterArchive: call('milestone', handlers.getCharacterArchive!),
    herNotePage: (request: any) => call('note', async () => {
      const who = profiles.get() ? talks : null, view = (outcome?: string) => ({ scopeId: who && scopeOf(who), note: who && structuredClone(own[who].note), maxChars: 900, ...(outcome ? { outcome } : {}) });
      if (request.action === 'read') return view();
      if (!who || scopeOf(who) !== request.scopeId || own[who].note?.writtenAt !== request.writtenAt) return view('stale');
      lands(who, request.text ?? ''); await disk();
      own[who].note = request.action === 'delete' ? null : { text: request.text, writtenAt: ++serial + 1, editedByUser: true };
      return view(request.action === 'delete' ? 'deleted' : 'saved');
    }, request.action !== 'read')(),
  };
  const errors: { text: string; page: Who | null }[] = [];
  const root = new El('section', doc); root.hidden = true;
  let shownCard: Who = '甲'; cardsHeard.push(state => { shownCard = state.activeId as Who; });
  panel = new UserProfilePanel(root as unknown as HTMLElement, new El('button', doc) as unknown as HTMLButtonElement, api as unknown as ConstructorParameters<typeof UserProfilePanel>[2],
    text => { errors.push({ text, page: whose((panel as any)?.scopeId ?? null) }); }, () => {},
    { getRecycleBin: async () => ({ days: 7, ready: true, entries: [] }), onRecycleBin: () => () => {}, onCharacterCards: (fn: (state: { activeId: string }) => void) => { cardsHeard.push(fn); return () => {}; }, restoreRecycleEntry: async () => { throw Error('unused'); } } as never, () => shownCard);
  const words = () => root.all().flatMap(node => [node.textContent, node.value]).join('|');
  const page = () => whose((panel as any)?.scopeId ?? null);
  /** What was typed over an entry or her page and not saved: kept for that character through every switch (the sections' old rule). */
  const typed = new Map<string, string>();
  let typedHere: { label: string; text: string; epoch: number } | null = null;
  const boxes = () => root.all().filter(node => (node.tag === 'textarea' || node.tag === 'input' && node.type === 'text') && !node.disabled);
  const status = () => root.all().find(node => node.className === 'user-profile-status')!.textContent;
  let heldHere: number | null = null;
  const act = () => {
    const who = page(), buttons = root.all().filter(node => node.tag === 'button' && !node.disabled && node.textContent !== '关闭' && node.textContent !== '丢弃草稿');
    if (next() < 0.5 && boxes().length) {
      const box = pick(boxes()), label = box.attrs['aria-label']!; if (!who) return;
      const text = `${who}写${++serial}`; box.value = text; box.oninput!();
      if (label === '画像内容' || label === '这一页的内容') typed.set(`${who}/${label}`, text);
      typedHere = label === '未保存的画像草稿' ? null : { label, text, epoch: epoch() }; // its entry was deleted a moment ago: it goes with the deletion's answer
    } else if (buttons.length) {
      const button = pick(buttons); typedHere = null;
      if (/这一页|丢掉|删除|修改|核对/u.test(button.textContent)) for (const key of [...typed.keys()]) if (key.startsWith(`${who}/`)) typed.delete(key); // saved or dropped by hand: no longer followed here
      button.onclick!();
      if (/^保存/u.test(button.textContent) && status().startsWith('画像已更新')) heldHere = epoch(); // changed elsewhere since it was opened: said at once, nothing sent
    }
  };
  const look = (when: string) => {
    const who = page(), text = words();
    if (who) for (const other of WHO) if (other !== who) assert.ok(!text.includes(other), `${when}: ${other}'s on ${who}'s page: ${text.split('|').filter(line => line.includes(other)).join(' / ')}`);
    if (who && sent.get(who) !== epoch() && heldHere !== epoch()) assert.equal(status(), '', `${when}: said about something not done on this page ${JSON.stringify([errors.at(-1), who, [...sent], epoch()])}`);
    if (typedHere && typedHere.epoch === epoch()) assert.ok(root.all().some(node => node.value === typedHere!.text), `${when}: what was typed in 「${typedHere.label}」 is gone without a switch`);
    assert.deepEqual(wrong, [], when);
  };
  const pump = async (queue: (() => void)[]) => { queue.shift()?.(); await settle(); };
  const drain = async () => { for (let i = 0; i < 2000 && (toPage.length || toHost.length || between.length); i++) { await pump(between); await pump(toHost); await pump(toPage); } };
  return { next, pick, own, panel: panel!, errors, typed, root, words, page, act, look, pump, drain, goTo, toPage, toHost, between, busy: () => switching, card: () => card, boxes };
}

test('four characters, two of them with an unreadable profile, any order of switches, answers, failures and typing: nothing of one reaches another, and nothing typed is lost against the section\'s rule', async () => {
  let switches = 0, shown = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const w = world(seed);
    void w.goTo('甲'); await w.drain(); w.panel.open(); await w.drain();
    for (let step = 0; step < 160; step++) {
      const roll = w.next();
      if (roll < 0.06) { if (!w.busy()) switches++; void w.goTo(w.pick(WHO)); await settle(); }
      else if (roll < 0.30) { w.act(); await settle(); }
      else await w.pump(w.pick([w.toPage, w.toPage, w.toHost, w.between]));
      if (w.page()) shown++;
      w.look(`seed ${seed} step ${step}`);
    }
    await w.drain(); w.look(`seed ${seed} at rest`);
    for (const { text, page } of w.errors) {
      const from = /〔(.*?)〕/u.exec(text)?.[1]; // 「她眼中的你」 says a failed save wherever the user is by then (c623), and nothing of the page's words is in it
      if (!text.startsWith('note')) assert.equal(from, String(page), `seed ${seed}: ${text} on ${page}'s page`);
      if (page && /Nickname|herAlarms/u.test(text)) assert.doesNotMatch(text, /画像已变化/u, 'a change the host refused because she left is not an error on the next page'); // pressed while nobody is shown: said, nothing done
    }
    // Everything settled: each one's page shows her own things and still holds what was typed there and not saved.
    for (const who of WHO) {
      void w.goTo(who); await w.drain();
      const text = w.words(), hers = w.own[who];
      if (hers.nick) assert.ok(text.includes(hers.nick), `seed ${seed} ${who}: nickname`);
      for (const name of hers.names) assert.ok(text.includes(name), `seed ${seed} ${who}: ${name}`);
      for (const alarm of hers.alarms) assert.ok(text.includes(alarm.note), `seed ${seed} ${who}: alarm`);
      for (const said of hers.said) assert.ok(text.includes(said.words), `seed ${seed} ${who}: said`);
      for (const signal of hers.signals) assert.ok(text.includes(signal.means), `seed ${seed} ${who}: signal`);
      assert.ok(text.includes(`${who}单`), `seed ${seed} ${who}: milestone (${text})`);
      for (const other of WHO) if (other !== who) assert.ok(!text.includes(other), `seed ${seed}: ${other} on ${who}'s (${BROKEN.includes(who) ? 'unreadable profile' : 'page'})`);
      for (const [key, draft] of w.typed) if (key.startsWith(`${who}/`)) assert.ok(w.root.all().some(node => node.tag === 'textarea' && node.value === draft), `seed ${seed} ${who}: 「${draft}」 typed in ${key} is gone`);
    }
    w.panel.dispose();
  }
  assert.ok(switches > 1200 && shown > 16000, `the runs switch and show (${switches}, ${shown})`);
});
