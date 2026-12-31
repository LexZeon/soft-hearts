// 2026-12-21, second round (docs/claude/2026-12-21-panel-switches.md): 「和她一起看」 in the full-screen panel, and the true reason under a row.
// What 一起看 opened goes with it, whichever way it is turned off; when the words cannot come nothing is opened and the row says why; sound
// that does not come through is connected again by one click; a device that could not be used says so, from the capture's own report to the
// panel's line. Real switches, bundle, wiring and panel page (tests/helpers/panel-run.ts); only windows and devices are stand-ins.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { BUNDLE_ITEMS, bundleDialog, openedNote, type BundleItem } from '../electron/unbound/permission-bundle';
import { noteSenseLost, onSwitched, type SwitchNote } from '../electron/senses/switch-hand';
import { MediaRuntime } from '../electron/senses/media-runtime';
import { PoseSensingHost } from '../electron/senses/pose/host';
import { EMPTY_POSE_SIGNAL } from '../shared/senses/pose-signals';
import { turnPoseOff } from '../electron/senses/pose/turn-off';
import { LocalAsrHost } from '../electron/senses/asr/host';
import { wordsBlocked } from '../electron/senses/asr/ambient-route';
import { ENGLISH_UI_COPY } from '../shared/foundation/ui-copy.en';
import { SENSE_WHY_LINES, senseRowOf, WATCH_LINES, watchLine, type PanelWatchLook, type SenseRow } from '../shared/unbound/sense-switches';
import { unboundOutsideLine } from '../shared/unbound/outside-line';
import { profile, run, settle, type Run } from './helpers/panel-run';
import { installPetWindow, type FakeElement } from './helpers/pet-window-dom'; // no-pet-ok: the existing helper's names

const row = (r: Run, name: SenseRow) => r.panel.look()!.find(look => look.row === name)!;

// ---- the screen 一起看 had opened ----------------------------------------------------------------------------------------------------

/** Every way the user can end 一起看 out here. */
const ENDS: ReadonlyArray<readonly [string, (r: Run) => unknown]> = [
  ['its own button', r => r.watch.toggle()],
  ['「电脑的声音」 in the panel', r => r.panel.set('audio', false)],
  ['the user\'s own Claude, or a card of hers', r => r.switches.set('system_audio', false, ['music', 'movie'], () => {})],
  ['the dialogue alone, from any window', r => r.sound({ source: 'system-audio', purpose: 'movie', enabled: false })],
];
for (const [name, end] of ENDS) test(`privacy: the screen the user turned off is on only while 一起看 is; ended by ${name}, it is off again and stays off`, async t => {
  const directory = await profile(t), r = await run(t, directory);
  await r.out(); await r.panel.set('screen', false);
  const on = await r.watch.toggle();
  assert.equal(on.on, true); assert.equal(on.broughtScreen, true); assert.equal(r.seen().screen, true);
  assert.deepEqual(r.bundle.turnedOff, ['screen'], 'the user opened 一起看, not the screen: what they turned off is still remembered');
  await r.seconds(3); assert.equal(r.seen().screen, true, 'and it stays while 一起看 is on');
  await end(r); await settle();
  assert.equal(r.seen().screen, false, 'off with it, at once');
  assert.ok(r.bundle.turnedOff.includes('screen'));
  r.reads.length = 0; r.asks.length = 0;
  await r.seconds(20); await r.again(); await r.back();
  assert.equal(r.seen().screen, false, 'the small window: still off');
  await r.out(); await r.seconds(5);
  assert.ok(!r.reads.includes('screen') && !r.asks.includes('screen'), 'never read again, not at the next entry either');
});

test('the answer to the click that ends 一起看 already has the screen off (the panel shows it at once)', async t => {
  const r = await run(t, await profile(t));
  await r.out(); await r.panel.set('screen', false); await r.watch.toggle();
  r.hold(() => new Promise(resolve => setTimeout(resolve, 20))); // the app's own step takes a moment
  const off = await r.watch.toggle(); r.hold(null);
  assert.equal(off.on, false); assert.equal(off.seeing, false);
  assert.equal(row(r, 'screen').byYou, true);
});

