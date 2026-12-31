/**
 * What she still holds after the user moved or closed a source (audit c639, items 1, 2, 9 and 10; docs/claude/2026-12-24-audit-c639-640-eyes.md).
 * Never a real screen, model or profile: fake pictures, fake answers, a clock that runs only when told.
 */
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ScreenGlance, type ScreenGlancePorts } from '../electron/senses/screen-glance';
import { createScreenFrom } from '../electron/senses/screen-from';
import { SenseRouterHost, type SenseRouterLogEntry } from '../electron/senses/sense-router/host';
import { createUserActivity, type PowerEventName, type UserActivityPorts } from '../electron/senses/user-activity';
import { WatchSession } from '../electron/senses/watch-notes/session';
import { WatchNotesStore } from '../electron/senses/watch-notes/store';
import { ScreenshotCache, SCREENSHOT_FOLDER } from '../electron/senses/watch-notes/screenshots';
import { KeywordIndexStore } from '../electron/memory/memory-keywords/store';
import { visionContextChange, visionContextKey } from '../electron/senses/vision-context';
import { settingDetail } from '../electron/safety/agent-channel/tools/setting-values';
import { userActivitySentence } from '../shared/behaviors/user-activity/effects';
import { USER_ACTIVITY_KNOBS } from '../shared/behaviors/user-activity/knobs';
import { WATCH_TIMELINE_KNOBS } from '../shared/behaviors/watch-timeline/knobs';
import { ACTIVITY_WORDS } from '../shared/senses/screen-activity';
import { ENGLISH_SETTINGS_UI_COPY } from '../shared/foundation/ui-copy.settings.en';
import { registerUiMessages, setUiLanguage } from '../shared/foundation/ui-language';
import { SEE_AND_SAY } from '../shared/senses/see-and-say/knobs';
import type { SenseOn } from '../shared/senses/sense-router';
import { SCREEN_LOOK_HINT } from '../src/senses/ScreenSharingOptions';
import { UserActivityPanel } from '../src/senses/UserActivityPanel';
import { uiText } from '../src/foundation/ui-language';
import { runScenario, standInTimeout } from './helpers/app-stand-in/spawn';
import { until } from './helpers/until';

const T0 = 2_000_000_000_000, FRAME = 'data:image/jpeg;base64,RkFLRQ==';
const flush = async () => { for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve)); };
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }

// ---------------------------------------------------------------- 1: another source

test('in the whole app: another window, the default again, another screen or one that was unplugged: what she was shown goes; a pick while sharing is off, or the same one, clears nothing', { timeout: standInTimeout() }, async () => {
  const nothing = { sight: false, glance: 0, timeline: 0, presence: 0 }, all = { sight: true, glance: 1, timeline: 1, presence: 1 };
  assert.deepEqual(await runScenario('source-moves.ts', 'SOURCE-MOVES-REPORT'), {
    pickedWhileOff: nothing, shareOn: nothing, samePick: nothing, otherWindow: all, backToDefault: all, secondScreen: all, unplugged: all, shareOff: all, shareBack: nothing, choice: null, stillSharing: true });
});

test('where the pictures come from: told once per move, only while sharing stays on, and her window on another display is a move too', () => {
  const state = { sharing: true, choice: null as string | null }; let moved = 0;
  const from = createScreenFrom({ sharing: () => state.sharing, choice: () => state.choice, moved: () => { moved++; } });
  assert.equal(from(7), 7); assert.equal(from(7), 7); assert.equal(moved, 0);
  assert.equal(from(8), 8); assert.equal(moved, 1, 'the default source is the display her window is on');
  state.choice = 'window:11:0'; assert.equal(from(8), 'window:11:0'); assert.equal(moved, 2);
  assert.equal(from(7), 'window:11:0'); assert.equal(moved, 2, 'a chosen window stays the source wherever she goes');
  state.sharing = false; state.choice = 'window:22:0'; from(7); state.sharing = true; from(7);
  assert.equal(moved, 3, 'sharing off: what was read off that opening goes at once, once; the next opening is not a move');
  state.choice = null; from(null); assert.equal(moved, 3, 'a display that is not known is not a move');
});

