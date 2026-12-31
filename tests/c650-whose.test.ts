// The full-screen stage with one, two or three characters and a visitor: whose facts, whose language, whose cut reply
// (docs/claude/2026-12-25-audit-c649-651-whose.md). Made-up data only.
import { orUnheard } from '../electron/initiative/moments/by-ear/words';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService } from '../electron/brain/companion';
import { speechBeatsFor } from '../electron/brain/speech-beats/host';
import { ChimeIn } from '../electron/brain/stage-chat/chime-in';
import { StageHearing } from '../electron/brain/stage-chat/hearing';
import { chimeFactsBlock, type ChimeFacts, type StageLine } from '../electron/brain/stage-chat/facts';
import { createTurnAwareness } from '../electron/brain/turn-awareness-host';
import { stageTurn } from '../electron/brain/turn-owner/stage-turn';
import { createHerState, StageStateHost } from '../electron/mood/her-state-host';
import { LastReplyReading } from '../electron/voice/last-reply-reading';
import { CloseCutNotice } from '../electron/unbound/close-cut';
import { WatchContinuity, type WatchContinuityPorts } from '../electron/senses/watch-continuity/continuity';
import { PoseUsesHost } from '../electron/senses/pose-uses/host';
import { unheardRestNote } from '../shared/behaviors/pose-uses/lines';
import { wiringFunction } from './helpers/wiring-source';
import { heardCutFor } from '../electron/unbound/say-line';
import { CANNOT_PERCEIVE_MEDIA_LINE } from '../shared/brain/turn-awareness';
import { emptyRelationship } from '../shared/memory/relationship';
import { localDateKey } from '../electron/memory/diary/diary-dates';
import { UNBOUND_STAGE_REQUESTS } from '../shared/unbound/company/wire';
import { stageWorld } from './helpers/stage-world';
import { chatWorld, evaluate, settle } from './helpers/chat-world';
import { steadyClock } from './helpers/steady-clock';

steadyClock();
const flush = async () => { for (let i = 0; i < 20; i++) await new Promise<void>(resolve => setImmediate(resolve)); };

function chimeWorld(over: { present?: string[] } = {}) {
  const state = { enabled: true, present: over.present ?? ['one', 'two'], visitor: false };
  const asked: { id: string; facts: ChimeFacts; signal: AbortSignal; answer(value: boolean): void }[] = [], spoken: string[] = [], rows: string[] = [];
  const chime = new ChimeIn({
    enabled: () => state.enabled, present: () => state.present, name: id => id, visitor: () => state.visitor,
    ask: (id, facts, signal) => new Promise<boolean>(answer => { asked.push({ id, facts, signal, answer }); }),
    speak: async id => { spoken.push(id); return 'said'; },
    user: () => ({ busy: null, away: null }), journal: row => { rows.push(`${row.step}:${row.outcome}`); }, clock: () => 10_000,
  });
  return { chime, state, asked, spoken, rows };
}
const line = (id: string, speaker: string | null, text: string, at = 1): StageLine => ({ id, speaker, text, at });

test('the switch going off while a decision is out: nothing is spoken', async () => {
  const w = chimeWorld();
  w.chime.heard(line('a', 'one', '你好'));
  await flush();
  w.state.enabled = false;
  w.asked[0]!.answer(true);
  await flush();
  assert.deepEqual(w.spoken, []);
  assert.ok(!w.rows.includes('line:said'), JSON.stringify(w.rows));
});

test('gate(): off, the round in flight is called off (her line being written too); on, it goes on', async () => {
  const w = chimeWorld();
  w.chime.heard(line('a', 'one', '你好'));
  await flush();
  w.chime.gate();
  assert.equal(w.asked[0]!.signal.aborted, false, 'the switch is on: nothing changes');
  w.state.enabled = false;
  w.chime.gate();
  assert.equal(w.asked[0]!.signal.aborted, true);
  assert.equal(w.asked[0]!.signal.reason, 'stop');
});

test('a visitor beginning a turn is not the user speaking, and still drops the round in flight', async () => {
  const w = chimeWorld();
  const hearing = new StageHearing({ present: () => w.state.present, scopeOf: () => ({ characterId: 'x', providerScope: 'p' }), speaker: id => ({ characterId: id, name: id }),
    append: async () => {}, heard: said => w.chime.heard(said), userSpoke: (at, visitor) => w.chime.userSpoke(at, visitor) });
  w.chime.userSpoke(1000);
  w.chime.heard(line('a', 'one', '你好'));
  w.chime.heard(line('b', 'two', '嗯'));
  await flush();
  const out = w.asked.at(-1)!;
  w.state.visitor = true;
  hearing.event({ kind: 'begin', scope: { characterId: 'one', providerScope: 'p' }, turnId: 't1', at: 5000, speaker: 'visitor' });
  assert.equal(out.signal.aborted, true, 'nobody talks over the guest');
  w.state.visitor = false;
  const facts = w.chime.facts('two');
  assert.equal(facts.sinceUserMs, 9000, "the user's last line stays at 1000");
  assert.equal(facts.streak, 2, "the lines since the user's are still counted");
});

