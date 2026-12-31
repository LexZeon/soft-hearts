// I-306 登记册（shared/mood/links/，docs/claude/2026-12-22-mood-register.md）：以后加行为不会再「忘了连心情」。
// 一、行为文件夹和小窗口的行为文件都要有条目，条目指的东西要在。二、写「读」的条目有探针：从一份 MoodView 走应用的接线，
// 平时（基线）和原来一样、换个状态就不同；还没有探针的写原因，数目只许减少。三、写「写回」的条目要证明真的改了那几个数。
import { earTilt } from '../src/unbound/window-mode/window-ear-tilt';
import { talkMoodOf } from '../src/unbound/window-mode/window-chat-gesture';
import { talkManner } from '../shared/behaviors/talk-moves';
import type { MoodView } from '../shared/mood';
import { idleStyleNow } from '../src/unbound/window-mode/window-performance';
import { NEUTRAL_STYLE, setMotionStyleOn } from '../shared/stage';
import { takeUpMs } from '../shared/behaviors/call-listen/take-up';
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CompanionService } from '../electron/brain/companion';
import { createPauseTalk } from '../electron/brain/pause-talk/wiring';
import { MoodHost } from '../electron/mood/mood';
import { createTouchBrain } from '../electron/mood/touch/brain';
import { setStanceOn } from '../shared/behaviors/stance';
import { stanceManner } from '../shared/behaviors/stance/stance';
import { NEUTRAL_MOTION } from '../shared/behaviors/performance/mood';
import { MOOD_MOMENT_KINDS, type MoodMomentKind } from '../shared/foundation/mood-moments';
import { chooseSignalAnswer } from '../shared/behaviors/secret-signal';
import { herMoodNow } from '../shared/mood/reading';
import { answerWait, ownForehead } from '../shared/unbound/close-moments';
import { MOOD_LINKS, WINDOW_INFRASTRUCTURE, type MoodKey, type MoodLink } from '../shared/mood/links';
import { pinched } from './helpers/hair-pinch-runs';
import { ownDoingsHear, standing, stroked, tapped, tastes, wears } from './helpers/mood-body-runs';
import { evening } from './helpers/falling-asleep-run';
import { sleeperNow } from '../shared/behaviors/falling-asleep';
import { attends, comesClose } from './helpers/longing-near-runs';
import { herView } from './helpers/mood-body-view';
import { bedWay } from '../shared/behaviors/going-to-bed';
import { HerOutSleep } from '../src/unbound/her/out-sleep';
import { lookedNearer } from './helpers/camera-view-runs';
import { anHour } from './helpers/real-looking-run';
import { bringsUpPlan, keepsQuiet, paceIn, showsMood, sulks, worries } from './helpers/mood-merge-runs';
import { stolenLook } from './helpers/window-caught-run';
import { nearlyWaited } from './helpers/window-nearly-run';
import { momentView } from '../scripts/dev/i263-hurt/scenes';
import { negativeAsk } from '../shared/behaviors/negative-looks';
import { hurtFeelingsOn, setHurtFeelings } from '../shared/foundation/mood-hurt';
import { applyMoodEvent, createMoodState } from '../shared/foundation/mood';
import { setWantsYou } from '../shared/foundation/mood-wants';
import { wantsDrive } from '../shared/behaviors/wants-you';
import { halfManner } from '../shared/behaviors/hands/half';
import { EVEN_TEMPER, musicTemper } from '../src/stage/music-body/temper';
import { bodyStyleOf, NEUTRAL_BODY_STYLE } from '../src/unbound/body-acts/character';
import { HAND, inertiaRun } from './helpers/window-inertia-run';
import { watchRun } from './helpers/watch-together-run';
import { callTurn, herMood, readAloud, stageNumbers, until } from './helpers/mood-voice-runs';
import { ReplySpeechStyles } from '../electron/mood';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** 读心情、还没有接线探针的条目数，和只看名字的条目数：只许减少（减少了就把数改小）。 */
const UNPROBED = 36, WEAK = 19;