test('a move of the source ends the sight as a sense going off does: her reply goes on (I-221)', () => {
  const key = (display: number | string) => visionContextKey({ speech: 'c', scope: 'c:m', visible: true, display, screen: true, camera: false, cameraOwner: null });
  assert.equal(visionContextChange(key('window:11:0'), key('window:22:0')), 'off');
  assert.equal(visionContextChange(key(7), key('window:22:0')), 'off');
});

test('the rough look: what a picture of the old source said goes, the look on its way never lands, the program in front stays', async () => {
  let now = T0, read!: Parameters<NonNullable<ScreenGlancePorts['probe']>['start']>[0]; const answers: ReturnType<typeof deferred<string>>[] = [];
  const glance = new ScreenGlance({ probe: { start: reading => { read = reading; }, stop() {} }, thumbnail: async () => FRAME, classify: () => { const answer = deferred<string>(); answers.push(answer); return answer.promise; }, mayLook: () => true, clock: () => now });
  const front = async (exe: string) => { now += 60_000; read({ exe }); glance.noteTalk(); await flush(); };
  glance.setSharing(true);
  await front('chrome.exe'); answers[0].resolve(ACTIVITY_WORDS.video); await flush();
  assert.equal(glance.rough(), 'video');
  glance.forgetPictures(); assert.equal(glance.rough(), null);
  await front('chrome.exe'); assert.equal(answers.length, 2, 'asked again, about the new source');
  glance.forgetPictures(); answers[1].resolve(ACTIVITY_WORDS.video); await flush();
  assert.equal(glance.rough(), null, 'the answer about the old picture came too late');
  await front('Code.exe'); glance.forgetPictures(); assert.equal(glance.rough(), 'code');
  glance.dispose();
});

async function watching(run: (rig: { session: WatchSession; state: { watch: boolean; screen: boolean }; describing: ReturnType<typeof deferred<string>>[]; round(): Promise<void>; notes: WatchNotesStore; shots(): Promise<string[]> }) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-hearts-eyes-watch-'));
  try {
    let clock = T0, frames = 0, ids = 0; const state = { watch: true, screen: true }, describing: ReturnType<typeof deferred<string>>[] = [];
    const screenshots = new ScreenshotCache(directory, () => clock, WATCH_TIMELINE_KNOBS.notes), notes = new WatchNotesStore(directory, { keywords: new KeywordIndexStore(directory), screenshots }, WATCH_TIMELINE_KNOBS.notes);
    const session = new WatchSession({ now: () => clock, characterId: () => 'someone', conditions: () => state, capture: async () => `data:image/jpeg;base64,FRAME${++frames}`,
      prepare: url => ({ thumb: new Uint8Array(576).fill((Number(/FRAME(\d+)/u.exec(url)![1]) * 60) % 256), picture: url }),
      describe: () => { const answer = deferred<string>(); describing.push(answer); return answer.promise; }, summarize: async () => '', notes, screenshots, knobs: WATCH_TIMELINE_KNOBS, createId: () => `f${++ids}` });
    await run({ session, state, describing, notes, round: async () => { clock += 10_000; await session.tick(); await flush(); }, shots: async () => { const names: string[] = []; for (const key of await readdir(path.join(directory, SCREENSHOT_FOLDER)).catch(() => [] as string[])) names.push(...await readdir(path.join(directory, SCREENSHOT_FOLDER, key))); return names; } });
    for (const answer of describing) answer.resolve(''); session.dispose(); await session.settled();
  } finally { await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); }
}
const SEEN = JSON.stringify({ description: '两个人在雨里撑着一把伞', keywords: [] });

test('watching together: the timeline of the old window goes, its late description is not kept, and the new window is watched on', async () => {
  await watching(async ({ session, describing, round, notes }) => {
    await round(); describing[0].resolve(SEEN); await flush();
    await until(async () => (await notes.list('someone')).length === 1, 'the first description is written');
    assert.match(session.render('someone')!.text, /撑着一把伞/u);
    await round(); assert.equal(describing.length, 2);
    session.sourceMoved();
    assert.equal(session.render('someone'), null);
    describing[1].resolve(SEEN); await flush();
    assert.equal(session.render('someone'), null);
    assert.equal((await notes.list('someone')).length, 1, 'what was written before stays, nothing is added');
    await round(); assert.equal(describing.length, 3, 'the new window is looked at');
  });
});

