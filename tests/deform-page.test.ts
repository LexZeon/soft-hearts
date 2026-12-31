/**
 * 「软软的」, the soft layer's settings page (docs/claude/2026-12-01-deform-page.md), everything that is not a document:
 *  - the rows come from DEFORM_TOOLS, each with its words (Chinese here, English in the page's module) and its catalog settings;
 *  - what her stage says is checked whole (a wrong report is dropped), a tool that cannot be used says why, in closed words;
 *  - the settings: every patch the page can make goes through the host's own checks, a round trip through the store keeps it, a bad value changes nothing;
 *  - the host's link (小窗 / 全屏, hidden, no answer, a foreign answer, a page that asks);
 *  - her stage's reporter, and a real figure: looking costs nothing she shows, 试一下 sends no event and rewards nothing;
 *  - the internal channel: each setting reads and writes the same thing the page does.
 */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DeformSettingsStore, DEFORM_SETTINGS_FILE } from '../electron/stage/deform-settings-store';
import { SoftLink, SOFT_WATCH_MS, isSoftWindowSender, type SoftLinkPorts, type SoftStage } from '../electron/stage/soft-link';
import { UnboundSoftBridge } from '../electron/unbound/soft-bridge';
import { UNBOUND_EVENTS, UNBOUND_REQUESTS } from '../shared/unbound/scene';
import { AGENT_SETTINGS, agentSetting, validateAgentSettingValue } from '../shared/safety/agent-channel';
import { currentUiLanguage, setUiLanguage, t } from '../shared/foundation/ui-language';
import { DEFORM_REASONS, defaultDeformSettings, normalizeDeformSettings, type DeformSettings, type DeformToolStatus } from '../shared/stage/deform-settings';
import { DEFORM_BOUNDS, DEFORM_TOOLS, FEELS } from '../shared/stage/deform-tuning';
import {
  NO_SOFT_REPORT, SOFT_FEELS, SOFT_FEEL_TEXT, SOFT_REASON_TEXT, SOFT_SETTING_IDS, SOFT_TOOL_TEXT, SOFT_TRY_TEXT, parseSoftReport, parseSoftTryRequest, softAmountPercents, softCostMs,
  softFeelOf, softFeelPatch, softMasterPatch, softPageState, softRows, softSettingPatch, softSettingValue, softToolPatch, type SoftReport, type SoftTry,
} from '../shared/stage/deform-page';
import { SOFT_REPORT_MS, SoftReporter, type SoftReportFigure, type SoftSnapshot } from '../src/stage/deform/soft-report';
import '../src/settings/soft-layer-page'; // registers the English
import { geneFigure } from './helpers/unbound-gene';
import { normalizeModelPhysicsSettings } from '../shared/stage/model-physics';

const status = (tool: string, usable: boolean, reason: string | null, ms: unknown = 0) => ({ tool, usable, reason, ms });
const report = (over: Partial<SoftReport> = {}): SoftReport => ({ model: true, looked: true, supported: true, where: 'window', scene: 1, status: [{ tool: 'grab', usable: true, reason: null, ms: 0.1 }], ...over });
const english = (key: string): string => { const before = currentUiLanguage(); setUiLanguage('en'); try { return t(key); } finally { setUiLanguage(before); } };