// ---------------------------------------------------------------- 读的探针：base＝平时，neutral＝「没有这条联动时」，other＝换个状态
interface Read { base: unknown; neutral: unknown; other: unknown }
/** I-308: her small window yanked on the window's real loop: how far her head is left behind. */
const dragged = async (her: Parameters<typeof herView>[0]) => Math.min(...(await inertiaRun('gene', { moves: HAND.yank, seconds: 1.2, warm: 0.5, script: { view: () => herView(her) } })).frames.map(f => f.ride!.head.x));
const FIFTY = { D: 50, O: 50, E: 50, N: 50, C: 50 };

/** I-126: what she reads of five minutes of a made-up show, and how much she wants to speak at a pause, through the real listen core. */
async function watched(mood: Parameters<typeof watchRun>[0]['mood']) {
  const run = await watchRun({ on: true, mood });
  try { await run.play(140); return { block: run.turn('我去倒杯水').block, want: run.beside.port()!.want() }; } finally { await run.end(); }
}
const READS: Record<string, (t: TestContext) => Promise<Read>> = {
  'watch-together': async () => ({ base: await watched({}), neutral: await watched({ baseline: { O: 80, E: 20 } }), other: await watched({ values: { O: 90 } }) }),
  stance: async () => ({ base: (await standing(herView())).stance, neutral: stanceManner(FIFTY), other: (await standing(herView({ A: 0.85, M: 85 }))).stance }),
  'real-looking': async () => ({ base: anHour(herView()), neutral: anHour(herView({ baseline: { D: 70, O: 30, C: 65 } })), other: anHour(herView({ M: 85 })) }),
  'idle-style': async t => {
    setMotionStyleOn(true); t.after(() => setMotionStyleOn(null));
    return { base: idleStyleNow(NEUTRAL_STYLE, herView()), neutral: { size: 1, pace: 1 }, other: idleStyleNow(NEUTRAL_STYLE, herView({ A: 0.85 })) };
  },
  'talk-moves': async () => { const moves = (view: MoodView) => talkManner(talkMoodOf(view), { size: 1, speed: 1 }); return { base: moves(herView()), neutral: { size: 1, pace: 1, close: 0 }, other: moves(herView({ values: { C: 85 } })) }; },
  springs: async () => ({ base: (await standing(herView())).springs, neutral: { ...NEUTRAL_MOTION }, other: (await standing(herView({ A: 0.85 }))).springs }),
  'own-doings': async () => ({ base: ownDoingsHear(herView()), neutral: { ...FIFTY, A: 0.2, B: 0, M: 0 }, other: ownDoingsHear(herView({ A: 0.85, B: 60 })) }),
  gaze: async () => ({ base: attends(herView(), 0.2), neutral: attends(herView({ baseline: { D: 70, O: 30, N: 60, C: 40 } }), 0.2), other: attends(herView({ M: 80, B: 80 }), 0.2) }),
  close: async () => ({ base: comesClose(herView(), 200), neutral: comesClose(herView({ baseline: { D: 70, O: 30, E: 65, C: 40 } }), 200), other: comesClose(herView({ M: 80 }), 200) }),
  'tap-move': async () => ({ base: await tapped({}), neutral: await tapped({ baseline: { O: 80, E: 20 } }), other: await tapped({ values: { O: 95 } }) }),
  'nearly-said': async () => ({ base: nearlyWaited(herView()), neutral: nearlyWaited(herView({ baseline: { D: 70, O: 30, C: 65 } })), other: nearlyWaited(herView({ M: 85 })) }),
  'window-inertia': async () => ({ base: await dragged({}), neutral: await dragged({ baseline: { C: 70, N: 30 } }), other: await dragged({ values: { C: 90 } }) }),
  'camera-look': async () => ({ base: await lookedNearer(herView()), neutral: null, other: await lookedNearer(herView({ values: { O: 80 } })) }),
  'hair-pinch': async () => ({ base: pinched({}, 'hair').face, neutral: pinched({ baseline: { O: 65, C: 40 } }, 'hair').face, other: pinched({ values: { C: 85, N: 72 } }, 'hair').face }),
  'taste-face': async () => ({ base: tastes({}, 'loved', 0.3), neutral: tastes({ baseline: { D: 80, O: 20 } }, 'loved', 0.3), other: tastes({ values: { D: 90 } }, 'loved', 0.3) }),
  expression: async () => ({ base: wears(herView()), neutral: { sad: 0, joy: 0 }, other: wears(herView({ values: { D: 30 } })) }),
  'stroke-eyes': async () => ({ base: stroked({}), neutral: 0, other: stroked({ values: { E: 58 } }) }),
  'falling-asleep': async () => {
    // From the window's own frame loop: what the layer took of her as she began to fall asleep (dice left out).
    const asleep = async (view: ReturnType<typeof herView>) => { const e = await evening(30, 1, t => ({ phase: t < 0.5 ? 'awake' : 'falling-asleep' }), { on: true, view }), s = e.states.at(-1)!.her; return { depth: s.depth, closeS: s.closeS, lookS: s.lookS, frown: s.frown, smile: s.smile, breathHz: s.breathHz, popChance: s.popChance }; };
    const plain = sleeperNow({ ...FIFTY, A: 0.2, B: 0, M: 0 }, { size: 1, speed: 1 }, 0, false, () => 0.5);
    return { base: await asleep(herView()), neutral: { depth: plain.depth, closeS: plain.closeS, lookS: plain.lookS, frown: plain.frown, smile: plain.smile, breathHz: plain.breathHz, popChance: plain.popChance }, other: await asleep(herView({ values: { O: 95, C: 80 }, M: 70 })) };
  },
  'going-to-bed': async () => { // I-308: how she sets out for bed, as her sleep in full screen reads it off the view
    const way = (view: ReturnType<typeof herView>) => (new HerOutSleep() as unknown as { wayNow(v: unknown): unknown }).wayNow(view);
    return { base: way(herView()), neutral: bedWay({ ...FIFTY, A: 0.2, B: 0, M: 0 }, { size: 1, speed: 1 }, false), other: way(herView({ values: { O: 95 }, M: 70 })) };
  },
  'whole-reading-tone': async t => {
    const calm = await herMood(t), happy = await herMood(t);
    happy.turn('positive', { D: 6, E: 6 }); happy.turn('positive', { D: 6, E: 6 });
    return { base: await readAloud(calm.mood).read('links-calm'), neutral: { rate: 1, pitch: undefined }, other: await readAloud(happy.mood).read('links-happy') };
  },
  'kept-care': async t => {
    const calm = await herMood(t), worried = await herMood(t);
    calm.turn(); worried.turn('concern'); worried.turn();
    return { base: callTurn(calm.mood, new ReplySpeechStyles())('links-calm'), neutral: { rate: 0, pitch: 0 }, other: callTurn(worried.mood, new ReplySpeechStyles())('links-care') };
  },
  'pause-talk': async t => {
    const prompts: string[] = [], her = await herMood(t);
    const talk = createPauseTalk({ enabled: () => true, available: () => true, mood: () => her.mood.get() as never, persona: () => '原创', send: () => {}, developerMode: () => false,
      ask: async prompt => { prompts.push(prompt); return '{"pauses":[],"wait":null}'; } });
    const numbers = async (id: string) => { const n = prompts.length; talk.userTurn(id, '在吗', null, 'gene'); await until(() => prompts.length > n); return /她现在（值\/基线）：([^\n]*)/u.exec(prompts[n]!)?.[1] ?? ''; };
    const base = await numbers('r1');
    her.turn('neutral', { O: 6 }); her.turn('neutral', { O: 6 });
    const other = await numbers('r2');
    assert.match(base, /^D50\/50 O50\/50 /u);
    return { base: base.slice(0, 15), neutral: 'D50/50 O50/50 E', other: other.slice(0, 15) };
  },
  forehead: async t => { // I-278: at her usual she comes when you wait for her and does not think of it herself; closer to you than usual, she does
    const calm = await herMood(t), near = await herMood(t), her = (h: typeof calm) => ({ mood: herMoodNow(h.mood.get())!, label: h.mood.get()!.snapshot.primary });
    for (let i = 0; i < 6; i++) near.turn('positive', { O: 6, E: 4 });
    const says = (h: typeof calm) => [answerWait(her(h)), ownForehead(her(h), 0)];
    return { base: says(calm), neutral: ['come', false], other: says(near) };
  },
  'call-pace': async t => {
    const calm = await herMood(t), happy = await herMood(t);
    for (let i = 0; i < 3; i++) happy.turn('positive', { D: 6, N: 6 });
    return { base: paceIn(calm.mood), neutral: null, other: paceIn(happy.mood) };
  },
  'half-gesture': async () => {
    // How she meets a return with the hand she held out before (electron/initiative/hands/half.ts), from her real mood view.
    const how = (view: Parameters<typeof herMoodNow>[0]) => halfManner('return', 'high-five', { mood: herMoodNow(view), low: false, personality: null });
    return { base: how(herView()), neutral: how(null), other: how(herView({ M: 85 })) };
  },
  'call-listen': async t => {
    const calm = await herMood(t), happy = await herMood(t);
    for (let i = 0; i < 3; i++) happy.turn('positive', { D: 6, N: 6 });
    const usual = calm.mood.get().parameters.baseline, beat = (mood: typeof calm.mood) => takeUpMs({ values: mood.get().snapshot.values, baseline: usual, A: null });
    const both = (beatMs: number, view: Parameters<typeof earTilt>[0]) => [beatMs, earTilt(view).rad];
    return { base: both(beat(calm.mood), calm.mood.get()), neutral: both(takeUpMs({ values: usual, baseline: usual, A: null }), null), other: both(beat(happy.mood), happy.mood.get()) };
  },
  'hurt-words': async t => {
    const calm = await herMood(t), hurt = await herMood(t); setHurtFeelings(true);
    hurt.turn('offense', { C: 5, O: -3 });
    const told = (her: typeof calm) => /[^；。]*的事让你[^。]*/u.exec(her.mood.chatContext())?.[0] ?? '';
    return { base: told(calm), neutral: '', other: told(hurt) };
  },
  hurt: async t => {
    // The same harsh words at her usual on two cards, and when she is already tense.
    const struck = async (tense: number, usual: Partial<Record<'C' | 'E' | 'O', number>> = {}) => {
      const her = await herMood(t); setHurtFeelings(true);
      const parameters = structuredClone(her.mood.get().parameters); Object.assign(parameters.baseline, usual); her.mood.activate('gene', parameters);
      her.mood.event({ type: 'chat', id: 'm1' });
      const values = { ...parameters.baseline }; values.C += (100 - values.C) * tense; stateOf(her.mood).values = values;
      her.mood.event({ type: 'appraisal', id: 'appraisal-m1', responseTo: 'm1', context: 'offense', delta: { C: 4 } });
      return Math.round(her.mood.get().snapshot.hurt!.depth);
    };
    return { base: await struck(0), neutral: await struck(0, { C: 30, E: 65, O: 70 }), other: await struck(0.6) };
  },
  wants: async () => {
    // She says the same word at her usual on two cards, and when she is closer to you than usual.
    const said = (view: ReturnType<typeof herView>) => { setWantsYou(true); try { return Math.round(applyMoodEvent(applyMoodEvent({ ...createMoodState(0, view.parameters), values: { ...view.snapshot.values } }, { type: 'chat', id: 'm' }, 1, view.parameters), { type: 'appraisal', id: 'a', responseTo: 'm', delta: {}, wants: 'jealous' }, 1, view.parameters).wants!.depth); } finally { setWantsYou(null); } };
    return { base: said(herView()), neutral: said(herView({ baseline: { O: 70, C: 25 } })), other: said(herView({ values: { O: 90 } })) };
  },
  'wants-look': async () => {
    const looks = (view: ReturnType<typeof herView>) => { const { weights: _ways, ...drive } = wantsDrive(view, { kind: 'jealous', depth: 50, since: 0, coaxed: 0 }); return drive; };
    return { base: looks(herView()), neutral: looks(herView({ baseline: { O: 70, N: 30, C: 25 } })), other: looks(herView({ values: { O: 90, N: 70 }, A: 0.8 })) };
  },
  'caught-looking': async () => ({ base: stolenLook(herView()), neutral: stolenLook(herView({ baseline: { D: 70, O: 30, C: 65 } })), other: stolenLook(herView({ M: 85 })) }),
  'negative-looks': async () => { const of = (view: ReturnType<typeof herView>) => { const a = negativeAsk(view); return a ? [a.kind, a.strength, a.size, a.speed] : []; }; return { base: of(herView()), neutral: of(herView({ baseline: { C: 65, D: 40, N: 60 } })), other: of(herView({ values: { C: 85, N: 80, D: 20, O: 35, E: 25 } })) }; },
  'hurt-look': async () => ({ base: sulks(herView()), neutral: { yaw: 0, pitch: 0 }, other: sulks(momentView('gene', 'hurt', true)) }),
  worried: async () => ({ base: worries(herView()), neutral: worries(herView({ baseline: { N: 70, C: 35, O: 65 } })), other: worries(herView({ values: { N: 85, C: 80 } })) }),
  'mood-show': async () => ({ base: showsMood(herView()), neutral: { yaw: 0, pitch: 0, shoulders: 0 }, other: showsMood(herView({ M: 70 })) }),
  'quiet-look': async () => ({ base: keepsQuiet(herView()), neutral: keepsQuiet(herView({ baseline: { O: 75, C: 30 } })), other: keepsQuiet(herView({ values: { O: 92 }, M: 70 })) }),
  'body-acts': async () => ({ base: bodyStyleOf(herView({ baseline: { D: 70, O: 30 } })).mood, neutral: NEUTRAL_BODY_STYLE.mood, other: bodyStyleOf(herView({ values: { O: 85 }, A: 0.8 })).mood }),
  'secret-signal': async () => {
    const answers = (view: ReturnType<typeof herView>) => chooseSignalAnswer('hush-pinky', { mood: herMoodNow(view), hurt: false, character: null }, () => 0.5);
    return { base: answers(herView({ baseline: { O: 80, C: 20 } })), neutral: chooseSignalAnswer('hush-pinky', { mood: null, hurt: false, character: null }, () => 0.5), other: answers(herView({ values: { O: 95 } })) };
  },
  'music-body': async () => { const dances = (view: Parameters<typeof musicTemper>[0]) => ({ ...musicTemper(view), nature: 1 });
    return { base: dances(herView()), neutral: { ...EVEN_TEMPER }, other: dances(herView({ values: { D: 80 }, A: 0.8 })) }; },
  upcoming: async () => ({ base: bringsUpPlan(herView()), neutral: true, other: bringsUpPlan(momentView('gene', 'hurt', true)) }),
  'stage-chime': async t => {
    const her = await herMood(t), numbers = stageNumbers(her.mood), base = numbers('gene');
    her.turn('neutral', { O: 6 }); her.turn('neutral', { O: 6 });
    return { base, neutral: '', other: numbers('gene') };
  },
  'reply-mood-words': async t => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-links-words-'));
    const service = new CompanionService(directory, () => {}), before = process.env.SOFT_HEARTS_MOOD_WORDS;
    t.after(async () => { if (before === undefined) delete process.env.SOFT_HEARTS_MOOD_WORDS; else process.env.SOFT_HEARTS_MOOD_WORDS = before; await service.mood.flush(); await rm(directory, { recursive: true, force: true }).catch(() => {}); });
    process.env.SOFT_HEARTS_MOOD_WORDS = '1';
    await service.load();
    await service.context('gene', { kind: 'claude', baseUrl: 'https://x.invalid/v1', model: 'fixture' }, '原创测试角色');
    let turns = 0;
    const said = async () => { const turn = await service.begin(`u${++turns}`, '在吗', '原创测试角色', () => {}); try { return /你这会儿[^\n]*/u.exec(turn.persona)?.[0] ?? ''; } finally { await turn.finish('stopped'); } };
    const base = await said();
    for (const id of ['a', 'b']) { service.mood.event({ type: 'chat', id }); service.mood.event({ type: 'appraisal', id: `appraisal-${id}`, responseTo: id, context: 'neutral', delta: { O: 6 } }); }
    return { base, neutral: '', other: await said() };
  },
};

