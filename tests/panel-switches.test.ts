// 2026-12-21: what the user turned off in full
// screen, from anywhere, is not read again until they turn it on; what went off by itself comes back; the panel says what is true.
// Through the real switches (createPerceptionSwitches), the real media runtime, the real bundle, entry, profile file, call controller and
// panel page; only the windows, the capture devices and the other senses are stand-ins. Every "on" of a sense is written down with the
// moment, so "never read again" is checked on every step, not only at the end.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BUNDLE_ITEMS, BUNDLE_SIGNATURE, bundleDialog, openedNote, type BundleItem } from '../electron/unbound/permission-bundle';
import { parseUnboundEntryRecord, UNBOUND_ENTRY_FILE } from '../electron/unbound/entry-store';
import { SenseSwitches } from '../electron/unbound/sense-switches';
import { noteSwitched } from '../electron/senses/switch-hand';
import { VoiceCallController } from '../electron/voice/voice-call/controller';
import type { SenseRow } from '../shared/unbound/sense-switches';
import { FACE, profile, run, settle, until, type Run } from './helpers/panel-run';
import { senseLooks } from './helpers/panel-senses';
import { installPetWindow, type FakeElement } from './helpers/pet-window-dom'; // no-pet-ok: the existing helper's names

/** Every place the user can turn a sense off, and which items must then never come on. */
const OFFS: ReadonlyArray<readonly [string, readonly BundleItem[], (r: Run) => unknown]> = [
  ['the panel: microphone', ['microphone'], r => r.panel.set('microphone', false)],
  ['the panel: camera', ['camera', 'images'], r => r.panel.set('camera', false)],
  ['the panel: screen', ['screen'], r => r.panel.set('screen', false)],
  ['the panel: the computer\'s sound', ['listen'], r => r.panel.set('audio', false)],
  ['the companion toolbar: microphone', ['microphone'], r => r.click({ voiceInput: false })],
  ['the companion toolbar: screen', ['screen'], r => r.click({ screenSharing: false })],
  ['the control window: 「发图片」 only', ['images'], r => r.click({ cameraImages: false }, 1)],
  ['和她一起听 off on the companion window', ['listen'], async r => { await r.sound({ source: 'system-audio', purpose: 'music', enabled: false }); }],
  ['a card of hers, or the user\'s own Claude: camera', ['camera', 'images'], r => r.switches.set('camera', false, [], () => {})],
  ['the user\'s own Claude: the computer\'s sound', ['listen'], r => r.switches.set('system_audio', false, ['music', 'movie'], () => {})],
  ['the control window: 认出是不是你', ['face'], r => r.faceClick(false)],
];

for (const [name, items, off] of OFFS) test(`privacy: turned off by ${name}, it is not read again (time, walking, a call, a restart, the next entry)`, async t => {
  const directory = await profile(t), r = await run(t, directory);
  await r.out();
  for (const item of items) assert.equal(r.seen()[item], true, `${item} was on when she came out`);
  await off(r); await settle();
  r.reads.length = 0; r.asks.length = 0;
  const silent = (when: string, from: Run = r) => { for (const item of items) { assert.ok(!from.reads.includes(item), `${item} read again: ${when}`); assert.ok(!from.asks.includes(item), `${item} not even asked for: ${when}`); assert.equal(from.seen()[item], false, `${item} on: ${when}`); } };
  silent('at once');
  await r.seconds(20); silent('the bundle\'s own second');
  await r.again(); await r.seconds(3); silent('she walked to another state');
  if (!items.includes('microphone')) { r.host({ voiceInput: false }); await r.seconds(2); assert.equal(r.seen().microphone, true, 'the others still come back by themselves'); }
  silent('another sense came back');
  // The app dies while she is out: a new run on the same profile, and she goes out again.
  await r.dies();
  const next = await run(t, directory);
  await next.bundle.recover(); await next.seconds(2); silent('the app started again', next);
  await next.out(); await next.seconds(10); silent('the next entry', next);
  assert.deepEqual(next.outcomes[0]!.keptOff, [...items], 'the entry says which stay off');
  for (const item of items) assert.ok(!next.bundle.current!.attempted.includes(item), `${item} is not the entry's to put back later`);
  for (const item of BUNDLE_ITEMS) if (!items.includes(item)) assert.equal(next.seen()[item], true, `${item} opens as before`);
});

