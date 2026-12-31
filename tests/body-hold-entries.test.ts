// I-279: every door through which a big action of hers starts is registered with her body's table (shared/behaviors/body-hold/entries.ts),
// and the registered doors really ask it. The public methods are read from each host class's declaration (the TypeScript parser over its
// source file: names and modifiers only, nothing evaluated); a new public method on one of these hosts fails here until it is listed as an
// entry (with its column) or as not an entry (with why). Then the entries are driven with her asleep through a ledger that records what
// was asked: each asked its registered column, and nothing reached her page.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { ACTION_KIND_HOLDS, BODY_COLUMNS, BODY_ENTRIES, BODY_HOST_FILES, BODY_HOLD_KINDS, BODY_NOT_ENTRIES, BodyHoldLedger, type BodyHost, type BodySource, type BodyStart } from '../shared/actions';
import { ACTION_KINDS } from '../shared/unbound/action-ends';
import { NEUTRAL_HAND_STYLE } from '../shared/behaviors/hands/knobs';
import { HandsHost } from '../electron/initiative/hands/host';
import { emptyHandsLedger, type HandsMood } from '../shared/behaviors/hands/choose';
import { LifeHost, type LifeLink, type LifePorts, type LifeReadings } from '../electron/unbound/life';
import { PeekDirectorHost, type PeekLink, type PeekPorts } from '../electron/unbound/peek';
import { CloseMomentsHost } from '../electron/unbound/close-moments';
import { RpsHost } from '../electron/initiative/rps/host';
import { GiveHost } from '../electron/initiative/give/host';
import { NEUTRAL_MOOD, type PeekCommand } from '../shared/unbound/director';
import type { LifeCommand } from '../shared/unbound/life/types';
import { referenceSize } from '../shared/unbound/screen-terms';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';