// ---------------------------------------------------------------- 写回的探针
interface State { values: Record<'D' | 'O' | 'E' | 'N' | 'C', number>; boredom: number; longing: number; lastInteractionAt: number | null }
const stateOf = (host: MoodHost) => (host as unknown as { profiles: Map<string, { state: State }> }).profiles.get('gene')!.state;
/** 做一件事，看哪几个数动了（先把无聊和想念摆到中间，能升能降）。 */
async function moved(t: TestContext, act: (host: MoodHost, clock: { now: number }) => void | Promise<void>, hoursSinceYou = 40): Promise<Set<MoodKey>> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-links-write-')), clock = { now: Date.UTC(2026, 10, 5, 12) };
  const host = new MoodHost(directory, () => {}, () => clock.now);
  await host.load(); host.activate('gene');
  t.after(async () => { await host.flush(); await rm(directory, { recursive: true, force: true }); });
  Object.assign(stateOf(host), { boredom: 50, lastInteractionAt: clock.now - hoursSinceYou * 3_600_000 });
  host.tick(false); // let the state settle at this moment first, so only what is done shows
  const read = () => { const s = stateOf(host); return { ...s.values, B: s.boredom, M: s.longing }; };
  const before = read();
  await act(host, clock);
  const after = read();
  return new Set((Object.keys(before) as (keyof typeof before)[]).filter(key => Math.abs(after[key] - before[key]) > 0.01) as MoodKey[]);
}