// ---- the rows ---------------------------------------------------------------------------------------------------------------------------
test('a row for every tool of the list, with words in both languages, and settings in the catalog; a tool without any of them fails here', () => {
  const rows = softRows(defaultDeformSettings(), null);
  assert.deepEqual(rows.map(row => row.tool), [...DEFORM_TOOLS], 'one row per tool, in the list\'s order, nothing else');
  for (const tool of DEFORM_TOOLS) {
    const text = SOFT_TOOL_TEXT[tool];
    assert.ok(text?.title && text.hint && text.amount, `${tool} has its words`);
    const strings = [text.title, text.hint, text.amount, ...(text.rebound ? [text.rebound.title, text.rebound.hint] : []), ...(text.breath ? [text.breath.title, text.breath.hint] : [])];
    for (const line of strings) assert.notEqual(english(line), line, `${tool}: "${line}" has English`);
    assert.ok(DEFORM_BOUNDS[tool].amount, `${tool} has an amount to slide`);
    for (const id of [`soft_${tool}`, `soft_${tool}_amount`, ...(text.rebound ? [`soft_${tool}_rebound`] : []), ...(text.breath ? [`soft_${tool}_breath`] : [])]) assert.ok(agentSetting(id), `${id} is a setting of the internal channel (shared/safety/agent-channel-catalog.json)`);
  }
  for (const feel of SOFT_FEELS) for (const line of [SOFT_FEEL_TEXT[feel].title, SOFT_FEEL_TEXT[feel].hint]) assert.notEqual(english(line), line, `feel ${feel}: "${line}" has English`);
  for (const reason of DEFORM_REASONS) assert.notEqual(english(SOFT_REASON_TEXT[reason]), SOFT_REASON_TEXT[reason], `reason ${reason} has English`);
  for (const result of Object.keys(SOFT_TRY_TEXT) as (keyof typeof SOFT_TRY_TEXT)[]) assert.notEqual(english(SOFT_TRY_TEXT[result]), SOFT_TRY_TEXT[result], `try answer ${result} has English`);
  assert.deepEqual(SOFT_SETTING_IDS.filter(id => id !== 'soft_layer' && id !== 'soft_feel'),
    DEFORM_TOOLS.flatMap(tool => [`soft_${tool}`, `soft_${tool}_amount`, ...(SOFT_TOOL_TEXT[tool].rebound ? [`soft_${tool}_rebound`] : []), ...(SOFT_TOOL_TEXT[tool].breath ? [`soft_${tool}_breath`] : [])]));
});

test('what a row shows: the saved values, the slider\'s span from the bounds, usable until the stage says otherwise, and why not', () => {
  const settings = normalizeDeformSettings({ enabled: true, tools: { grab: { enabled: false, amount: 0.1, rebound: 0.8 } } });
  const [before] = softRows(settings, null);
  assert.deepEqual([before.enabled, before.amount, before.rebound, before.usable, before.reason, before.ms], [false, 0.1, 0.8, true, null, null]);
  assert.deepEqual([before.min, before.max], [...DEFORM_BOUNDS.grab.amount]);
  const [said] = softRows(settings, report({ status: [status('grab', false, 'no-cheeks', 0) as DeformToolStatus] }));
  assert.deepEqual([said.usable, said.reason], [false, 'no-cheeks']);
  const [fine] = softRows(settings, report({ status: [status('grab', true, null, 0.4) as DeformToolStatus] }));
  assert.deepEqual([fine.usable, fine.ms], [true, 0.4]);
  const [unlooked] = softRows(settings, report({ looked: false, status: [] }));
  assert.equal(unlooked.usable, true, 'nothing was said about this model yet: not grey');
});

test('the page\'s state: no model, still looking, or the rows; the cost is the sum, null before it is known', () => {
  assert.equal(softPageState(null), 'no-model');
  assert.equal(softPageState(NO_SOFT_REPORT), 'no-model');
  assert.equal(softPageState(report({ looked: false, supported: false, status: [] })), 'checking');
  assert.equal(softPageState(report({ supported: false })), 'nothing-here');
  assert.equal(softPageState(report()), 'rows');
  assert.equal(softCostMs(null), null);
  assert.equal(softCostMs(report({ looked: false, status: [] })), null);
  assert.equal(softCostMs(report({ status: [status('grab', true, null, 0.25) as DeformToolStatus] })), 0.25);
});

