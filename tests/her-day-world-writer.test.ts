// 她的一天 (I-287 step 1f): the writer of 「她的世界」 (electron/memory/her-day/world-writer.ts): one chat-model call per character who has no page, behind both switches
// and behind a quiet moment, bounded when it fails, taken once and stored only for the same character and card; the user's regenerate keeps what they wrote.
// The model is a fake: what is asked is the real prompt, what comes back is whatever the test says.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { HER_DAY_KNOBS, type HerDayKnobs } from '../shared/behaviors/her-day/knobs';
import { serializeWorld } from '../shared/memory/her-day/storage';
import { HER_DAY_FOLDER } from '../electron/memory/her-day/store';
import { characterKey } from '../electron/memory/memory-keywords/store';
import { WorldWriter, type WorldWriterEvent } from '../electron/memory/her-day/world-writer';
import { FIRST, HOUR, MIN, SECOND, makeWorld, stamp, type World } from './her-day-host-support';
import { WORLD_JSON, world } from './her-day-support';
import { until as waitUntil } from './helpers/until';

const ON: HerDayKnobs = { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: true } };
const T0 = stamp('2026-12-10', '09:00');
const GOOD = JSON.stringify({ ...JSON.parse(WORLD_JSON), banned: ['作为AI', '我是程序'] });
const worldFile = (dir: string) => path.join(dir, HER_DAY_FOLDER, `${characterKey(FIRST)}.world.json`);

interface Rig { w: World; writer: WorldWriter; calls: { prompt: string; model: string }[]; events: WorldWriterEvent[]; gate: { user: boolean; model: boolean; last: number | null };
  reply: { next: (signal: AbortSignal) => Promise<string> | string }; go(at: number): Promise<void>; done(): void }

function rig(options: { knobs?: HerDayKnobs; directory?: string; model?: string | null } = {}): Rig {
  const knobs = options.knobs ?? ON;
  const w = makeWorld({ start: T0, knobs, ...(options.directory ? { directory: options.directory } : {}) });
  const calls: Rig['calls'] = [], events: WorldWriterEvent[] = [];
  const gate = { user: false, model: false, last: null as number | null };
  const reply: Rig['reply'] = { next: () => GOOD };
  const writer = new WorldWriter({ host: w.host, model: () => options.model === undefined ? 'sonnet' : options.model, generate: async (request, signal) => { calls.push(request); return reply.next(signal); },
    userBusy: () => gate.user, modelBusy: () => gate.model, lastActivityAt: () => gate.last, report: event => events.push(event) });
  return { w, writer, calls, events, gate, reply, go: async at => { w.state.now = at; writer.tick(); await writer.whenIdle(); }, done: () => { writer.dispose(); w.cleanup(); } };
}
const LATE = T0 + 10 * MIN;
/** The automatic call goes out after its count is on the disk (step 1i): wait until the fake model has been asked `n` times (bounded). */
async function callsReach(r: Rig, n: number): Promise<void> { await waitUntil(() => r.calls.length >= n); }

test('nothing is asked while a switch is off or not known: the master switch, 「允许记录」, the model (chat is not Claude)', async () => {
  const off = rig({ knobs: HER_DAY_KNOBS }), stopped = rig(), unknown = rig(), noModel = rig({ model: null });
  try {
    stopped.w.state.recording = false; unknown.w.state.recording = null;
    for (const r of [off, stopped, unknown, noModel]) await r.go(LATE);
    for (const r of [off, stopped, unknown, noModel]) assert.equal(r.calls.length, 0);
    assert.equal(off.w.host.world(FIRST), null);
    assert.deepEqual(off.w.files(), [], 'and no file of hers is written');
  } finally { for (const r of [off, stopped, unknown, noModel]) r.done(); }
});

test('the saved chat model may be empty (nothing chosen yet, which is the default: Opus): her world is written, on the clock and on a click', async () => {
  const auto = rig({ model: '' }), click = rig({ model: '' });
  try {
    await auto.go(LATE);
    assert.deepEqual(auto.calls.map(call => call.model), [''], 'the call goes out with the saved value; the small-call adapter turns it into Opus');
    assert.ok(auto.w.host.world(FIRST));
    click.w.state.now = LATE;
    assert.equal((await click.writer.regenerate(FIRST)).ok, true);
  } finally { auto.done(); click.done(); }
});