const WRITES: Record<string, (host: MoodHost, clock: { now: number }) => void> = {
  'chat-appraisal': host => {
    host.event({ type: 'chat', id: 'm1' });
    host.event({ type: 'appraisal', id: 'appraisal-m1', responseTo: 'm1', context: 'neutral', delta: { D: 4, O: 4, E: 4, N: 4, C: 4 } });
  },
  'touch-answer': (host, clock) => {
    const brain = createTouchBrain({ mood: () => host, dispositions: () => ({}) as never });
    brain.touch({ kind: 'click', part: 'head', side: null, where: 'pet', at: clock.now } as never); // no-pet-ok: the touch place's existing word
    brain.touch({ kind: 'pull', part: 'hand', side: null, where: 'unbound', at: clock.now, strength: 0.95, heldMs: 900, ended: 'broke-free' } as never);
    brain.dispose?.();
  },
  'touch-effect': (host, clock) => {
    const token = host.get().token;
    host.interaction({ token, sessionId: 's1', type: 'phase', phase: 'rua' });
    clock.now += 1_000;
    host.interaction({ token, sessionId: 's1', type: 'rua', id: 'r1', activeMs: 500 });
  },
  'hair-pinch': (host, clock) => {
    const token = host.get().token;
    host.interaction({ token, sessionId: 'h1', type: 'phase', phase: 'cheek', part: 'hair' });
    clock.now += 1_000;
    host.interaction({ token, sessionId: 'h1', type: 'cheek', id: 'h1-release', activeMs: 500, part: 'hair' });
  },
  'boredom-timing': (host, clock) => { for (let i = 0; i < 3600; i++) { clock.now += 1_000; host.tick(false); } },
};

