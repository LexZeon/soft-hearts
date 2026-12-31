/**
 * I-309 (docs/claude/2026-12-24-own-words-gates.md): the fixed "quiet together" agreement is gone. What is left of it is what she wrote herself:
 *  - `ask=`: until then the app does not come to ask her whether she wants to reach the user while nothing is going on. You speaking, touching her,
 *    a reminder, you coming back: all of that still reaches her.
 *  - `beside`: she sits beside you at her own thing. Her body only: her looks, no hand held out and no coming up to the lens from there.
 *  - her mood counts "quiet together" by what happened: she sat beside you, and nobody said a word for ten real minutes.
 * The real hosts with a fake clock; made-up lines.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { OpeningHost } from '../electron/brain/opening-host';
import { MemoryStore } from '../electron/memory/memory';
import { lastWordAt } from '../electron/mood';
import { MoodHost } from '../electron/mood/mood';
import { HerLifeHost } from '../electron/stage/her-life/host';
import { PeekDirectorHost, type PeekLink, type PeekPorts } from '../electron/unbound/peek';
import * as said from '../electron/wiring/said-words-wiring';
import { BodyHoldLedger } from '../shared/actions';
import { DEFAULT_MOOD_PARAMETERS, type MoodCue } from '../shared/foundation/mood';
import type { PresenceView } from '../shared/senses';
import { NEUTRAL_MOOD, type PeekCommand } from '../shared/unbound/director';
import { FixedOpeningChoice } from '../shared/behaviors/opening-choice/fake';
import { QUIET_LOOK_KNOBS } from '../shared/mood';
import { SPEECH_CUE_REASON_WORDS } from '../shared/voice';
import { buildJournalEntry, describeJournalEntry } from '../shared/memory/journal';
import { herView } from './helpers/mood-body-view';
import { WIRING_PRELUDE, wiringOption } from './helpers/wiring-source';

const MINUTE = 60_000;
const local = (h: number, mi = 0) => new Date(2026, 11, 24, h, mi).getTime();

// ---------------------------------------------------------------- ask=: only "nothing is going on, she thought of you by herself"

type Presence = Pick<PresenceView, 'interrupt' | 'presence'> & Partial<PresenceView>;
const HERE: Presence = { interrupt: 'yes', presence: 'here' } as never, BACK: Presence = { interrupt: 'yes', presence: 'back', awayMinutes: 180 } as never,
  MEETING: Presence = { interrupt: 'no', presence: 'meeting' } as never;
function opening() {
  const w = { now: 10_500, held: true, presence: HERE, rest: false, welcomed: 0 };
  const asks: string[] = [], released: string[] = [], refunded: string[] = [], notes: string[] = [];
  let serial = 0;
  const loop = { offerOpportunity: (cue: MoodCue, focus?: string) => { asks.push(cue.kind === 'speech' ? focus ?? '-' : cue.kind); return cue.kind !== 'look'; }, canTake: () => true, claims: () => false, asleep: () => false, silence: () => true,
    restReminderDue: () => w.rest, quietNow: () => ({ quiet: false, reason: null }) };
  const host = new OpeningHost({ loop, chooser: new FixedOpeningChoice(['mood']), innerOn: () => true, developerMode: () => false, clock: () => w.now, random: () => 0,
    askHeld: (id: string) => w.held && id === 'gene', releaseSpeech: (c: MoodCue) => { released.push(c.id); },
    presence: { view: () => w.presence, characterId: () => 'gene', personality: () => ({ close: 2 }), welcome: () => { w.welcomed++; return true; } },
    budget: { room: () => ({ factor: 1, words: '' }), spend: () => {}, refund: (_c: string, id: string) => { refunded.push(id); } },
    journal: (row: { outcome: string; why: string }) => { notes.push(`${row.outcome}:${row.why}`); } } as unknown as ConstructorParameters<typeof OpeningHost>[0]);
  const cue = (over: Partial<MoodCue> = {}) => ({ id: `q${++serial}`, kind: 'speech', at: 10_000, until: 13_000, ...over }) as never as MoodCue;
  const view = { ...herView(), characterId: 'gene' } as never;
  return { w, host, asks, released, refunded, notes, claim: (over: Partial<MoodCue> = {}, claimants = {}, seen = view) => host.claim(cue(over), claimants, seen), view };
}

test('until the time she wrote herself the app does not ask her whether she wants to reach you; after it, and without one, as always', () => {
  const r = opening();
  assert.equal(r.claim(), 'quiet'); assert.deepEqual(r.asks, [], 'no model was asked');
  assert.equal(r.released.length, 1); assert.equal(r.refunded.length, 1); assert.deepEqual(r.notes, ['unspoken:own-ask']);
  assert.doesNotMatch(SPEECH_CUE_REASON_WORDS['own-ask'], /说好|约定/u);
  const row = buildJournalEntry({ type: 'speech-cue', characterId: 'gene', outcome: 'unspoken', why: 'own-ask' }, Date.UTC(2026, 11, 24))!;
  assert.doesNotMatch(describeJournalEntry(row, text => text), /她想开口/u, 'she was never asked');
  assert.equal(r.claim({ kind: 'motion' }), 'quiet', 'nor for a small motion to be noticed by'); assert.deepEqual(r.asks, []);
  assert.equal(r.host.claim({ id: 'other', kind: 'speech', at: 10_000, until: 13_000 } as never, {}, { ...herView(), characterId: 'mumi' } as never), 'inner', 'what one of them wrote holds nobody else');
  r.asks.length = 0; r.w.held = false;
  assert.equal(r.claim(), 'inner'); assert.equal(r.claim({ kind: 'motion' }), 'inner'); assert.deepEqual(r.asks, ['mood', 'motion']);
});

test('what happens between you reaches her all the same: a touch, a reminder or a moment, something you listen to together, a late night, a glance at what you did', () => {
  const r = opening();
  assert.equal(r.claim({}, { touch: () => true }), 'inner'); assert.equal(r.asks.at(-1), 'touch');
  assert.equal(r.claim({}, { moment: () => ({ budget: true, put: () => {} }) }), 'inner'); assert.equal(r.asks.at(-1), 'moment');
  assert.equal(r.claim({}, { memorial: () => true }), 'memorial', 'the invitation she brought up in the chat');
  const before = r.notes.length;
  r.claim({ source: { kind: 'pause' } as never }); assert.equal(r.notes.length, before, 'a pause of what you listen to is not "nothing is going on"');
  r.w.rest = true; assert.equal(r.claim(), 'inner'); assert.equal(r.asks.at(-1), 'rest'); r.w.rest = false;
  assert.equal(r.claim({ kind: 'look' }), null, 'her small window was flung about: she looks at you');
});

test('you come back: she may greet you, and what she had wanted to say comes out; in a meeting nothing is kept for later that she never wanted', () => {
  const r = opening();
  r.w.presence = BACK; r.host.tick(); assert.equal(r.w.welcomed, 1, 'the greeting is rolled as always');
  assert.equal(r.claim(), 'inner'); assert.ok(r.notes.includes('greet:back'));

  const m = opening(); m.w.presence = MEETING;
  assert.equal(m.claim(), 'quiet'); assert.equal(m.host.held.peek(m.w.now), null); assert.deepEqual(m.notes, ['unspoken:own-ask']); assert.equal(m.released.length, 1);
  m.w.held = false; assert.equal(m.claim(), 'held'); // before she wrote the time she did want to
  m.w.held = true; m.w.presence = HERE;
  m.host.tick(); assert.deepEqual(m.asks, [], 'you are free again: that alone does not bring it up before her own time');
  assert.equal(m.claim(), 'quiet'); assert.deepEqual(m.asks, []);
  m.w.presence = BACK; m.host.tick(); assert.deepEqual(m.asks, ['mood'], 'you were gone and came back: something happened');

  const b = opening(); b.w.held = false; b.w.presence = MEETING; assert.equal(b.claim(), 'held'); b.w.held = true; b.w.presence = BACK;
  assert.equal(b.claim(), 'inner', 'her next chance after you came back brings it up too'); assert.equal(b.notes.at(-1), 'delivered:back');
});

// ---------------------------------------------------------------- the wiring

const option = <T>(variable: string, name: string, env: Record<string, unknown>): T => {
  const code = ts.transpileModule(`${WIRING_PRELUDE}\nreturn (${wiringOption(variable, name)});`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  return new Function(...Object.keys(env), code)(...Object.values(env)) as T;
};
let beside: { since: number } | undefined;
const companion = { mood: { get: () => ({ expressions: true, characterId: 'gene', beside }) } };

test('the last gate before a line of hers knows only sleep; her own urge waits for her own time', () => {
  let asleep = false, held = false;
  const resting = option<() => boolean>('proactiveSpeechGate', 'resting', { companion, innerLoopHost: { loop: { asleep: () => asleep } } });
  beside = { since: 1 }; assert.equal(resting(), false, 'nothing she keeps of your words stops a line of hers here'); beside = undefined; asleep = true; assert.equal(resting(), true);
  const enabled = option<() => boolean>('impulse', 'enabled', { store: { current: {} }, companion, ownAskHeld: (id: string) => held && id === 'gene' });
  assert.equal(enabled(), true); held = true; assert.equal(enabled(), false);
});

test('sitting beside you she does not hold out her hand by herself: her body is turned aside', () => {
  const enabled = option<() => boolean>('hands', 'enabled', { store: { current: {} }, companion });
  assert.equal(enabled(), true); beside = { since: 1 }; assert.equal(enabled(), false); beside = undefined;
});

test('full screen: sitting beside you she does not come up to the lens by herself, and does again once she is up', () => {
  const run = (beside: boolean) => {
    let now = 1_700_000_000_000; const sent: PeekCommand[] = [];
    const ports: PeekPorts = { clock: () => now, random: () => 0.4, idleSeconds: () => 300, asleep: () => false, inCall: () => false, beside: () => beside, userTalking: () => false, mood: () => ({ ...NEUTRAL_MOOD, O: 80 }),
      lastInteractionAt: () => null, answered: () => true, readingAloud: () => false, every: () => () => {}, body: new BodyHoldLedger() };
    const link: PeekLink = { shown: () => true, fullscreen: () => false, send: command => { sent.push(command); }, changed: () => {} };
    const peek = new PeekDirectorHost(ports, link);
    for (let i = 0; i < 300; i++) { now += 1_000; peek.tick(); }
    return sent.some(command => command.type === 'start');
  };
  assert.equal(run(true), false); assert.equal(run(false), true);
});

// ---------------------------------------------------------------- beside: from her mark to her body

test('beside: 25 s after you two last spoke she is at something of her own, never only "keeping you company"; up again, as always', () => {
  const settle = (beside: boolean) => {
    let now = local(20); const life = new HerLifeHost({ file: () => null, diagnosticsFile: () => null, developerMode: () => false, changed: () => {}, clock: () => now, random: () => 0.01 });
    const tick = () => life.tick('gene', { now, beside, expressions: true, canExpress: true, phase: 'idle', lastInteractionAt: local(20), fatigue: 'awake', parameters: DEFAULT_MOOD_PARAMETERS, mood: 'calm', localMinute: 1200 });
    tick(); const doing: string[] = [];
    for (let i = 0; i < 60; i++) { now += 1_000; tick(); doing.push(life.view('gene')?.activity ?? 'company'); }
    return { at: doing.findIndex(one => one !== 'company') + 1, last: doing.at(-1) };
  };
  const beside = settle(true); assert.ok(beside.at >= QUIET_LOOK_KNOBS.settleSeconds && beside.at <= QUIET_LOOK_KNOBS.settleSeconds + 2, String(beside.at)); assert.notEqual(beside.last, 'company');
  assert.equal(settle(false).last, 'company', 'otherwise she still keeps you company a minute later');
});

async function mood(t: { after(run: () => unknown): void }) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'sh-i309-mood-')), w = { now: local(14), beside: null as { since: number } | null, away: false };
  const host = new MoodHost(directory, () => {}, () => w.now); await host.load(); host.activate('gene');
  t.after(async () => { await host.flush(); await rm(directory, { recursive: true, force: true }); });
  const notes: number[] = [], note = host.moments.note.bind(host.moments);
  host.moments.note = ((kind: string, ...rest: unknown[]) => { const did = (note as (...a: unknown[]) => boolean)(kind, ...rest); if (did && kind === 'quiet-together') notes.push(w.now); return did; }) as never;
  host.company.besideFrom(() => w.beside); host.company.awayFrom(() => w.away);
  const go = (minutes: number, each?: (second: number) => void) => { for (let i = 0; i < minutes * 60; i++) { w.now += 1_000; host.tick(true); each?.(i); } };
  return { w, host, notes, go, view: () => host.get() };
}

test('"quiet together" is what happened: beside you, and ten real minutes without a word from either of you', async t => {
  const silent = await mood(t); silent.host.event({ type: 'chat', id: 'm1' }); silent.w.beside = { since: silent.w.now };
  silent.go(9); assert.equal(silent.notes.length, 0); silent.go(2); assert.equal(silent.notes.length, 1);
  assert.deepEqual(silent.view().beside, silent.w.beside, 'the windows see that she sits there');

  const talking = await mood(t); talking.w.beside = { since: talking.w.now }; let n = 0;
  talking.go(40, i => { if (i % 480 === 0) talking.host.event({ type: 'chat', id: `m${++n}` }); });
  assert.equal(talking.notes.length, 0, 'she sat there, but you two talked every eight minutes');

  const she = await mood(t); she.w.beside = { since: she.w.now }; she.go(8); const line = she.w.now; she.host.company.wordsFrom(() => lastWordAt([{ createdAt: line }, { createdAt: line - 60 * MINUTE }]));
  she.go(9); assert.equal(she.notes.length, 0, 'she said something herself: the archive has it'); she.go(2); assert.equal(she.notes.length, 1);
  assert.equal(lastWordAt([]), null);
  const unread = await mood(t); unread.w.beside = { since: unread.w.now }; unread.host.company.wordsFrom(() => { throw new Error('not read'); }); unread.go(30); assert.equal(unread.notes.length, 0, 'the chat cannot be read: nothing is claimed');

  const gone = await mood(t); gone.w.beside = { since: gone.w.now }; gone.w.away = true; gone.go(30); assert.equal(gone.notes.length, 0, 'you were not there'); gone.w.away = false;
  gone.go(9); assert.equal(gone.notes.length, 0); gone.go(2); assert.equal(gone.notes.length, 1);

  const usual = await mood(t); usual.host.event({ type: 'chat', id: 'm1' }); usual.go(30); assert.equal(usual.notes.length, 0, 'only not talking is not sitting together'); assert.equal(usual.view().beside, undefined);
});

test('it does her good in measure, and she is not left alone: boredom ebbs while she sits there, not while you are away', async t => {
  const run = async (beside: boolean) => { const r = await mood(t); r.host.event({ type: 'chat', id: 'm1' }); if (beside) r.w.beside = { since: r.w.now }; r.go(60); return r; };
  const alone = await run(false), together = await run(true), a = alone.view().snapshot, b = together.view().snapshot;
  assert.ok(together.notes.length >= 1 && together.notes.length <= 3, String(together.notes.length));
  assert.ok(b.values.C < a.values.C - 0.1 && b.values.O > a.values.O + 0.1);
  assert.ok(a.boredom > 0.5 && b.boredom < 0.05, `boredom ${a.boredom} / ${b.boredom}`);
  alone.w.beside = { since: alone.w.now }; alone.host.event({ type: 'chat', id: 'm2' }); const start = alone.view().snapshot.boredom; alone.go(10); const early = alone.view().snapshot.boredom; alone.go(40);
  assert.ok(start > 30 && early < start && alone.view().snapshot.boredom < 5, `${start} / ${early} / ${alone.view().snapshot.boredom}`);
  const left = await mood(t); left.host.event({ type: 'chat', id: 'm1' }); left.w.beside = { since: left.w.now }; left.w.away = true; left.go(60);
  assert.ok(left.view().snapshot.boredom > 0.5, 'a chair beside an empty one');
});

test('her own mark is all it takes: she sits down by it, the time she wrote holds only the idle question, and it is over when she lets the words go, takes up something else, falls asleep or another is there', async t => {
  const r = await mood(t), dir = await mkdtemp(path.join(os.tmpdir(), 'sh-i309-said-')), memory = new MemoryStore(dir); await memory.load();
  t.after(async () => { await memory.flush(); await rm(dir, { recursive: true, force: true }); });
  const host = said.wireSaidWords({ file: () => path.join(dir, 'said-words.json'), memory, recording: () => true, english: () => false, on: () => true, clock: () => r.w.now });
  await host.store.load(); t.after(() => host.store.flush());
  r.host.company.besideFrom(said.besideNow, said.besideOver);
  let turn = 0;
  const say = async (text: string, marks: string[]) => { const scope = { characterId: 'gene', providerScope: 'claude' }, turnId = `t${++turn}`;
    await memory.beginTurn(scope, { id: turnId, userText: text, at: r.w.now }); said.saidTurn('gene', { id: turnId, scope });
    await memory.appendAssistant(scope, turnId, '好。', r.w.now); await memory.finishTurn(scope, turnId, 'complete', r.w.now); said.takeSaid(marks, { owner: 'gene', turnId, scope }); };
  await say('今天好累', []); assert.equal(r.view().beside, undefined); assert.equal(said.ownAskHeld('gene'), false);
  await say('陪我待会儿', ['said|keep|beside']); assert.deepEqual(r.view().beside, { since: r.w.now }); assert.equal(said.ownAskHeld('gene'), false, 'no time written: she is asked as always');
  await say('先别说话', ['said|keep|ask=40m']); assert.equal(said.ownAskHeld('gene'), true);
  r.go(41); assert.equal(said.ownAskHeld('gene'), false, 'her own time came'); assert.ok(r.view().beside, 'and she sits there still');
  await say('好了，聊聊吧', ['said|done=1', 'said|done=2']); assert.equal(r.view().beside, undefined);

  const again = async () => { await say(`再陪我坐会儿 ${turn}`, ['said|keep|beside']); assert.ok(r.view().beside); };
  await again(); r.host.company.getsUp('gene'); assert.equal(r.view().beside, undefined); assert.ok(said.saidList('gene').items.length, 'the words stay');
  await again(); r.host.activate('mumi'); r.go(1); r.host.activate('gene'); assert.equal(r.view().beside, undefined, 'another one was here in between');
  await again(); r.host.company.tick('gene', r.w.now, null, true); assert.equal(r.view().beside, undefined, 'she slept');
});

test('asking whether you are away may read her mood (the app does): that must not call itself again', async t => {
  const r = await mood(t); r.host.event({ type: 'chat', id: 'm1' }); r.w.beside = { since: r.w.now };
  let depth = 0, deepest = 0; // electron/senses/user-activity: presence() reads her last interaction through mood.get()
  r.host.company.awayFrom(() => { deepest = Math.max(deepest, ++depth); try { if (depth < 4) { r.w.now += 1; r.host.get(); } return false; } finally { depth--; } });
  r.go(1); r.host.get();
  assert.equal(deepest, 1);
});

test('another one comes on stage: she starts on her feet, also if her words were kept while she stood by as a guest', async t => {
  const r = await mood(t), sitting = new Map([['mumi', { since: r.w.now - 60 * MINUTE }]]);
  r.host.company.besideFrom(id => sitting.get(id) ?? null, id => { sitting.delete(id); });
  r.go(1); r.host.activate('mumi'); r.go(1);
  assert.equal(r.view().beside, undefined); assert.equal(r.notes.length, 0);
});

test('she herself takes up something else: up from beside you; refused, she stays where she is', () => {
  const over: string[] = []; let did = true;
  const life = option<{ switch(id: string, activity: string): boolean }>('innerLoopHost', 'herLife', { companion: { herLifeOffer: () => null, herLifeSwitch: () => did }, companionCanExpress: () => true, besideOver: (id: string) => { over.push(id); } });
  assert.equal(life.switch('gene', 'humming'), true); assert.deepEqual(over, ['gene']);
  did = false; assert.equal(life.switch('gene', 'humming'), false); assert.equal(over.length, 1);
});