test('the entry that already left the screen off: 一起看 on and off, back: the screen is off; 一起看 still on at the way back keeps both, the next entry does not', async t => {
  const directory = await profile(t), r = await run(t, directory);
  await r.out(); await r.panel.set('screen', false); await r.back();
  await r.out(); assert.deepEqual(r.outcomes.at(-1)!.keptOff, ['screen']);
  await r.watch.toggle(); await r.watch.toggle(); await r.back();
  assert.equal(r.seen().screen, false);
  await r.out(); await r.watch.toggle(); await r.dies(); // the app ends while 一起看 is on
  const next = await run(t, directory);
  await next.bundle.recover(); await next.out(); await next.seconds(3);
  assert.equal(next.seen().screen, false, 'the user never turned the screen itself on again');
});

test('going back while 一起看 is on keeps it (2026-11-24), and turning it off in the small window ends both', async t => {
  const r = await run(t, await profile(t));
  await r.out(); await r.panel.set('screen', false); await r.watch.toggle(); await r.back();
  assert.equal(r.seen().screen, true); assert.equal(r.audio.movie, true);
  await r.watch.toggle();
  assert.equal(r.seen().screen, false); assert.equal(r.audio.movie, false);
});

test('a screen the user did not turn off is not touched by 一起看 going off, and goes back with the entry', async t => {
  const r = await run(t, await profile(t));
  await r.out(); await r.watch.toggle(); await r.watch.toggle(); await r.seconds(2);
  assert.equal(r.seen().screen, true, 'out here it is a sense of its own');
  r.click({ screenSharing: false, by: 'page-failed' });
  await r.watch.toggle(); assert.equal(r.seen().screen, true); await r.watch.toggle();
  await r.back();
  assert.equal(r.seen().screen, false, 'the user turned 一起看 on, not the screen: it goes back to what it was');
  assert.deepEqual(r.bundle.turnedOff, []);
});

test('turning the screen itself on while 一起看 has it (off, then on) makes it the user\'s own: it stays when 一起看 ends', async t => {
  const r = await run(t, await profile(t));
  await r.out(); await r.panel.set('screen', false); await r.watch.toggle();
  await r.panel.set('screen', false); assert.equal(r.seen().screen, false);
  await r.panel.set('screen', true); assert.deepEqual(r.bundle.turnedOff, []);
  assert.equal((await r.watch.toggle()).on, false);
  assert.equal(r.seen().screen, true);
});

test('the computer\'s sound the user turned off is on only while 一起看 is, too', async t => {
  const r = await run(t, await profile(t));
  await r.out(); await r.panel.set('audio', false);
  assert.equal((await r.watch.toggle()).on, true); assert.deepEqual(r.bundle.turnedOff, ['listen']);
  await r.watch.toggle(); r.reads.length = 0; await r.seconds(10);
  assert.equal(r.seen().listen, false); assert.deepEqual(r.reads, []); assert.deepEqual(r.bundle.turnedOff, ['listen']);
});

test('一起看 off is not 「电脑的声音」 off: sound that was on only for its words ends with it, is not opened again right after the click, and comes on at the next entry', async t => {
  const r = await run(t, await profile(t));
  await r.sound({ source: 'system-audio', purpose: 'movie', enabled: true }); // 一起看 opened in the small window
  await r.out();
  await r.sound({ source: 'system-audio', purpose: 'movie', enabled: false }); // and closed out here
  assert.deepEqual(r.bundle.turnedOff, []);
  r.asks.length = 0;
  await r.seconds(5); await r.again(); assert.equal(r.seen().listen, false, 'the user just clicked it off: she does not start listening to music by herself');
  assert.ok(!r.asks.includes('listen'));
  await r.back(); assert.equal(r.seen().listen, false);
  await r.out(); assert.equal(r.seen().listen, true); assert.deepEqual(r.bundle.turnedOff, []);
});

test('sound ended with 一起看, then switched on by hand: it is opened again like any other when it goes off by itself', async t => {
  const r = await run(t, await profile(t));
  await r.sound({ source: 'system-audio', purpose: 'movie', enabled: true });
  await r.out();
  await r.sound({ source: 'system-audio', purpose: 'movie', enabled: false });
  await r.panel.set('audio', true);
  r.hostSound(false); await r.seconds(3); assert.equal(r.seen().listen, true);
});

test('the sound switched off while 一起看 kept its words stays off when 一起看 closes', async t => {
  const r = await run(t, await profile(t));
  await r.out(); await r.watch.toggle();
  await r.sound({ source: 'system-audio', purpose: 'music', enabled: false }); // 「和她一起听」 off, the words stay
  await r.sound({ source: 'system-audio', purpose: 'movie', enabled: false });
  assert.deepEqual(r.bundle.turnedOff, ['listen']);
  await r.seconds(3); await r.back(); await r.out(); assert.equal(r.seen().listen, false);
});

