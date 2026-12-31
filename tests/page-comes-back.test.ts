// A window's page dies and comes back (docs/claude/2026-12-21-page-comes-back.md): the first evening's reports 2, 3, 5 and 6. Before, nothing loaded a
// dead page again, "shown" meant the saved switch, and the other window's preview went on moving its mouth.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { PageCatchUp } from '../electron/brain/page-catch-up';
import { pruneCrashDumps, startCrashDumps } from '../electron/foundation/page-life/crash-dumps';
import { CLOSE_SILENT_AFTER_MS, closeSilentWindows } from '../electron/foundation/page-life/closing';
import { watchPage, type PageHostWindow } from '../electron/foundation/page-life/host';
import { PAGE_LIFE_KNOBS, PageLife, type PageLifeRow } from '../electron/foundation/page-life/plan';
import { canBeSeen, lookedAtDisplay, recoverySteps, togglePress } from '../electron/stage/see-her';
import { SpeakingOwners } from '../electron/voice/speaking-owners';
import { VoiceCallController } from '../electron/voice/voice-call/controller';
import { ENGLISH_UI_COPY } from '../shared/foundation/ui-copy.en';
import { buildJournalEntry } from '../shared/memory/journal';
import { RECOVERY_STEPS, recoverySentence } from '../shared/stage/recovery';
import { callEndedBefore, type VoiceCallView } from '../shared/voice/voice-call';
import { runScenario, standInTimeout } from './helpers/app-stand-in/spawn';
import { StageWork } from '../src/stage/stage-work';
import { OtherWindowSpeech, type OtherSpeechMessage, type PageLocks } from '../src/voice/other-window-speech';

const HERS = 'pet' as const; // no-pet-ok: the existing name of her window (VoiceCallOwner, ChatStarted)
const settle = () => new Promise<void>(resolve => { setImmediate(resolve); });

/** A clock that runs only when told, with the timers a PageLife set. */
function clock() {
  let now = 0; const timers = new Map<number, { at: number; run: () => void }>(); let id = 0;
  return { now: () => now, later: (run: () => void, ms: number) => { const mine = ++id; timers.set(mine, { at: now + ms, run }); return () => { timers.delete(mine); }; },
    async pass(ms: number) { const end = now + ms;
      for (;;) { const next = [...timers].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!next) break; timers.delete(next[0]); now = next[1].at; next[1].run(); await settle(); }
      now = end; await settle(); } };
}
/** `stage: false`: the page does not say by itself that its stage is there (the test does). `noLoad`: a window nobody loads again. */
function life(options: { answers?: () => boolean; load?: () => Promise<unknown>; killReports?: boolean; stage?: boolean; noLoad?: boolean; history?: { ends: number[] }; loaded?: () => void } = {}) {
  const time = clock(), rows: PageLifeRow[] = [], log: string[] = []; let wanted = true, paused = false;
  const page: PageLife = new PageLife({ now: time.now, later: time.later, wanted: () => wanted, paused: () => paused, record: row => rows.push(row),
    ask: () => { if (options.answers?.() ?? true) return Promise.resolve(0); return new Promise(resolve => { open.push(() => resolve(0)); }); },
    kill: () => { log.push('kill'); if (options.killReports !== false) page.gone('crashed', 2); },
    load: options.noLoad ? null : () => { log.push('load'); if (options.stage !== false) page.stage(false); return options.load?.() ?? Promise.resolve(); }, lost: () => log.push('lost'), loaded: options.loaded, back: () => log.push('back'), stopped: () => log.push('stopped') }, PAGE_LIFE_KNOBS, options.history);
  const open: (() => void)[] = [];
  return { page, time, rows, log, /** The page is free again: every question it left open is answered. */ wakes: async () => { for (const answer of open.splice(0)) answer(); await settle(); }, close: () => { wanted = false; }, pause: (on: boolean) => { paused = on; } };
}