test('it waits for a quiet moment: not at the start of the run, not while the user is mid-turn, not while another call runs, not right after the last chat', async () => {
  const r = rig();
  try {
    await r.go(T0 + MIN);
    assert.equal(r.calls.length, 0, 'the first minutes after the app started');
    r.gate.user = true; await r.go(LATE); r.gate.user = false;
    r.gate.model = true; await r.go(LATE + MIN); r.gate.model = false;
    r.gate.last = LATE + 2 * MIN - 30_000; await r.go(LATE + 2 * MIN);
    assert.equal(r.calls.length, 0);
    await r.go(LATE + 5 * MIN);
    assert.equal(r.calls.length, 1, 'quiet now');
  } finally { r.done(); }
});

test('one call writes her page and the list: the prompt carries the card, the page is stored on the disk, the shown character only, once', async () => {
  const r = rig();
  try {
    r.w.state.card = { language: 'zh-CN', bannedPhrases: [], text: '住在河边的面包师。' };
    await r.go(LATE);
    assert.equal(r.calls.length, 1);
    assert.equal(r.calls[0].model, 'sonnet');
    assert.ok(r.calls[0].prompt.includes('住在河边的面包师。'));
    const page = r.w.host.world(FIRST);
    assert.deepEqual([page?.items.length, page?.banned, page?.bannedBy], [world().items.length, ['作为AI', '我是程序'], 'card']);
    assert.equal(r.w.host.world(SECOND), null, 'a character who is not shown gets no page');
    assert.ok(r.w.files().some(f => f.endsWith('.world.json')), 'on the disk');
    assert.deepEqual(r.events.map(e => e.type), ['call', 'saved']);
    assert.equal(r.events[1].stored, true);
    await r.go(LATE + HOUR); await r.go(LATE + 2 * HOUR);
    assert.equal(r.calls.length, 1, 'a page is there: nothing more is asked');
  } finally { r.done(); }
});

test('while the call runs a second one is never started, and the answer is taken once', async () => {
  const r = rig();
  try {
    let release: (text: string) => void = () => undefined;
    r.reply.next = () => new Promise<string>(resolve => { release = resolve; });
    r.w.state.now = LATE; r.writer.tick(); r.w.state.now = LATE + 5 * MIN; r.writer.tick(); r.writer.tick();
    await callsReach(r, 1); r.writer.tick();
    assert.equal(r.calls.length, 1);
    assert.equal(r.writer.busy, true);
    release(GOOD); await r.writer.whenIdle();
    assert.equal(r.w.host.world(FIRST)?.items.length, world().items.length);
    assert.equal(r.events.filter(e => e.type === 'saved').length, 1);
  } finally { r.done(); }
});

test('an answer that is not what was asked is stored as nothing and counts as a failure; a failure is tried again only after a wait and only a few times', async () => {
  const r = rig({ knobs: { ...ON, live: { ...ON.live, worldAttemptsPerRun: 2, worldAttemptsPerDay: 5 } } });
  try {
    const bad = ['这不是 JSON', '{"places":[]}', JSON.stringify({ ...JSON.parse(WORLD_JSON), places: [{ name: '一处' }] }), JSON.stringify({ ...JSON.parse(WORLD_JSON), banned: ['小木屋'] })];
    for (const [i, text] of bad.entries()) {
      const fresh = rig();
      try {
        fresh.reply.next = () => text; await fresh.go(LATE);
        assert.equal(fresh.calls.length, 1, `case ${i}`);
        assert.equal(fresh.w.host.world(FIRST), null, `case ${i}: nothing stored`);
        assert.deepEqual(fresh.w.files().filter(f => f.endsWith('.world.json')), [], `case ${i}: no file`);
        assert.equal(fresh.events.at(-1)?.type, 'failed', `case ${i}`);
        assert.ok(['not-json', 'no-home', 'too-few'].includes(fresh.events.at(-1)?.why ?? ''), `case ${i}: ${fresh.events.at(-1)?.why}`);
      } finally { fresh.done(); }
    }
    r.reply.next = () => '这不是 JSON';
    await r.go(LATE);
    await r.go(LATE + 10 * MIN);
    assert.equal(r.calls.length, 1, 'not again right away');
    await r.go(LATE + 31 * MIN);
    assert.equal(r.calls.length, 2, 'again after the wait');
    await r.go(LATE + 70 * MIN); await r.go(LATE + 10 * HOUR);
    assert.equal(r.calls.length, 2, 'the run\'s limit: no more calls');
    r.reply.next = () => GOOD;
    assert.equal((await r.writer.regenerate(FIRST)).ok, true, 'the user\'s own click is not held back by it');
    assert.equal(r.calls.length, 3);
  } finally { r.done(); }
});