// ---- the words cannot come -----------------------------------------------------------------------------------------------------------

for (const why of ['needs-component', 'preparing', 'unavailable', 'not-local'] as const) test(`一起看 without the words (${why}): the click opens nothing, neither the screen nor the sound, and the row says why`, async t => {
  const r = await run(t, await profile(t));
  await r.out(); await r.panel.set('screen', false); await r.panel.set('audio', false);
  r.audio.words = why; r.reads.length = 0;
  assert.equal(r.watch.look().why, why, 'known before the click');
  const look = await r.watch.toggle();
  assert.equal(look.on, false); assert.equal(look.why, why);
  assert.ok(!r.reads.includes('screen'), 'the screen was not opened for a moment either');
  await r.seconds(5);
  assert.equal(r.seen().screen, false); assert.equal(r.seen().listen, false, 'nor the rhythm the refused switch leaves on');
  assert.deepEqual(r.bundle.turnedOff, ['screen', 'listen']);
  assert.equal(row(r, 'audio').why, null, 'the user turned the sound off: its row gives no other reason');
  const line = watchLine(look, true);
  assert.match(line, /^台词听不了：/); assert.doesNotMatch(line, /也听台词/);
});

test('a rhythm that was already on stays on when 一起看 does not get the words', async t => {
  const r = await run(t, await profile(t));
  r.audio.words = 'not-local';
  await r.out(); assert.equal(row(r, 'audio').why, 'no-words');
  await r.watch.toggle();
  assert.equal(r.seen().listen, true); assert.equal(row(r, 'audio').on, true);
  await r.back();
  assert.equal(r.seen().listen, false, 'and it goes back as the entry opened it: 一起看 never came on, so there is nothing to keep'); assert.equal(r.seen().screen, false);
});

test('a click that opens nothing for no known reason says so, until it works', async t => {
  const r = await run(t, await profile(t));
  await r.out(); await r.panel.set('screen', false);
  const real = r.switches.set; t.mock.method(console, 'error', () => {});
  r.switches.set = async () => { throw new Error('the window is gone'); };
  const look = await r.watch.toggle();
  assert.equal(look.why, 'failed'); assert.match(watchLine(look, true), /^没打开/); assert.equal(r.seen().screen, false);
  r.switches.set = real;
  assert.equal((await r.watch.toggle()).why, null);
});

test('the words\' reason is read without asking the user anything; only the switch itself asks', () => {
  const prompts: string[] = []; let installed = false;
  const local = new LocalAsrHost({ store: { get installed() { return installed; }, working: false } as never, fork: () => assert.fail('nothing is started'), publish: () => assert.fail('nothing is published'), promptRaised: owner => { prompts.push(owner); } });
  const voice = (engine: 'local' | 'compatible') => ({ baseUrl: '', model: '', language: '', apiKey: '', engine });
  assert.equal(wordsBlocked(voice('local'), local), 'needs-component'); assert.deepEqual(prompts, []); assert.equal(local.view().prompt, false);
  assert.equal(wordsBlocked(voice('compatible'), local), 'not-local'); assert.equal(wordsBlocked(undefined, null), 'unavailable');
  installed = true; assert.equal(wordsBlocked(voice('local'), local), null); assert.equal(local.voiceBlocked('pet'), null); // no-pet-ok: MediaOwner value
});

// ---- the words do not come through ---------------------------------------------------------------------------------------------------

test('just after entering (the screen and 「电脑的声音」, not 一起看) with the sound lost: one click connects it again with the dialogue; a second never closes what the first opened by surprise', async t => {
  const r = await run(t, await profile(t));
  await r.out(); assert.equal(r.audio.movie, false); r.audio.failed = true;
  const p = await page(t, r);
  assert.equal(p.button().textContent, '重新接上'); assert.match(p.line(), /没能听到台词。点「重新接上」/); assert.doesNotMatch(p.text(), /点两下/);
  p.button().click(); await settle();
  assert.equal(r.audio.failed, false); assert.equal(r.audio.music, true, 'the listening that was on is on again'); assert.equal(r.audio.movie, true);
  assert.equal(p.button(), null, 'screen and sound are both on: this row has nothing left to turn off'); assert.equal(p.state('watch'), '跟着上面开着'); assert.match(p.line(), /也听得到台词/);
});