test('a page that ends for any reason is loaded again within a second, and the row says how it ended', async () => {
  for (const reason of ['crashed', 'oom', 'killed', 'clean-exit', 'abnormal-exit', 'launch-failed', 'something new']) {
    const h = life();
    h.page.gone(reason, -1073741819);
    assert.equal(h.page.phase, 'down');
    await h.time.pass(1_000);
    assert.equal(h.page.phase, 'up', reason);
    assert.deepEqual(h.log, ['lost', 'load', 'back']);
    assert.deepEqual(h.rows, [{ event: 'gone', ended: reason === 'something new' ? 'unknown' : reason, exitCode: -1073741819, recent: 1, ms: null },
      { event: 'back', ended: null, exitCode: null, recent: 1, ms: PAGE_LIFE_KNOBS.returnAfterMs[0] }]);
  }
});

test('too many endings in a short time: it stops, says so once, and only the user\'s press loads it again; old endings are forgotten', async () => {
  const h = life();
  for (let i = 0; i < PAGE_LIFE_KNOBS.returns; i++) { h.page.gone('crashed', 1); await h.time.pass(3_000); assert.equal(h.page.phase, 'up', `ending ${i + 1}`); }
  h.page.gone('crashed', 1); await h.time.pass(60_000);
  assert.equal(h.page.phase, 'stopped');
  assert.equal(h.log.filter(word => word === 'stopped').length, 1);
  assert.equal(h.rows.at(-1)!.event, 'stopped');
  assert.equal(await h.page.bring(), true); await settle();
  assert.equal(h.page.phase, 'up');
  h.page.gone('crashed', 1); await h.time.pass(1_000);
  assert.equal(h.page.phase, 'up', 'the press forgave the earlier ones');
  const slow = life();
  for (let i = 0; i < 6; i++) { slow.page.gone('crashed', 1); await slow.time.pass(PAGE_LIFE_KNOBS.recentMs); }
  assert.equal(slow.page.phase, 'up', 'one now and then never stops it');
});

test('a page that does not answer is ended and comes back; one that is slow, asleep or being inspected is left alone', async () => {
  let answers = false; const h = life({ answers: () => answers });
  for (let i = 0; i < PAGE_LIFE_KNOBS.hungTicks; i++) h.page.tick();
  assert.deepEqual(h.log, [], 'not yet');
  h.page.tick(); answers = true;
  assert.deepEqual(h.log, ['kill', 'lost']);
  assert.equal(h.rows[0]!.ended, 'hung');
  await h.time.pass(1_000);
  assert.equal(h.page.phase, 'up');
  const silent = life({ answers: () => false, killReports: false });
  for (let i = 0; i <= PAGE_LIFE_KNOBS.hungTicks; i++) silent.page.tick();
  await silent.time.pass(PAGE_LIFE_KNOBS.killMs + 1_000);
  assert.equal(silent.page.phase, 'up', 'nobody reported the process gone: it is loaded again all the same');
  const held = life({ answers: () => false });
  for (let i = 0; i < 4; i++) held.page.tick();
  held.pause(true); held.page.tick(); held.pause(false);
  for (let i = 0; i < 4; i++) held.page.tick();
  assert.deepEqual(held.log, [], 'a pause starts the count again');
});

test('a load that fails or never ends counts as an ending; a window that is closed or an app that quits is left alone', async () => {
  let fails = 1; const h = life({ load: () => fails-- > 0 ? Promise.reject(Object.assign(new Error('no'), { errno: -6 })) : Promise.resolve() });
  h.page.gone('crashed', 1); await h.time.pass(5_000);
  assert.equal(h.page.phase, 'up');
  assert.deepEqual(h.rows.map(row => [row.event, row.ended, row.exitCode]), [['gone', 'crashed', 1], ['gone', 'load-failed', -6], ['back', null, null]]);
  let never = true; const stuck = life({ load: () => never ? (never = false, new Promise(() => {})) : Promise.resolve() });
  stuck.page.gone('crashed', 1); await stuck.time.pass(PAGE_LIFE_KNOBS.loadMs + 5_000);
  assert.equal(stuck.page.phase, 'up');
  const closed = life(); closed.close(); closed.page.gone('crashed', 1); await closed.time.pass(5_000);
  assert.deepEqual(closed.log, []); assert.deepEqual(closed.rows, []);
});