test('a character gets at most worldAttemptsPerDay calls in a local day, and the next day counts again', async () => {
  const r = rig({ knobs: { ...ON, live: { ...ON.live, worldAttemptsPerRun: 99, worldAttemptsPerDay: 2, worldRetryMs: MIN } } });
  try {
    r.reply.next = () => 'no';
    await r.go(LATE); await r.go(LATE + 5 * MIN); await r.go(LATE + 10 * MIN);
    assert.equal(r.calls.length, 2);
    await r.go(stamp('2026-12-11', '10:00'));
    assert.equal(r.calls.length, 3);
  } finally { r.done(); }
});

test('the call comes back after she is no longer the shown character, or her card changed, or the switch went off: nothing is stored, under no name', async () => {
  for (const change of ['switched', 'card', 'off'] as const) {
    const r = rig();
    try {
      let release: (text: string) => void = () => undefined;
      r.reply.next = () => new Promise<string>(resolve => { release = resolve; });
      r.w.state.now = LATE; r.writer.tick(); await callsReach(r, 1);
      assert.equal(r.calls.length, 1);
      if (change === 'switched') r.w.state.current = SECOND;
      if (change === 'card') r.w.state.card = { ...r.w.state.card, text: '她换了一张卡。' };
      if (change === 'off') r.w.state.recording = false;
      release(GOOD); await r.writer.whenIdle();
      r.w.state.recording = true;
      assert.equal(r.w.host.world(FIRST), null, change);
      assert.equal(r.w.host.world(SECOND), null, change);
      assert.deepEqual(r.w.files().filter(f => f.endsWith('.world.json')), [], change);
    } finally { r.done(); }
  }
});