test('what went off with nobody asking comes back: a voice turn ended, a page\'s device, her page reloaded, the app\'s own step', async t => {
  const r = await run(t, await profile(t));
  await r.out(); r.reads.length = 0;
  r.host({ voiceInput: false }); await r.seconds(1);
  assert.deepEqual(r.reads.splice(0), ['microphone']);
  r.click({ screenSharing: false, by: 'page-failed' }); await r.seconds(1);
  assert.deepEqual(r.reads.splice(0), ['screen']);
  for (const purpose of ['music', 'movie']) await r.sound({ source: 'system-audio', purpose, enabled: false, by: 'page' });
  await r.seconds(1);
  assert.deepEqual(r.reads.splice(0), ['listen']);
  await r.switches.set('camera_pose', false, [], () => {}, 'app'); await r.seconds(1);
  assert.deepEqual(r.reads.splice(0), ['camera']);
  assert.deepEqual(r.bundle.turnedOff, []);
});

test('a call: the microphone the user turned off is on for the call they start, and off again when it ends, and stays off', async t => {
  const r = await run(t, await profile(t));
  await r.out(); await r.panel.set('microphone', false); r.reads.length = 0;
  const calls = new VoiceCallController({
    voiceInput: () => ({ on: r.runtime.state.voiceInput === true, owner: r.runtime.state.voiceOwner ?? null }),
    turnOnVoice: async () => { r.host({ voiceInput: true }); return true; }, turnOffVoice: () => r.host({ voiceInput: false }),
    windowShown: () => true, out: () => true, wake: () => null, asleep: () => false, fillers: () => null, keepWarm: () => {}, silenceHangUpMs: () => null, publish: () => {}, now: () => 0,
    timers: { set: () => 0, clear: () => {} },
  } as never);
  await r.seconds(3); assert.deepEqual(r.reads, [], 'no call: nothing');
  await calls.start('pet', 'button'); await r.seconds(3); // no-pet-ok: VoiceCallOwner value
  assert.equal(r.seen().microphone, true, 'the call the user started hears them');
  calls.stop('user'); r.reads.length = 0;
  await r.seconds(20);
  assert.deepEqual(r.reads, []); assert.equal(r.seen().microphone, false);
  assert.equal(r.panel.look()!.find(look => look.row === 'microphone')!.byYou, true);
});

test('two quick clicks (on, then off) end off, and no picture is taken after the second', async t => {
  const r = await run(t, await profile(t));
  await r.out(); await r.panel.set('camera', false); r.reads.length = 0;
  const on = r.panel.set('camera', true), off = r.panel.set('camera', false);
  await Promise.all([on, off]); await r.seconds(5);
  assert.ok(!r.reads.includes('images'), 'the pictures were the first click\'s second step: it does not happen');
  assert.equal(r.seen().camera, false); assert.equal(r.seen().images, false);
});

test('a click that was overtaken says nothing about the row: on, then off before it had opened, leaves no 「没打开」', async () => {
  let screen = false; const waiting: (() => void)[] = [];
  const read = () => ({ camera: false, cameraImages: false, cameraPose: false, microphone: false, screen, systemAudio: { music: false, movie: false }, faceCheck: false });
  const panel = new SenseSwitches({ switches: () => ({ read, set: (_kind: string, on: boolean) => new Promise<void>(done => waiting.push(() => { screen = on; done(); })) }) as never,
    turnedOff: () => [], cameraHeld: () => false, soundLost: () => false, heard: () => () => {} });
  const first = panel.set('screen', true), second = panel.set('screen', false);
  waiting[0]!(); waiting[1]!(); await Promise.all([first, second]);
  assert.deepEqual(panel.look()!.find(look => look.row === 'screen'), { row: 'screen', on: false, byYou: false, why: null });
});

