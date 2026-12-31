/**
 * Several on the full-screen stage (2026-12-24, docs/claude/2026-12-24-alarm-owner.md): an alarm one of them sets in her own reply is hers. Her list,
 * cancelling by number and by the user's words stay inside her own alarms; at its time she is the one who says it, while she is there to say it.
 * The wiring is the real one (wireInitiativeMoments, momentsChatTurn, momentsReplyDone), over the real hosts. Made-up words only.
 */
import { orUnheard } from '../electron/initiative/moments/by-ear/words';
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import * as initiative from '../electron/initiative';
import { parseAlarmCancel, describeTrigger } from '../shared/behaviors/alarms/prompt';
import { ALARM_GREY_LINE } from '../shared/behaviors/alarms/interface';
import { MOMENT_KNOBS } from '../shared/behaviors/moments/knobs';
import { ALARM_KNOBS } from '../shared/behaviors/alarms/knobs';
import { innerLoopNightKey } from '../shared/initiative';
import { WIRING_PRELUDE, wiringFunction } from './helpers/wiring-source';

const hosts = Object.fromEntries(Object.entries(initiative).filter(([name]) => /^[A-Z]|^stillSounding$|^waitSwitchOn$/u.test(name)));
const NOW = new Date(2026, 11, 24, 14, 0).getTime(), SEC = 1000, MIN = 60_000;
const temps: string[] = [];
test.after(() => { for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });

type Spoke = 'said' | 'quiet' | 'not-shown';
interface Wired {
  chat(text: unknown, owner?: string | null): string;
  reply(marks: readonly string[], owner?: string | null): string | null;
  stage(company: unknown): void;
  turn(at: number): void;
  moments: { tick(): void; promptLine(id: string): string; view(): { kind: string } | null; claims(cue: unknown): { put(o: string): void } | null };
  herAlarms: { store: { load(): Promise<void>; flush(): Promise<void>; views(id: string, now: number): { note: string }[] }; list(): { items: { note: string }[] } };
}
const flush = async () => { for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve)); };