test('the switch going off while the call runs aborts it', async () => {
  const r = rig();
  try {
    let aborted = false;
    r.reply.next = signal => new Promise<string>((_, reject) => signal.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')); }));
    r.w.state.now = LATE; r.writer.tick(); await callsReach(r, 1);
    r.w.state.recording = false; r.writer.tick();
    await r.writer.whenIdle();
    assert.equal(aborted, true);
    assert.equal(r.w.host.world(FIRST), null);
  } finally { r.done(); }
});

test('the quit step: dispose stops the call that is running, what it would have answered is not stored, and nothing is asked after it', async () => {
  const r = rig();
  try {
    let aborted = false, answer: (text: string) => void = () => undefined;
    r.reply.next = signal => new Promise<string>((resolve, reject) => { answer = resolve; signal.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')); }); });
    r.w.state.now = LATE; r.writer.tick(); await callsReach(r, 1);
    assert.equal(r.calls.length, 1);
    r.writer.dispose();
    answer(GOOD); // the answer arrives all the same, should the call not have been stopped
    await r.writer.whenIdle();
    assert.equal(aborted, true, 'the running call is stopped: no model process is left behind when the app quits');
    assert.equal(r.w.host.world(FIRST), null, 'and a late answer is not stored');
    await r.go(LATE + HOUR);
    assert.equal(r.calls.length, 1, 'nothing is asked after the quit step');
  } finally { r.done(); }
});

test('a page the user wrote by hand while the call ran is theirs: the automatic answer is not stored over it', async () => {
  const r = rig();
  try {
    let release: (text: string) => void = () => undefined;
    r.reply.next = () => new Promise<string>(resolve => { release = resolve; });
    r.w.state.now = LATE; r.writer.tick(); await callsReach(r, 1);
    await r.w.host.userSetWorldItem(FIRST, { kind: 'home', name: '我的小屋', note: '' });
    release(GOOD); await r.writer.whenIdle();
    assert.deepEqual(r.w.host.world(FIRST)?.items.map(i => i.name), ['我的小屋']);
  } finally { r.done(); }
});

test('a world file that cannot be read is never asked about and never written over; an older file with no list reads as it is', async () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'her-day-world-writer-'));
  mkdirSync(path.join(directory, HER_DAY_FOLDER), { recursive: true });
  const newer = `${JSON.stringify({ v: 99, type: 'world', items: [{ anything: 'later' }] })}\n`;
  writeFileSync(worldFile(directory), newer);
  const r = rig({ directory });
  try {
    await r.go(LATE);
    assert.equal(r.calls.length, 0);
    assert.deepEqual(await r.writer.regenerate(FIRST), { ok: false, why: 'blocked' });
    assert.equal(r.calls.length, 0, 'not even the user\'s click asks the model');
    assert.equal(readFileSync(worldFile(directory), 'utf8'), newer);
  } finally { r.done(); }
  const older = mkdtempSync(path.join(os.tmpdir(), 'her-day-world-writer-'));
  mkdirSync(path.join(older, HER_DAY_FOLDER), { recursive: true });
  writeFileSync(worldFile(older), `${serializeWorld({ items: world().items })}\n`);
  const r2 = rig({ directory: older });
  try {
    await r2.go(LATE);
    assert.equal(r2.calls.length, 0, 'a page is there');
    assert.equal(r2.w.host.world(FIRST)?.items.length, world().items.length);
    assert.equal(r2.w.host.world(FIRST)?.banned, undefined);
    assert.deepEqual(r2.w.host.core.options.card(FIRST)?.bannedPhrases, []);
  } finally { r2.done(); }
});

test('regenerate: the user\'s click works at any time, keeps what they wrote and their list, replaces the card\'s items, and refuses when it cannot', async () => {
  const r = rig();
  try {
    await r.go(LATE);
    assert.equal(r.calls.length, 1);
    await r.w.host.userSetWorldItem(FIRST, { kind: 'place', name: '我家后院', note: '我写的' });
    await r.w.host.userSetBanned(FIRST, ['我自己的词']);
    r.gate.user = true; r.gate.model = true; // the user's own click does not wait for a quiet moment
    r.reply.next = () => JSON.stringify({ ...JSON.parse(WORLD_JSON), home: { name: '新小屋', note: '' }, banned: ['又一个词'] });
    const result = await r.writer.regenerate(FIRST);
    assert.equal(result.ok, true);
    assert.equal(r.calls.length, 2);
    const page = r.w.host.world(FIRST)!;
    assert.equal(page.items.some(i => i.name === '我家后院' && i.by === 'you'), true, 'what the user wrote stays');
    assert.equal(page.items.some(i => i.name === '新小屋'), true);
    assert.equal(page.items.some(i => i.name === '小木屋'), false, 'the card\'s old items are replaced');
    assert.deepEqual([page.banned, page.bannedBy], [['我自己的词'], 'you']);
    r.w.state.recording = false;
    assert.deepEqual(await r.writer.regenerate(FIRST), { ok: false, why: 'off' });
    r.w.state.recording = true; r.w.state.exists.delete(FIRST);
    assert.deepEqual(await r.writer.regenerate(FIRST), { ok: false, why: 'no-card' });
    assert.equal(r.calls.length, 2);
  } finally { r.done(); }
});

test('a card changed after the page was made is not regenerated by itself', async () => {
  const r = rig();
  try {
    await r.go(LATE);
    r.w.state.card = { ...r.w.state.card, text: '一个完全不同的角色。' };
    await r.go(LATE + 4 * HOUR);
    assert.equal(r.calls.length, 1);
  } finally { r.done(); }
});