test('entering with the screen and 「电脑的声音」 on: 一起看 does not read 关着 and offers no click that would stop nothing; turning one row above off stops it', async t => {
  const r = await run(t, await profile(t));
  await r.out(); assert.equal(r.audio.movie, false); assert.equal(r.audio.music, true); assert.equal(r.seen().screen, true);
  const p = await page(t, r);
  assert.equal(p.state('watch'), '跟着上面开着'); assert.equal(p.button(), null);
  assert.match(p.line(), /上面的「屏幕」和「电脑的声音」开着，她就在跟着看、也听得到台词。想停，关掉其中一项/);
  assert.doesNotMatch(p.text(), /只停台词|开成一起看/);
  await r.panel.set('audio', false); await p.panel.refresh();
  assert.equal(p.state('watch'), '关着'); assert.equal(p.button().textContent, '打开');
});

test('the user turns the sound off while it is being connected again: it stays off', async t => {
  const r = await run(t, await profile(t));
  await r.out(); await r.watch.toggle(); r.audio.failed = true;
  const real = r.switches.set.bind(r.switches);
  r.switches.set = async (kind, on, uses, guard, by) => { if (kind === 'system_audio' && on) await r.sound({ source: 'system-audio', purpose: 'movie', enabled: false }); return real(kind, on, uses, guard, by); };
  await r.watch.toggle(); r.reads.length = 0; await r.seconds(5);
  assert.equal(r.seen().listen, false); assert.deepEqual(r.reads, []);
});

test('the sound lost while the screen and 「电脑的声音」 are on: she is still watching, so the row does not read 关着', async t => {
  const r = await run(t, await profile(t));
  await r.out(); r.audio.failed = true;
  const p = await page(t, r);
  assert.equal(p.state('watch'), '跟着上面开着', 'the same word as while the words come through');
  assert.match(p.line(), /在看画面，但没能听到台词/); assert.match(p.line(), /想停，关掉上面的「屏幕」或「电脑的声音」/);
  assert.equal(p.button().textContent, '重新接上');
  await r.panel.set('screen', false); await p.panel.refresh();
  assert.equal(p.state('watch'), '关着', 'the screen off: not watching'); assert.doesNotMatch(p.line(), /在看画面/);
});

// ---- the panel's row -----------------------------------------------------------------------------------------------------------------

async function page(t: TestContext, r: Run, over: object = {}) {
  const dom = installPetWindow(t); // no-pet-ok: the existing helper's name
  const { document } = dom, root = document.createElement('section'), button = document.createElement('button');
  root.id = 'panel'; document.body.append(button, root);
  const { SensesPanel } = await import('../src/unbound/input-senses');
  const choices = { menu: async () => ({ kind: 'microphone', title: '', items: [] }), choose: async () => {}, onChange: () => () => {}, dispose() {} };
  const api = { senseSwitches: async () => structuredClone(r.panel.look()), setSense: async (name: SenseRow, on: boolean) => structuredClone(await r.panel.set(name, on)), panel: async () => {},
    screenSourceMenu: async () => ({ choice: null, entries: [] }), chooseScreenSource: async () => ({ choice: null }),
    watchTogether: async () => structuredClone(r.watch.look()), toggleWatchTogether: async () => structuredClone(await r.watch.toggle()), ...over };
  const panel = new SensesPanel(document as unknown as Document, root as unknown as HTMLElement, button as unknown as HTMLElement, api as never, choices as never);
  dom.beforeClose(() => panel.dispose());
  // The panel looks again every second by itself; a test here says when (panel.refresh()), however long its own steps take.
  const every = t.mock.method(globalThis, 'setInterval', () => 0); await panel.show(); every.mock.restore(); await settle();
  return { root, panel, button: () => root.querySelector('[data-action="watch"]') as FakeElement, text: () => root.textContent ?? '',
    /** The lines under 一起看, in order. */
    line: () => { const all = root.querySelectorAll('.senses-row, .senses-reason') as unknown as FakeElement[]; const from = all.findIndex(node => node.dataset.sense === 'watch'); const rest = all.slice(from + 1), end = rest.findIndex(node => node.dataset.sense !== undefined); return (end < 0 ? rest : rest.slice(0, end)).map(node => node.textContent).join(' '); },
    state: (name: string) => root.querySelector(`.senses-row[data-sense="${name}"] .senses-state`)?.textContent };
}