test('an off while the app is just turning that sense on wins (entering, and turning on again)', async t => {
  const r = await run(t, await profile(t));
  let release!: () => void; const gate = new Promise<void>(resolve => { release = resolve; });
  r.hold(() => gate);
  await r.go();
  r.click({ screenSharing: false }); // the entry has not come to the screen yet
  release(); r.hold(null); await until(() => r.outcomes.length > 0); await r.seconds(3);
  assert.ok(!r.reads.includes('screen')); assert.equal(r.seen().screen, false);
  assert.deepEqual(r.outcomes[0]!.keptOff, ['screen']); assert.ok(!r.outcomes[0]!.notOpened.includes('screen'), 'not reported as "did not open"');
  let free!: () => void; const second = new Promise<void>(resolve => { free = resolve; });
  r.host({ voiceInput: false }); r.hold(() => second); r.reads.length = 0;
  await r.seconds(1); r.click({ voiceInput: false }); free(); r.hold(null); await r.seconds(3);
  assert.ok(!r.reads.includes('microphone')); assert.equal(r.seen().microphone, false);
});

test('a click and then going back at once: the off stands', async t => {
  const r = await run(t, await profile(t));
  await r.out();
  await r.panel.set('screen', false); r.reads.length = 0;
  await r.seconds(2); await r.back();
  assert.ok(!r.reads.includes('screen')); assert.equal(r.seen().screen, false);
  assert.deepEqual(r.bundle.turnedOff, ['screen']);
});

test('turning it on again, out here or in the small window, clears it: the next entry turns it on as always', async t => {
  const directory = await profile(t), r = await run(t, directory);
  await r.out(); await r.panel.set('screen', false); await r.panel.set('microphone', false);
  await r.panel.set('microphone', true);
  assert.deepEqual(r.bundle.turnedOff, ['screen']);
  await r.back();
  r.click({ screenSharing: true }); r.click({ screenSharing: false }); // in the small window: on clears it, an off there is not "out here"
  assert.deepEqual(r.bundle.turnedOff, []);
  await r.store.setSession(null);
  assert.equal('off' in JSON.parse(await readFile(path.join(directory, UNBOUND_ENTRY_FILE), 'utf8')), false);
  await r.out();
  assert.equal(r.seen().screen, true); assert.deepEqual(r.outcomes.at(-1)!.keptOff, []);
});

test('asked for and refused is not "on": the mark stays, and the row says the true reason', async t => {
  const directory = await profile(t), r = await run(t, directory);
  await r.out(); await r.panel.set('microphone', false);
  await r.dies();
  const again = await run(t, directory, { refuse: 'needs-component' });
  await again.out();
  const looks = await again.panel.set('microphone', true);
  assert.deepEqual(looks!.find(look => look.row === 'microphone'), { row: 'microphone', on: false, byYou: true, why: 'needs-component' });
  assert.deepEqual(again.bundle.turnedOff, ['microphone']);
  again.unblock();
  assert.deepEqual((await again.panel.set('microphone', true))!.find(look => look.row === 'microphone'), { row: 'microphone', on: true, byYou: false, why: null });
});

test('going back: untouched things as they were, what the user switched as they chose', async t => {
  const r = await run(t, await profile(t));
  r.click({ screenSharing: true }); // on before she went out
  await r.out();
  await r.panel.set('screen', false); // off by hand: was on before
  await r.panel.set('microphone', false); await r.panel.set('microphone', true); // off and on by hand: was off before
  await r.back();
  assert.deepEqual(r.seen(), { camera: false, images: false, microphone: true, screen: false, listen: false, face: false });
});

test('the page and the line after entering name what stays off because the user turned it off', async t => {
  const page = bundleDialog({ camera: false, images: false, microphone: false, screen: false, listen: false, face: false }, FACE, undefined, ['screen']);
  const lines = page.detail.split('\n').filter(line => line.startsWith('· '));
  assert.match(lines[3]!, /^· 屏幕：.*（你上次关掉了它，这次也先不开/);
  assert.equal(lines.filter(line => /你上次关掉了/.test(line)).length, 1);
  assert.equal(openedNote({ alreadyOn: [], opened: ['microphone'], notOpened: [], skipped: [], keptOff: ['screen'] }), '这次打开了：麦克风。想关哪一样，右键点她；回小窗后恢复。 屏幕你之前关掉了，这次没有打开。');
  assert.equal(openedNote({ alreadyOn: ['microphone'], opened: [], notOpened: [], skipped: [], keptOff: ['screen'] }), '屏幕你之前关掉了，这次没有打开。');
});