// ---------------------------------------------------------------- 一、册子和代码对得上
const uncovered = (item: string, links: readonly MoodLink[]) => !links.some(link => link.at.some(at => at === item || at.startsWith(`${item}/`) || item.startsWith(`${at}/`)));
const folders = (dir: string) => readdirSync(path.join(ROOT, dir), { withFileTypes: true }).filter(e => e.isDirectory()).map(e => `${dir}/${e.name}`);
const files = (dir: string): string[] => readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(`${dir}/${e.name}`) : e.name.endsWith('.ts') ? [`${dir}/${e.name}`] : []);

test('every behaviour folder and every behaviour file of the companion window has an entry', () => {
  const window = 'src/unbound/window-mode';
  const missing = [...folders('shared/behaviors'), ...folders('electron/initiative'), ...files(window).filter(f => !WINDOW_INFRASTRUCTURE.includes(f.slice(window.length + 1)))]
    .filter(item => uncovered(item, MOOD_LINKS));
  assert.deepEqual(missing, [], '新行为先在 shared/mood/links/ 填一条（读哪几个数、写回哪几个、为什么不），再开工');
  for (const name of WINDOW_INFRASTRUCTURE) {
    assert.ok(existsSync(path.join(ROOT, window, name)), `豁免单里的 ${name} 已经不在`);
    assert.ok(!MOOD_LINKS.some(link => link.at.includes(`${window}/${name}`)), `${name} 有条目，又在豁免单里`);
  }
});

