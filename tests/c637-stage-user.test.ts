// c637 R1 (docs/claude/2026-12-25-audit-c642-643-turn.md): a line said to someone else on stage is answered with what SHE knows of the user (profile, diary,
// plans, special days, folder), never with what the desktop companion keeps, and what the user says in it is kept by her alone. The app's own chat turn over
// the real stores in a temporary folder. Made-up words only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chatWorld } from './helpers/chat-world';
import { until } from './helpers/until';
import { faceTurnFor } from '../electron/senses/face/chat-turn';
import { ProfileBeside, type BesidePorts } from '../electron/memory/beside-profile';
import { i139ChatEdge } from '../electron/brain/i139-chat';
import { joinHintLines, SpecialDayHost } from '../electron/memory/special-day/host';
import { UserProfileReplyCollector, UserProfileSource } from '../electron/memory';
import { ProfileUpcomingBook } from '../electron/memory/upcoming/book';
import { UpcomingAsk } from '../electron/memory/upcoming/ask';
import { UpcomingStore } from '../electron/memory/upcoming/store';
import { recordingAllowed } from '../electron/memory/recording-allowed';
import { UserProfileContext } from '../electron/memory/user-profile-context';
import { userProfileScopeId, UserProfileStore } from '../electron/memory/user-profile';
import { stageTurn } from '../electron/brain/turn-owner/stage-turn';
import { HerFolderHost } from '../electron/initiative/her-folder/host';
import { HerFolderMissedFacts } from '../electron/initiative/her-folder/missed';

const HOUR = 3_600_000, provider = 'claude', scope = (characterId: string) => ({ characterId, providerScope: provider });
type World = Awaited<ReturnType<typeof stage>>;

