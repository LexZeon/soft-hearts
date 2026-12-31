/**
 * 2026-11-26 (docs/claude/2026-11-26-preview-does-not-act.md 第二节): her action meets a running 惊喜 / 害羞 show.
 * Parts first: the show moves the head, the upper body and the face; an arms action (the heart) moves only arms and hands, so both go on at once.
 * An action that shares a part waits for the show (at most the knob), only the latest waits, and a wait that is void never plays late.
 * The pure wait (fake clock) and the real Gene frame loop of the window engine (fake clock, real VMD bytes), counted per frame.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Scene } from 'three';
import { HER_ACTION_CUE_MS, HER_ACTION_PACK, HER_ACTION_SPECS, HER_ACTIONS, readHerActionOutcome, type HerActionCue, type HerActionId, type HerActionOutcome } from '../shared/actions/her-actions';
import { HER_ACTION_KNOBS } from '../shared/actions/knobs';
import { HerActionWait, actionTouchesShow, waitLimitMs, type HeldAction } from '../src/unbound/window-mode/window-her-wait';
import { WindowMotions, type WindowMotionEnv } from '../src/unbound/window-mode/window-motions';
import { WindowReactions } from '../src/unbound/window-mode/window-reactions';
import { WindowLiveliness } from '../src/unbound/window-mode/window-liveliness';
import { WindowFace } from '../src/unbound/window-mode/window-face';
import { NO_MOTION_BLOCKS, slotBindings, windowFaceRig } from '../src/unbound/window-mode/window-face-rig';
import type { WindowStageHost } from '../src/unbound/window-mode/host-ports';
import { loadLivelinessForEngine, type ShowCapabilities } from '../src/stage';
import { StageModelProfile } from '../src/stage/model-profile';
import { card, faceView } from './helpers/window-face-fixture';
import { ChatActionHost } from '../electron/brain/chat-actions-host';
import { herGestureInput } from '../electron/memory/journal/extras';
import { buildJournalEntry, describeJournalEntry, type JournalEntry } from '../shared/memory/journal';
import { frameSteps, windowGene, WINDOW } from './helpers/unbound-window';
import { standClip } from './helpers/unbound-gene';
import { catalogMotionFile, TRACKED_BONES } from './helpers/frame-stats';
import { settledVmdBytes } from './helpers/settled-vmd';

// ---- the parts (pure) ---------------------------------------------------------------------------------------------------------
test('which actions share a part with the show: arms and hands do not (the heart, waves, clap); head, upper body and face shapes do', () => {
  const touches = Object.fromEntries(HER_ACTIONS.map(id => [id, actionTouchesShow(HER_ACTION_SPECS[id])]));
  for (const id of ['two-hand-heart', 'hello-wave', 'goodbye-wave', 'cover-face', 'hide-laugh', 'open-arms', 'air-hug', 'clap', 'cheer', 'point', 'hands-on-hips', 'cover-yawn', 'eat-mime'] as const)
    assert.equal(touches[id], false, `${id}: arms only`);
  for (const id of ['nod', 'shake', 'tilt', 'lean', 'bow', 'apology-bow', 'cheek-puff', 'pout', 'wink', 'tongue-out'] as const) assert.equal(touches[id], true, `${id}: head, body or face`);
  for (const id of HER_ACTIONS) assert.equal(touches[id], HER_ACTION_SPECS[id].mode !== 'arms', `${id}: the table's own mode says the same`);
});

test('the wait limit is the knob, never more than the cue\'s own life less the loading time', () => {
  const cue = { expiresAt: 1_000_000 + HER_ACTION_CUE_MS };
  assert.equal(HER_ACTION_KNOBS.showWaitMs, 4000);
  assert.equal(waitLimitMs(cue, 1_000_000), 4000);
  assert.equal(waitLimitMs(cue, 1_000_000, 60_000), HER_ACTION_CUE_MS - 2500, 'a larger knob is cut to what the cue can still use');
  assert.equal(waitLimitMs(cue, 1_000_000 + HER_ACTION_CUE_MS), 0, 'no time left: no wait');
});

// ---- the wait (pure, fake clock) -----------------------------------------------------------------------------------------------
function held(log: string[], id: string, since = 0, limitMs = 4000): HeldAction {
  return { cue: { id, action: 'nod', at: since, expiresAt: since + HER_ACTION_CUE_MS }, since, limitMs,
    resume: ms => log.push(`${id} resume ${ms}`), giveUp: (how, ms) => log.push(`${id} ${how} ${ms}`) };
}
const frame = (now: number, over: Partial<{ showing: boolean; shown: boolean; asleep: boolean }> = {}) => ({ now, showing: true, shown: true, asleep: false, ...over });

test('the wait: resumes once when the show ends; times out after the limit; only the latest stays; a void wait never plays', () => {
  const log: string[] = [], wait = new HerActionWait();
  wait.hold(held(log, 'a', 100), 100);
  wait.tick(frame(2000)); assert.deepEqual(log, [], 'the show goes on: still waiting');
  wait.tick(frame(2500, { showing: false })); assert.deepEqual(log, ['a resume 2400']);
  wait.tick(frame(2600, { showing: false })); assert.equal(log.length, 1, 'once');
  assert.equal(wait.pending, false);
  wait.hold(held(log, 'b', 0), 0); wait.tick(frame(4000)); assert.equal(log.length, 1, 'at the limit exactly: still waiting');
  wait.tick(frame(4001)); assert.deepEqual(log.slice(1), ['b timeout 4001']);
  wait.hold(held(log, 'c', 0), 0); wait.hold(held(log, 'd', 10), 10);
  assert.deepEqual(log.slice(2), ['c dropped 10'], 'the newer one replaces the older (answered busy)');
  wait.tick(frame(20, { showing: false })); assert.deepEqual(log.slice(3), ['d resume 10']);
  for (const [name, over] of [['asleep', { asleep: true }], ['not shown', { shown: false }]] as const) {
    log.length = 0; wait.hold(held(log, name, 0), 0); wait.tick(frame(5, over)); assert.deepEqual(log, [`${name} dropped 5`]); wait.tick(frame(6, { showing: false })); assert.equal(log.length, 1, `${name}: never played late`);
  }
  log.length = 0; wait.hold(held(log, 'e', 0), 0); wait.drop(7); wait.drop(8); wait.tick(frame(9, { showing: false }));
  assert.deepEqual(log, ['e dropped 7'], 'a drop is final and answered once');
});

test('many rounds leave nothing behind', () => {
  const log: string[] = [], wait = new HerActionWait();
  for (let i = 0; i < 200; i++) {
    wait.hold(held(log, `x${i}`, i * 10), i * 10);
    if (i % 3 === 0) wait.tick(frame(i * 10 + 5, { showing: false })); else if (i % 3 === 1) wait.drop(i * 10 + 5); else wait.tick(frame(i * 10 + 5000));
    assert.equal(wait.pending, false);
  }
  assert.equal(log.length, 200, 'every one answered exactly once');
});

// ---- on the real Gene frame loop (window engine), fake clock -------------------------------------------------------------------
const ALL: ShowCapabilities = { head: true, upperBody: true, eyes: true, lids: true, browUp: true, browSad: true, eyeWide: true, smileEyes: true, mouthSmile: true,
  mouthOpen: true, blush: true };
const baseEnv = (): WindowMotionEnv => ({ shown: true, typing: false, behaviorBlocked: false, inputBlocked: false, adjusting: false, pat: false, feeding: false,
  hover: false, pinch: false, pulled: false, asleep: false, rps: false, give: false, hands: false, speaking: false, preparing: false, thinking: false,
  view: faceView(), blocks: NO_MOTION_BLOCKS, showing: false, reacting: false, lidsHeld: 0, blink: 0, mouthOff: false, eyesOff: false });
interface Ctx { env: WindowMotionEnv; view: ReturnType<typeof faceView>; motions: WindowMotions; reactions: WindowReactions; now: () => number; owner: object;
  play(action: HerActionId): void; shy(): void; forceShow: boolean; force(on: boolean): void }
interface Row { t: number; action: boolean; showing: boolean; id: string | null; mode: string | null }
const DEG = 180 / Math.PI;

async function run(seconds: number, script: (t: number, c: Ctx) => void, fps = 30) {
  const bytes = settledVmdBytes(url => {
    const match = /^mmd-asset:\/\/d{32}\/(.+)\.vmd$/.exec(url);
    return match ? catalogMotionFile(HER_ACTION_PACK, match[1]) : new URL(url);
  }, { delayMs: 0 });
  const g = await windowGene();
  let clock = 1_000_000;
  const now = () => clock;
  const outcomes: (HerActionOutcome & { at: number })[] = [], cues = new Map<string, HerActionCue>();
  const host: WindowStageHost = { isBehaviorModelSupported: async () => true, resolveChatGesture: async () => { throw Error('none'); },
    resolveHerAction: async cueId => { const live = cues.get(cueId)!;
      return { cueId, action: live.action, packId: HER_ACTION_PACK, motionId: live.action, sha256: HER_ACTION_SPECS[live.action].sha256,
        durationMs: HER_ACTION_SPECS[live.action].durationFrames / 30 * 1000, url: `mmd-asset://${'d'.repeat(32)}/${live.action}.vmd` }; },
    reportHerAction: async outcome => { outcomes.push({ ...outcome, at: clock }); },
    getBehaviorBodyPlan: async () => ({ mode: 'closed', reason: 'normal-pool-closed', cue: null }) as never, resolveBehaviorBody: async () => { throw Error('none'); },
    resolveBehaviorMotion: async () => { throw Error('none'); }, resolveHerLifeMotion: async () => { throw Error('none'); } };
  const mesh = g.fixture.mesh, profile = new StageModelProfile(mesh, { reviewed: true });
  g.figure.setClips({ pose: await standClip(mesh), gesture: null, expression: null }, false);
  const rig = windowFaceRig(mesh, profile, true, g.figure.head);
  const face = new WindowFace(); face.attach(rig); g.body.bindFace(slotBindings(rig, face.blushMorph()));
  face.setCard(card(['closeEyes', 'blush', 'mouth', 'drowsyFace']));
  const lively = new WindowLiveliness(() => {}, () => 0.5), scene = new Scene();
  scene.add(mesh);
  const lib = await loadLivelinessForEngine(); lively.life.load(lib); lively.sleep.load(lib);
  lively.sleep.attach({ mesh, profile, baseY: 0, hasNeck: true });
  const view = faceView({ primary: 'calm', companion: null });
  const motions = new WindowMotions(host, () => c.env, now), reactions = new WindowReactions();
  let serial = 0;
  const support = (recipe: 'surprise' | 'shy') => WindowReactions.support(recipe, ALL, true, '');
  const c: Ctx = { view, env: { ...baseEnv(), view }, motions, reactions, now, owner: mesh, forceShow: false, force: on => { c.forceShow = on; if (on) c.env.showing = true; },
    play: action => { const cue: HerActionCue = { id: `m${action.replace(/[^a-z]/g, '')}${serial++}`, action, at: now(), expiresAt: now() + HER_ACTION_CUE_MS }; cues.set(cue.id, cue); void motions.playHostAction(cue); },
    shy: () => { assert.equal(reactions.playReaction({ kind: 'shy', level: 'mid', id: `s${serial++}` }, support, mesh), 'played'); } };
  motions.attach({ figure: g.figure, mesh, reviewed: true, retarget: null, transform: undefined, profile, standard: false });
  motions.setMood(view);
  const bones = TRACKED_BONES.map(name => mesh.skeleton.bones.find(b => b.name === name)!);
  const frames: Quaternion[][] = [], rows: Row[] = [];
  try {
    for (let i = 0; i <= Math.round(fps * seconds); i++) {
      const t = i / fps, dt = i ? 1 / fps : 0;
      clock += dt * 1000;
      script(t, c);
      if (c.forceShow) c.env.showing = true;
      c.env.view = c.view;
      face.setMood(c.view);
      motions.frame();
      const goals = lively.frame(dt, g.body, face, { view: c.view, rig, env: { shown: true, adjusting: false, voiced: false, speaking: false, armsHeld: false },
        pointer: { x: 0.2, y: 0.05 }, eyes: { x: 0, y: 0.3 }, follow: true, pat: c.env.pat, breath: 0.5, pulled: false, handHeld: false, adjusting: false, thinking: false,
        camera: g.camera, lift: g.figure.floorUnits, width: WINDOW.width, height: WINDOW.height, scene,
        reactions: { activity: (base, sleepCue) => reactions.frame(dt, { owner: mesh, pose: c.view.pose ?? null, yawn: motions.yawnCue, sleepCue, gates: motions.lifeGates(c.env),
          game: false, proxy: null, fullBody: true, cover: () => {}, nowMs: now() }, base),
          show: reactions.preview(), showBlocked: c.env.pat, overlay: reactions.overlay() } });
      c.env.lidsHeld = goals.lids; c.env.showing = reactions.showing; c.env.reacting = reactions.reacting;
      motions.afterBody(dt);
      mesh.updateMatrixWorld(true);
      frames.push(bones.map(b => b.getWorldQuaternion(new Quaternion())));
      const state = motions.clips?.action.getState() ?? { id: null, mode: null };
      rows.push({ t, action: motions.clips?.action.active === true, showing: reactions.showing, id: state.id, mode: state.mode });
      await bytes.settle();
    }
  } finally { bytes.restore(); motions.dispose(); g.close(); }
  const pending = (motions as unknown as { wait: HerActionWait }).wait.pending;
  return { outcomes, rows, frames, pending, cues };
}
const outcomeOf = (r: Awaited<ReturnType<typeof run>>, action: HerActionId) => r.outcomes.filter(o => r.cues.get(o.cueId)?.action === action);
const activeIds = (r: Awaited<ReturnType<typeof run>>) => new Set(r.rows.filter(row => row.action).map(row => row.id));
const showEnd = (r: Awaited<ReturnType<typeof run>>) => { const first = r.rows.findIndex(row => row.showing); return r.rows.findIndex((row, i) => i > first && !row.showing && first >= 0); };

test('Gene: the heart (arms) during the shy show goes at once, together with it; each ends on its own clock; no jump', { timeout: 300_000 }, async () => {
  const r = await run(11, (t, c) => { if (t >= 1 && !c.reactions.showing && !(c as never as { s?: boolean }).s) { (c as never as { s: boolean }).s = true; c.shy(); }
    if (t >= 1.5 && !(c as never as { h?: boolean }).h) { (c as never as { h: boolean }).h = true; c.play('two-hand-heart'); } });
  const heart = outcomeOf(r, 'two-hand-heart');
  assert.equal(heart.length, 1, 'one answer');
  assert.equal(heart[0].status, 'played');
  assert.equal(heart[0].how, 'with-show', 'told as done together with the show');
  assert.ok(heart[0].at - 1_000_000 < 2_500, `answered when it started (${heart[0].at - 1_000_000} ms), not after the show`);
  assert.ok(r.rows.some(row => row.action && row.showing), 'both on screen in the same frame');
  const end = showEnd(r);
  assert.ok(end > 0 && r.rows[end].t < 5, `the show ends on its own clock (about ${r.rows[end]?.t}s)`);
  assert.ok(r.rows.slice(end, end + 15).every(row => row.action), 'the show ending does not take the hands down');
  const last = r.rows.map(row => row.action).lastIndexOf(true);
  assert.ok(r.rows[last].t > r.rows[end].t + 1 && r.rows[last].t < 9.5, 'the heart ends later, on its own clock');
  const steps = frameSteps(r.frames);
  if (process.env.SHOW_REPORT === '1') console.log('heart+show max step', Math.max(...steps).toFixed(2), 'deg, show ends', r.rows[end].t.toFixed(2), 's');
  assert.ok(Math.max(...steps) < 6, `no jump (max ${Math.max(...steps).toFixed(2)} deg per frame)`);
  assert.equal(r.pending, false);
});

test('Gene: a nod (head: shares the show\'s part) during the shy show waits and plays once right after it, answered played only then', { timeout: 300_000 }, async () => {
  const r = await run(9, (t, c) => { if (t >= 1 && !(c as never as { s?: boolean }).s) { (c as never as { s: boolean }).s = true; c.shy(); }
    if (t >= 1.5 && !(c as never as { h?: boolean }).h) { (c as never as { h: boolean }).h = true; c.play('nod'); } });
  const nod = outcomeOf(r, 'nod');
  assert.equal(nod.length, 1, 'one answer');
  assert.equal(nod[0].status, 'played');
  assert.equal(nod[0].how, 'waited');
  assert.ok(nod[0].waitedMs! > 500 && nod[0].waitedMs! <= 4000, `waited ${nod[0].waitedMs} ms`);
  const end = showEnd(r);
  assert.ok(end > 0);
  const firstAction = r.rows.findIndex(row => row.action);
  assert.ok(firstAction >= end - 1 && firstAction <= end + 6, `started at the show's end (frame ${firstAction} vs ${end})`);
  assert.ok(!r.rows.some(row => row.action && row.showing), 'never together');
  assert.ok(nod[0].at >= r.rows[firstAction].t * 1000 + 1_000_000 - 40, 'the answer is not earlier than the start');
  assert.equal(r.pending, false);
});

test('Gene: a wink (face) during the shy show waits the same way', { timeout: 300_000 }, async () => {
  const r = await run(9, (t, c) => { if (t >= 1 && !(c as never as { s?: boolean }).s) { (c as never as { s: boolean }).s = true; c.shy(); }
    if (t >= 1.5 && !(c as never as { h?: boolean }).h) { (c as never as { h: boolean }).h = true; c.play('wink'); } });
  const wink = outcomeOf(r, 'wink');
  assert.equal(wink.length, 1);
  assert.equal(wink[0].status, 'played');
  assert.equal(wink[0].how, 'waited');
  assert.equal(r.pending, false);
});

test('Gene: a show that never ends: the wait times out at the knob and answers busy; nothing plays; the picture matches the answer', { timeout: 300_000 }, async () => {
  const r = await run(8, (t, c) => { c.force(true); if (t >= 1 && !(c as never as { h?: boolean }).h) { (c as never as { h: boolean }).h = true; c.play('nod'); } });
  const nod = outcomeOf(r, 'nod');
  assert.equal(nod.length, 1);
  assert.deepEqual([nod[0].status, nod[0].how], ['busy', 'timeout']);
  assert.ok(nod[0].waitedMs! >= 4000 && nod[0].waitedMs! < 4200, `answered at the limit (${nod[0].waitedMs} ms)`);
  assert.equal(activeIds(r).size, 0, 'busy: no window did it');
  assert.equal(r.pending, false);
});

test('Gene: only the latest waits; the older is answered busy (dropped); the new one times out on its own count', { timeout: 300_000 }, async () => {
  const r = await run(9, (t, c) => { c.force(true);
    if (t >= 1 && !(c as never as { a?: boolean }).a) { (c as never as { a: boolean }).a = true; c.play('nod'); }
    if (t >= 2 && !(c as never as { b?: boolean }).b) { (c as never as { b: boolean }).b = true; c.play('bow'); } });
  const nod = outcomeOf(r, 'nod'), bow = outcomeOf(r, 'bow');
  assert.deepEqual([nod.length, nod[0].status, nod[0].how], [1, 'busy', 'dropped']);
  assert.deepEqual([bow.length, bow[0].status, bow[0].how], [1, 'busy', 'timeout']);
  assert.ok(bow[0].waitedMs! >= 4000, 'the newer one is counted from its own arrival');
  assert.equal(activeIds(r).size, 0);
});

test('Gene: stop or a cancelled reply, another conversation, asleep, not on screen: each void wait answers busy and is never played late', { timeout: 300_000 }, async () => {
  const r = await run(12, (t, c) => {
    const once = (key: string, at: number, fn: () => void) => { const bag = c as never as Record<string, boolean>; if (t >= at && !bag[key]) { bag[key] = true; fn(); } };
    c.force(t < 8);
    once('a1', 1, () => c.play('nod')); once('a2', 1.5, () => c.motions.speechBeatsReleased('cancelled'));
    once('b1', 2, () => c.play('shake')); once('b2', 2.5, () => { c.view = { ...c.view, token: 'other-conversation' }; c.env.view = c.view; c.motions.setMood(c.view); });
    once('c1', 3, () => c.play('tilt')); once('c2', 3.5, () => { c.env.asleep = true; }); once('c3', 3.7, () => { c.env.asleep = false; });
    once('d1', 4, () => c.play('bow')); once('d2', 4.5, () => c.motions.notShown());
    once('e1', 5, () => c.play('lean')); once('e2', 5.5, () => c.motions.attach(null));
  });
  for (const [id, voidAt] of [['nod', 1.5], ['shake', 2.5], ['tilt', 3.5], ['bow', 4.5], ['lean', 5.5]] as const) {
    const answers = outcomeOf(r, id);
    assert.equal(answers.length, 1, `${id}: answered once`);
    assert.deepEqual([answers[0].status, answers[0].how], ['busy', 'dropped'], id);
    assert.ok(Math.abs(answers[0].at - 1_000_000 - voidAt * 1000) < 150, `${id}: answered the moment it was voided (${answers[0].at - 1_000_000} ms), not later by a replacement or the timeout`);
  }
  assert.equal(activeIds(r).size, 0, 'nothing was played later, after the show was over at 8 s');
  assert.equal(r.pending, false);
});

test('Gene: other busy reasons do not wait (a touch answers busy at once), and a show alone does not hold the arms', { timeout: 300_000 }, async () => {
  const r = await run(4, (t, c) => { c.force(true); c.env.pat = t >= 0.5; if (t >= 1 && !(c as never as { h?: boolean }).h) { (c as never as { h: boolean }).h = true; c.play('nod'); c.play('two-hand-heart'); } });
  const nod = outcomeOf(r, 'nod'), heart = outcomeOf(r, 'two-hand-heart');
  assert.deepEqual([nod[0].status, nod[0].how, nod[0].detail], ['busy', undefined, '你正在摸她或喂她']);
  assert.deepEqual([heart[0].status, heart[0].how], ['busy', undefined]);
  assert.ok(nod[0].at - 1_000_000 < 1_300, 'answered at once, no waiting');
});

test('Gene: five rounds of show and nod: every cue answered once, no wait left over', { timeout: 300_000 }, async () => {
  const r = await run(5 * 7, (t, c) => { const round = Math.floor(t / 7), local = t - round * 7; const bag = c as never as Record<string, boolean>;
    if (local >= 0.5 && !bag[`s${round}`]) { bag[`s${round}`] = true; c.shy(); }
    if (local >= 1 && !bag[`n${round}`]) { bag[`n${round}`] = true; c.play('nod'); } });
  const nods = outcomeOf(r, 'nod');
  assert.equal(nods.length, 5);
  assert.ok(nods.every(o => o.status === 'played' && o.how === 'waited'));
  assert.equal(new Set(nods.map(o => o.cueId)).size, 5);
  assert.equal(r.pending, false);
  assert.ok(DEG > 0);
});

test('Gene: a reply that ends normally (ended, or one sentence\'s pause) does not void a waiting action; it plays when the show is over', { timeout: 300_000 }, async () => {
  const r = await run(9, (t, c) => { c.force(t < 4);
    const bag = c as never as Record<string, boolean>, once = (key: string, at: number, fn: () => void) => { if (t >= at && !bag[key]) { bag[key] = true; fn(); } };
    once('a', 1, () => c.play('nod')); once('b', 2, () => { c.motions.speechBeatsReleased('ended'); c.motions.speechBeatsReleased('line'); }); });
  const nod = outcomeOf(r, 'nod');
  assert.deepEqual([nod.length, nod[0].status, nod[0].how], [1, 'played', 'waited']);
});

// ---- the answer and the journal (closed words) -------------------------------------------------------------------------------
test('the stage\'s answer carries only a known word and a bounded number; the journal keeps them for played and busy only', () => {
  const base = { cueId: 'c1', status: 'played', missing: [], detail: '' };
  assert.deepEqual(readHerActionOutcome({ ...base, how: 'waited', waitedMs: 2300.4 }), { ...base, how: 'waited', waitedMs: 2300 });
  assert.deepEqual(readHerActionOutcome({ ...base, how: 'with-show', waitedMs: 5 }), { ...base, how: 'with-show' }, 'no wait to tell');
  assert.deepEqual(readHerActionOutcome({ ...base, how: 'waited', waitedMs: 9e9 })?.waitedMs, 60_000);
  assert.deepEqual(readHerActionOutcome({ ...base, how: '她说的话 hello', waitedMs: 5 }), base, 'a word outside the list is dropped');
  const entry = (answer: 'played' | 'busy' | 'failed', how: unknown, waitedMs?: number) => buildJournalEntry({ type: 'her-gesture', characterId: 'gene', gesture: 'nod', answer, waited: false, how, waitedMs }, 1) as Extract<JournalEntry, { type: 'her-gesture' }>;
  assert.deepEqual([entry('played', 'waited', 2300).how, entry('played', 'waited', 2300).waitedMs], ['waited', 2300]);
  assert.deepEqual([entry('busy', 'timeout', 4001).how, entry('busy', 'dropped', 10).how], ['timeout', 'dropped']);
  assert.equal(entry('played', 'with-show').how, 'with-show');
  assert.equal(entry('failed', 'waited', 5).how, undefined, 'only played or busy');
  assert.equal(entry('played', 'free text about the chat', 5).how, undefined, 'a word outside the list is dropped');
  assert.equal(entry('played', undefined).how, undefined, 'direct: nothing written');
  const tr = (s: string, ...v: readonly unknown[]) => s.replace(/\{(\d)\}/g, (_, i) => String(v[Number(i)] ?? ''));
  assert.match(describeJournalEntry(entry('played', 'waited', 2300), tr), /等演出结束后开始的，2300 毫秒/);
  assert.match(describeJournalEntry(entry('played', 'with-show'), tr), /和演出同时开始的/);
  assert.match(describeJournalEntry(entry('busy', 'timeout', 4001), tr), /等了最久也没轮到，没做，4001 毫秒/);
  const built = buildJournalEntry(herGestureInput('gene', 'nod', 'played', false, undefined, { how: 'waited', waitedMs: 1200 }), 1) as Extract<JournalEntry, { type: 'her-gesture' }>;
  assert.deepEqual([built.how, built.waitedMs], ['waited', 1200]);
});

test('her small action: the stage\'s how and wait reach the journal line with the answer', async () => {
  const lines: unknown[][] = [];
  const host = new ChatActionHost({ modelPath: () => 'm', read: async () => null, journal: (...line) => { lines.push(line); },
    play: async () => ({ status: 'played', missing: [], detail: '', how: 'waited', waitedMs: 1800 }), speaking: () => false, now: () => 30_000 });
  host.request('nod');
  await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(lines[0], ['nod', 'played', false, undefined, { how: 'waited', waitedMs: 1800 }]);
  const busy = new ChatActionHost({ modelPath: () => 'm', read: async () => null, journal: (...line) => { lines.push(line); },
    play: async () => ({ status: 'busy', missing: [], detail: '正在预览别的动作', how: 'timeout', waitedMs: 4010 }), speaking: () => false, now: () => 90_000 });
  busy.request('nod');
  await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(lines[1], ['nod', 'busy', false, 'show', { how: 'timeout', waitedMs: 4010 }]);
});