test('a press brings her from every state of the page, and a healthy page is not touched', async () => {
  const well = life(); assert.equal(await well.page.bring(), false); assert.deepEqual(well.log, []);
  const down = life(); down.page.gone('crashed', 1); assert.equal(await down.page.bring(), true); await settle(); assert.equal(down.page.phase, 'up', 'at once, not after the wait');
  let answers = false; const stuck = life({ answers: () => answers }), press = stuck.page.bring();
  await stuck.time.pass(PAGE_LIFE_KNOBS.pressMs); answers = true; assert.equal(await press, true); await stuck.time.pass(1_000);
  assert.deepEqual(stuck.log, ['kill', 'lost', 'load', 'back']);
});

test('pressing again and again while she is loading leaves her to arrive: a page whose model is being loaded is not a stuck page', async () => {
  // The page is loaded, then her model keeps it from answering for longer than any press or clock would wait.
  let answers = true; const h = life({ answers: () => answers, stage: false });
  h.page.gone('crashed', 1); await h.time.pass(500); answers = false;
  assert.equal(h.page.phase, 'up'); assert.equal(h.page.shown, false, 'her page is there, she is not');
  for (let i = 0; i < 5; i++) { assert.equal(await h.page.bring(), true, 'on her way back'); await h.time.pass(3_000); for (let tick = 0; tick < 3; tick++) h.page.tick(); }
  assert.deepEqual(h.log, ['lost', 'load'], 'one death, one load, whatever was pressed');
  assert.deepEqual(h.rows.map(row => row.event), ['gone'], 'and she does not count as back yet');
  answers = true; h.page.stage(false); await settle();
  assert.deepEqual(h.log, ['lost', 'load', 'back']); assert.equal(h.page.shown, true);
  assert.deepEqual(h.rows.at(-1), { event: 'back', ended: null, exitCode: null, recent: 1, ms: 15_500 }, 'the row says when SHE was back, and the press did not forget the death');
  // The same at the first start, and when the user picks another model later.
  const start = life({ answers: () => false, stage: false }); start.page.opens();
  assert.equal(await start.page.bring(), false); for (let i = 0; i < 8; i++) start.page.tick(); assert.deepEqual(start.log, []);
  const other = life({ answers: () => false }); other.page.stage(true); assert.equal(other.page.shown, true, 'she is still there while it loads');
  assert.equal(await other.page.bring(), false); for (let i = 0; i < 8; i++) other.page.tick(); assert.deepEqual(other.log, []);
});

test('a stage that never says it is there does not switch the watch off for good', async () => {
  let answers = true; const h = life({ answers: () => answers, stage: false });
  h.page.gone('crashed', 1); await h.time.pass(PAGE_LIFE_KNOBS.loadMs + 1_000);
  assert.deepEqual(h.log, ['lost', 'load', 'back'], 'it answers: taken as back');
  answers = false; for (let i = 0; i <= PAGE_LIFE_KNOBS.hungTicks; i++) h.page.tick();
  assert.equal(h.log[3], 'kill');
  const dead = life({ answers: () => false, stage: false }); dead.page.gone('crashed', 1); await dead.time.pass(PAGE_LIFE_KNOBS.loadMs + 1_000);
  assert.deepEqual(dead.log, ['lost', 'load'], 'silent: not back');
  for (let i = 0; i <= PAGE_LIFE_KNOBS.hungTicks; i++) dead.page.tick(); assert.equal(dead.log[2], 'kill');
});