/** Two characters, each with her own files: A on the desktop (c1), B on stage (c2); the user talks to whoever `to` says. */
async function stage(options: { recording?: boolean; env?: Record<string, unknown>; longChat?: boolean } = {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-stage-user-'));
  const upcomingStore = new UpcomingStore(directory, { recording: () => recordingAllowed(profiles) }); // as the app asks it
  const context: { value?: UserProfileContext } = {};
  const profiles: UserProfileStore = new UserProfileStore(directory, { upcoming: upcomingStore, onInvalidated: reason => { context.value?.invalidate(reason); } });
  context.value = new UserProfileContext(profiles);
  const today = new Date();
  const learn = async (who: string, text: string, plan: string) => {
    await profiles.activate(scope(who)); if (!profiles.view().enabled) profiles.setEnabled(true); await profiles.settled();
    const accepted = profiles.acceptUserMessage({ requestId: `r-${who}`, messageId: `m-${who}`, source: 'text', text, acceptedAt: Date.now() });
    const collector = UserProfileReplyCollector.create({ store: profiles, acceptance: accepted, requestId: `r-${who}`, userText: text });
    assert.equal((await collector!.finish({ id: `r-${who}`, profileReplyAccepted: () => true }, 'complete')).status, 'saved');
    const book = new ProfileUpcomingBook(upcomingStore, () => userProfileScopeId(scope(who)));
    assert.equal(await book.add({ from: `seg-${who}`, items: [{ what: plan, said: '今天上午', dueAt: Date.now() - HOUR }] }), 1);
  };
  const birthday = `我的生日是${today.getMonth() + 1}月${today.getDate()}日。`;
  await learn('c2', `我喜欢简短的回复。${birthday}`, '乙的面试');
  await learn('c1', `我希望回答详细一些。我喜欢甲茶。`, '甲的复查');
  if (options.recording === false) { profiles.setEnabled(false); await profiles.settled(); }
  const ask = new UpcomingAsk({ book: new ProfileUpcomingBook(upcomingStore, () => { try { return profiles.view().scopeId; } catch { return null; } }), recording: () => profiles.view().enabled, hour: () => 15, asleep: () => false, userState: () => null, random: () => 0 });
  const days: unknown[] = [];
  const specialDay = new SpecialDayHost({ file: () => null, characterId: () => 'c1', folderOn: () => false, journal: row => { days.push(row); }, now: () => new Date(today.getFullYear(), today.getMonth(), today.getDate(), 15).getTime(),
    recordingTexts: () => profiles.view().enabled ? profiles.view().entries.map(entry => entry.text) : null });
  const card = (id: string, name: string, language: string) => ({ id, name, language, systemPrompt: '', description: '', personality: 'P', scenario: '', examples: '' });
  const cards: Record<string, unknown> = { c1: card('c1', '甲', 'zh-CN'), c2: card('c2', 'Bea', 'en') };
  const characterCards = { getActive: () => cards.c1, getCard: (id: string) => { const card = cards[id]; if (!card) throw new Error('没有这张角色卡。'); return card; } };
  const memorials: unknown[] = [], seen: { personas: string[]; begun: Record<string, unknown>[] } = { personas: [], begun: [] };
  const view = () => { const now = profiles.view(); return { scopeId: now.scopeId, generation: now.generation, revision: now.revision }; };
  const w = chatWorld({ longChat: options.longChat === true, env: { faceTurnFor, specialDay, upcoming: { ask }, joinHintLines, characterCards, userProfiles: profiles, userProfileContext: context.value, userProfileSource: new UserProfileSource(), UserProfileReplyCollector,
    acceptProfileMessage: (id: string, text: string) => profiles.acceptUserMessage({ requestId: id, messageId: id, source: 'text', text, acceptedAt: Date.now() }),
    currentProfileMessage: (expected?: ReturnType<typeof view>) => { const now = profiles.view(); return now.enabled && !!expected && JSON.stringify(expected) === JSON.stringify(view()); },
    chatContextData: (lease: string | null) => context.value!.read(lease),
    buildCodexChatPrompt: (persona: string, messages: unknown, data?: string) => `PROMPT:${persona}\nDATA:${data ?? ''}\nMESSAGES:${JSON.stringify(messages)}`,
    textMemorialHost: { accept: (...args: unknown[]) => { memorials.push(args); return null; }, cancel() {} }, ...options.env } });
  const companion = w.env.companion as Record<string, unknown>, begin = companion.begin as (...args: unknown[]) => Promise<Record<string, unknown>>;
  Object.assign(companion, { ownerScope: (id: string) => scope(id), speechScopeOf: (id: string) => (id === 'c1' ? 'a' : 'b').repeat(64), currentSpeechScope: () => 'a'.repeat(64), onStage: () => ['c2'],
    begin: async (...args: unknown[]) => { const options = args[4] as { characterId: string }; seen.personas.push(String(args[2])); seen.begun.push(options as never);
      return { ...await begin(...args), scope: scope(options.characterId), userFirst: true, profileReplyAccepted: () => true }; } });
  w.state.scope = 'a'.repeat(64);
  let serial = 0;
  /** Sends to `to` (null: the desktop companion); the prompt is read while her stream is handed over, as the adapter does. */
  const say = async (text: string, to: string | null = 'c2', more: Record<string, unknown> = {}) => {
    const id = `t${++serial}`;
    (w.chat as unknown as (sender: number, value: unknown, held: () => string | null) => void)(1, { id, messages: [{ role: 'user', content: text }], sentAt: 0, profile: view(), ...more }, () => to);
    await until(() => w.settled(id), id); await profiles.settled();
    const failed = w.events.find(event => event.id === id && event.type === 'error'); assert.equal(failed, undefined, `${id}: ${failed?.text ?? ''}`);
    return { prompt: w.log.filter(row => row.startsWith('stream persona=')).at(-1)!, options: w.env.turnOptions as { herFolderHint?: string } };
  };
  const stored = async (who: string) => JSON.parse(await readFile(path.join(directory, `profile-${userProfileScopeId(scope(who))}.json`), 'utf8')) as { entries: { text: string }[] };
  const plans = (who: string) => upcomingStore.shown(userProfileScopeId(scope(who)), Date.now()).map(item => item.state);
  const close = async () => { await profiles.settled(); profiles.dispose(); await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); };
  return { w, directory, profiles, context: context.value, upcomingStore, specialDay, days, cards, memorials, seen, say, stored, plans, view, close };
}
const run = (options: Parameters<typeof stage>[0], body: (world: World) => Promise<void>) => async () => { const world = await stage(options); try { await body(world); } finally { await world.close(); } };

test('said to someone else on stage: her profile, her plan and the birthday the user told her; nothing the desktop companion keeps', run({}, async world => {
  const { prompt, options } = await world.say('在吗');
  assert.match(prompt, /我喜欢简短的回复。/u); assert.match(prompt, /乙的面试/u);
  assert.doesNotMatch(prompt, /回答详细|甲茶|甲的复查/u, 'not one word of what the desktop companion keeps');
  assert.match(options.herFolderHint ?? '', /birthday/u, 'the day the user told her, in her own language');
  await until(() => world.plans('c2')[0] === 'asked', 'her plan was asked');
  assert.deepEqual([world.plans('c2'), world.plans('c1')], [['asked'], ['waiting']], 'her plan was asked; the other one still waits for its own keeper');
}));

test('said to the desktop companion: her own, and nothing of the one on stage', run({}, async world => {
  const mine = await world.say('在吗', null);
  assert.match(mine.prompt, /回答详细/u); assert.match(mine.prompt, /甲的复查/u); assert.doesNotMatch(mine.prompt, /简短的回复|乙的面试/u);
  assert.equal(mine.options.herFolderHint, undefined, 'the user never told her the birthday');
}));