async function wired(stored?: unknown) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-alarm-owner-')); temps.push(dir);
  if (stored) writeFileSync(path.join(dir, 'reminders.json'), JSON.stringify(stored));
  const w = { now: NOW, current: 'gene', stage: ['gene', 'mumi'] as string[], asks: [] as string[], lines: [] as { owner: string; facts: string }[], outcome: 'said' as Spoke, typing: false, hold: false, shown: false, signals: [] as AbortSignal[],
    presence: { presence: 'idle', interrupt: 'ok', source: 'input' } as { presence: string; awayMinutes?: number; interrupt: string; source: string }, notes: [] as { kind: string; characterId: string }[] };
  const journal: { type: string }[] = [];
  mock.timers.reset(); mock.timers.enable({ apis: ['Date'], now: NOW });
  const before = process.env.SOFT_HEARTS_HER_ALARMS; process.env.SOFT_HEARTS_HER_ALARMS = '1';
  let made: Wired | null = null;
  const mood = { clock: () => w.now, asOf: (at: number) => at, get: () => ({ characterId: w.current, expressions: true, snapshot: { lastInteractionAt: w.now } }), moments: { get recent() { return w.notes; } }, recentContacts: () => [], welcomeAttention: () => {
    const cue = { id: `cue${w.asks.length + 1}`, kind: 'speech' }, claim = made!.moments.claims(cue);
    if (claim) { w.asks.push(made!.moments.promptLine(w.current) || w.current); claim.put('inner'); }
    return true; }, promiseAttention: () => false };
  const env: Record<string, unknown> = { ...hosts, path, innerLoopNightKey, parseAlarmCancel, describeTrigger, orUnheard, wireByEar: () => {}, // I-317: the switch is off here
     ALARM_GREY_LINE, watchContinuity: null, watchTogether: null, unbound: null, poseUses: null, herFolder: null, secretSignals: null,
    closeCutNotice: () => undefined, fullscreenMomentReading: () => null, userActivity: { presence: () => w.presence, idleSeconds: () => 5 }, voiceCallOn: () => false, boxTypingNow: () => false, stageFollowUp: null,
    innerLoopHost: { loop: { asleep: () => false, quietNow: () => ({ quiet: false }) }, reminders: { used: () => true } }, poseUsesChatTurn: () => '' };
  const needs = { touchBrain: { pokesAndPulls: () => [] }, store: { directory: dir, current: { innerLoop: true } }, companion: { mood, conversationOf: () => 'c1' }, replySpeechBusy: () => false, speechPlaybackActivity: { busy: false },
    herOnScreen: () => true, pending: { values: () => (w.typing ? [{ kind: 'chat' }] : []).values() }, foregroundAsr: { foregroundBusy: false }, appJournal: { record(row: { type: string }) { journal.push(row); } } };
  let stageSetter = '', turnBegan = '';
  try { stageSetter = wiringFunction('setStageAlarms'); turnBegan = wiringFunction('userTurnBegan'); } catch { /* before the fix there is none */ }
  const code = ts.transpileModule(`${WIRING_PRELUDE}\nlet moments = null, herAlarms = null, alarmSwitch = null, waits = null, stageCompany = null, stageAlarms = null, asrTask = null, readingInputSpeech = false, userInputUntil = 0; const wireSecretSignal = () => {}, bindEarlyMoments = () => {};
    const localMinute = wallMs => { const d = new Date(wallMs); return d.getHours() * 60 + d.getMinutes(); };
    ${stageSetter.replace(/^export /u, '')}\n${wiringFunction('wireInitiativeMoments').replace(/^export /u, '')}\n${wiringFunction('momentsChatTurn').replace(/^export /u, '')}\n${wiringFunction('momentsReplyDone').replace(/^export /u, '')}
    ${turnBegan.replace(/^export /u, '')}
    wireInitiativeMoments(given);
    return { moments, herAlarms, chat: momentsChatTurn, reply: momentsReplyDone, stage: typeof setStageAlarms === 'function' ? setStageAlarms : () => {}, turn: typeof userTurnBegan === 'function' ? userTurnBegan : () => {} };`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  made = new Function(...Object.keys(env), 'given', code)(...Object.values(env), needs) as Wired;
  made.stage({ ids: () => w.stage, speak: async (owner: string, facts: string, signal: AbortSignal) => {
    w.lines.push({ owner, facts }); w.signals.push(signal);
    if (w.hold) await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
    return signal.aborted && !w.shown ? 'dropped' : w.outcome; } }); // `shown`: her bubble is up, so it counts as said however it ends (brain/stage-chat/turns.ts)
  await made.herAlarms.store.load();
  const at = (ms: number) => { w.now = ms; mock.timers.setTime(ms); };
  const run = async (ms: number, step = SEC) => { for (let left = ms; left > 0; left -= step) { at(w.now + Math.min(step, left)); made!.moments.tick(); await flush(); } };
  const notes = (id: string) => made!.herAlarms.store.views(id, w.now).map(v => v.note);
  const end = async () => { await made!.herAlarms.store.flush(); mock.timers.reset(); if (before === undefined) delete process.env.SOFT_HEARTS_HER_ALARMS; else process.env.SOFT_HEARTS_HER_ALARMS = before; };
  const rows = () => journal.filter(row => row.type === 'cancel-compare');
  return { w, at, run, app: made, notes, rows, end, needs, mood, file: path.join(dir, 'reminders.json') };
}

const set = (note: string, extra = 'in=20m') => `alarm|${extra}|note=${note}`;