test('a press ends a page that is there only for a long silence, once for all presses; a page that was only busy is left alone', async () => {
  const h = life({ answers: () => false }), presses = [h.page.bring()];
  await h.time.pass(PAGE_LIFE_KNOBS.pressMs - 100); presses.push(h.page.bring(), h.page.bring());
  assert.deepEqual(h.log, [], 'seconds of silence are not a stuck page');
  await h.time.pass(100); assert.deepEqual(await Promise.all(presses), [true, true, true]);
  assert.deepEqual(h.log.filter(word => word === 'kill'), ['kill']);
  const busy = life({ answers: () => false }), press = busy.page.bring();
  await busy.time.pass(PAGE_LIFE_KNOBS.pressMs - 100); await busy.wakes(); assert.equal(await press, false); await busy.time.pass(20_000); assert.deepEqual(busy.log, []);
  // The clock had been waiting for an answer already: that silence counts, but a press always gives the page a moment.
  const known = life({ answers: () => false }); known.page.tick(); await known.time.pass(PAGE_LIFE_KNOBS.tickMs * 3); const late = known.page.bring();
  await known.time.pass(PAGE_LIFE_KNOBS.pressLeastMs - 100); assert.deepEqual(known.log, []);
  await known.time.pass(100); assert.equal(await late, true); assert.equal(known.log[0], 'kill');
  // A model was picked while the press waited.
  const loading = life({ answers: () => false }), meanwhile = loading.page.bring(); loading.page.stage(true); await loading.time.pass(PAGE_LIFE_KNOBS.pressMs); assert.equal(await meanwhile, false); assert.deepEqual(loading.log, []);
  // It had just died when the user pressed, and nobody knew yet: the press is over with the news, not after the whole patience.
  const dying = life({ answers: () => false }); let over: boolean | null = null; void dying.page.bring().then(value => { over = value; }); await dying.time.pass(50); dying.page.gone('crashed', 2); await settle();
  assert.equal(over, true); await dying.time.pass(PAGE_LIFE_KNOBS.pressMs + 100); assert.deepEqual(dying.log, ['lost', 'load', 'back']);
});

test('a window nobody loads again (the full screen): a stuck page is ended, both endings are written down with their count, nothing is loaded', async () => {
  const history = { ends: [] as number[] }, stuck = life({ answers: () => false, noLoad: true, history });
  for (let i = 0; i <= PAGE_LIFE_KNOBS.hungTicks; i++) stuck.page.tick();
  await stuck.time.pass(10_000); assert.deepEqual(stuck.log, ['kill', 'lost']);
  assert.deepEqual(stuck.rows, [{ event: 'gone', ended: 'hung', exitCode: 2, recent: 1, ms: null }]);
  const next = life({ noLoad: true, history }); next.page.gone('crashed', -2147483645); await next.time.pass(10_000);
  assert.deepEqual(next.log, ['lost']); assert.deepEqual(next.rows, [{ event: 'gone', ended: 'crashed', exitCode: -2147483645, recent: 2, ms: null }], 'counted together with the window before it');
  assert.equal(await next.page.bring(), false);
});

test('the page says when it loads a model and when its stage is there: once for each change, and loads that overlap count as one', async () => {
  const told: boolean[] = [], work = new StageWork(loading => { told.push(loading); return Promise.reject(new Error('no host')); });
  let first!: () => void, second!: (error: Error) => void;
  work.during(new Promise<void>(resolve => { first = resolve; })); assert.deepEqual(told, [true]);
  work.stageReady(); assert.deepEqual(told, [true], 'the page is ready, her model is not');
  work.during(new Promise((_, reject) => { second = reject; })); first(); await settle(); assert.deepEqual(told, [true]);
  second(new Error('this model cannot be read')); await settle(); assert.deepEqual(told, [true, false], 'a model that failed has nothing left to load');
  const none: boolean[] = []; new StageWork(loading => none.push(loading)).stageReady(); assert.deepEqual(none, [false], 'no model picked: said at once');
});

test('quitting: a window whose page never answers is closed all the same, a moment after the others were asked', () => {
  const closed: string[] = [], timers: { run: () => void; ms: number }[] = [];
  const window = (name: string, gone = false) => ({ isDestroyed: () => gone, destroy: () => { closed.push(name); if (name === 'throws') throw new Error('going'); } });
  closeSilentWindows(() => [window('closed', true), window('throws'), window('stuck')], (run, ms) => timers.push({ run, ms }));
  assert.deepEqual(closed, []); assert.equal(timers[0]!.ms, CLOSE_SILENT_AFTER_MS);
  timers[0]!.run(); assert.deepEqual(closed, ['throws', 'stuck']);
});