// ---------------------------------------------------------------- 2: a sense turned off while the model writes

test('watching together: the share turned off while a picture is described: nothing is kept of it, not even before the next second', async () => {
  await watching(async ({ session, state, describing, round, notes, shots }) => {
    await round(); await until(async () => (await shots()).length === 1, 'the picture is held while it is described');
    state.screen = false; describing[0].resolve(SEEN); await flush();
    await session.tick(); await session.settled();
    assert.deepEqual(await notes.list('someone'), []);
    await until(async () => (await shots()).length === 0, 'the picture of a description that was dropped goes too');
  });
});

/** One turn of 看一眼、听一下 whose judge asked for `senses`; every model answer waits for the test. */
function routerTurn(on: SenseOn, senses: readonly (keyof SenseOn)[]) {
  const summaries: ReturnType<typeof deferred<string>>[] = [], line = deferred<string>(), lines: string[] = [], published: { id: string }[] = [], archived: unknown[] = [], logs: SenseRouterLogEntry[] = [], kept: string[] = [], pictures: boolean[] = [];
  const state = { on, free: true }; const sleepers: (() => void)[] = [];
  const host = new SenseRouterHost({ enabled: () => true, on: () => state.on, identity: () => 'i', conversation: () => 'c', capture: async () => FRAME, heard: () => '有人在说雨停了',
    ask: (_prompt, _system, images) => { const answer = deferred<string>(); pictures.push(images.length > 0); summaries.push(answer); return answer.promise; }, line: prompt => { lines.push(prompt); return line.promise; }, character: () => ({ id: 'someone', persona: '安静', language: '' }), mood: () => '', free: () => state.free,
    publish: message => { published.push(message); return true; }, speechStyle: () => {}, archive: async message => { archived.push(message); }, log: entry => { logs.push(entry); }, watch: { open: () => {}, summary: (facts: string) => { kept.push(facts); } } as never,
    timers: { set: (run, ms) => { if (ms < 1_000) sleepers.push(run); return sleepers.length; }, clear: () => {} } });
  host.userTurn('t', '你听到了吗', { merged: true }); host.port.block('t'); host.port.answer('t', senses, true); host.replyDone('t', true, '嗯');
  return { host, state, summaries, line, lines, published, archived, logs, kept, pictures, wake: async () => { for (const run of sleepers.splice(0)) run(); await flush(); } };
}
const FACTS = '电视里有人说雨停了。', LINE = JSON.stringify({ text: '雨停了吗，那出去走走' });

test('the control: a sense that stays on gives her one line, said and archived once', async () => {
  const t = routerTurn({ camera: false, screen: false, transcript: true }, ['transcript']); await flush();
  t.summaries[0].resolve(FACTS); await flush(); t.line.resolve(LINE); await flush();
  assert.equal(t.published.length, 1); t.host.done(true, { id: t.published[0].id, shown: true }); await flush();
  assert.equal(t.archived.length, 1); assert.deepEqual(t.kept, [FACTS]);
});

for (const sense of ['camera', 'screen', 'transcript'] as const) {
  const only = { camera: false, screen: false, transcript: false, [sense]: true }, none = { camera: false, screen: false, transcript: false };
  test(`${sense} turned off while the small model writes its facts: they are dropped, no line is asked for`, async () => {
    const t = routerTurn(only, [sense]); await flush(); assert.equal(t.summaries.length, 1);
    t.state.on = none; t.summaries[0].resolve(FACTS); await flush();
    assert.deepEqual([t.lines, t.published, t.archived, t.kept], [[], [], [], []]);
    assert.equal(t.host.stats.facts, 0);
  });
  test(`${sense} turned off while her line is written, or while it waits for her to be free: it is not said`, async () => {
    for (const when of ['writing', 'waiting'] as const) {
      const t = routerTurn(only, [sense]); await flush(); t.summaries[0].resolve(FACTS); await flush(); assert.equal(t.lines.length, 1);
      if (when === 'waiting') { t.state.free = false; t.line.resolve(LINE); await flush(); }
      t.state.on = none; t.state.free = true; t.line.resolve(LINE); await flush(); await t.wake();
      assert.deepEqual([t.published, t.archived], [[], []], when);
    }
  });
  test(`${sense} turned off once her line is shown: she finishes it and it is kept (I-174)`, async () => {
    const t = routerTurn(only, [sense]); await flush(); t.summaries[0].resolve(FACTS); await flush(); t.line.resolve(LINE); await flush();
    t.state.on = none; t.host.done(true, { id: t.published[0].id, shown: true }); await flush();
    assert.equal(t.archived.length, 1);
  });
}