test('the profile file: an older version\'s saved session is read, an unknown name never loses the others', async t => {
  const session = { signature: BUNDLE_SIGNATURE, attempted: ['screen', 'face'], baseline: { screen: true, face: true }, touched: [] };
  assert.deepEqual(parseUnboundEntryRecord({ version: 1, skipAsk: 'x', session }), { version: 1, skipAsk: 'x', session });
  assert.deepEqual(parseUnboundEntryRecord({ version: 1, skipAsk: null, session, off: ['screen', 'smell', 'screen', 3] }), { version: 1, skipAsk: null, session, off: ['screen'] });
  const directory = await profile(t);
  await writeFile(path.join(directory, UNBOUND_ENTRY_FILE), JSON.stringify({ version: 1, skipAsk: null, session }));
  const r = await run(t, directory);
  await r.faceClick(true); await r.bundle.recover();
  assert.equal(r.seen().face, false, 'the old session still puts the face check back');
});

test('the rows say what is true: pictures held, only one half of the camera, only the rhythm, a lost device', async t => {
  const r = await run(t, await profile(t));
  await r.out();
  const why = (row: SenseRow) => r.panel.look()!.find(look => look.row === row)!;
  assert.deepEqual(r.panel.look(), senseLooks());
  r.click({ cameraImages: false }); assert.equal(why('camera').why, 'no-pictures');
  r.click({ cameraImages: true, cameraLocal: false }); assert.equal(why('camera').why, 'pictures-only');
  r.runtime.state.cameraHeld = true; assert.equal(why('camera').why, 'held'); r.runtime.state.cameraHeld = false;
  r.audio.failed = true; assert.equal(why('audio').why, 'no-sound'); r.audio.failed = false;
  r.click({ voiceInput: false, by: 'page-failed' });
  assert.deepEqual(why('microphone'), { row: 'microphone', on: false, byYou: false, why: 'device' });
  noteSwitched({ item: 'listen', asked: true, on: true, by: 'user', refused: 'not-local' }); assert.equal(why('audio').why, 'no-words');
  const none = new SenseSwitches({ switches: () => null, turnedOff: () => [], cameraHeld: () => false, soundLost: () => false, heard: () => () => {} });
  assert.equal(none.look(), null, 'not ready: nothing is claimed'); assert.equal(await none.set('screen', true), null);
});

// ---- the panel page ---------------------------------------------------------------------------------------------------------------

async function page(t: TestContext, over: object = {}) {
  const dom = installPetWindow(t); // no-pet-ok: the existing helper's name
  const { document } = dom;
  const root = document.createElement('section'); root.id = 'panel'; const button = document.createElement('button');
  document.body.append(button, root);
  const asked: [string, boolean][] = [];
  const state = { looks: senseLooks({ screen: { on: false, byYou: true } }) };
  const api = { senseSwitches: async () => structuredClone(state.looks), setSense: async (row: SenseRow, on: boolean) => {
    asked.push([row, on]); state.looks = state.looks.map(look => look.row === row ? { ...look, on, byYou: !on } : look); return structuredClone(state.looks); },
    panel: async () => {}, screenSourceMenu: async () => ({ choice: null, entries: [] }), chooseScreenSource: async () => ({ choice: null }), ...over };
  const { SensesPanel } = await import('../src/unbound/input-senses');
  const choices = { menu: async () => ({ kind: 'microphone', title: '', items: [] }), choose: async () => {}, onChange: () => () => {}, dispose() {} };
  const panel = new SensesPanel(document as unknown as Document, root as unknown as HTMLElement, button as unknown as HTMLElement, api as never, choices as never);
  dom.beforeClose(() => panel.dispose());
  await panel.show(); await settle();
  const toggle = (row: string) => root.querySelector(`.senses-row[data-sense="${row}"] .senses-switch`) as FakeElement;
  const said = (row: string) => root.querySelector(`.senses-row[data-sense="${row}"] .senses-state`)?.textContent;
  return { document, root, panel, asked, state, toggle, said };
}