test('on a window: the watch hears the endings, and a failed first load stays the start-up\'s own', async () => {
  const time = clock(), heard = new Map<string, ((...args: unknown[]) => void)[]>(), log: string[] = [];
  let inspected = false, asks = 0, every = () => {};
  const contents = { isDestroyed: () => false, isDevToolsOpened: () => inspected, forcefullyCrashRenderer() {}, mainFrame: { executeJavaScript: async () => { asks++; return 0; } },
    on(event: string, listener: (...args: unknown[]) => void) { heard.set(event, [...heard.get(event) ?? [], listener]); } };
  const fire = (event: string, ...args: unknown[]) => { for (const listener of heard.get(event) ?? []) { if (event === 'did-start-navigation') listener(...args); else listener({}, ...args); } };
  const page = watchPage({ isDestroyed: () => false, webContents: contents } as unknown as PageHostWindow, { closing: () => false, load: async () => { log.push('load'); fire('did-start-navigation', { isMainFrame: true, isSameDocument: false }); }, record() {}, lost() {}, loaded: () => log.push('loaded'), back: () => log.push('back'), stopped() {},
    now: time.now, later: time.later, every: run => { every = run; return () => {}; } });
  every(); assert.equal(asks, 0, 'a page that never loaded yet is not judged');
  fire('did-fail-load', -6, 'x', 'y', true); assert.equal(page.phase, 'up');
  fire('did-finish-load');
  fire('did-fail-load', -3, 'x', 'y', true); fire('did-fail-load', -6, 'x', 'y', false); assert.equal(page.phase, 'up', 'a replaced load and a frame inside the page are not endings');
  inspected = true; every(); assert.equal(asks, 0, 'nor one its developer tools hold'); inspected = false; every(); assert.equal(asks, 1);
  fire('render-process-gone', { reason: 'oom', exitCode: 5 }); await time.pass(1_000);
  assert.deepEqual(log, ['load', 'loaded']); page.stage(false); assert.deepEqual(log, ['load', 'loaded', 'back']);
  fire('did-start-navigation', { isMainFrame: true, isSameDocument: true }); fire('did-start-navigation', { isMainFrame: false, isSameDocument: false }); assert.equal(page.shown, true);
  fire('did-start-navigation', { isMainFrame: true, isSameDocument: false }); assert.equal(page.shown, false, 'a page that loads itself again starts over'); page.stage(false);
  fire('did-fail-load', -6, 'x', 'y', true); assert.equal(page.phase, 'down');
});

test('the journal row holds closed words and numbers only', () => {
  const good = { type: 'page-life', characterId: 'c', window: 'small', event: 'gone', ended: 'oom', exitCode: -536870904, recent: 1, ms: null } as const;
  assert.equal(buildJournalEntry(good, 0)!.type, 'page-life');
  for (const bad of [{ window: 'C:\\x' }, { event: 'said hello' }, { ended: 'my words' }, { recent: 'x' }, { event: 'back' }]) assert.equal(buildJournalEntry({ ...good, ...bad } as never, 0), null, JSON.stringify(bad));
  assert.equal((buildJournalEntry({ ...good, exitCode: 'words' } as never, 0) as { exitCode: unknown }).exitCode, null);
});

test('crash files: never sent, and only the newest three stay', t => {
  const options: Record<string, unknown>[] = [];
  startCrashDumps({ start: given => { options.push(given); } });
  assert.equal(options[0]!.uploadToServer, false); assert.equal(options[0]!.submitURL, '');
  assert.doesNotThrow(() => startCrashDumps({ start: () => { throw new Error('no'); } }));
  const root = mkdtempSync(path.join(os.tmpdir(), 'soft-hearts-dumps-')); t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(path.join(root, 'reports'));
  for (let i = 1; i <= 6; i++) { const file = path.join(root, 'reports', `${i}.dmp`); writeFileSync(file, 'x'); utimesSync(file, i * 1000, i * 1000); }
  writeFileSync(path.join(root, 'metadata'), 'x');
  assert.equal(pruneCrashDumps(root), 3);
  assert.deepEqual(readdirSync(path.join(root, 'reports')).sort(), ['4.dmp', '5.dmp', '6.dmp']);
  assert.ok(readdirSync(root).includes('metadata'));
  assert.equal(pruneCrashDumps(path.join(root, 'nowhere')), 0);
});

// ---------------------------------------------------------------- seeing her

const AREAS = [{ x: 0, y: 0, width: 1920, height: 1040 }, { x: 1920, y: 0, width: 2560, height: 1400 }];
const FINE = { visible: true, minimized: false, pageUp: true, opacity: 1, bounds: { x: 100, y: 100, width: 400, height: 560 } };