test('every entry points at something that is there, and says why when it reads or writes nothing', () => {
  assert.equal(new Set(MOOD_LINKS.map(link => link.id)).size, MOOD_LINKS.length, 'ids are unique');
  for (const link of MOOD_LINKS) {
    assert.ok(link.at.length, link.id);
    for (const at of link.at) assert.ok(existsSync(path.join(ROOT, at)) && (statSync(path.join(ROOT, at)).isFile() || readdirSync(path.join(ROOT, at)).length), `${link.id}: ${at}`);
    if (!link.reads.length || !link.writes.length) assert.ok(link.why, `${link.id}: 不读或不写要写原因`);
    assert.equal(link.scale === 'none', !link.reads.length, `${link.id}: scale 和 reads 对不上`);
    if (link.reads.length && link.reads.every(read => read === 'label' || read === 'personality' || read === 'A' || read === 'B' || read === 'M' || read === 'H' || read === 'W'))
      assert.ok(link.scale !== 'baseline' && link.scale !== 'centre', `${link.id}: 没读激素高低，不算按基线读`);
    if (link.provedBy) {
      const file = path.join(ROOT, link.provedBy.file);
      assert.ok(existsSync(file) && readFileSync(file, 'utf8').split('\n').some(line => line.startsWith('test(') && line.includes(link.provedBy!.title)), `${link.id}: 没有这条测试 ${link.provedBy.title}`);
    }
  }
});