test('one, two, three: who came on later is not told lines said before she was there', async () => {
  const w = chimeWorld({ present: ['one', 'two'] });
  w.chime.heard({ id: 'u', speaker: null, text: '用户对第一位说的私话', at: 1, to: 'one' });
  w.chime.heard(line('a', 'one', '第一位答的话'));
  w.state.present = ['one', 'two', 'three'];
  assert.deepEqual(w.chime.facts('three').recent, [], 'she was not there');
  assert.equal(w.chime.facts('two').recent.length, 2);
  w.chime.heard(line('b', 'two', '第三位在场时的话'));
  assert.deepEqual(w.chime.facts('three').recent.map(row => row.id), ['b']);
  assert.doesNotMatch(chimeFactsBlock(w.chime.facts('three')), /私话|第一位答的话/u);
  // Gone and back: what was said while she was away is not hers either.
  w.state.present = ['one', 'two'];
  w.chime.heard(line('c', 'one', '她走开时的话'));
  w.state.present = ['one', 'two', 'three'];
  assert.deepEqual(w.chime.facts('three').recent.map(row => row.id), ['b']);
});

test('item 8: a cut reply of someone who left the stage is not handed to the desktop character, nor to another one there', async () => {
  const w = stageWorld({ replyOwner: new Map([['a-reply', 'vrm-a'], ['gene-reply', 'gene']]) });
  await w.enter();
  await w.bringOut('vrm-a');
  const winA = w.windows.at(-1)!;
  w.host.stream({ id: 'a-reply', kind: 'chat', type: 'delta', text: '我还没说完' });
  await w.host.company.set('vrm-a', false);
  await w.call(UNBOUND_STAGE_REQUESTS.left, winA);
  await new Promise(resolve => setImmediate(resolve));
  const cut = { id: 'a-reply', shown: 3 };
  assert.equal(heardCutFor(w.stage, cut, null), undefined);
  assert.equal(heardCutFor(w.stage, cut, 'gene'), undefined);
  await w.bringOut('pmx-b');
  assert.equal(heardCutFor(w.stage, cut, 'pmx-b'), undefined);
  assert.equal(heardCutFor(w.stage, cut, 'gene'), undefined);
  assert.deepEqual(heardCutFor(w.stage, { id: 'gene-reply', shown: 1 }, 'gene'), { id: 'gene-reply', shown: 1 });
  w.host.exit(); w.host.quit();
});

test('a stage character: relationship lines and the cut marker are in HER card language', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-whose-lang-'));
  try {
    const companion = new CompanionService(directory, () => {});
    companion.setLanguageSource(id => id === 'bea' ? 'en' : 'zh-CN');
    await companion.relationship.seed('bea', emptyRelationship(localDateKey(Date.now())));
    const text = companion.relationship.opening('bea', { firstTurn: false })?.text ?? '';
    assert.match(text, /\[Your relationship\]/);
    assert.doesNotMatch(text, /【你们的关系】/);
    const beats = speechBeatsFor(directory);
    assert.equal(beats.cardLanguage('bea'), 'en');
    assert.equal(beats.cardLanguage('one'), 'zh-CN');
    const asked: string[] = [];
    const real = beats.archive.replyFor.bind(beats.archive);
    beats.archive.replyFor = (scope, on, language) => { asked.push(`${scope.characterId}:${language}`); return real(scope, on, language); };
    const archive = beats.longChatArchive({ chatWindowSource: () => [] }, false)!;
    archive.chatWindowSource({ characterId: 'bea', providerScope: 'p' });
    archive.chatWindowSource({ characterId: 'one', providerScope: 'p' });
    assert.deepEqual(asked, ['bea:en', 'one:zh-CN']);
    assert.equal((beats.begin(true, () => {}, false, 'bea') as unknown as { language: string }).language, 'en');
  } finally { await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
});