test('two senses, one turned off while the other is still read: her line is written from the one that is on', async () => {
  const t = routerTurn({ camera: true, screen: false, transcript: true }, ['camera', 'transcript']); await flush(); assert.equal(t.summaries.length, 2);
  const [ofCamera, ofSound] = [t.pictures.indexOf(true), t.pictures.indexOf(false)];
  t.summaries[ofCamera].resolve('用户端着一只蓝色的杯子。'); await flush();
  t.state.on = { camera: false, screen: false, transcript: true }; t.summaries[ofSound].resolve(FACTS); await flush();
  assert.equal(t.lines.length, 1); assert.doesNotMatch(t.lines[0], /蓝色的杯子/u); assert.match(t.lines[0], /雨停了/u);
});

// ---------------------------------------------------------------- 10 and the screen look: 「知道你是不是在忙」

function activity(options: Partial<UserActivityPorts> = {}) {
  let now = T0; const listeners = new Map<PowerEventName, () => void>(), state = { locked: false, asked: 0 };
  const host = createUserActivity({ directory: () => null, idleSeconds: () => 0, windowFocused: () => false, power: { on: (event, listener) => { listeners.set(event, listener); } },
    lockedNow: () => { state.asked++; return state.locked; }, clock: () => now, ...options });
  return { host, state, event: (name: PowerEventName) => listeners.get(name)!(), tick: (seconds = 1) => { for (let i = 0; i < seconds; i++) { now += 1_000; host.tick(now); } return host.presence(now).presence; }, now: () => now };
}

test('the screen was locked before the switch came on, or before the app started: the user is away, and back once it is unlocked (an event or not)', async () => {
  for (const start of ['turned on', 'app start'] as const) for (const event of [true, false]) {
    const a = activity(); a.state.locked = true;
    if (start === 'app start') await a.host.load();
    else { await a.host.load(); a.host.setEnabled(false); a.host.setEnabled(true); }
    assert.equal(a.host.powerState()?.locked, true, start); assert.equal(a.tick(), 'away', start);
    a.state.locked = false; if (event) a.event('unlock-screen');
    assert.notEqual(a.tick(), 'away', `${start}, ${event ? 'the event' : 'no event'}`); assert.equal(a.host.powerState()?.locked, false);
  }
});

test('the system is asked only while the switch is on: once as it comes on, then no more while the answer was no; events alone tell the rest', async () => {
  const a = activity(); a.state.locked = true;
  a.tick(3); assert.equal(a.state.asked, 0, 'not before the saved switch is read');
  a.state.locked = false; await a.host.load(); assert.equal(a.state.asked, 1); a.tick(30); assert.equal(a.state.asked, 1);
  a.event('lock-screen'); a.tick(30); assert.equal(a.state.asked, 1); assert.equal(a.host.powerState()?.locked, true, 'an event is not doubted'); a.event('unlock-screen');
  a.host.setEnabled(false); a.state.locked = true; a.tick(30); assert.equal(a.state.asked, 1, 'off: never asked'); assert.equal(a.host.powerState(), null);
  const broken = activity({ lockedNow: () => { throw new Error('no answer'); } }); await broken.host.load(); assert.equal(broken.host.powerState()?.locked, false);
});

