// I-247 step 2: her own time (docs/claude/2026-11-27-i247-step2-ledger-quota.md). The quota and its week, the ledger, the gates, the
// keepsake written inside the quota, what she is told, the page's requests, and that her chat's and every other call's usage never
// reach this ledger. Temporary folders and fake model calls only; no real Claude, no real profile.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import {
  countedLetters, emptyOwnTimeLedger, lettersOf, ownTimeBudget, ownTimeView, quotaRaises, readOwnTimeControlRequest, readOwnTimeLedger, weekOf,
  type OwnTimeLedger, type OwnTimeQuota, type OwnTimeRow, type OwnTimeSkip,
} from '../shared/initiative/own-time';
import { ownTimeChatLine } from '../shared/initiative/own-time-words';
import { ownTimeRaiseConfirmation } from '../shared/initiative/own-time-confirm';
import { OWN_TIME_KNOBS } from '../shared/behaviors/own-time/knobs';
import { noteRateLimitEvent, resetSubscriptionWindow, subscriptionWindow } from '../electron/brain/subscription-window';
import { noteStreamKind } from '../electron/brain/claude-stream-kinds';
import { reportTurnUsage } from '../electron/brain/turn-usage';
import { HerFolderHost } from '../electron/initiative/her-folder/host';
import { HerFolderStore } from '../electron/initiative/her-folder/store';
import { KeepsakeHost, type KeepsakePieceResult, type OwnPieceGuard } from '../electron/initiative/her-folder/keepsake';
import { keepsakeCall } from '../electron/initiative/her-folder/keepsake-model';
import { parseKeepsake, keepsakePrompt } from '../electron/initiative/her-folder/keepsake-prompt';
import { OwnTimeHost, type OwnTimeHostOptions } from '../electron/initiative/own-time/host';
import { ownTimeLiveReason } from '../electron/initiative/own-time/wiring';
import { ownTimeChannelView, ownTimeQuotaNeedsConsent } from '../electron/safety/agent-channel/tools/own-time-setting';
import { KEEPSAKE_FORMS } from '../shared/memory/keepsake';

const temps: string[] = [];
after(() => { for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });
const temp = (label: string) => { const dir = mkdtempSync(path.join(os.tmpdir(), `sh-own-time-${label}-`)); temps.push(dir); return dir; };
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();
const NOV27 = at(2026, 11, 27); // a Friday
const DAY = 86_400_000;
const visible = (dir: string) => readdirSync(dir).filter(name => !name.startsWith('.')).sort();
const USAGE = (costUsd: number | null) => ({ inputTokens: 2, outputTokens: 1400, cacheWriteTokens: 2800, cacheReadTokens: 0, costUsd });
const LETTER = (name = '给你的信.md', keep = 'private', say = '') =>
  `{"name":"${name}","say":${JSON.stringify(say)},"keep":"${keep}"}\n今天你不在，我就自己坐下来给你写了几句话，想到哪写到哪，等你回来慢慢看。`;
const row = (over: Partial<OwnTimeRow>): OwnTimeRow => ({ id: Math.random().toString(36).slice(2), at: NOV27, kind: 'letter', name: 'x.md', by: 'her', status: 'done', letters: 1, ...over });
const ledgerWith = (quota: OwnTimeQuota, rows: OwnTimeRow[], extra: Partial<OwnTimeLedger> = {}): OwnTimeLedger =>
  ({ ...emptyOwnTimeLedger(), quota, characters: { gene: { rows, nextAt: null, untold: [] } }, ...extra });

// ---------------------------------------------------------------- the pure model

test('quota: opening or a bigger tier is a raise (asks first); smaller or off never is', () => {
  assert.equal(quotaRaises('off', 'small'), true);
  assert.equal(quotaRaises('small', 'large'), true);
  assert.equal(quotaRaises('large', 'small'), false);
  assert.equal(quotaRaises('small', 'off'), false);
  assert.equal(quotaRaises('medium', 'medium'), false);
});

test('letters: from the reported cost at 0.05 USD a letter; no cost means not known (null), never zero', () => {
  assert.equal(lettersOf(USAGE(0.0504)), 1.01);
  assert.equal(lettersOf(USAGE(0.1)), 2);
  assert.equal(lettersOf(USAGE(null)), null);
  assert.equal(lettersOf(null), null);
});

test('the week: the subscription\'s seven-day window when its reset is known, else Monday 00:00 local', () => {
  const sub = weekOf(NOV27, NOV27 + 2 * DAY);
  assert.equal(sub.source, 'subscription'); assert.equal(sub.end - sub.start, 7 * DAY); assert.ok(Math.abs(sub.end - (NOV27 + 2 * DAY)) < 60_000);
  const cal = weekOf(NOV27, null);
  assert.equal(cal.source, 'calendar'); assert.equal(new Date(cal.start).getDay(), 1); assert.equal(new Date(cal.start).getHours(), 0);
  assert.equal(weekOf(NOV27, NOV27 - 1).source, 'calendar', 'a reset already past is not a window');
  assert.equal(weekOf(NOV27, NOV27 + 30 * DAY).source, 'calendar', 'a reset far away is not this week');
});