test('an alarm set in someone else\'s reply is hers: not in the list of the one on the desktop, not on the page', async () => {
  const t = await wired();
  try {
    assert.equal(t.app.reply([set('米米的汤')], 'mumi'), ALARM_GREY_LINE);
    t.app.reply([set('吉尼的书')], 'gene');
    assert.deepEqual([t.notes('gene'), t.notes('mumi')], [['吉尼的书'], ['米米的汤']]);
    assert.deepEqual(t.app.herAlarms.list().items.map(item => item.note), ['吉尼的书']);
    const gene = t.app.chat('你好', 'gene'), mumi = t.app.chat('你好', 'mumi');
    assert.match(gene, /吉尼的书/u); assert.doesNotMatch(gene, /米米的汤/u);
    assert.match(mumi, /米米的汤/u); assert.doesNotMatch(mumi, /吉尼的书/u);
    t.at(t.w.now + SEC); t.app.reply([set('通话里的')]); // a call: no owner handed over, it is the desktop one's
    assert.deepEqual(t.notes('gene'), ['吉尼的书', '通话里的']);
  } finally { await t.end(); }
});

test('cancelling by number, by her own done= mark and by the user\'s words stays inside her own list; a word wakes only her own', async () => {
  const t = await wired();
  try {
    const later = (note: string, owner: string, extra?: string) => { t.at(t.w.now + SEC); t.app.reply([set(note, extra)], owner); }; // a second apart: her list is oldest first
    later('吉尼一', 'gene'); later('吉尼二', 'gene'); later('米米一', 'mumi'); later('问考试', 'mumi', 'talk=考试');
    t.app.reply(['alarm|done=1'], 'mumi');
    assert.deepEqual([t.notes('gene'), t.notes('mumi')], [['吉尼一', '吉尼二'], ['问考试']]);
    assert.doesNotMatch(t.app.chat('明天考试', 'gene'), /问考试/u);
    assert.match(t.app.chat('明天考试', 'mumi'), /问考试.*用户说到了你等的那个词/u);
    t.app.reply([set('米米三')], 'mumi');
    assert.match(t.app.chat('取消第一个闹钟', 'mumi'), /已经取消了 1 个/u);
    assert.deepEqual([t.notes('gene'), t.notes('mumi')], [['吉尼一', '吉尼二'], []]);
    assert.match(t.app.chat('把她的闹钟都取消', 'mumi'), /现在没有留着的/u);
    assert.equal(t.notes('gene').length, 2);
  } finally { await t.end(); }
});

test('at its time she is the one who says it, on the stage, once; the desktop one is not asked', async () => {
  const t = await wired();
  try {
    t.app.reply([set('米米的汤')], 'mumi');
    await t.run(19 * MIN, MIN); assert.equal(t.w.lines.length, 0, 'not yet');
    t.w.typing = true; await t.run(2 * MIN, MIN); assert.equal(t.w.lines.length, 0, 'typing: the one gate holds it');
    t.w.typing = false; await t.run(10 * SEC);
    assert.deepEqual(t.w.lines.map(line => line.owner), ['mumi']);
    assert.match(t.w.lines[0]!.facts, /你之前给自己留了个心（你自己写的备注：「米米的汤」），现在到点了/u);
    await t.run(30 * MIN, MIN);
    assert.equal(t.w.lines.length, 1); assert.deepEqual(t.w.asks, []); assert.deepEqual(t.notes('mumi'), []);
  } finally { await t.end(); }
});

test('not on stage, her alarm waits like after a character switch: it rings when she is back, on stage or on the desktop; too late, it is given up', async () => {
  const t = await wired();
  try {
    t.app.reply([set('米米的汤')], 'mumi'); t.w.stage = [];
    await t.run(40 * MIN, MIN);
    assert.deepEqual([t.w.lines.length, t.w.asks.length], [0, 0]); assert.deepEqual(t.notes('mumi'), ['米米的汤']);
    t.w.stage = ['gene', 'mumi']; await t.run(5 * SEC);
    assert.deepEqual(t.w.lines.map(line => line.owner), ['mumi']);
    // On the desktop instead: the moments path, as before.
    t.app.reply([set('第二件')], 'mumi'); t.w.stage = []; await t.run(21 * MIN, MIN);
    t.w.current = 'mumi'; await t.run(5 * SEC);
    assert.equal(t.w.asks.length, 1); assert.match(t.w.asks[0]!, /第二件/u); assert.equal(t.w.lines.length, 1);
    // Too late.
    t.w.current = 'gene'; t.app.reply([set('第三件')], 'mumi');
    await t.run((ALARM_KNOBS.lateHours + 1) * 60 * MIN, 10 * MIN);
    t.w.stage = ['gene', 'mumi']; await t.run(5 * SEC);
    assert.equal(t.w.lines.length, 1); assert.deepEqual(t.notes('mumi'), []);
  } finally { await t.end(); }
});