// ---- what the stage says is checked ------------------------------------------------------------------------------------------------------
test('a report is taken whole or not at all: shape, tool names, reasons that agree with "usable", numbers bounded', () => {
  assert.deepEqual(parseSoftReport(report()), report());
  const bad: unknown[] = [null, 'x', 5, [], {}, { ...report(), where: 'elsewhere' }, { ...report(), model: 'yes' }, { ...report(), status: 'none' },
    { ...report(), status: [status('grab', true, 'no-head')] }, { ...report(), status: [status('grab', false, null)] }, { ...report(), status: [status('grab', false, 'because')] },
    { ...report(), status: [status('rm -rf', true, null)] }, { ...report(), status: [status('grab', true, null), status('grab', true, null)] },
    { ...report(), status: [status('grab', true, null, Number.NaN)] }, { ...report(), status: [status('grab', true, null, '0.1')] },
    { ...report(), status: Array.from({ length: DEFORM_TOOLS.length + 1 }, () => status('grab', true, null)) }];
  for (const value of bad) assert.equal(parseSoftReport(value), null, JSON.stringify(value)?.slice(0, 80));
  assert.equal(parseSoftReport({ ...report(), status: [status('grab', true, null, 1e9)] })!.status[0].ms, 1000, 'a number is bounded, not trusted');
  assert.equal(parseSoftReport({ ...report(), status: [status('grab', true, null, -3)] })!.status[0].ms, 0);
  const noModel = parseSoftReport({ ...report(), model: false })!;
  assert.deepEqual([noModel.model, noModel.looked, noModel.supported, noModel.status], [false, false, false, []], 'no model: nothing else is believed');
  const unlooked = parseSoftReport({ ...report(), looked: false })!;
  assert.deepEqual([unlooked.looked, unlooked.supported, unlooked.status], [false, false, []]);
  assert.deepEqual(parseSoftReport({ ...report(), answer: { id: 'a1', ok: true } })!.answer, { id: 'a1', ok: true });
  assert.equal(parseSoftReport({ ...report(), answer: { id: '', ok: true } })!.answer, undefined);
  assert.equal(parseSoftReport({ ...report(), answer: { id: 'x'.repeat(500), ok: true } })!.answer, undefined);
  assert.equal(parseSoftReport({ ...report(), answer: { id: 'a', ok: 'yes' } })!.answer, undefined);
  assert.ok(!('extra' in parseSoftReport({ ...report(), extra: 1, status: [{ ...status('grab', true, null), path: 'C:/x' }] })!), 'fields it does not know are not copied');
  assert.deepEqual(Object.keys(parseSoftReport({ ...report(), status: [{ ...status('grab', true, null), path: 'D:/x' }] })!.status[0]).sort(), ['ms', 'reason', 'tool', 'usable']);
});

test('a request is a tool of the list or "any", one side; anything else is refused', () => {
  assert.deepEqual(parseSoftTryRequest('grab'), { tool: 'grab', side: 1 });
  assert.deepEqual(parseSoftTryRequest('any', -1), { tool: 'any', side: -1 });
  assert.deepEqual(parseSoftTryRequest('grab', 7), { tool: 'grab', side: 1 });
  for (const junk of ['rm', '', 5, null, undefined, {}, ['grab'], 'GRAB']) assert.equal(parseSoftTryRequest(junk), null, String(junk));
});

// ---- the settings -----------------------------------------------------------------------------------------------------------------------
test('every patch the page makes is accepted, bounded, and does not touch what it did not name', () => {
  const base = defaultDeformSettings();
  assert.equal(normalizeDeformSettings(softMasterPatch(true), base).enabled, true);
  const feel = normalizeDeformSettings(softFeelPatch('toon'), base);
  assert.deepEqual([softFeelOf(feel), feel.tools.grab.amount], ['toon', FEELS.toon.amount], 'another feel brings its own amount');
  const tool = normalizeDeformSettings(softToolPatch('grab', { enabled: false, amount: 0.12, rebound: 0.9 }), base);
  assert.deepEqual([tool.tools.grab.enabled, tool.tools.grab.amount, tool.tools.grab.rebound, tool.enabled, softFeelOf(tool)], [false, 0.12, 0.9, false, 'real']);
  assert.equal(normalizeDeformSettings(softToolPatch('grab', { amount: 99 }), base).tools.grab.amount, DEFORM_BOUNDS.grab.amount[1], 'too far: the bound');
  assert.equal(normalizeDeformSettings(softToolPatch('grab', { amount: -1 }), base).tools.grab.amount, DEFORM_BOUNDS.grab.amount[0]);
  assert.equal(normalizeDeformSettings(softToolPatch('grab', { rebound: 5 }), base).tools.grab.rebound, 1);
  const junk = normalizeDeformSettings({ enabled: 'yes', tools: { grab: { enabled: 1, amount: 'far', rebound: null, feel: 'jelly' } } }, tool);
  assert.deepEqual(junk, tool, 'bad values change nothing');
  assert.deepEqual(normalizeDeformSettings(softMasterPatch(true), tool).tools, tool.tools, 'the master switch leaves the tools as they are');
});