test('"shown" means the user can see her; a press hides her only then, and brings her in every other case', () => {
  assert.equal(canBeSeen(FINE, AREAS), true);
  for (const wrong of [{ pageUp: false }, { visible: false }, { minimized: true }, { opacity: 0.05 }, { bounds: { ...FINE.bounds, x: -9000 } }, { bounds: { ...FINE.bounds, width: 0 } }])
    assert.equal(canBeSeen({ ...FINE, ...wrong }, AREAS), false, JSON.stringify(wrong));
  assert.equal(togglePress({ out: false, wanted: true, seen: true }), 'hide');
  for (const state of [{ out: false, wanted: true, seen: false }, { out: false, wanted: false, seen: false }, { out: true, wanted: true, seen: false }]) assert.equal(togglePress(state), 'show', JSON.stringify(state));
});

test('recovery: the screen of the control window the user is in, else the pointer\'s; and it says what was wrong in fixed words', () => {
  const pick = (control: { visible: boolean; minimized: boolean; focused: boolean } | null) => lookedAtDisplay(control && { ...control, display: () => 'control' }, () => 'pointer');
  assert.equal(pick({ visible: true, minimized: false, focused: true }), 'control');
  for (const away of [null, { visible: true, minimized: false, focused: false }, { visible: false, minimized: false, focused: true }, { visible: true, minimized: true, focused: true }]) assert.equal(pick(away), 'pointer');
  const target = { x: 760, y: 240, width: 400, height: 560 }, was = { ...FINE, bounds: target, out: false, onTop: true, reopened: false };
  assert.deepEqual(recoverySteps(was, target), []);
  assert.deepEqual(recoverySteps({ ...was, reopened: true }, target), ['reopened']);
  assert.deepEqual(recoverySteps({ ...was, out: true, visible: false }, target), ['home']);
  assert.deepEqual(recoverySteps({ ...was, minimized: true, opacity: 0.1, onTop: false }, target), ['shown', 'opaque', 'raised']);
  assert.deepEqual(recoverySteps({ ...was, bounds: { x: -9000, y: -9000, width: 60, height: 80 } }, target), ['moved', 'resized']);
  assert.equal(recoverySentence(['moved', 'reopened']), '她回来了：重新打开了她的画面，挪到了你在看的这块屏幕中央。');
  assert.doesNotMatch(recoverySentence(RECOVERY_STEPS, (source, ...values) => (ENGLISH_UI_COPY[source] ?? source).replace('{0}', values[0] ?? '').replace(/，/gu, ', ')), /[一-龥]/u, 'every word has English');
});

// ---------------------------------------------------------------- her voice ends with the window that read it

/** Browser locks as the pages of one app share them: a page's death lets go of what it held and of what it waited for. */
function lockTable() {
  const queues = new Map<string, { page: object; held: () => unknown }[]>();
  const grant = async (name: string): Promise<void> => { const first = queues.get(name)?.[0]; if (!first) return; await first.held(); const queue = queues.get(name)!; if (queue[0] === first) { queue.shift(); void grant(name); } };
  return { for: (page: object): PageLocks => ({ request: async (name, held) => { const queue = queues.get(name) ?? []; queues.set(name, queue); queue.push({ page, held }); if (queue.length === 1) await grant(name); } }),
    die(page: object) { for (const [name, queue] of queues) { const was = queue[0]?.page; queues.set(name, queue.filter(entry => entry.page !== page)); if (was === page) void grant(name); } } };
}

test('the window that reads her dies: speaking, a short sound and "about to speak" all end in the other window, once, and again next time', async () => {
  const locks = lockTable(), small = {}, control = {}, ends: OtherSpeechMessage[] = [];
  new OtherWindowSpeech(HERS, () => {}, locks.for(small));
  const preview = new OtherWindowSpeech('controls', message => ends.push(message), locks.for(control));
  await settle();
  preview.heard(true); preview.heard({ prepare: true }); preview.heard({ fillerMouth: 1 }); await settle();
  assert.deepEqual(ends, [], 'she is still being read');
  locks.die(small); await settle();
  assert.deepEqual(ends, [{ fillerMouth: null }, { prepare: false }, false]);
  const again = {}; new OtherWindowSpeech(HERS, () => {}, locks.for(again)); await settle();
  preview.heard(true); await settle(); locks.die(again); await settle();
  assert.equal(ends.length, 4, 'the page that came back is watched too');
});