test('she is asked and says nothing: tried again later, given up after the reminder\'s tries; off the stage meanwhile costs no try', async () => {
  const t = await wired();
  try {
    t.app.reply([set('米米的汤')], 'mumi'); t.w.outcome = 'quiet';
    await t.run(21 * MIN, MIN);
    assert.equal(t.w.lines.length, 1); assert.deepEqual(t.notes('mumi'), ['米米的汤']);
    await t.run(60 * MIN, MIN);
    assert.equal(t.w.lines.length, MOMENT_KNOBS.reminder.tries); assert.deepEqual(t.notes('mumi'), []);
  } finally { await t.end(); }
});

test('an event she waits for arms her alarm while she is on stage; a kiss arms the one it was with', async () => {
  const t = await wired();
  try {
    t.app.reply([set('问今天', 'on=back')], 'mumi'); t.app.reply([set('抱一下', 'on=hug')], 'mumi');
    await t.run(5 * SEC);
    t.w.presence = { presence: 'back', awayMinutes: 20, interrupt: 'no', source: 'input' };
    await t.run(10 * SEC);
    assert.deepEqual(t.w.lines.map(line => line.owner), ['mumi']); assert.match(t.w.lines[0]!.facts, /问今天/u);
    t.w.presence = { presence: 'idle', interrupt: 'ok', source: 'input' };
    t.w.notes = [{ kind: 'hug', characterId: 'gene' }]; await t.run(5 * SEC);
    assert.equal(t.w.lines.length, 1, 'a hug with the other one');
    t.w.notes = [...t.w.notes, { kind: 'hug', characterId: 'mumi' }]; await t.run(5 * SEC);
    assert.equal(t.w.lines.length, 2); assert.match(t.w.lines[1]!.facts, /抱一下/u);
  } finally { await t.end(); }
});

test('what was stored before stays where it was filed, and still rings there', async () => {
  const t = await wired({ version: 1, items: [{ id: 'old1', characterId: 'gene', dueAt: NOW + 10 * MIN, what: '以前记下的', guessed: false, createdAt: NOW - MIN, state: 'due', tries: 0, nextTryAt: NOW + 10 * MIN, by: 'her' }] });
  try {
    assert.deepEqual(t.notes('gene'), ['以前记下的']);
    t.app.reply([set('米米的')], 'mumi');
    await t.run(11 * MIN, MIN);
    assert.equal(t.w.asks.length, 1); assert.match(t.w.asks[0]!, /以前记下的/u);
    await t.app.herAlarms.store.flush();
    const items = (JSON.parse(readFileSync(t.file, 'utf8')) as { items: { id: string; characterId: string }[] }).items;
    assert.ok(items.some(item => item.id === 'old1' && item.characterId === 'gene'));
  } finally { await t.end(); }
});

test('her line on its way is dropped when she cancels, leaves, or you begin to talk; a cancelled or absent one costs nothing more', async () => {
  const ways: [string, (t: Awaited<ReturnType<typeof wired>>) => void, string[]][] = [
    ['cancelled', t => { t.app.chat('取消她的闹钟', 'mumi'); }, []],
    ['she left', t => { t.w.stage = []; }, ['米米的汤']],
    ['you talk', t => { t.app.turn(t.w.now); }, ['米米的汤']],
  ];
  for (const [name, act, left] of ways) {
    const t = await wired();
    try {
      t.app.reply([set('米米的汤')], 'mumi'); t.w.hold = true;
      await t.run(21 * MIN, MIN); assert.equal(t.w.signals.length, 1, name); assert.equal(t.w.signals[0]!.aborted, false, name);
      act(t); await t.run(2 * SEC);
      assert.equal(t.w.signals[0]!.aborted, true, name); assert.deepEqual(t.notes('mumi'), left, name);
    } finally { await t.end(); }
  }
});