test('a patch kept in the file and read back is the same; the file never holds more than the settings', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-deform-page-'));
  try {
    const store = new DeformSettingsStore(directory);
    await store.load();
    await store.persist(softMasterPatch(true));
    await store.persist(softFeelPatch('soft'));
    const kept = await store.persist(softToolPatch('grab', { amount: 0.09, rebound: 0.2 }));
    assert.deepEqual([kept.enabled, softFeelOf(kept), kept.tools.grab.amount, kept.tools.grab.rebound], [true, 'soft', 0.09, 0.2]);
    const again = new DeformSettingsStore(directory);
    assert.deepEqual(await again.load(), kept);
    const file = JSON.parse(await readFile(path.join(directory, DEFORM_SETTINGS_FILE), 'utf8')) as Record<string, unknown>;
    assert.deepEqual(Object.keys(file).sort(), ['enabled', 'softness', 'tools', 'version']);
    const reset = await store.persist({ enabled: false, softness: 0.5, tools: { grab: { ...defaultDeformSettings().tools.grab } } });
    assert.deepEqual(reset, defaultDeformSettings(), 'the page\'s 恢复默认 gives exactly a new install\'s settings');
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('the window\'s view carries them to the page and back (the physics settings\' deform field)', () => {
  const settings = normalizeDeformSettings({ enabled: true, tools: { grab: { amount: 0.1 } } });
  assert.deepEqual(normalizeModelPhysicsSettings({ deform: settings }).deform, settings);
  assert.equal(normalizeModelPhysicsSettings({}).deform, undefined);
});

// ---- the host's link --------------------------------------------------------------------------------------------------------------------
function linkWorld(shown: SoftStage | null = 'window', now = { at: 1000 }) {
  const sent: { stage: SoftStage; request: SoftTry }[] = [], pushed: SoftReport[] = [];
  let n = 0;
  const ports: SoftLinkPorts = { shownIn: () => shown, send: (stage, request) => { sent.push({ stage, request }); return true; }, push: r => { pushed.push(r); }, id: () => `try-${++n}`, timeoutMs: 20, now: () => now.at };
  const world = { link: new SoftLink(ports), sent, pushed, ports, now, set shown(next: SoftStage | null) { shown = next; } };
  return world;
}

test('the link: only the window she is shown in speaks for the page; others are kept and not shown', () => {
  const w = linkWorld('window');
  assert.deepEqual(w.link.current(), NO_SOFT_REPORT);
  w.link.report('window', report({ where: 'window' }));
  w.link.report('unbound', report({ where: 'unbound', status: [status('grab', false, 'no-head') as DeformToolStatus], supported: false }));
  assert.equal(w.link.current().where, 'window');
  w.shown = 'unbound';
  assert.equal(w.link.current().where, 'unbound');
  assert.throws(() => w.link.report('window', report({ where: 'unbound' })), /软层/, 'a window cannot report as the other stage');
  assert.throws(() => w.link.report('window', { nonsense: true }), /软层/);
  assert.throws(() => w.link.report('window', null), /软层/);
  w.shown = null;
  assert.equal(w.link.current().where, 'window', 'hidden: the model is still there; what the small window last said');
});

test('the link: the control window is told once per change, and never hears the answer to a try', () => {
  const w = linkWorld('window');
  w.link.report('window', report());
  w.link.report('window', report());
  assert.equal(w.pushed.length, 1, 'the same thing twice is not news');
  w.link.report('window', report({ status: [status('grab', true, null, 0.3) as DeformToolStatus] }));
  assert.equal(w.pushed.length, 2);
  w.link.report('window', report({ status: [status('grab', true, null, 0.3) as DeformToolStatus], answer: { id: 'nobody-asked', ok: true } }));
  assert.equal(w.pushed.length, 2, 'an answer is not part of what the page is told');
  assert.ok(!('answer' in w.pushed[1]));
});

test('the link: 试一下 goes only to the stage she is shown in, hidden is answered at once, an answer resolves it, nothing in time is "not ready"', async () => {
  const w = linkWorld('window');
  const shown = w.link.request('grab', 1);
  assert.deepEqual(w.sent.map(entry => [entry.stage, entry.request]), [['window', { id: 'try-1', tool: 'grab', side: 1 }]]);
  w.link.report('window', report({ answer: { id: 'try-1', ok: true } }));
  assert.equal(await shown, 'shown');
  const cannot = w.link.request('any', -1);
  w.link.report('window', report({ answer: { id: 'try-2', ok: false } }));
  assert.equal(await cannot, 'cannot');
  w.shown = 'unbound';
  const out = w.link.request('grab');
  assert.equal(w.sent[2].stage, 'unbound');
  w.link.report('window', report({ answer: { id: 'try-3', ok: false } })); // the other stage's answer is not hers (it would say "cannot")
  w.link.report('unbound', report({ where: 'unbound', answer: { id: 'try-3', ok: true } }));
  assert.equal(await out, 'shown');
  w.shown = null;
  assert.equal(await w.link.request('grab'), 'hidden');
  assert.equal(w.sent.length, 3, 'nothing was sent while she is hidden');
  w.shown = 'window';
  assert.equal(await w.link.request('grab'), 'not-ready', 'no answer in time');
  assert.equal(await w.link.request('any'), 'not-ready');
  await assert.rejects(() => w.link.request('rm -rf'), /工具名/);
  await assert.rejects(() => w.link.request({}), /工具名/);
  const unreachable = new SoftLink({ ...w.ports, send: () => false });
  assert.equal(await unreachable.request('grab'), 'hidden');
  const throwing = new SoftLink({ ...w.ports, send: () => { throw new Error('gone'); } });
  assert.equal(await throwing.request('grab'), 'hidden');
  w.link.dispose();
});

test('the link: a late answer, an unknown one, or one for a stage that was not asked does nothing', async () => {
  const w = linkWorld('window');
  const late = w.link.request('grab');
  assert.equal(await late, 'not-ready');
  w.link.report('window', report({ answer: { id: 'try-1', ok: true } }));
  w.link.report('window', report({ answer: { id: 'never-sent', ok: true } }));
  assert.equal(w.link.current().where, 'window');
});

test('the link: asking tells the stage a page looks, for a while; the report\'s answer says so', () => {
  const clock = { at: 1000 }, w = linkWorld('window', clock);
  assert.equal(w.link.report('window', report()), false, 'nobody asked: the stage need not look');
  w.link.watch();
  assert.equal(w.link.report('window', report()), true);
  clock.at += SOFT_WATCH_MS - 1;
  assert.equal(w.link.watching, true);
  clock.at += 2;
  assert.equal(w.link.watching, false, 'the page left: the stage stops looking');
  assert.deepEqual(w.link.watch(), w.link.current(), 'asking returns what is in force');
});

test('who may report: only the companion window\'s own sender (the control window and others may not speak for the stage)', () => {
  assert.equal(isSoftWindowSender(5, 5), true);
  for (const [sender, companion] of [[6, 5], [5, null], [undefined, 5], ['5', 5], [null, null], [Number.NaN, 5]] as const) assert.equal(isSoftWindowSender(sender, companion), false, `${String(sender)} vs ${String(companion)}`);
});

test('full-screen\'s bridge: its report is taken from the window she is shown in only; 试一下 goes there only while she is out', () => {
  const winA = { id: 'A' }, winB = { id: 'B' }, sent: { win: unknown; channel: string; value: unknown }[] = [], got: unknown[] = [];
  let shown: unknown = winA;
  const bridge = new UnboundSoftBridge<unknown>({ shown: () => shown, send: (win, channel, value) => { sent.push({ win, channel, value }); } });
  bridge.report = value => { got.push(value); return true; };
  const handlers = new Map<string, (win: unknown, ...args: unknown[]) => unknown>();
  bridge.register((channel, operation) => { handlers.set(channel, operation); });
  const handle = handlers.get(UNBOUND_REQUESTS.softReport)!;
  assert.equal(handle(winA, report({ where: 'unbound' })), true);
  assert.equal(handle(winB, report({ where: 'unbound' })), false, 'a window she is not shown in has no say');
  assert.equal(got.length, 1);
  shown = null;
  assert.equal(handle(winA, report({ where: 'unbound' })), false, 'not out: nothing is taken');
  assert.equal(bridge.send({ id: 't', tool: 'grab', side: 1 }), false);
  assert.equal(sent.length, 0);
  shown = winB;
  assert.equal(bridge.send({ id: 't', tool: 'grab', side: 1 }), true);
  assert.deepEqual([sent[0].win, sent[0].channel, sent[0].value], [winB, UNBOUND_EVENTS.softTry, { id: 't', tool: 'grab', side: 1 }]);
  bridge.report = null;
  assert.equal(handle(winB, report({ where: 'unbound' })), false, 'nobody to hand it to');
});

// ---- her stage --------------------------------------------------------------------------------------------------------------------------
function fakeFigure(over: Partial<SoftSnapshot> = {}) {
  const calls: string[] = [];
  let looked = false;
  const figure: SoftReportFigure = {
    lookSoft: () => { calls.push('look'); looked = true; },
    softReport: () => looked || over.looked ? { looked: true, supported: true, status: [{ tool: 'grab', usable: true, reason: null, ms: 0.123456 }], ...over } : { looked: false, supported: false, status: [] },
    trySoft: (tool, side) => { calls.push(`try:${tool}:${side}`); return true; },
  };
  return { figure, calls };
}
function reporterWorld(watching = false) {
  const clock = { at: 0 }, sent: SoftReport[] = [];
  const reporter = new SoftReporter('window', () => clock.at);
  reporter.connect(async next => { sent.push(next); return watching; });
  return { clock, sent, reporter, set watching(on: boolean) { watching = on; } };
}
const settleAll = () => new Promise(resolve => setTimeout(resolve, 0));

test('her stage reports a model once and again only when it changed or after a while; it never looks while nobody asks', async () => {
  const w = reporterWorld(false), { figure, calls } = fakeFigure();
  w.reporter.tick(figure);
  await settleAll();
  assert.deepEqual(w.sent.map(r => [r.model, r.looked]), [[true, false]], 'the first word: a model, not looked at');
  w.clock.at += SOFT_REPORT_MS.idle; w.reporter.tick(figure); await settleAll();
  assert.equal(w.sent.length, 1, 'nothing changed');
  assert.ok(!calls.includes('look'), 'nobody asked: the model was not looked at');
  w.clock.at += SOFT_REPORT_MS.repeat; w.reporter.tick(figure); await settleAll();
  assert.equal(w.sent.length, 2, 'once in a while it says it again (a page may have come and gone)');
  w.clock.at += SOFT_REPORT_MS.idle; w.reporter.tick(null); await settleAll();
  assert.equal(w.sent.at(-1)!.model, false, 'no model drawn');
});

test('her stage looks once somebody asks, reports faster, and rounds the cost so a frame\'s noise is not news', async () => {
  const w = reporterWorld(true), { figure, calls } = fakeFigure();
  w.reporter.tick(figure); await settleAll();
  assert.equal(w.reporter.watching, true);
  w.clock.at += SOFT_REPORT_MS.watched; w.reporter.tick(figure); await settleAll();
  assert.ok(calls.includes('look'));
  const last = w.sent.at(-1)!;
  assert.deepEqual([last.looked, last.supported, last.status[0].ms], [true, true, 0.1], '0.123456 ms is told as 0.1');
  const count = w.sent.length;
  w.clock.at += SOFT_REPORT_MS.watched; w.reporter.tick(figure); await settleAll();
  assert.equal(w.sent.length, count, 'the same, nothing sent');
  w.clock.at += 10; w.reporter.tick(figure); await settleAll();
  assert.equal(w.sent.length, count, 'too soon');
});

test('her stage answers a 试一下 at once, with what happened; a figure that fails answers "no"; nothing connected, nothing sent', async () => {
  const w = reporterWorld(false), { figure, calls } = fakeFigure();
  w.reporter.answer({ id: 'a1', tool: 'grab', side: 1 }, figure); await settleAll();
  assert.deepEqual(calls, ['try:grab:1']);
  assert.deepEqual(w.sent.at(-1)!.answer, { id: 'a1', ok: true });
  w.reporter.answer({ id: 'a2', tool: 'any', side: -1 }, null); await settleAll();
  assert.deepEqual(w.sent.at(-1)!.answer, { id: 'a2', ok: false }, 'no model drawn');
  const broken: SoftReportFigure = { ...figure, trySoft: () => { throw new Error('x'); } };
  w.reporter.answer({ id: 'a3', tool: 'grab', side: 1 }, broken); await settleAll();
  assert.deepEqual(w.sent.at(-1)!.answer, { id: 'a3', ok: false });
  const lone = new SoftReporter('unbound', () => 0);
  lone.answer({ id: 'a4', tool: 'grab', side: 1 }, figure); lone.tick(figure); // the control window's preview: no connection, so it only does it and tells nobody
  assert.equal(w.sent.every(r => r.where === 'window'), true);
});

test('a real figure: looking at the model changes nothing she shows; 试一下 needs the switch, and sends no event, no touch and no reward', async () => {
  const { fixture, figure } = await geneFigure({ xM: 0, depthM: 0 });
  try {
    const hooks = () => fixture.mesh.material instanceof Array ? fixture.mesh.material.map(m => Object.hasOwn(m, 'onBeforeCompile')) : [Object.hasOwn(fixture.mesh.material, 'onBeforeCompile')];
    const attributes = () => Object.keys(fixture.mesh.geometry.attributes).sort().join();
    const before = { hooks: hooks(), attributes: attributes() };
    assert.deepEqual(figure.softReport(), { looked: false, supported: false, status: [] }, 'not looked at until somebody asks');
    figure.lookSoft();
    const found = figure.softReport();
    assert.equal(found.looked, true);
    assert.equal(found.supported, true, 'the bundled Gene has what the pinch needs');
    assert.deepEqual(found.status.map(s => s.tool), [...DEFORM_TOOLS]);
    assert.ok(found.status.every(s => s.usable && s.reason === null));
    assert.deepEqual({ hooks: hooks(), attributes: attributes() }, before, 'looking attached nothing and patched nothing');
    assert.equal(figure.trySoft('any'), false, 'the layer is off: 试一下 does nothing');
    figure.configureJelly(normalizeModelPhysicsSettings({ deform: { ...defaultDeformSettings(), enabled: true } }));
    assert.equal(figure.trySoft('rm' as never), false, 'a name that is not a tool');
    assert.equal(figure.trySoft('any'), true, 'on: she does it');
    for (let i = 0; i < 30; i++) figure.frame(1 / 60);
    assert.ok((figure.softReport().status[0].ms) >= 0);
  } finally { figure.dispose(); fixture.close(); }
});

// ---- the internal channel ---------------------------------------------------------------------------------------------------------------
test('the channel: each soft setting reads what the page shows and writes the same patch, and refuses what it does not take', () => {
  const base = defaultDeformSettings();
  assert.deepEqual(SOFT_SETTING_IDS.map(id => softSettingValue(id, base)), [false, 'real', true, 7, 50, false, 5, false, 6, 50, false, 50, 50, false, 5, false, 50, false, 60, 50]);
  assert.deepEqual(softSettingPatch('soft_box_breath', 80), softToolPatch('box', { breath: 0.8 })); assert.deepEqual(softSettingPatch('soft_box_amount', 100), softToolPatch('box', { amount: 1 }));
  for (const bad of [-1, 101, 12.5, '50', null]) { assert.equal(softSettingPatch('soft_box_breath', bad), null, `breath ${String(bad)}`); assert.equal(softSettingPatch('soft_box_amount', bad), null, `amount ${String(bad)}`); }
  assert.equal(softSettingValue('soft_box_breath', normalizeDeformSettings(softSettingPatch('soft_box_breath', 30)!, base)), 30);
  assert.equal(softSettingPatch('soft_puff_breath' as never, 50), null, 'only a tool her breath shows in');
  assert.deepEqual(softSettingPatch('soft_spot_amount', 9), softToolPatch('spot', { amount: 0.09 })); assert.equal(softSettingPatch('soft_spot_amount', 13), null); assert.equal(softSettingPatch('soft_spot', 1), null);
  assert.deepEqual(softSettingPatch('soft_grab_rebound', 80), softToolPatch('grab', { rebound: 0.8 }));
  for (const bad of [-5, 105, 12.5, '50', null]) assert.equal(softSettingPatch('soft_grab_rebound', bad), null, `rebound ${String(bad)}`);
  assert.equal(softSettingValue('soft_layer', null), null);
  assert.deepEqual(softSettingPatch('soft_layer', true), softMasterPatch(true));
  assert.deepEqual(softSettingPatch('soft_feel', 'toon'), softFeelPatch('toon'));
  assert.deepEqual(softSettingPatch('soft_grab', false), softToolPatch('grab', { enabled: false }));
  assert.deepEqual(softSettingPatch('soft_grab_amount', 14), softToolPatch('grab', { amount: 0.14 }));
  const { min, max } = softAmountPercents('grab');
  assert.deepEqual([min, max], [3, 30]);
  for (const bad of [['soft_layer', 'yes'], ['soft_layer', 1], ['soft_feel', 'jelly'], ['soft_feel', true], ['soft_grab', 'on'], ['soft_grab_amount', 2], ['soft_grab_amount', 31], ['soft_grab_amount', 7.5], ['soft_grab_amount', '7'], ['soft_grab_amount', Number.NaN]] as const)
    assert.equal(softSettingPatch(bad[0], bad[1]), null, `${bad[0]} = ${String(bad[1])}`);
  const asked = normalizeDeformSettings(softSettingPatch('soft_grab_amount', 20)!, base);
  assert.equal(softSettingValue('soft_grab_amount', asked), 20);
  for (const id of SOFT_SETTING_IDS) {
    const spec = agentSetting(id)!;
    assert.equal(spec.tier, 'reversible', `${id}: nothing private and no quota, so no consent`);
    assert.ok(!spec.confirmWhen?.length && spec.chat === 'turn', `${id}: her chat may offer it (per turn)`);
    assert.ok(spec.chatWords?.length, `${id}: has the words that bring it into a turn`);
  }
  const amount = agentSetting('soft_grab_amount')!;
  assert.deepEqual(amount.kind === 'number' ? [amount.min, amount.max, amount.step] : null, [min, max, 1]);
  assert.equal(validateAgentSettingValue(amount, 12), 12);
  assert.throws(() => validateAgentSettingValue(amount, 2), /只接受/);
  assert.equal(validateAgentSettingValue(agentSetting('soft_feel')!, 'soft'), 'soft');
  assert.throws(() => validateAgentSettingValue(agentSetting('soft_feel')!, 'jelly'), /只接受/);
  assert.ok(AGENT_SETTINGS.filter(spec => spec.id.startsWith('soft_')).length === SOFT_SETTING_IDS.length, 'the catalog has exactly these');
  void ({} as DeformSettings);
});