test('a reading that ended by itself is not ended a second time, and a browser without locks changes nothing', async () => {
  const locks = lockTable(), small = {}, ends: OtherSpeechMessage[] = [];
  new OtherWindowSpeech(HERS, () => {}, locks.for(small));
  const preview = new OtherWindowSpeech('controls', message => ends.push(message), locks.for({})); await settle();
  preview.heard(true); preview.heard(false); await settle(); locks.die(small); await settle();
  assert.deepEqual(ends, []);
  const more: OtherSpeechMessage[] = []; new OtherWindowSpeech('controls', message => more.push(message), null).heard(true); assert.equal(more.length, 0);
});

test('the host: a window that is gone ends her voice and its short sound on the full screen; another window still speaking keeps it', () => {
  const told: unknown[] = [], timers: (() => void)[] = [];
  const owners = new SpeakingOwners({ ended: now => told.push(now), setTimer: run => timers.push(run), clearTimer: () => {} });
  owners.add(1); owners.filler(1, true); owners.gone(1);
  assert.deepEqual(told, [{ speaking: false, filler: true }]); assert.equal(owners.size, 0);
  owners.gone(1); assert.equal(told.length, 1, 'nothing was going on: nothing is told');
  owners.add(1); owners.add(2); owners.gone(1); assert.deepEqual(told.at(-1), { speaking: true, filler: false });
  timers.at(-1)!(); assert.deepEqual(told.at(-1), { speaking: false, filler: false }, 'a lease that ran out ends her mouth too');
  owners.filler(3, true); owners.filler(3, false); owners.gone(3); assert.equal(told.length, 3);
});

// ---------------------------------------------------------------- the whole app

test('in the whole app: her page dies alone, before a press, in a call, and again and again', { timeout: standInTimeout() }, async () => {
  assert.deepEqual(await runScenario('page-dies.ts', 'PAGE-DIES-REPORT'), {
    alone: { seen: true, loaded: 1 }, recoverDead: { seen: true, loaded: 1, did: ['reopened'] }, showDead: { seen: true, loaded: 1 },
    showMinimized: { seen: true, loaded: 0 }, recoverMinimized: { seen: true, loaded: 0, did: ['shown'] },
    call: { on: false, ended: 'page-gone', told: true, again: false }, pressing: { loaded: 1, seen: true },
    outWell: { was: 'unbound', now: 'normal', closed: true, seen: true }, outSmallDead: { was: 'unbound', now: 'normal', closed: true, seen: true }, outFullStuck: { was: 'unbound', now: 'normal', closed: true, seen: true },
    outPageBack: { back: true, now: 'unbound', window: false, told: true, view: 'refused' },
    fullDies: { now: 'normal', seen: true, row: ['gone', 'crashed', 2, 1] }, storm: { stays: true, asked: 1 },
    recoverStopped: { seen: true, loaded: 1, did: ['reopened'] }, told: true, quit: { held: true, open: true, closed: true }, gaveUp: 0 });
});

// ---------------------------------------------------------------- the call and the words

test('a call that died with its page says so to the next page, once', async () => {
  const voice = { on: true, owner: HERS as typeof HERS | null }, published: VoiceCallView[] = [];
  const call = new VoiceCallController({ now: () => 0, timers: { set: () => 0, clear() {} }, voiceInput: () => ({ ...voice }), turnOnVoice: () => true, turnOffVoice() {}, windowShown: () => true, asleep: () => false, fillers: () => null, keepWarm() {}, publish: view => { published.push(view); } });
  await call.start(HERS, 'button');
  call.because('page-gone', () => { voice.on = false; voice.owner = null; call.check(); });
  assert.equal(call.view().ended, 'page-gone');
  call.check(); call.check();
  assert.equal(call.view().away, HERS, 'being on screen is not being back: its page was not there');
  assert.equal(callEndedBefore(call.view(), 'controls'), null, 'the other window saw it end and says it itself');
  call.viewFor('controls');
  assert.match(callEndedBefore(call.viewFor(HERS), HERS)!, /通话已挂断/u);
  assert.equal(callEndedBefore(call.viewFor(HERS), HERS), null, 'once');
});