test('sharing turned off while the small picture is looked at: no verdict and no journal row, not even for the second before the tick', async () => {
  for (const off of [true, false]) {
    let sharing = true; const answer = deferred<string>(), rows: string[] = []; let asked = 0, idle = 0;
    const a = activity({ idleSeconds: () => idle, looked: look => { rows.push(look); }, screen: { on: () => sharing, capture: async () => FRAME, ask: () => { asked++; return answer.promise; } } });
    await a.host.load(); a.tick(5);
    for (let i = 0; i < USER_ACTIVITY_KNOBS.presence.unsureAfterSec + 5; i++) { idle++; a.tick(); }
    a.host.askLook(a.now()); await flush(); assert.equal(asked, 1);
    if (off) sharing = false; answer.resolve('video'); await flush();
    assert.equal(rows.length, off ? 0 : 1); if (off) sharing = true;
  }
});

// ---------------------------------------------------------------- 9: what the two pages promise

/** Every word 「知道你是不是在忙」 shows, in the language set now. */
function activityPageWords(): string {
  const words: { textContent: string }[] = [];
  const element = (): Record<string, unknown> => { const made = { textContent: '', ownerDocument: { createElement: element }, append() {}, replaceChildren() {}, setAttribute() {} }; words.push(made); return made; };
  new UserActivityPanel(element() as unknown as HTMLElement, { get: async () => ({ enabled: true }), set: async enabled => ({ enabled }) }).dispose();
  return words.map(word => word.textContent).join('\n');
}

test('the page of 「知道你是不是在忙」 says what really leaves and what is kept, with sharing on or off, in both languages and in the internal channel', t => {
  registerUiMessages({ en: ENGLISH_SETTINGS_UI_COPY, 'zh-CN': {} }); setUiLanguage('zh-CN'); t.after(() => setUiLanguage('zh-CN'));
  assert.notEqual(userActivitySentence({ state: 'busy', since: 0, busyMinutes: 40 } as never), '', 'the conclusion is a sentence in her prompt');
  const zh = activityPageWords(), channel = settingDetail('user_activity', true)!;
  for (const words of [zh, channel]) {
    assert.doesNotMatch(words, /什么都不记录|不存任何记录|不发给任何人/u);
    assert.match(words, /结论.*聊天发/u); assert.match(words, /锁屏和睡眠的时间.*可能记在这台电脑上/u); assert.match(words, /屏幕共享也开着时.*很小的屏幕图/u);
  }
  setUiLanguage('en'); const en = activityPageWords();
  assert.doesNotMatch(en, /nothing is recorded|sent anywhere|[\u4e00-\u9fff]/u);
  assert.match(en, /goes with your chat to the AI/u); assert.match(en, /kept on this computer/u); assert.match(en, /screen sharing on as well.*small picture/u);
});

test('the screen sharing page tells its half: the small picture with each message, the look while it is unclear, her closer look, and what watching together keeps', t => {
  registerUiMessages({ en: ENGLISH_SETTINGS_UI_COPY, 'zh-CN': {} }); t.after(() => setUiLanguage('zh-CN'));
  assert.equal(SEE_AND_SAY.smallFramesEveryTurn && SEE_AND_SAY.screenSmall && SEE_AND_SAY.closerLook, true, 'the page says these; change it with them');
  setUiLanguage('zh-CN');
  for (const part of [/你和她说话时带一张很小的屏幕图/u, /知道你是不是在忙.*拿不准/u, /她自己想看清时/u]) assert.match(SCREEN_LOOK_HINT, part);
  assert.ok(SCREEN_LOOK_HINT.includes(`${WATCH_TIMELINE_KNOBS.notes.screenshotMinutes} 分钟`));
  assert.doesNotMatch(SCREEN_LOOK_HINT, /先问你/u);
  // Watching together sends a clear picture by itself every so often: the page says so, and does not say she sees clearly only when asked.
  assert.equal(WATCH_TIMELINE_KNOBS.session.enabled && WATCH_TIMELINE_KNOBS.session.pictureWidth > 320, true, 'the page says this; change it with them');
  assert.match(SCREEN_LOOK_HINT, /一起看.*自动.*看得清的画面.*小模型/u);
  assert.match(SCREEN_LOOK_HINT, /除了下面说的一起看/u);
  setUiLanguage('en'); const en = uiText(SCREEN_LOOK_HINT);
  assert.doesNotMatch(en, /asks you first|Nothing is saved|[\u4e00-\u9fff]/u);
  assert.match(en, /Apart from watching together/u); assert.match(en, /clear picture.*small model/u);
});