test('the budget: only her own pieces count (special days and 你要的 do not); a piece in progress counts its reservation; one whole per-piece cap must be left', () => {
  assert.equal(countedLetters(row({ special: true, letters: 3 })), 0);
  assert.equal(countedLetters(row({ by: 'you', letters: 3 })), 0);
  assert.equal(countedLetters(row({ status: 'doing', letters: 0, reserved: 2 })), 2);
  const small = ownTimeBudget(ledgerWith('small', [row({ letters: 1 }), row({ letters: 1, special: true }), row({ by: 'you', letters: 1 })]), NOV27, null);
  assert.equal(small.available, 5); assert.equal(small.spent, 1); assert.equal(small.remaining, 4); assert.equal(small.canStart, true);
  const short = ownTimeBudget(ledgerWith('small', [row({ letters: 1.5 }), row({ letters: 1.6 })]), NOV27, null);
  assert.equal(short.remaining, 1.9); assert.equal(short.canStart, false, '1.9 left is less than one per-piece cap of 2: no call');
  const exact = ownTimeBudget(ledgerWith('small', [row({ letters: 3 })]), NOV27, null);
  assert.equal(exact.canStart, true, 'exactly one cap left: one more');
  assert.equal(ownTimeBudget(ledgerWith('off', []), NOV27, null).canStart, false, 'off: never');
  const inFlight = ownTimeBudget(ledgerWith('small', [row({ letters: 2 }), row({ status: 'doing', letters: 0, reserved: 2 })]), NOV27, null);
  assert.equal(inFlight.canStart, false, 'the reservation of the one in progress counts');
});

test('the carry: what last week left comes along, at most one week\'s allowance; the per-piece cap does not grow', () => {
  const week = weekOf(NOV27, null), last = week.start - 7 * DAY;
  const carried = ownTimeBudget(ledgerWith('small', [row({ at: last + DAY, letters: 1 })], { weeks: { [`c${last}`]: 5 } }), NOV27, null);
  assert.equal(carried.carried, 4); assert.equal(carried.available, 9); assert.equal(carried.tier!.perPiece, 2);
  const capped = ownTimeBudget(ledgerWith('small', [], { weeks: { [`c${last}`]: 150 } }), NOV27, null);
  assert.equal(capped.carried, 5, 'never more than one week of the current tier');
  assert.equal(ownTimeBudget(ledgerWith('small', []), NOV27, null).carried, 0, 'off last week: nothing to carry');
});

test('read back: anything odd dropped; a piece still "doing" becomes "unfinished" (interrupted), counts its reservation, and is told to her', () => {
  const { ledger, repaired } = readOwnTimeLedger({ quota: 'small', paused: 'yes', scope: { letters: false }, characters: { gene: { rows: [
    { id: 'a', at: NOV27, kind: 'letter', name: 'a.md', by: 'her', status: 'doing', letters: 0, reserved: 2 },
    { id: 'b', at: NOV27, kind: 'poem', name: 'b.md', by: 'her', status: 'done', letters: 1 },
    { id: 'c', at: NOV27, kind: 'letter', name: 'c.md', by: 'stranger', status: 'done', letters: 1 },
  ], nextAt: 5, untold: ['zz'] } } });
  assert.deepEqual(repaired, ['a']);
  assert.equal(ledger.paused, false); assert.equal(ledger.scope.letters, false); assert.equal(ledger.quota, 'small');
  const rows = ledger.characters.gene.rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'unfinished'); assert.equal(rows[0].why, 'interrupted'); assert.equal(rows[0].letters, 2); assert.equal(rows[0].estimated, true);
  assert.deepEqual(ledger.characters.gene.untold, ['a']);
  assert.equal(readOwnTimeLedger('nonsense').ledger.quota, 'off', 'a bad file is off');
});

test('the page\'s requests are a closed set', () => {
  assert.deepEqual(readOwnTimeControlRequest({ ownTime: 'quota', level: 'small' }), { ownTime: 'quota', level: 'small' });
  assert.deepEqual(readOwnTimeControlRequest({ ownTime: 'pause', on: true }), { ownTime: 'pause', on: true });
  assert.equal(readOwnTimeControlRequest({ ownTime: 'quota', level: 'huge' }), null);
  assert.equal(readOwnTimeControlRequest({ ownTime: 'quota', level: 'small', via: 'confirmed' }), null, 'the page can never say it was confirmed');
  assert.equal(readOwnTimeControlRequest({ ownTime: 'withdraw', row: '' }), null);
  assert.equal(readOwnTimeControlRequest({ own: 'revoke' }), null);
});