test('the panel: the screen turned off, 一起看 on and off: both rows follow at once, and the line says the screen goes with it', async t => {
  const r = await run(t, await profile(t));
  await r.out(); await r.panel.set('screen', false);
  const p = await page(t, r);
  assert.match(p.line(), /屏幕你关掉了。点「打开」会把屏幕和台词一起打开/);
  p.button().click(); await settle();
  assert.equal(p.state('screen'), '开着'); assert.match(p.line(), /屏幕是跟着它打开的，关掉它，屏幕也一起关/); assert.doesNotMatch(p.line(), /只停台词/);
  p.button().click(); await settle();
  assert.equal(p.state('screen'), '你关掉了'); assert.equal(p.button().textContent, '打开');
});

test('the panel: without the local recognizer the row says why and where, not 「也听台词」; a click that gets no answer says so', async t => {
  const r = await run(t, await profile(t));
  r.audio.words = 'not-local'; await r.out();
  let answers = true;
  const p = await page(t, r, { toggleWatchTogether: async () => { if (!answers) throw new Error('no window'); return structuredClone(await r.watch.toggle()); } });
  assert.match(p.line(), /台词听不了：听台词要用本机识别，你现在选的是兼容接口地址。到控制窗口/);
  p.button().click(); await settle();
  assert.match(p.line(), /台词听不了/); assert.doesNotMatch(p.line(), /也听台词/);
  answers = false; p.button().click(); await settle();
  assert.match(p.line(), /还没有回应/);
  await p.panel.refresh(); assert.match(p.line(), /台词听不了/);
});

test('every line under 一起看 fits its button: it names 「打开」 only when the button says so, and has an English copy', () => {
  const states = [false, true].flatMap(seeing => [false, true].flatMap(dialogue => (['hearing', 'starting', 'paused', 'error', 'off'] as const)
    .filter(hearing => !dialogue || hearing !== 'off').map(hearing => ({ on: seeing && dialogue, seeing, dialogue, hearing, notHeard: seeing && hearing !== 'hearing', tooltip: '' } as PanelWatchLook)))).flatMap(look => [look, { ...look, listening: true }]);
  for (const look of states) for (const mine of [false, true]) {
    const line = watchLine(look, mine);
    assert.doesNotMatch(line, /点两下|点一下/);
    if (look.on || (look.seeing && (look.hearing === 'error' || look.listening && look.hearing !== 'off'))) assert.doesNotMatch(line, /「打开」/);
  }
  for (const line of [...WATCH_LINES, ...Object.values(SENSE_WHY_LINES).flatMap(lines => Object.values(lines))]) assert.ok(ENGLISH_UI_COPY[line], line);
});

// ---- why a row is off ----------------------------------------------------------------------------------------------------------------

test('the sound that did not open is never said to be the recognizer\'s fault: it opens without it', async t => {
  const r = await run(t, await profile(t));
  r.audio.words = 'not-local'; await r.out(); assert.equal(row(r, 'audio').why, 'no-words');
  r.capture.setDance(false); // went off by itself, nobody said why
  assert.deepEqual(row(r, 'audio'), { row: 'audio', on: false, byYou: false, why: 'failed' });
  noteSenseLost('listen'); assert.equal(row(r, 'audio').why, 'device');
  for (const why of ['device', 'failed'] as const) assert.doesNotMatch(SENSE_WHY_LINES.audio[why]!, /本机识别/);
  assert.deepEqual(r.bundle.turnedOff, [], 'a device is nobody\'s hand');
});

test('pose sensing that gave up tells the camera\'s row why, and is nobody\'s hand; its component being removed says nothing', () => {
  const media = new MediaRuntime(undefined, { mode: () => 'local', blocked: () => {} }), notes: SwitchNote[] = [];
  const stop = onSwitched(note => { notes.push(note); });
  try {
    const gone: (string | undefined)[] = [], host = new PoseSensingHost({ store: { installed: true, working: false, remove: async () => {} } as never, disableCamera: (gaveUp?: 'device' | 'failed') => { gone.push(gaveUp); turnPoseOff(media, () => {}, gaveUp); },
      publish() {}, promptRaised() {}, trayChanged() {}, developerMode: () => false, fork: () => assert.fail(), channel: () => assert.fail(), openSensor: () => assert.fail(), fingerprint: async () => '' } as never);
    const giveUp = (reason: string) => (host.supervisor as unknown as { giveUp(reason: string): void }).giveUp(reason);
    for (const [reason, lost] of [['camera-unavailable', 'device'], ['crashed', 'failed'], ['too-slow', 'failed']] as const) {
      media.update({ cameraLocal: true, cameraImages: true }, 'pet'); // no-pet-ok: MediaOwner value
      giveUp(reason);
      assert.equal(media.state.cameraLocal, undefined); assert.equal(media.state.cameraImages, true, '「发图片」 is a switch of its own');
      assert.deepEqual(notes.splice(0), [{ item: 'camera', asked: false, on: false, by: 'page-failed', lost }]);
    }
    media.update({ cameraLocal: true }, 'pet'); turnPoseOff(media, () => {}); assert.deepEqual(notes, []); // no-pet-ok: MediaOwner value
  } finally { stop(); }
});