test('a kiss or a hug of hers that was cut reads in her own card language', () => {
  const notice = new CloseCutNotice({ language: owner => owner === 'bea' ? 'en' : 'zh-CN' });
  const cut = { at: 2, frame: 'holding', sentenceEnd: 4, saidEnd: 2 } as never;
  notice.cut({ kind: 'hug', frame: 'holding', cause: 'could-not-reach' }, cut, 'Come here.', 'bea');
  assert.doesNotMatch(notice.turnLine('bea'), /你/u);
  notice.cut({ kind: 'hug', frame: 'holding', cause: 'could-not-reach' }, cut, '过来抱抱。', 'one');
  assert.match(notice.turnLine('one'), /你/u);
});

test("turn awareness for someone else on stage: not the desktop one's tiredness or unread note, and nothing of hers is used up", () => {
  const reading = new LastReplyReading();
  const aware = createTurnAwareness({ mood: () => ({ tiredNow: () => 'drowsy' }), characterId: () => 'one', reading, now: () => 1 });
  const ask = { text: '这首歌怎么样', listening: false, screenSharing: false, scope: 'look-1' };
  reading.unread('one', 'hidden');
  const theirs = aware.line({ ...ask, other: 'two' });
  assert.doesNotMatch(theirs, /困|没能读出来/u);
  assert.ok(theirs.includes(CANNOT_PERCEIVE_MEDIA_LINE));
  const hers = aware.line(ask);
  assert.match(hers, /很困/u);
  assert.match(hers, /桌宠窗口没显示/u, 'her one-time note is still hers');
  assert.ok(hers.includes(CANNOT_PERCEIVE_MEDIA_LINE), 'explaining to the other one is not explaining to her');
  // Her own unread reply is told to her.
  reading.unread('two', 'hidden');
  assert.match(aware.line({ ...ask, other: 'two' }), /桌宠窗口没显示/u);
});

test("a visitor's turn does not count as having explained it to the user", () => {
  const aware = createTurnAwareness({ mood: () => ({ tiredNow: () => 'awake' }), characterId: () => 'one', reading: new LastReplyReading(), now: () => 1 });
  const ask = { text: '这首歌怎么样', listening: false, screenSharing: false, scope: 'look-1' };
  assert.ok(aware.line({ ...ask, visitor: true }).includes(CANNOT_PERCEIVE_MEDIA_LINE), 'she is still honest with the guest');
  assert.ok(aware.line(ask).includes(CANNOT_PERCEIVE_MEDIA_LINE), 'the user has not heard it yet');
  assert.ok(!aware.line(ask).includes(CANNOT_PERCEIVE_MEDIA_LINE), 'once to the user');
});

function herStateWorld() {
  let scope = 'one-scope';
  const stage = new StageStateHost(() => 1000);
  stage.accept({ instance: 'page-000001', seq: 1, music: 'dance', always: false });
  const taken: number[] = [];
  const host = createHerState({ stage, capture: () => ({ slots: { 'system-audio': { dance: true } } }) as never, legacy: () => null, scope: () => scope,
    contacts: () => [{ kind: 'pat', at: 900 }], body: () => { taken.push(1); return '用户刚才点了你'; }, activity: () => ({ state: 'busy', since: 0, minutes: 20 }) as never, now: () => 1000 });
  return { host, taken };
}

test("her state for someone else on stage: not the touches or the body of the desktop one, and they stay for her", () => {
  const w = herStateWorld();
  const theirs = w.host.chatTurn('', '你好', { other: 'two-scope' });
  assert.deepEqual(theirs.contacts, []);
  assert.equal(theirs.body, undefined);
  assert.equal(theirs.hearing.stage, null, "what the desktop one's body does is not said of her");
  assert.equal(theirs.hearing.source, 'system-audio', 'the sound is everyone\'s');
  assert.equal(theirs.say, 'full');
  assert.equal(w.taken.length, 0);
  const hers = w.host.chatTurn('', '你好');
  assert.deepEqual(hers.contacts, ['pat']);
  assert.equal(hers.hearing.stage?.music, 'dance', "the desktop one's body is hers to be told of");
  assert.ok(hers.body);
  assert.equal(hers.say, 'full', 'telling the other one is not telling her');
  assert.ok(theirs.user && theirs.user === hers.user, 'what the user does, both may hear');
});

test("her state on a visitor's turn: nothing between her and the user is said or used up", () => {
  const w = herStateWorld();
  const guest = w.host.chatTurn('', '你好', { visitor: true });
  assert.deepEqual(guest.contacts, []);
  assert.equal(guest.body, undefined);
  assert.equal(guest.user, undefined);
  assert.equal(w.taken.length, 0);
  const mine = w.host.chatTurn('', '你好');
  assert.deepEqual(mine.contacts, ['pat']);
  assert.ok(mine.user);
});