test('what the user says to her is kept by her, not by the desktop companion; no invitation of the desktop companion rides on it', run({}, async world => {
  const before = await world.stored('c1');
  await world.say('我每天跑步。');
  assert.deepEqual((await world.stored('c2')).entries.map(entry => entry.text).slice(-1), ['我每天跑步。']);
  assert.deepEqual(await world.stored('c1'), before); assert.ok(!world.profiles.view().entries.some(entry => /跑步/u.test(entry.text)));
  assert.deepEqual(world.memorials, []);
  await world.profiles.activate(scope('c2')); assert.ok(world.profiles.view().entries.some(entry => entry.text === '我每天跑步。'), 'and it is there when she is the one on the desktop');
}));

test('a visitor\'s words to her: she knows what she knew (I-135), and nothing they say is kept as the user\'s', run({ env: { faceCheck: { host: { state: () => 'not-you', strangerLine: () => 'NOT-THEM' }, checkPhoto: async () => 'not-you' } } }, async world => {
  const before = await world.stored('c2'), { prompt } = await world.say('我每天跑步。');
  assert.match(prompt, /简短的回复/u); assert.doesNotMatch(prompt, /回答详细|面试/u);
  assert.deepEqual(await world.stored('c2'), before);
}));

test('what she only guesses is not a date the user told her', async () => {
  const entries = [{ kind: 'preference', text: '我的生日是11月10日。' }, { kind: 'pending_inference', text: '你的生日好像是11月11日' }];
  const ports = { scopeId: () => 's', shown: () => null, on: () => true, epoch: () => 1, read: async () => ({ entries }), companions: async () => {}, look: () => '', now: () => 1, add: async () => 0 };
  assert.deepEqual((await new ProfileBeside(ports as unknown as BesidePorts<never>).open(scope('c2')))!.texts(), ['我的生日是11月10日。']);
});

test('「允许记录」 off: she is given nothing and keeps nothing; turned off while she answers, her lease gives nothing more', async () => {
  await run({ recording: false }, async world => {
    const before = await world.stored('c2'), { prompt, options } = await world.say('我每天跑步。');
    assert.doesNotMatch(prompt, /简短|面试|回答详细|甲/u); assert.equal(options.herFolderHint, undefined); assert.deepEqual(await world.stored('c2'), before);
  })();
  await run({}, async world => {
    const turn = (await world.profiles.beside.open(scope('c2')))!; let stopped = 0;
    const lease = world.context.beginBeside(turn, '在吗', () => { stopped++; return true; }, { opening: false, memes: false });
    assert.match(world.context.read(lease)!, /简短/u);
    world.profiles.setEnabled(false);
    assert.equal(world.context.read(lease), null); assert.equal(turn.context(), null); assert.equal(turn.texts(), null); assert.equal(stopped, 1, 'and her request is stopped');
    assert.equal(await turn.remember({ requestId: 'r', text: '我每天跑步。' }), 0);
    world.profiles.setEnabled(true); assert.equal(turn.context(), null, 'on again does not bring the old view back');
  })();
});

test('the desktop companion\'s page or place changing does not end her lease; her own memories deleted meanwhile end it, and nothing brings them back', run({}, async world => {
  const turn = (await world.profiles.beside.open(scope('c2')))!; let stopped = 0;
  const lease = world.context.beginBeside(turn, '在吗', () => { stopped++; return true; }, { opening: false, memes: false });
  await world.profiles.activate(scope('c3')); assert.match(world.context.read(lease)!, /简短/u); assert.equal(stopped, 0);
  await world.profiles.forgetScope(scope('c2'));
  assert.equal(world.context.read(lease), null); assert.equal(await turn.remember({ requestId: 'r', text: '我每天跑步。' }), 0);
  assert.ok(!(await readdir(world.directory)).includes(`profile-${userProfileScopeId(scope('c2'))}.json`), 'the deleted profile is not written again');
  assert.equal((await world.profiles.beside.open(scope('c1')))?.texts()?.length, 2, 'the one who was on the desktop is read the same way once she is not');
  await world.profiles.activate(scope('c1')); assert.equal(await world.profiles.beside.open(scope('c1')), null, 'the one on the desktop has her own path');
}));

test('the opening\'s name and language are the card\'s of the one who answers', run({ env: { i139Chat: i139ChatEdge({ on: () => true, card: () => ({ name: '甲', language: 'zh-CN' }) }) } }, async world => {
  await world.say('在吗'); const hers = (world.w.tasks.at(-1) as { session: { relaxed: unknown } }).session.relaxed;
  assert.deepEqual(hers, { name: 'Bea', language: 'en' });
  await world.say('在吗', null); assert.deepEqual((world.w.tasks.at(-1) as { session: { relaxed: unknown } }).session.relaxed, { name: '甲', language: 'zh-CN' });
}));