/** The public methods a class declares (no `private` / `protected`, no accessors, no constructor). */
function publicMethods(file: string, className: string): string[] {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const out: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isClassDeclaration(node) && node.name?.text === className) {
      for (const member of node.members) {
        if (!ts.isMethodDeclaration(member) || !member.name || !ts.isIdentifier(member.name)) continue;
        const mods = ts.getModifiers(member) ?? [];
        if (mods.some(m => m.kind === ts.SyntaxKind.PrivateKeyword || m.kind === ts.SyntaxKind.ProtectedKeyword || m.kind === ts.SyntaxKind.StaticKeyword)) continue;
        out.push(member.name.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...new Set(out)];
}

for (const host of Object.keys(BODY_HOST_FILES) as BodyHost[]) {
  test(`${host}: every public method is an entry (with its column) or listed as not one; nothing listed is gone`, () => {
    const methods = publicMethods(BODY_HOST_FILES[host], host);
    assert.ok(methods.length > 2, `${host}: its methods were read (${methods.join(', ')})`);
    const entries = new Set(BODY_ENTRIES.filter(e => e.host === host).map(e => e.method)), not = BODY_NOT_ENTRIES[host];
    for (const method of methods) assert.ok(entries.has(method) || method in not, `${host}.${method}: a new public method: an entry of her body's table, or listed as not one (and why)`);
    for (const method of [...entries, ...Object.keys(not)]) assert.ok(methods.includes(method), `${host}.${method} is listed but the class has no such public method`);
    for (const method of entries) assert.ok(!(method in not), `${host}.${method}: listed twice`);
  });
}

test('every entry asks a column the table has (a game only from you, an offer only of her own)', () => {
  for (const e of BODY_ENTRIES) assert.ok(BODY_COLUMNS[e.start].includes(e.source), `${e.host}.${e.method}: ${e.start}.${e.source}`);
});

test('the two halves name the same big actions: every action kind of the interruption arbiter is a row here or a small thing that never holds her', () => {
  assert.deepEqual(Object.keys(ACTION_KIND_HOLDS).sort(), [...ACTION_KINDS].sort());
  for (const hold of Object.values(ACTION_KIND_HOLDS)) assert.ok(hold === null || (BODY_HOLD_KINDS as readonly string[]).includes(hold));
});

// ---- the entries, driven with her asleep ----------------------------------------------------------------------------------------------

/** A ledger with her asleep that remembers what was asked (claim or ask). */
function asleepLedger() {
  const ledger = new BodyHoldLedger(), asked: string[] = [];
  ledger.probe('sleep', () => true);
  const claim = ledger.claim.bind(ledger), ask = ledger.ask.bind(ledger);
  ledger.claim = (start: BodyStart, source: BodySource, note?: boolean) => { asked.push(`${start}.${source}`); return claim(start, source, note); };
  ledger.ask = (start: BodyStart, source: BodySource) => { asked.push(`${start}.${source}`); return ask(start, source); };
  return { ledger, asked };
}
const columnsOf = (host: BodyHost, method: string) => BODY_ENTRIES.filter(e => e.host === host && e.method === method).map(e => `${e.start}.${e.source}`);
const V = (o: Partial<Record<'D' | 'O' | 'E' | 'N' | 'C' | 'S', number>> = {}) => ({ D: 50, O: 50, E: 50, N: 50, C: 50, S: 50, ...o }) as HandsMood['values'];

/** Drives one entry: it asked one of its registered columns first, and nothing went out. */
function drive(host: BodyHost, method: string, asked: string[], sent: unknown[], run: () => void): void {
  const before = asked.length;
  run();
  assert.ok(asked.length > before, `${host}.${method}: asked her body's table`);
  assert.ok(columnsOf(host, method).includes(asked[before]), `${host}.${method}: asked ${asked[before]}, registered ${columnsOf(host, method).join(' / ')}`);
  assert.deepEqual(sent, [], `${host}.${method}: nothing started while she sleeps`);
}

test('HandsHost: each entry asks the table (her own wish, your resting mouse, a plan, a won game, her reply wrote it); asleep, no reach starts', () => {
  const { ledger, asked } = asleepLedger(), sent: unknown[] = [], due: (() => void)[] = [];
  let stored = emptyHandsLedger();
  const hands = new HandsHost({
    store: { load: async () => {}, loaded: () => true, ledger: () => stored, set: async (_id, next) => { stored = next; return true; }, eraseRecorded: async () => {} },
    enabled: () => true, free: () => true, body: ledger, characterId: () => 'gene', mood: () => ({ values: V({ O: 90 }), baseline: V(), evidence: 1, A: 0.1 }),
    send: event => { sent.push(event); return true; }, moment: () => {}, recording: () => true, clock: () => Date.UTC(2026, 11, 5, 8, 0, 0), random: () => 0,
    timers: { set: run => { due.push(run); return due.length; }, clear: () => {} },
  });
  const flush = () => { for (const run of due.splice(0)) run(); };
  drive('HandsHost', 'claimCue', asked, sent, () => hands.claimCue({ id: 'cue-1', kind: 'motion' }));
  drive('HandsHost', 'request', asked, sent, () => hands.request(true, { use: 'hold' }));
  drive('HandsHost', 'planNoted', asked, sent, () => hands.planNoted('early'));
  drive('HandsHost', 'gameEnded', asked, sent, () => { hands.gameEnded('her'); flush(); });
  drive('HandsHost', 'replyDone', asked, sent, () => { hands.replyDone(['high-five'], 'gene'); flush(); });
  drive('HandsHost', 'offerHalf', asked, sent, () => { assert.equal(hands.offerHalf({ characterId: 'gene', use: 'high-five', when: 'return', waitMs: 9000, closeMs: 850, low: 0, style: NEUTRAL_HAND_STYLE, ended: () => {}, back: () => {} }), false); });
});

function lifeRig(ledger: BodyHoldLedger) {
  const sent: LifeCommand[] = [];
  const ports: LifePorts = {
    clock: () => Date.UTC(2026, 11, 5, 8, 0, 0), random: () => 0.5, readings: () => ({ idleSeconds: 120, state: 'pause' } as Partial<LifeReadings>),
    asleep: () => false, inCall: () => false, waiting: () => false, typing: () => false, readingAloud: () => false,
    mood: () => ({ ...NEUTRAL_MOOD }), lastInteractionAt: () => null, answered: () => true, every: () => () => {}, body: ledger,
  };
  const link: LifeLink = { shown: () => true, fullscreen: () => false, out: () => true, send: command => sent.push(command), here: () => ({ across: 0.8, size: referenceSize(8) }),
    toWorld: spot => ({ xM: (spot.across - 0.5) * 3, depthM: 4.275 / spot.size - 0.55 }), arrived: () => {}, peekActive: () => false, interruptPeek: () => {}, changed: () => {}, nearSize: () => referenceSize(2) };
  const feels: { now: unknown } = { now: null }; ports.gazeMood = () => feels.now as never;
  return { life: new LifeHost(ports, link), sent, feels };
}

test('LifeHost: a go-word of her reply and the panel\'s trial ask the table; asleep, she stays (tick: her own walk asks it too, see body-hold-paths)', () => {
  const { ledger, asked } = asleepLedger(), { life, sent, feels } = lifeRig(ledger);
  const starts = () => sent.filter(c => c.type === 'start');
  drive('LifeHost', 'goAsk', asked, starts(), () => { assert.equal(life.goAsk({ goBeat: 'come-near' }), 'stay'); });
  assert.deepEqual(starts(), []);
  feels.now = { expressions: true, worry: { id: 'worry-1-urgent', stage: 'urgent', ageMs: 0, strength: 1 } }; // I-313
  drive('LifeHost', 'worried', asked, starts(), () => { life.worried(); });
  assert.deepEqual(starts(), []);
  drive('LifeHost', 'trial', asked, starts(), () => { assert.equal(life.trial('place'), false); });
  assert.deepEqual(starts(), []);
});

test('PeekDirectorHost: letting her go close, her reply\'s kiss / hug and the panel\'s trial ask the table; asleep, nothing comes up to the lens', () => {
  const { ledger, asked } = asleepLedger(), sent: PeekCommand[] = [];
  const close = new CloseMomentsHost({ clock: () => 0, random: () => 0.4, day: () => 'today', mood: () => ({ ...NEUTRAL_MOOD, O: 80 }), view: () => null, typing: () => false, moment: () => true });
  const ports: PeekPorts = { clock: () => 1_700_000_000_000, random: () => 0.4, idleSeconds: () => 300, asleep: () => false, inCall: () => false, userTalking: () => false,
    mood: () => ({ ...NEUTRAL_MOOD, O: 80 }), lastInteractionAt: () => null, answered: () => true, readingAloud: () => false, every: () => () => {}, close, body: ledger };
  const link: PeekLink = { shown: () => true, fullscreen: () => false, send: c => sent.push(c), changed: () => {} };
  const peek = new PeekDirectorHost(ports, link);
  const starts = () => sent.filter(c => c.type === 'start');
  drive('PeekDirectorHost', 'pulledNear', asked, starts(), () => { assert.equal(peek.pulledNear(5_000), false); });
  drive('PeekDirectorHost', 'report', asked, starts(), () => { assert.equal(peek.report({ closeBeat: 'hug' }), 'lighter'); });
  drive('PeekDirectorHost', 'report', asked, starts(), () => { assert.equal(peek.report({ foreheadWait: { u: 0, v: 0.5 } }), 'later'); }); // I-278
  drive('PeekDirectorHost', 'chatBeat', asked, starts(), () => { assert.equal(peek.chatBeat('kiss'), 'lighter'); });
  drive('PeekDirectorHost', 'trial', asked, starts(), () => { assert.equal(peek.trial(), false); });
  assert.deepEqual(starts(), []);
});

test('RpsHost: a match you accepted and the panel\'s test ask the table at its one start; asleep, no match', () => {
  const { ledger, asked } = asleepLedger(), views: unknown[] = [];
  let n = 0;
  // The store answers everything a match reads at its start: without the claim the start goes through and the assertion below says so.
  const rps = new RpsHost({ store: { games: () => [], clears: () => 0, record: async () => true, flush: async () => {} } as never,
    character: () => ({ id: 'gene', persona: 'P', parameters: DEFAULT_MOOD_PARAMETERS, snapshot: { primary: 'happy', values: { D: 70, O: 50, E: 55, N: 50, C: 40 } }, fatigue: null, herLife: 'company' }) as never,
    visible: () => true, recording: () => false, localDate: () => '2026-12-05', publish: (view: unknown) => views.push(view), mood: () => {}, chatBusy: () => false,
    clock: () => 1_000, random: () => 0.5, nonce: () => `nonce${++n}`, createId: () => `id${++n}`, timers: { set: () => 0, clear: () => {} }, body: ledger } as never);
  drive('RpsHost', 'testStart', asked, [], () => { assert.equal(rps.testStart(), false); });
  assert.equal(rps.active, false);
  assert.equal(rps.testInvite(), true);
  const invite = views.at(-1) as { id: string };
  drive('RpsHost', 'respond', asked, [], () => { rps.respond({ id: invite.id, action: 'accept' }); });
  assert.equal(rps.active, false);
});

test('GiveHost: her opening choice asks the table before it plans anything; asleep, she offers nothing', () => {
  const { ledger, asked } = asleepLedger(), sent: unknown[] = [];
  const give = new GiveHost({ store: { load: async () => {}, loaded: () => true, list: () => [], ledger: () => null, setLedger: async () => true, add: async () => null, remove: async () => false,
    mark: async () => false, picture: async () => null } as never, enabled: () => true, mood: () => null, user: () => ({ localMinute: 600, tired: false, stillMinutes: null }),
    pictureHere: () => true, specialDay: () => false, send: event => { sent.push(event); return true; }, moment: () => {}, recording: () => false, thumb: () => null, body: ledger });
  drive('GiveHost', 'peek', asked, sent, () => { assert.equal(give.peek('gene'), null); });
});