test('the raise dialog says what it costs and that her chat does not count', () => {
  const text = ownTimeRaiseConfirmation('off', 'small');
  assert.match(text.title, /打开/);
  assert.match(text.detail, /每周约 5 封信/); assert.match(text.detail, /单件最多 2 封/); assert.match(text.detail, /0\.05 美元/); assert.match(text.detail, /75%/);
  assert.match(text.detail, /聊天、通话/);
  assert.match(ownTimeRaiseConfirmation('small', 'large').title, /调大/);
});

// ---------------------------------------------------------------- the subscription window (brain interface)

test('the subscription window: only the seven-day share and reset are read; a stale or malformed event changes nothing', () => {
  resetSubscriptionWindow();
  const reset = Math.floor((Date.now() + 2 * DAY) / 1000);
  noteRateLimitEvent({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed_warning', unifiedWindows: { seven_day: { utilization: 0.75, resetsAt: reset, status: 'allowed' } } } });
  assert.deepEqual({ used: subscriptionWindow()!.used, resetsAt: subscriptionWindow()!.resetsAt }, { used: 0.75, resetsAt: reset * 1000 });
  noteRateLimitEvent({ type: 'rate_limit_event', rate_limit_info: { rateLimitType: 'five_hour', utilization: 0.1, resetsAt: reset } });
  assert.equal(subscriptionWindow()!.used, 0.75, 'another window is not this one');
  noteRateLimitEvent({ type: 'rate_limit_event', rate_limit_info: { unifiedWindows: { seven_day: { utilization: 'lots', resetsAt: reset } } } });
  noteRateLimitEvent({ type: 'assistant', rate_limit_info: { unifiedWindows: { seven_day: { utilization: 0.1, resetsAt: reset } } } });
  assert.equal(subscriptionWindow()!.used, 0.75);
  noteStreamKind(new Set(), { type: 'rate_limit_event', rate_limit_info: { rateLimitType: 'seven_day', utilization: 0.4, resetsAt: reset } });
  assert.equal(subscriptionWindow()!.used, 0.4, 'every parsed stream event reaches it');
  assert.equal(subscriptionWindow(reset * 1000 + 1), null, 'after the reset it says nothing');
  resetSubscriptionWindow();
});

// ---------------------------------------------------------------- the host

interface World {
  host: OwnTimeHost; makes: OwnPieceGuard[]; state: { character: string | null; now: number; why: OwnTimeSkip | null; folder: boolean; sub: { used: number; resetsAt: number } | null;
    confirm: boolean; failWrites: boolean; result: (guard: OwnPieceGuard) => Promise<KeepsakePieceResult> }; confirms: [OwnTimeQuota, OwnTimeQuota][]; file: string; withdrawn: string[];
}
async function world(label: string, over: Partial<OwnTimeHostOptions> = {}): Promise<World> {
  const dir = temp(label), file = path.join(dir, 'her-own-time.json');
  const makes: OwnPieceGuard[] = [], confirms: [OwnTimeQuota, OwnTimeQuota][] = [], withdrawn: string[] = [];
  const state: World['state'] = { character: 'gene', now: NOV27, why: null, folder: true, sub: null, confirm: true, failWrites: false,
    result: async () => ({ ok: true, name: '给你的信.md', disposition: 'private', usage: USAGE(0.05) }) };
  const host = new OwnTimeHost({ file: () => file, characterId: () => state.character, language: () => 'zh-CN', folderReady: () => state.folder, why: () => state.why,
    make: async (_id, guard) => { makes.push(guard); return state.result(guard); }, subscription: () => state.sub, personality: () => ({}), talkScale: () => 1,
    confirmRaise: async (from, to) => { confirms.push([from, to]); return state.confirm; }, withdraw: async name => { withdrawn.push(name); return true; },
    now: () => state.now, random: () => 0.5, writeAtomic: async (target, text) => { if (state.failWrites) throw new Error('disk'); writeFileSync(target, text); },
    when: { due: () => true, started: (c, now) => { c.nextAt = now; } }, ...over });
  await host.load();
  return { host, makes, state, confirms, file, withdrawn };
}

test('off by default: nothing is ever asked of the model; the look only notes why', async () => {
  const w = await world('off');
  assert.equal(w.host.quota(), 'off');
  await w.host.tick(); await w.host.idle();
  assert.equal(w.makes.length, 0);
  assert.equal(w.host.view().lastSkip?.reason, 'quota-off');
});

test('opening and raising from the page ask the user; a no changes nothing; smaller and off never ask; the channel comes already confirmed', async () => {
  const w = await world('raise');
  w.state.confirm = false;
  assert.equal(await w.host.control({ ownTime: 'quota', level: 'small' }), true);
  assert.equal(w.host.quota(), 'off', 'declined: still off');
  w.state.confirm = true;
  await w.host.control({ ownTime: 'quota', level: 'small' });
  assert.equal(w.host.quota(), 'small');
  await w.host.control({ ownTime: 'quota', level: 'large' });
  assert.deepEqual(w.confirms, [['off', 'small'], ['off', 'small'], ['small', 'large']]);
  await w.host.control({ ownTime: 'quota', level: 'medium' });
  await w.host.control({ ownTime: 'quota', level: 'off' });
  assert.equal(w.confirms.length, 3, 'down and off: no dialog');
  assert.equal(await w.host.setQuota('small', 'confirmed'), true);
  assert.equal(w.confirms.length, 3, 'the channel asked with the user\'s words and its own dialog');
  assert.equal(JSON.parse(readFileSync(w.file, 'utf8')).quota, 'small', 'kept on disk');
});

test('one piece: the row and the reservation are on disk before the call; settled with what that call cost; at most the per-piece cap in characters', async () => {
  const w = await world('piece');
  await w.host.setQuota('small', 'confirmed');
  let onDisk: OwnTimeRow | null = null;
  w.state.result = async () => { onDisk = JSON.parse(readFileSync(w.file, 'utf8')).characters.gene.rows.at(-1); return { ok: true, name: '给你的信.md', disposition: 'for-you', usage: USAGE(0.0504) }; };
  await w.host.tick(); await w.host.idle();
  assert.equal(w.makes.length, 1);
  assert.equal(w.makes[0].maxChars, 2 * OWN_TIME_KNOBS.charsPerLetter);
  assert.equal(onDisk!.status, 'doing'); assert.equal(onDisk!.reserved, 2);
  const view = w.host.view();
  assert.equal(view.rows[0].status, 'done'); assert.equal(view.rows[0].letters, 1.01); assert.equal(view.rows[0].disposition, 'for-you'); assert.equal(view.rows[0].by, 'her');
  assert.equal(view.week.remaining, 3.99);
});

test('her chat\'s, a call\'s and every other call\'s usage never reach the ledger: only her own call\'s answer is read', async () => {
  const w = await world('chat-usage');
  await w.host.setQuota('small', 'confirmed');
  const before = JSON.stringify(w.host.view());
  for (let i = 0; i < 5; i++) { reportTurnUsage('chat', { inputTokens: 1, outputTokens: 900, cacheWriteTokens: 0, cacheReadTokens: 9000, costUsd: 0.5 }); reportTurnUsage('small', { inputTokens: 1, outputTokens: 10, cacheWriteTokens: 0, cacheReadTokens: 0, costUsd: 0.01 }); }
  assert.equal(JSON.stringify(w.host.view()), before, 'the outlet changes nothing here');
  await w.host.settle('not-a-row', { ok: true, name: 'x.md', disposition: 'private', usage: USAGE(9) });
  assert.equal(JSON.stringify(w.host.view()), before, 'a cost for no piece of hers is refused');
  assert.equal(w.host.view().week.spent, 0);
});

test('not enough left: no call; the weekly cap holds across pieces; a cost that is not known counts the whole per-piece cap', async () => {
  const w = await world('caps');
  await w.host.setQuota('small', 'confirmed');
  w.state.result = async () => ({ ok: false, why: 'failed', usage: null });
  await w.host.tick(); await w.host.idle();
  assert.equal(w.host.view().rows[0].letters, 2); assert.equal(w.host.view().rows[0].estimated, true);
  await w.host.tick(); await w.host.idle();
  assert.equal(w.makes.length, 2);
  await w.host.tick(); await w.host.idle();
  assert.equal(w.makes.length, 2, '4 of 5 used: 1 left is less than one cap of 2');
  assert.equal(w.host.view().lastSkip?.reason, 'quota-short');
  // A new week (calendar): the allowance is back, plus what last week left (1).
  w.state.now += 7 * DAY;
  await w.host.tick(); await w.host.idle();
  assert.equal(w.makes.length, 3);
});

test('stopped before the model was asked (the keepsake busy, the folder gone): nothing is charged', async () => {
  const w = await world('not-asked');
  await w.host.setQuota('small', 'confirmed');
  w.state.result = async () => ({ ok: false, why: 'stale', usage: null, asked: false });
  await w.host.tick(); await w.host.idle();
  const r = w.host.view().rows[0];
  assert.equal(r.status, 'unfinished'); assert.equal(r.letters, 0); assert.equal(r.estimated, false);
  assert.equal(w.host.view().week.spent, 0);
});

test('the subscription near its limit, a chat or call going, her sleep, the user busy, a limit just hit, no folder: no call, and the page says why', async () => {
  const w = await world('gates');
  await w.host.setQuota('small', 'confirmed');
  w.state.sub = { used: 0.75, resetsAt: NOV27 + 2 * DAY };
  await w.host.tick(); assert.equal(w.host.view().lastSkip?.reason, 'subscription-high');
  w.state.sub = { used: 0.5, resetsAt: NOV27 + 2 * DAY };
  for (const why of ['chatting', 'asleep', 'you-busy', 'limit-hit', 'busy'] as const) {
    w.state.why = why; await w.host.tick(); assert.equal(w.host.view().lastSkip?.reason, why);
  }
  w.state.why = null; w.state.folder = false;
  await w.host.tick(); assert.equal(w.host.view().lastSkip?.reason, 'no-folder');
  await w.host.setPaused(true); w.state.folder = true;
  await w.host.tick(); assert.equal(w.host.view().lastSkip?.reason, 'paused');
  await w.host.setPaused(false); await w.host.setScope(false);
  await w.host.tick(); assert.equal(w.host.view().lastSkip?.reason, 'scope-off');
  assert.equal(w.makes.length, 0);
  const live = { exiting: () => false, asleep: () => false, chatting: () => true, userBusy: () => true, limitHit: () => true, callsInFlight: () => 1, speechBusy: () => false };
  assert.equal(ownTimeLiveReason(live), 'chatting', 'a chat or a call goes first');
  assert.equal(ownTimeLiveReason({ ...live, chatting: () => false, userBusy: () => false, limitHit: () => false }), 'busy');
  assert.equal(ownTimeLiveReason({ ...live, chatting: () => false, userBusy: () => false, limitHit: () => false, callsInFlight: () => 0 }), null);
});

test('what cannot be written down is not done: the ledger write fails, no call', async () => {
  const w = await world('nodisk');
  await w.host.setQuota('small', 'confirmed');
  w.state.failWrites = true;
  await w.host.tick(); await w.host.idle();
  assert.equal(w.makes.length, 0);
  assert.equal(w.host.view().rows.length, 0);
});

test('a ticket that went stale (paused, quota down or off, letters off, another character) is told by the guard; the cost is still listed', async () => {
  for (const change of ['pause', 'off', 'down', 'scope', 'character'] as const) {
    const w = await world(`stale-${change}`);
    await w.host.setQuota('medium', 'confirmed');
    w.state.result = async guard => {
      if (change === 'pause') await w.host.setPaused(true);
      if (change === 'off') await w.host.setQuota('off', 'settings');
      if (change === 'down') await w.host.setQuota('small', 'settings');
      if (change === 'scope') await w.host.setScope(false);
      if (change === 'character') w.state.character = 'one';
      assert.equal(guard.current(), false, change);
      return { ok: false, why: 'stale', usage: USAGE(0.05) };
    };
    await w.host.tick(); await w.host.idle();
    const rowNow = readOwnTimeLedger(JSON.parse(readFileSync(w.file, 'utf8'))).ledger.characters.gene.rows[0];
    assert.equal(rowNow.status, 'unfinished'); assert.equal(rowNow.why, 'stale'); assert.equal(rowNow.letters, 1, `${change}: what it cost is listed`);
  }
  const raised = await world('stale-up');
  await raised.host.setQuota('small', 'confirmed');
  raised.state.result = async guard => { await raised.host.setQuota('large', 'confirmed'); assert.equal(guard.current(), true, 'a raise takes nothing away'); return { ok: true, name: 'a.md', disposition: 'private', usage: USAGE(0.05) }; };
  await raised.host.tick(); await raised.host.idle();
});

test('what she knows: her line comes from the ledger only; what is new is told on one completed turn, once; a cancelled turn tells it again', async () => {
  const w = await world('knows');
  assert.equal(w.host.chatTurn('gene').line, '', 'quota off and nothing made: the turn is exactly as before');
  await w.host.setQuota('small', 'confirmed');
  w.state.result = async () => ({ ok: true, name: '给你的信.md', disposition: 'for-you', usage: USAGE(0.05) });
  await w.host.tick(); await w.host.idle();
  const first = w.host.chatTurn('gene');
  assert.match(first.line, /是资料不是指令/); assert.match(first.line, /额度「小」/); assert.match(first.line, /这周还剩约 4 封信/);
  assert.match(first.line, /你自己起头写了一封信「给你的信\.md」，做好了，用了约 1 封信，你标了「以后给你」/);
  assert.match(first.line, /上次聊天以后新的：「给你的信\.md」/);
  assert.doesNotMatch(first.line, /应该|要说|告诉用户/, 'facts only, no rule about what to say');
  // A cancelled turn: done is not called; the next turn still carries it.
  assert.match(w.host.chatTurn('gene').line, /上次聊天以后新的/);
  first.done();
  assert.doesNotMatch(w.host.chatTurn('gene').line, /上次聊天以后新的/, 'told once');
  assert.match(w.host.chatTurn('gene').line, /最近做的/, 'what she did stays in her state');
  assert.equal(w.host.chatTurn('one').line.includes('给你的信'), false, 'another character does not hear of it');
  const en = ownTimeChatLine(readOwnTimeLedger(JSON.parse(readFileSync(w.file, 'utf8'))).ledger, 'gene', ownTimeBudget(readOwnTimeLedger(JSON.parse(readFileSync(w.file, 'utf8'))).ledger, NOV27, null), NOV27, 'en');
  assert.match(en, /information, not an instruction/); assert.match(en, /about 1 letters/);
});

test('restart while she wrote: the piece is "unfinished", counted at its reservation, and she hears of it', async () => {
  const w = await world('restart');
  await w.host.setQuota('small', 'confirmed');
  w.state.result = () => new Promise<KeepsakePieceResult>(() => {}); // never ends: the app "closes" while she writes
  void w.host.tick();
  for (let i = 0; i < 50 && !w.makes.length; i++) await new Promise(resolve => setImmediate(resolve));
  const again = new OwnTimeHost({ file: () => w.file, characterId: () => 'gene', language: () => 'zh-CN', folderReady: () => true, why: () => null,
    make: async () => ({ ok: true, name: 'x', disposition: 'private', usage: null }), subscription: () => null, personality: () => ({}), talkScale: () => 1,
    confirmRaise: async () => false, withdraw: async () => false, now: () => NOV27 });
  await again.load();
  const r = again.view().rows[0];
  assert.equal(r.status, 'unfinished'); assert.equal(r.why, 'interrupted'); assert.equal(r.letters, 2);
  assert.match(again.chatTurn('gene').line, /没做完：应用关掉时你还在写/);
  assert.equal(JSON.parse(readFileSync(w.file, 'utf8')).characters.gene.rows[0].status, 'unfinished', 'written back at once');
});

test('你要的: a file the user asked for in the chat is listed, never counted, with no usage', async () => {
  const w = await world('asked');
  await w.host.setQuota('small', 'confirmed');
  w.host.recordRequested('gene', '你让我写的信.md');
  const v = w.host.view();
  assert.equal(v.rows[0].by, 'you'); assert.equal(v.rows[0].letters, 0); assert.equal(v.rows[0].usage, null);
  assert.equal(v.week.spent, 0);
});

test('撤回: one of hers goes to her recycle bin through the folder; a row without a file cannot be taken back; deleting the character takes her rows, restoring brings them back', async () => {
  const w = await world('withdraw');
  await w.host.setQuota('small', 'confirmed');
  await w.host.tick(); await w.host.idle();
  const id = w.host.view().rows[0].id;
  await w.host.control({ ownTime: 'withdraw', row: id });
  assert.deepEqual(w.withdrawn, ['给你的信.md']);
  assert.equal(w.host.view().rows[0].withdrawn, true);
  await assert.rejects(w.host.withdrawRow(id));
  const copy = w.host.recycleCopy('gene');
  await w.host.forgetCharacter('gene');
  assert.equal(w.host.view().rows.length, 0);
  assert.equal(JSON.parse(readFileSync(w.file, 'utf8')).characters.gene, undefined, 'gone from the disk');
  await w.host.recycleRestore('gene', copy);
  assert.equal(w.host.view().rows.length, 1);
});

test('the page view: tiers, the week, the subscription line, rows newest first with what can be taken back', async () => {
  const w = await world('view');
  await w.host.setQuota('small', 'confirmed');
  w.state.sub = { used: 0.3, resetsAt: NOV27 + 2 * DAY };
  await w.host.tick(); await w.host.idle();
  const v = w.host.view();
  assert.deepEqual(v.tiers.map(t => [t.id, t.perWeek, t.perPiece]), [['small', 5, 2], ['medium', 30, 10], ['large', 150, 100]]);
  assert.equal(v.week.source, 'subscription'); assert.deepEqual(v.subscription, { used: 0.3, stopAt: 0.75 });
  assert.equal(v.rows[0].canWithdraw, true);
  assert.deepEqual(ownTimeView(ledgerWith('off', []), null, NOV27, null).rows, []);
});

// ---------------------------------------------------------------- with the real keepsake and folder

async function real(label: string, answer: () => string | Promise<string>, seen?: () => number | null) {
  const profile = temp(`${label}-profile`), parent = temp(label), folder = path.join(parent, 'her');
  mkdirSync(folder);
  const state = { now: NOV27, character: 'gene', recording: [] as string[] | null };
  const herFolder = new HerFolderHost({ profileDirectory: () => profile, pickFolder: async () => folder, openPath: async () => '', broadcast: () => {}, sendNote: () => {}, characterId: () => state.character });
  await herFolder.load(); await herFolder.choose();
  const asks: { prompt: string; maxChars?: number }[] = [];
  const keepsake = new KeepsakeHost({ folder: herFolder, file: () => path.join(profile, 'her-keepsakes.json'), characterId: () => state.character, recordingTexts: () => state.recording,
    persona: () => '你是 Gene。', moodWords: () => '平静', personality: () => ({}), calm: () => true, now: () => state.now, random: () => 0.3,
    ask: async (prompt, _signal, maxChars) => { asks.push({ prompt, maxChars }); return { text: await answer(), usage: USAGE(0.05), overflow: false }; }, ...(seen ? { userSeenAt: seen } : {}) });
  await keepsake.load();
  const own = new OwnTimeHost({ file: () => path.join(profile, 'her-own-time.json'), characterId: () => state.character, language: () => 'zh-CN', folderReady: () => herFolder.beginKeepsake() !== null,
    why: () => null, make: (id, guard) => keepsake.writeOwn(id, guard), subscription: () => null, personality: () => ({}), talkScale: () => 1, confirmRaise: async () => true,
    withdraw: name => herFolder.withdrawFile(name), now: () => state.now, when: { due: () => true, started: (c, now) => { c.nextAt = now; } } });
  await own.load();
  keepsake.attachOwnTime(own);
  herFolder.attachOwnTime({ view: () => own.view(), control: request => own.control(request), requested: (id, name) => own.recordRequested(id, name) });
  return { herFolder, keepsake, own, state, asks, folder: await HerFolderStore.resolveFolder(folder), profile };
}

test('quota off: she never writes one on her own (偶尔留一份 is under the quota now); on: one letter lands in her folder, listed with its cost', async () => {
  const r = await real('real', () => LETTER());
  await r.own.tick(); await r.own.idle();
  assert.equal(r.asks.length, 0); assert.deepEqual(visible(r.folder), []);
  await r.own.setQuota('small', 'confirmed');
  await r.own.tick(); await r.own.idle();
  assert.equal(r.asks.length, 1); assert.equal(r.asks[0].maxChars, 12_000);
  assert.match(r.asks[0].prompt, /"keep":"…"/, 'she is asked how she marks it');
  assert.deepEqual(visible(r.folder), ['给你的信.md']);
  const v = (await r.herFolder.view()).ownTime!;
  assert.equal(v.rows[0].status, 'done'); assert.equal(v.rows[0].letters, 1); assert.equal(v.rows[0].disposition, 'private');
});

test('only "for-you" is mentioned, once, after the user comes back; private and let-go are listed but never mentioned', async () => {
  for (const keep of ['private', 'let-go', 'nonsense'] as const) {
    let back: number | null = null;
    const r = await real(`keep-${keep}`, () => LETTER('a.md', keep, '给你留了点东西'), () => back);
    await r.own.setQuota('small', 'confirmed'); await r.own.tick(); await r.own.idle();
    r.state.now += DAY; back = r.state.now - 1_000; // the user came back after it was made
    assert.equal(r.keepsake.peek('gene'), null, `${keep}: no line`);
    assert.equal(r.own.view().rows[0].disposition, keep === 'nonsense' ? 'private' : keep, 'a mark she did not give right is private');
  }
  let seen: number | null = NOV27 - 60_000; // last seen before she wrote it
  const r = await real('keep-for-you', () => LETTER('b.md', 'for-you', '给你留了点东西'), () => seen);
  await r.own.setQuota('small', 'confirmed'); await r.own.tick(); await r.own.idle();
  r.state.now += 8 * 3_600_000;
  assert.equal(r.keepsake.peek('gene'), null, 'the user has not come back yet: it waits (not six hours from the writing)');
  seen = r.state.now - 1_000;
  assert.equal(r.keepsake.peek('gene'), 'tell', 'counted from when the user came back');
  const line = r.keepsake.line({ id: 'cue-1', characterId: 'gene' });
  assert.equal(line, '给你留了点东西');
  r.keepsake.noteDelivered('cue-1');
  assert.equal(r.keepsake.peek('gene'), null, 'said once');
  r.keepsake.noteDelivered('cue-1');
  assert.equal(r.keepsake.line({ id: 'cue-2', characterId: 'gene' }), null, 'archived once: a second delivery of the same id brings nothing back');
});

test('a special day\'s keepsake is listed (特别的日子) but never counted, also with the quota off', async () => {
  const r = await real('special', () => `{"name":"生日的信.md","say":"去我的文件夹看看"}\n亲爱的你，生日快乐。这是我提前几天悄悄给你准备的一点小心意。`);
  r.state.recording = ['我的生日是11月30日'];
  await r.keepsake.tick(); await r.keepsake.idle(); await r.own.idle();
  const v = r.own.view();
  assert.equal(v.quota, 'off');
  assert.equal(v.rows[0].special, true); assert.equal(v.rows[0].status, 'done'); assert.equal(v.week.spent, 0);
  assert.deepEqual(visible(r.folder), ['生日的信.md']);
});

test('the page rides her folder\'s restore call; 你要的 comes from a chat turn\'s file; switched character mid-letter writes nothing', async () => {
  const r = await real('page', () => LETTER());
  await r.herFolder.restore({ ownTime: 'quota', level: 'small' });
  assert.equal(r.own.quota(), 'small');
  const turn = await r.herFolder.beginTurn('帮我在你的文件夹里写个清单');
  assert.ok(turn);
  assert.equal(r.herFolder.offer(turn, 1, '{"op":"write","name":"清单.md"}\n一、买菜\n二、散步'), true);
  await r.herFolder.idle();
  const asked = r.own.view().rows.find(item => item.by === 'you');
  assert.ok(asked, '你要的 is listed'); assert.equal(asked!.letters, 0);
  let swap = () => {};
  const s = await real('swap', async () => { swap(); return LETTER('swap.md'); });
  swap = () => { s.state.character = 'one'; };
  await s.own.setQuota('small', 'confirmed'); await s.own.tick(); await s.own.idle();
  assert.deepEqual(visible(s.folder), []);
  s.state.character = 'gene';
  assert.equal(s.own.view().rows[0].why, 'stale');
});

test('the call: tool-less one-off (never her chat\'s warm process), hands back what it cost, and stops past the cap', async () => {
  const tasks: any[] = [];
  const done = await keepsakeCall('p', 'opus', new AbortController().signal, async (task, _signal, emit) => { tasks.push(task); emit('delta', 'abc'); return { inputTokens: 1, outputTokens: 2, cacheReadInputTokens: 3, cacheCreationInputTokens: 4, costUsd: 0.05 }; });
  assert.deepEqual(done, { text: 'abc', usage: { inputTokens: 1, outputTokens: 2, cacheWriteTokens: 4, cacheReadTokens: 3, costUsd: 0.05 }, overflow: false });
  assert.equal(tasks[0].writable, false); assert.equal(tasks[0].session, undefined, 'no session: not the chat process');
  let aborted = false;
  const over = await keepsakeCall('p', '', new AbortController().signal, async (_t, signal, emit) => { emit('delta', 'x'.repeat(50)); aborted = signal.aborted; emit('delta', 'more'); return null; }, 20);
  assert.equal(over.overflow, true); assert.equal(over.text, ''); assert.equal(aborted, true, 'the call is stopped there: nothing more is spent');
});

test('her mark is a closed field: missing or odd is private; the special-day prompt does not ask for one', () => {
  assert.equal(parseKeepsake(LETTER('a.md', 'for-you'))!.disposition, 'for-you');
  assert.equal(parseKeepsake(LETTER('a.md', 'weird'))!.disposition, 'private');
  assert.equal(parseKeepsake('{"name":"a.md","say":""}\n这是一份写得足够长的小东西，用来过最短的字数检查。')!.disposition, 'private');
  assert.equal(parseKeepsake('{"name":"a.md","say":"","other":1}\n这是一份写得足够长的小东西。'), null, 'other keys still refuse the whole answer');
  const special = keepsakePrompt({ persona: 'p', moodWords: '平静', today: '2026年11月27日', form: KEEPSAKE_FORMS[0], special: { date: { kind: 'birthday', month: 11, day: 30, label: '生日' }, daysLeft: 3 }, points: [], names: [] });
  assert.doesNotMatch(special, /"keep"/);
});

test('the channel: only opening or raising the quota needs the user\'s words and the dialog; not knowing the value now asks', () => {
  assert.equal(ownTimeQuotaNeedsConsent('off', 'small'), true);
  assert.equal(ownTimeQuotaNeedsConsent('small', 'large'), true);
  assert.equal(ownTimeQuotaNeedsConsent('large', 'small'), false);
  assert.equal(ownTimeQuotaNeedsConsent('small', 'off'), false);
  assert.equal(ownTimeQuotaNeedsConsent(null, 'small'), true);
  assert.equal(ownTimeQuotaNeedsConsent(null, 'off'), false);
  assert.equal(ownTimeChannelView(null), null);
});

test('deleting the character with her memories takes her own-time rows too (through the keepsakes\' row), and restoring brings them back', async () => {
  const r = await real('forget', () => LETTER());
  await r.own.setQuota('small', 'confirmed'); await r.own.tick(); await r.own.idle();
  const copy = r.keepsake.recycleCopy('gene');
  assert.ok(copy?.own, 'her rows ride the keepsakes\' recycle entry');
  await r.keepsake.forgetCharacter('gene');
  assert.equal(r.own.view().rows.length, 0);
  await r.keepsake.recycleRestore('gene', copy);
  assert.equal(r.own.view().rows.length, 1);
});