test('her card gone while she answers: what she says is still read as hers, never as the desktop companion\'s', () => {
  const cards: Record<string, { id: string }> = { c1: { id: 'c1' }, c2: { id: 'c2' } };
  const store = { getActive: () => cards.c1!, getCard: (id: string) => { const card = cards[id]; if (!card) throw new Error('gone'); return card; } };
  const hers = stageTurn.card(store, 'c2', 'c1'), late = stageTurn.card(store, 'c2', 'c1'), mine = stageTurn.card(store, 'c1', 'c1');
  assert.equal(hers().id, 'c2'); delete cards.c2;
  assert.equal(hers().id, 'c2'); assert.throws(() => late(), /gone/u);
  assert.equal(mine().id, 'c1'); store.getCard = () => { throw new Error('gone'); }; assert.equal(mine().id, 'c1', 'the desktop companion\'s own falls back to the active card, as before');
});

test('her archive cannot be read, or the long window is off: the control window\'s mixed list goes to nobody on stage, and is not what a refused reply is asked again with', () => {
  const list = ['对乙说的', '乙说的', '对甲说的'], own = ['乙自己的', '对乙说的'], onStage = () => ['c2'];
  const of = (longChat: boolean, owner: string, read: () => string[] | null, others = onStage) => stageTurn.window({ longChat, owner, current: 'c1', onStage: others, list, read });
  for (const longChat of [true, false]) for (const owner of ['c1', 'c2']) {
    assert.deepEqual(of(longChat, owner, () => null), { messages: ['对甲说的'], short: ['对甲说的'] }, `${longChat} ${owner}`);
    assert.deepEqual(of(longChat, owner, () => own), { messages: own, short: own });
  }
  const alone = () => [];
  assert.deepEqual(of(true, 'c1', () => own, alone), { messages: own, short: list }, 'nobody else on stage: as before');
  assert.deepEqual(of(true, 'c1', () => null, alone), { messages: list, short: list });
  assert.deepEqual(of(false, 'c1', () => { throw new Error('not read'); }, alone), { messages: list, short: list });
});

test('the wiring asks for her window with the long window off too, and a refused reply is asked again with it', run({ longChat: true, env: { longChatMessages: (input: { knobs: { enabled: boolean } }) => input.knobs.enabled ? [{ role: 'user', content: '只和她说过的' }] : null } }, async world => {
  await world.say('在吗', 'c2', { messages: [{ role: 'user', content: '对甲说过的' }, { role: 'assistant', content: '甲答的' }, { role: 'user', content: '在吗' }] });
  const task = world.w.tasks.at(-1) as { refusalFallback: { prompt(): string } };
  assert.match(task.refusalFallback.prompt(), /只和她说过的/u); assert.doesNotMatch(task.refusalFallback.prompt(), /对甲说过的|甲答的/u);
  assert.doesNotMatch(JSON.stringify(world.w.voiceHost.history), /对甲说过的|甲答的/u, 'nor kept for a call');
}));

test('her folder: a line to someone else on stage reads and writes hers or the shared one, never the desktop companion\'s own', async () => {
  const asked: (string | null)[] = [], store = (real: string) => ({ real, list: async () => [], read: async () => null });
  const host = Object.create(HerFolderHost.prototype) as HerFolderHost;
  Object.assign(host, { options: { characterId: () => 'c1' }, generation: 1, store: store('SHARED'), state: { enabled: true, folder: 'x', real: 'SHARED', mentions: {} }, missed: new HerFolderMissedFacts(),
    own: { storeFor: (id: string | null) => { asked.push(id); return id === 'c1' ? store('OF-A') : null; }, ownedReals: () => ['OF-A'], turnNotice: () => null, againHint: () => null } });
  const own = (host as unknown as { own: { storeFor(id: string | null): unknown } }).own, a = store('OF-A'); own.storeFor = id => id === 'c1' ? a : null;
  const of = { characterId: 'c2', language: () => 'en' as const };
  assert.equal((await host.beginTurn('看看你文件夹里有什么'))?.real, 'OF-A');
  const hers = await host.beginTurn('看看你文件夹里有什么', of);
  assert.deepEqual([hers?.real, hers?.of], ['SHARED', 'c2']); assert.equal(host.enabled('c2'), true);
  (host as unknown as { state: { enabled: boolean } }).state.enabled = false;
  assert.equal(await host.beginTurn('看看你文件夹里有什么', of), null, 'and none when only the other one has a folder');
});