// ---- the texts only point where there is a switch -------------------------------------------------------------------------------------

test('a text sends the user to the panel only for what has a row there: the face check\'s switch is under 「声音与感知」', () => {
  const face = { supported: true, installed: true, enrolled: 1 }, none = Object.fromEntries(BUNDLE_ITEMS.map(item => [item, false])) as Record<BundleItem, boolean>;
  assert.deepEqual(BUNDLE_ITEMS.filter(item => !senseRowOf(item)), ['face']);
  for (const item of BUNDLE_ITEMS) {
    const lines = bundleDialog(none, face, undefined, [item]).detail.split('\n').filter(line => /你上次关掉了/.test(line));
    assert.equal(lines.length, 1);
    assert.equal(/右键点她/.test(lines[0]!), !!senseRowOf(item), item); if (!senseRowOf(item)) assert.match(lines[0]!, /到控制窗口的「声音与感知 → 认出是不是你」里打开/);
    const note = openedNote({ alreadyOn: [], opened: [item], notOpened: [], skipped: [], keptOff: [] })!;
    assert.equal(/「认出是不是你」在控制窗口的「声音与感知 → 认出是不是你」里关/.test(note), !senseRowOf(item), item);
  }
  const senses = { pose: true, images: true, held: false, microphone: true, screen: true, sound: true };
  assert.match(unboundOutsideLine('unbound', { ...senses, turnedOff: ['face'] }), /认脸的在控制窗口「声音与感知 → 认出是不是你」里/);
  assert.doesNotMatch(unboundOutsideLine('unbound', { ...senses, turnedOff: ['screen'] }), /隐私/);
});

// ---- not open yet (2026-12-22) -------------------------------------------------------------------------------------------------------

test('a microphone or the computer\'s sound still being opened reads 正在打开, not 开着, until it is really open', async t => {
  const r = await run(t, await profile(t));
  await r.out();
  r.opening.add('microphone'); r.opening.add('system-audio');
  const p = await page(t, r);
  const state = (name: SenseRow) => p.root.querySelectorAll('.senses-state')[['microphone', 'camera', 'screen', 'audio'].indexOf(name)]!.textContent;
  for (const name of ['microphone', 'audio'] as const) assert.equal(state(name), '正在打开…', name);
  assert.equal(state('screen'), '开着');
  assert.equal(row(r, 'microphone').on, true, 'the switch itself is on'); assert.equal(row(r, 'camera').opening, undefined);
  r.opening.clear(); await r.panel.set('screen', true);
  assert.equal(row(r, 'microphone').opening, undefined); assert.equal(row(r, 'audio').opening, undefined);
});

// ---- out again while the last capture is still being released ------------------------------------------------------------------------

for (const words of ['needs-component', 'not-local'] as const) test(`without the words (${words}), out again at once: the rhythm that waits for the old capture reads on, and opens`, async t => {
  const r = await run(t, await profile(t));
  r.audio.words = words;
  await r.out();
  await r.holdRelease(true); // the capture is still opening: its release is not confirmed yet
  await r.back();
  r.asks.length = 0;
  await r.out(); await r.seconds(6);
  assert.equal(r.capture.getState().slots['system-audio'], null, 'nothing new while the old capture may still run');
  assert.equal(row(r, 'audio').on, true); assert.equal(row(r, 'audio').why === 'failed', false);
  assert.ok(!r.outcomes.at(-1)!.notOpened.includes('listen'));
  assert.equal(r.asks.filter(item => item === 'listen').length, 1, 'asked once, not every second until it gives up');
  await r.holdRelease(false);
  assert.equal(r.capture.getState().slots['system-audio']?.dance, true);
});