test('a reply that was being written goes on in the new page: its start, its words so far, then its end', () => {
  const catchUp = new PageCatchUp(() => false), started = { id: 'r1', owner: HERS, messages: [{ role: 'user' as const, content: 'hi' }] };
  const delta = (text: string) => ({ id: 'r1', kind: 'chat' as const, type: 'delta' as const, text }), done = { id: 'r1', kind: 'chat' as const, type: 'done' as const, text: '' };
  catchUp.started(started); catchUp.stream(delta('one ')); catchUp.lost(HERS); catchUp.stream(delta('two'));
  assert.deepEqual(catchUp.take(HERS), { started, stream: [delta('one two')], drafts: [] });
  assert.deepEqual(catchUp.take(HERS), { started: null, stream: [], drafts: [] }, 'once');
  catchUp.lost(HERS); catchUp.stream(delta('!')); catchUp.stream(done);
  assert.deepEqual(catchUp.take(HERS).stream, [delta('one two!'), done], 'it ended while nobody was there');
  catchUp.started(started); catchUp.stream(delta('x')); catchUp.stream(done); catchUp.lost(HERS);
  assert.equal(catchUp.take(HERS).started, null, 'a reply that was over before is only history');
  catchUp.started(started); catchUp.lost('controls'); catchUp.stream(done);
  assert.equal(catchUp.take('controls').started, null, 'the control window reads the finished turn from her history');
});

test('what the user said in a call that died comes back as a draft to the page it belongs to; nothing is kept while the page is there', () => {
  let gone = true; const catchUp = new PageCatchUp(() => gone);
  const draft = (text: string, groupId = 'g') => ({ type: 'draft' as const, groupId, text, epoch: 'e', owner: HERS }) as never;
  catchUp.voice(draft('partial')); catchUp.voice(draft('the whole sentence')); catchUp.voice(draft('  ', 'empty'));
  assert.deepEqual(catchUp.take('controls').drafts, []);
  assert.deepEqual(catchUp.take(HERS).drafts.map(value => value.text), ['the whole sentence']);
  assert.deepEqual(catchUp.take(HERS).drafts, []);
  catchUp.started({ id: 'r2', owner: 'controls', messages: [] });
  assert.equal(catchUp.take(HERS).started?.id, 'r2', 'a message sent from the other window before her page is back is told too');
  gone = false; catchUp.voice(draft('heard as usual')); assert.deepEqual(catchUp.take(HERS).drafts, []);
});

test('quitting while the page is on its way back: it is not reported loaded or back, whenever its stage arrives (2026-12-22)', async () => {
  let done!: () => void, loaded = 0;
  const h = life({ stage: false, loaded: () => { loaded++; }, load: () => new Promise<void>(resolve => { done = resolve; }) });
  h.page.gone('crashed', 2); await h.time.pass(PAGE_LIFE_KNOBS.returnAfterMs[0]);
  h.close(); done(); await settle();
  h.page.stage(false);
  await h.time.pass(PAGE_LIFE_KNOBS.loadMs + 5_000);
  assert.equal(loaded, 0, 'her small window is not set up again during the quit');
  assert.deepEqual(h.log, ['lost', 'load'], 'not back, and not ended and loaded again');
  assert.deepEqual(h.rows.map(row => row.event), ['gone']);
  const staged = life({ stage: false });
  staged.page.gone('crashed', 2); await staged.time.pass(PAGE_LIFE_KNOBS.returnAfterMs[0]);
  staged.close();
  staged.page.stage(false); await settle(); // loaded before the quit began, its stage only after
  assert.deepEqual(staged.log, ['lost', 'load']);
  assert.deepEqual(staged.rows.map(row => row.event), ['gone']);
});

test('closing her window hides her even when she cannot be seen (behind other windows), and never brings her in front', () => {
  assert.equal(togglePress({ out: false, wanted: true, seen: false, closing: true }), 'hide');
  assert.equal(togglePress({ out: false, wanted: true, seen: false }), 'show', 'a press still brings her');
  assert.equal(togglePress({ out: true, wanted: true, seen: false, closing: true }), 'show', 'out on the full screen: as before');
});