// ---------------------------------------------------------------- 二、读
test('an entry that reads is probed, or says why not; the unprobed and the name-only ones may only become fewer', () => {
  const reading = MOOD_LINKS.filter(link => link.reads.length);
  for (const link of reading) assert.equal(Boolean(READS[link.id]), !link.unprobed, `${link.id}: 要么有探针，要么写 unprobed 的原因`);
  for (const id of Object.keys(READS)) assert.ok(reading.some(link => link.id === id), `探针 ${id} 没有对应的条目`);
  const unprobed = reading.filter(link => link.unprobed).length, weak = reading.filter(link => link.scale === 'weak').length;
  assert.ok(unprobed <= UNPROBED, `还没探的从 ${UNPROBED} 变成 ${unprobed}：新行为要带探针`);
  assert.ok(weak <= WEAK, `只看名字的从 ${WEAK} 变成 ${weak}`);
});

for (const [id, probe] of Object.entries(READS)) test(`reads: ${id} is as today at her usual and different in another state`, async t => {
  setStanceOn(null);
  const hurt = hurtFeelingsOn();
  try {
    const { base, neutral, other } = await probe(t);
    assert.deepEqual(base, neutral, '平时和没有这条联动时一样');
    assert.notDeepStrictEqual(other, base, '换个状态看得出来');
  } finally { setStanceOn(null); setHurtFeelings(hurt); }
});

// ---------------------------------------------------------------- 三、写
const sources = ['electron', 'shared', 'src'].flatMap(files)
  .filter(f => !f.startsWith('shared/mood/links/') && f !== 'shared/foundation/mood-moments.ts' && !/journal|ui-copy/.test(f)).map(f => readFileSync(path.join(ROOT, f), 'utf8')).join('\n');

test('every mood moment belongs to an entry, and something in the app says it', () => {
  const claimed = new Set(MOOD_LINKS.flatMap(link => link.moments ?? []));
  assert.deepEqual(MOOD_MOMENT_KINDS.filter(kind => kind !== 'tailless' && !claimed.has(kind)), [], '新的心情时刻要记在某个行为名下');
  for (const kind of claimed) assert.ok(sources.includes(`'${kind}'`) || sources.includes(` ${kind}: '${kind}'`), `没有代码发出 ${kind}`);
});

test('an entry that writes proves it: its moments and its probe move just the numbers it names', async t => {
  for (const id of Object.keys(WRITES)) assert.ok(MOOD_LINKS.some(link => link.id === id && link.writes.length), `写回探针 ${id} 没有对应的条目`);
  for (const link of MOOD_LINKS.filter(item => item.writes.length)) {
    const act = WRITES[link.id];
    assert.ok(act || link.moments?.length || link.provedBy, `${link.id}: 写回没有证明`);
    if (!act && !link.moments) continue;
    const got = new Set<MoodKey>(act ? await moved(t, act, link.id === 'boredom-timing' ? 0 : 40) : []);
    for (const kind of link.moments ?? []) {
      const one = await moved(t, host => { host.moments.note(kind as Exclude<MoodMomentKind, 'tailless'>, 'gene', 'links'); });
      assert.ok(one.size, `${link.id}: ${kind} 什么都没改`);
      for (const key of one) got.add(key);
    }
    assert.deepEqual([...got].sort(), [...link.writes].sort(), `${link.id}: 实际改的和登记的不一样`);
  }
});