// ---- the camera: on before it is open ---------------------------------------------------------------------------------------------

test('「发图片」 is opening until the first small frame arrives; "别看" and off are not opening; turned on again it is', () => {
  const media = new MediaRuntime(undefined, { mode: () => 'local', blocked: () => {} });
  const frame = 'data:image/jpeg;base64,AAAA';
  assert.equal(media.cameraOpening(), false);
  media.update({ cameraImages: true }, 'pet'); // no-pet-ok: MediaOwner value
  assert.equal(media.cameraOpening(), true, 'switched on, the window has not sent a frame');
  media.publishCamera('pet', frame); // no-pet-ok: MediaOwner value
  assert.equal(media.cameraOpening(), false);
  media.holdCamera(true); assert.equal(media.cameraOpening(), false);
  media.holdCamera(false); assert.equal(media.cameraOpening(), false, 'the stream stayed open through 别看');
  media.update({ cameraLocal: true }, 'pet'); assert.equal(media.cameraOpening(), false, 'pose beside it does not reopen the pictures'); // no-pet-ok: MediaOwner value
  media.update({ cameraImages: false }, 'pet'); assert.equal(media.cameraOpening(), false); // no-pet-ok: MediaOwner value
  media.update({ cameraImages: true }, 'pet'); assert.equal(media.cameraOpening(), true); // no-pet-ok: MediaOwner value
  media.publishCamera('pet', frame); media.reset(); media.update({ cameraImages: true }, 'pet'); assert.equal(media.cameraOpening(), true); // no-pet-ok: MediaOwner value
});

// 2026-12-26: a running process is not an open camera yet (its window opens it after that): opening until the first reading.
test('pose sensing is opening until its first reading, also once its process runs, and not when it is off', () => {
  const host = new PoseSensingHost({ store: null, publish() {}, trayChanged() {}, developerMode: () => false, disableCamera() {}, promptRaised() {}, fork: () => assert.fail(), channel: () => assert.fail(), openSensor: () => assert.fail(), fingerprint: async () => '' } as never);
  for (const [phase, opening] of [['off', false], ['starting', true], ['running', true], ['restarting', true]] as const) {
    host.supervisor.phase = phase;
    assert.equal(host.opening(), opening, phase);
  }
  host.supervisor.phase = 'running'; host.supervisor.latest = EMPTY_POSE_SIGNAL;
  assert.equal(host.opening(), false, 'it gave a reading');
});

test('the camera\'s row reads 正在打开 while the camera is not open', async t => {
  const r = await run(t, await profile(t));
  await r.out();
  assert.equal(row(r, 'camera').on, true);
  r.opening.add('camera'); assert.equal(row(r, 'camera').opening, true);
  r.opening.clear(); assert.equal(row(r, 'camera').opening, undefined);
});

// ---- 2026-12-22 (docs/claude/2026-12-22-senses-sound-review.md) ----------------------------------------------------------------------

test('privacy: when only the rhythm of the computer\'s sound is heard, she is told the computer\'s sound is on', async t => {
  const r = await run(t, await profile(t));
  r.audio.words = 'not-local';
  await r.out(); await r.panel.set('microphone', false); await r.panel.set('screen', false); await r.panel.set('camera', false);
  assert.equal(r.seen().listen, true);
  assert.match(r.outsideLine(), /现在开着：电脑的声音。/);
});

test('closing 一起看 is not the user switching the sound off, also when the entry only got the rhythm and the words came later', async t => {
  const r = await run(t, await profile(t));
  r.audio.words = 'not-local';
  await r.out();
  await r.watch.toggle(); // does not get the words
  r.audio.words = null;
  assert.equal((await r.watch.toggle()).on, true);
  assert.equal((await r.watch.toggle()).on, false);
  await settle();
  assert.deepEqual(r.bundle.turnedOff, []);
  await r.back(); await r.out(); assert.equal(r.seen().listen, true, 'and the next entry opens it');
});

test('a sound capture that failed says nothing arrives, also when the words were already missing', async t => {
  const r = await run(t, await profile(t));
  r.audio.words = 'not-local';
  await r.out(); await r.panel.set('audio', false); await r.panel.set('audio', true);
  assert.equal(row(r, 'audio').why, 'no-words');
  r.audio.failed = true;
  assert.equal(row(r, 'audio').why, 'no-sound');
});