test('the reminders pass through the wiring both ways: the list in her turn, her mark compared, the old way unchanged', async () => {
  const t = await wired();
  try {
    assert.match(t.app.chat('明天下午三点提醒我取快递', null), /应用已经记下/u);
    const turn = t.app.chat('取快递不用提醒了', null);
    assert.match(turn, /应用已经取消了/u); assert.match(turn, /⟪remind\|done=编号⟫/u);
    t.app.reply(['remind|done=1'], null);
    assert.deepEqual(t.rows(), [{ type: 'cancel-compare', characterId: 'gene', what: 'reminder', old: [1], hers: [1], same: true }]);
    assert.match(t.app.chat('明天下午三点提醒我取快递', null), /应用已经记下/u);
    assert.match(t.app.chat('取消她的闹钟', null), /⟪remind\|done=编号⟫/u, 'a turn that only takes hers away still lists them');
    t.app.reply([set('她的小事')]); t.app.chat('把她的闹钟都取消', null); t.app.reply(['alarm|done=1'], null);
    assert.deepEqual(t.rows().at(-1), { type: 'cancel-compare', characterId: 'gene', what: 'alarm', old: [1], hers: [1], same: true });
  } finally { await t.end(); }
});

test('switched to the desktop while her line is being read there on stage: the desktop path does not say the same one again', async () => {
  const t = await wired();
  try {
    t.app.reply([set('米米的汤')], 'mumi'); t.w.hold = true; t.w.shown = true;
    await t.run(21 * MIN, MIN); assert.equal(t.w.lines.length, 1);
    t.w.current = 'mumi'; await t.run(10 * SEC);
    assert.deepEqual(t.w.asks, []); assert.deepEqual(t.notes('mumi'), []);
  } finally { await t.end(); }
});

test('the switch turned off while her line is on its way costs her no try: it is still there when it is on again', async () => {
  const t = await wired();
  try {
    t.app.reply([set('米米的汤')], 'mumi'); t.w.hold = true;
    await t.run(21 * MIN, MIN);
    for (let i = 1; i <= MOMENT_KNOBS.reminder.tries + 1; i++) {
      assert.equal(t.w.lines.length, i, 'asked again as soon as it is on again');
      process.env.SOFT_HEARTS_HER_ALARMS = ''; await t.run(2 * SEC);
      process.env.SOFT_HEARTS_HER_ALARMS = '1'; await t.run(2 * SEC);
    }
    assert.deepEqual(t.notes('mumi'), ['米米的汤']);
  } finally { await t.end(); }
});

test('her own choice switched off: the wiring still asks for the reminder the user set, and for nothing of hers', async () => {
  const t = await wired();
  try {
    t.needs.store.current.innerLoop = false;
    const asked: string[] = [];
    t.mood.promiseAttention = () => { const claim = t.app.moments.claims({ id: `p${asked.length}`, kind: 'speech' }); if (claim) { asked.push(t.app.moments.promptLine('gene')); claim.put('inner'); } return true; };
    t.app.reply([set('米米的汤')], 'gene');
    t.app.chat('十分钟后提醒我关火');
    await t.run(40 * MIN, MIN);
    assert.equal(asked.length >= 1, true);
    for (const line of asked) assert.match(line, /关火/u);
    assert.deepEqual(t.w.asks, [], 'nothing of her own');
    assert.deepEqual(t.notes('gene'), ['米米的汤']);
  } finally { await t.end(); }
});