test('the panel: every sense has its own switch, named for a screen reader, and one click asks for the opposite of what is shown', async t => {
  const p = await page(t);
  for (const [row, name] of [['microphone', '麦克风'], ['camera', '摄像头'], ['screen', '屏幕'], ['audio', '电脑的声音']] as const) {
    assert.equal(p.toggle(row).getAttribute('role'), 'switch'); assert.equal(p.toggle(row).getAttribute('aria-label'), name);
    assert.ok(p.root.querySelector(`.senses-row[data-sense="${row}"] .senses-pick`), 'the source list is still there');
  }
  assert.equal(p.said('screen'), '你关掉了'); assert.equal(p.toggle('screen').getAttribute('aria-checked'), 'false');
  p.toggle('microphone').click(); await settle();
  assert.deepEqual(p.asked, [['microphone', false]]); assert.equal(p.said('microphone'), '你关掉了');
  p.toggle('screen').click(); await settle();
  assert.deepEqual(p.asked[1], ['screen', true]); assert.equal(p.toggle('screen').getAttribute('aria-checked'), 'true');
});

test('the panel shows the host\'s answer, never the click\'s hope: a refused switch stays off with its reason, a second click while waiting does nothing', async t => {
  let answer!: (value: unknown) => void; let calls = 0;
  const p = await page(t, { setSense: () => { calls++; return new Promise(resolve => { answer = resolve; }); } });
  p.toggle('screen').click(); p.toggle('screen').click(); await settle();
  assert.equal(calls, 1); assert.equal(p.said('screen'), '正在打开…'); assert.equal(p.toggle('screen').getAttribute('aria-checked'), 'false');
  p.state.looks = senseLooks({ screen: { on: false, byYou: true, why: 'device' } }); answer(p.state.looks); await settle();
  assert.equal(p.said('screen'), '你关掉了'); assert.equal(p.toggle('screen').getAttribute('aria-checked'), 'false');
  assert.match(p.root.querySelector('.sense-why')?.textContent ?? '', /拿不到屏幕画面。换一个来源再点一次/);
});

test('the panel: the keyboard stays on the control it was on through a click and through a redraw; × closes it and hands the keyboard back', async t => {
  const p = await page(t);
  assert.ok(p.document.activeElement === p.root.querySelector('.senses-close'), 'opening it puts the keyboard on ×: a stray Space or Enter closes the panel and switches no sense');
  p.toggle('camera').focus(); p.toggle('camera').click(); await settle();
  assert.ok(p.document.activeElement === p.toggle('camera'), 'on the switch that is on the page now, not one a redraw threw away');
  p.state.looks = senseLooks({ audio: { on: false } }); await p.panel.refresh(); await settle();
  assert.ok(p.document.activeElement === p.toggle('camera'));
  let closed = 0; p.panel.onClosed = () => { closed++; };
  const shut = p.root.querySelector('.senses-close') as FakeElement;
  assert.match(shut.getAttribute('aria-label') ?? '', /关上面板/);
  shut.click(); await settle();
  assert.equal(p.panel.isOpen, false); assert.equal(closed, 1); assert.deepEqual(p.asked, [['camera', false]], 'closing the panel switches nothing');
});

test('the panel: when the host cannot say, no state is claimed and the switch does nothing', async t => {
  const p = await page(t, { senseSwitches: async () => null });
  assert.equal(p.said('microphone'), '读不到'); p.toggle('microphone').click(); await settle();
  assert.deepEqual(p.asked, []);
});

test('while the panel is open nothing behind it shows through (its own opaque surface)', async () => {
  const css = await readFile(new URL('../src/unbound/input.html', import.meta.url), 'utf8');
  assert.match(css, /\.box:has\(\.panel:not\(\[hidden\]\)\) \{[^}]*background: var\(--sh-surface\)/);
  const theme = await readFile(new URL('../src/foundation/theme.css', import.meta.url), 'utf8');
  const surfaces = [...theme.matchAll(/--sh-surface:\s*([^;]+);/g)].map(match => match[1]!.trim());
  assert.ok(surfaces.length >= 2); for (const colour of surfaces) assert.match(colour, /^#[0-9a-f]{6}$/i, 'opaque in light and dark');
});