test("the wiring hands the turn's owner and visitor on: her state, her awareness, the current line's mark, her beats' language", async () => {
  for (const [who, visitor] of [['c1', false], ['c1', true], ['two', false], ['two', true]] as const) {
    let state: unknown, aware: { other?: string; visitor?: boolean } | undefined, current: { speaker?: string } | undefined, beatsFor: unknown = 'unasked', looks = 0;
    const world = chatWorld({ longChat: true, env: {
      longChatMessages: (input: { current: { speaker?: string } }) => { current = input.current; return null; },
      faceTurnFor: async () => ({ visitor, own: <T>(read: () => T, fallback: T) => visitor ? fallback : read(), line: '' }),
      stageTurn: { ...stageTurn, owner: () => who, receive: () => who, user: async () => null, settings: <T>(settings: T) => settings },
      selfLook: { hint: () => { looks++; return ''; }, afterMessage() {} },
      characterCards: { getCard: (id: string) => ({ id }), getActive: () => ({ id: 'c1' }) },
      herState: { chatTurn: (_persona: string, _text: unknown, turn: unknown) => { state = turn; return null; } },
      turnAwareness: { line: (input: { other?: string; visitor?: boolean }) => { aware = input; return ''; } },
      speechBeatsFor: () => ({ begin: (_on: boolean, _send: unknown, _ordered: boolean, owner: unknown) => { beatsFor = owner; return speechBeatsFor(os.tmpdir()).begin(false, () => {}); }, longChatArchive: () => null }),
    } });
    Object.assign((world.env.companion ?? {}) as object, { speechScopeOf: () => 'their-scope' });
    world.send('v1', '你是谁');
    await settle(() => world.settled('v1'), `${who} ${visitor}`);
    assert.equal(current?.speaker, visitor ? 'visitor' : undefined, `${who} ${visitor}`);
    assert.equal(aware?.other, who === 'two' ? 'two' : undefined);
    assert.equal(aware?.visitor, visitor);
    assert.deepEqual(state, { other: who === 'two' ? 'their-scope' : undefined, visitor });
    assert.equal(beatsFor, who);
    assert.equal(looks, who === 'two' || visitor ? 0 : 1, `her own glance at the user is hers to tell: ${who} ${visitor}`);
  }
});

test('a line at the door with nobody picked stays for the companion it was written to: switching at that moment, it goes back to its box', () => {
  const switching = { currentScope() { throw new Error('角色或对话正在切换，请稍后再试。'); }, currentSpeechScope() { throw new Error('角色或对话正在切换，请稍后再试。'); } };
  assert.equal(stageTurn.place(switching as never, null)(), null, 'never handed to whoever comes next');
});

test("someone else on stage is not told what she watched or how her reading ended, and both stay for her", async () => {
  const continuity = new WatchContinuity({ now: () => 1000, characterId: () => 'one', watching: () => true, screenOpening: () => 1, screenAllowed: () => true,
    resume: async () => true, journal: () => {}, userTurnInFlight: () => false } as unknown as WatchContinuityPorts);
  continuity.minimized(); await continuity.restored();
  const pose = evaluate<{ wirePoseUses(needs: unknown): PoseUsesHost; poseUsesChatTurn(text: string, owner?: string): string }>(
    `${wiringFunction('wirePoseUses')}\n${wiringFunction('poseUsesChatTurn')}\nreturn { wirePoseUses, poseUsesChatTurn };`.replace(/^export /gmu, ''),
    { PoseUsesHost, poseUses: null, herId: () => null, dayKey: () => 'day' });
  const host = pose.wirePoseUses({ characterCards: () => null, companion: () => null, journalCharacterId: () => 'one', record: () => {} });
  assert.equal(host.fact({ use: 'read-pause', event: 'ended', seconds: 90 }), true);
  const lines = evaluate<{ momentsChatTurn(text: string, owner: string): string }>(
    `${wiringFunction('momentsChatTurn')}\nreturn { momentsChatTurn };`.replace(/^export /gmu, ''),
    { orUnheard, byEarDeaf: () => '', moments: null, herAlarms: null, waits: null, secretSignals: null, watchContinuity: continuity, saidTurn: () => '', poseUsesChatTurn: pose.poseUsesChatTurn });
  assert.equal(lines.momentsChatTurn('你好', 'two'), '');
  const hers = lines.momentsChatTurn('你好', 'one');
  assert.ok(hers.includes(unheardRestNote('zh-CN')), hers);
  assert.match(hers, /一起看的事实/u);
  assert.equal(lines.momentsChatTurn('你好', 'one'), '', 'told once');
});
