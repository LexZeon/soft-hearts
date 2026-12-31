// 几样同时想要她时谁先（shared/stage/who-first.ts，docs/claude/2026-12-24-twelve-together.md）：一对会撞的一条。
import test from 'node:test';
import assert from 'node:assert/strict';
import { moodLooksAway, moodRoom, realLookMay, stolenLookHeld, type MoodNeighbours } from '../shared/stage';
import { RealLook, USUAL_LOOKER, type LookInput } from '../shared/behaviors/real-looking';
import { MOOD_SHOW_KNOBS } from '../shared/mood';
import { withRealLook } from '../src/unbound/her/real-looking';
import { WindowFace, type WindowFaceEnv, type WindowFaceFrame } from '../src/unbound/window-mode/window-face';
import { setMoodShowOn } from '../src/unbound/window-mode/window-mood-show';
import { cardOf } from '../scripts/dev/i263-hurt/scenes';
import { sceneView, type SceneName } from './helpers/mood-show-scene';
import { caughtRun, seeded } from './helpers/window-caught-run';
import { syntheticRig } from './helpers/window-face-fixture';

const input = (over: Partial<LookInput> = {}): LookInput => ({ dt: 1 / 10, may: 'all', seen: [], pointer: null, youKnown: false, onHer: false, temper: USUAL_LOOKER, ...over });
const kinds = (over: Partial<LookInput>) => { const look = new RealLook(seeded(3)), seen = new Set<string>(); for (let k = 0; k < 6000; k++) { const { kind } = look.frame(input(over)); if (kind) seen.add(kind); } return [...seen]; };

test('偷看你 对 真的看过去：偷看归 caught-looking 时，真的看过去自己一次也不偷看', () => {
  assert.ok(kinds({}).includes('peek'), '只开真的看过去：照那条分支，会偷看');
  assert.deepEqual(kinds({ noPeek: true }), []);
});

test('安静相处 对 真的看过去：只听你点名的，不自己东张西望', () => {
  for (const may of ['all', 'said', 'none'] as const) assert.equal(realLookMay(may, false), may);
  assert.equal(realLookMay('all', true), 'said'); assert.equal(realLookMay('none', true), 'none');
  assert.deepEqual(kinds({ may: realLookMay('all', true), seen: [{ id: 'window:1', kind: 'window', at: { x: 2, y: 0.4 } }] }), []);
});

test('安静相处 对 偷看你：说好安静时不偷看（"偶尔看你"归安静相处）', async () => {
  const usual = await caughtRun('Gene', 30, { seconds: 8 });
  assert.ok(usual.of('peek').length > 0, '平时会偷看');
  const quiet = await caughtRun('Gene', 30, { seconds: 8, view: base => ({ ...base, beside: { since: 0 } }) as never });
  assert.equal(quiet.shots.every(s => s.beat === 'idle'), true);
});

test('真的看过去 对 偷看你：她正看着别处时偷看不插进来', () => {
  assert.equal(stolenLookHeld(false, undefined), false); assert.equal(stolenLookHeld(false, null), false);
  assert.equal(stolenLookHeld(false, 'opened'), true); assert.equal(stolenLookHeld(true, null), true);
});

// 心情看得见是底色：别的都在它上面，它按顺序让（docs/claude/2026-12-24-twelve-into-main.md）。
const NOTHING: MoodNeighbours = { touched: false, showing: false, speaking: false, walking: false, attending: false };
test('心情 对 别的：碰她 > 她正演着、玩着、贴着你、偷看你、在歌里 > 说话 > 走路 > 听你 > 没有别的', () => {
  const room = (over: Partial<MoodNeighbours>) => moodRoom({ ...NOTHING, ...over });
  assert.equal(room({}), 'none'); assert.equal(room({ over: {} }), 'none');
  assert.equal(room({ attending: true }), 'listening'); assert.equal(room({ over: { listening: true } }), 'listening');
  assert.equal(room({ walking: true, attending: true, over: { listening: true } }), 'walking');
  assert.equal(room({ speaking: true, walking: true, attending: true }), 'speaking');
  for (const over of [{ game: true }, { close: true }, { stolen: true }, { song: true }, { lookingAt: 'peek' }, { lookingAt: 'aside' }]) assert.equal(room({ speaking: true, walking: true, over }), 'shown', JSON.stringify(over));
  assert.equal(room({ showing: true, speaking: true }), 'shown');
  assert.equal(room({ over: { lookingAt: 'opened' } }), 'none', '看一眼窗口：身子和脸上的心情还在，只是眼睛归那一眼');
  assert.equal(room({ touched: true, showing: true, speaking: true, over: { game: true, stolen: true } }), 'touched');
  const y = MOOD_SHOW_KNOBS.yields; // 越当下，心情留得越少
  assert.ok(y.touched.body < y.none.body && y.shown.body < y.none.body && y.speaking.body < y.none.body && y.touched.face <= y.shown.face && y.shown.face < y.none.face);
});

test('心情 对 她的眼睛：说好了安静、偷看你、真的看着哪里时，心情自己不看别处', () => {
  assert.equal(moodLooksAway(false, undefined), true); assert.equal(moodLooksAway(false, { lookingAt: null, game: true }), true);
  assert.equal(moodLooksAway(true, undefined), false); assert.equal(moodLooksAway(false, { stolen: true }), false); assert.equal(moodLooksAway(false, { lookingAt: 'opened' }), false);
});

const RIG = { slots: { a: 1, smileEyes: 2, mouthSmile: 3, sad: 4, angry: 14, jitome: 5, browUp: 6, surprise: 7, blink: 8, shy: 9, mouthPucker: 10, o: 11, u: 12 }, morphNames: ['口角下げ'] };
/** Her face in one mood; `run` plays seconds and gives the frames. */
function inMood(scene: SceneName) {
  const face = new WindowFace(), view = sceneView(cardOf('gene'), scene, 'who-first');
  face.attach(syntheticRig(RIG)); face.setMood(view);
  return { face, quiet: () => face.setMood({ ...view, beside: { since: 0 } } as never),
    run: (seconds: number, extra: Partial<WindowFaceEnv> = {}) => { const out: WindowFaceFrame[] = [];
      for (let i = 0; i < Math.round(seconds * 30); i++) out.push(face.frame(1 / 30, { shown: true, adjusting: false, voiced: false, speaking: false, ...extra })); return out; } };
}
/** What her mood asks of her head and body, degrees down; and how far it sends her eyes. */
const bowed = (her: ReturnType<typeof inMood>) => { const n = her.face.moodShow.state!.now; return n.pitch + n.neckPitch + n.torsoPitch; };
const away = (her: ReturnType<typeof inMood>) => { const n = her.face.moodShow.state?.now; return n ? Math.hypot(n.eyeYaw, n.eyePitch) : 0; };
test('心情 对 游戏、抵额头、偷看、歌：低着的头让出一半，完了一步步回来，中间不跳', () => {
  setMoodShowOn(true);
  try {
    for (const over of [{ game: true }, { close: true }, { stolen: true }, { song: true }]) {
      const her = inMood('sad'), twin = inMood('sad'), share = (seconds: number, extra: Partial<WindowFaceEnv>) => { let a = 0, b = 0, step = 0, was = bowed(her);
        for (let i = 0; i < seconds * 30; i++) { her.run(1 / 30, extra); twin.run(1 / 30); const now = bowed(her); step = Math.max(step, Math.abs(now - was) * 30); was = now; if (i > 60) { a += now; b += bowed(twin); } } return { share: a / b, step }; };
      her.run(6); twin.run(6);
      const during = share(8, { over }), after = share(8, {});
      assert.ok(during.share < 0.65 && during.share > 0.3, `${JSON.stringify(over)}: 留 ${during.share.toFixed(2)}`);
      assert.ok(after.share > 0.95, `回来 ${after.share.toFixed(2)}`);
      assert.ok(during.step < 60 && after.step < 60, `${during.step.toFixed(0)}、${after.step.toFixed(0)}°/s`);
    }
  } finally { setMoodShowOn(false); }
});

test('心情 对 安静相处、真的看过去：她想念你时会望远处；说好了安静、或正看着哪里，眼神归那一边', () => {
  setMoodShowOn(true);
  try {
    const farthest = (extra: Partial<WindowFaceEnv>, quiet = false) => { const her = inMood('longing'); if (quiet) her.quiet(); let far = 0; for (let i = 0; i < 40 * 30; i++) { her.run(1 / 30, extra); far = Math.max(far, away(her)); } return far; };
    assert.ok(farthest({}) > 3, `平时望过远处 ${farthest({}).toFixed(1)}`); assert.ok(farthest({ over: { lookingAt: 'opened' } }) < 0.01); assert.ok(farthest({}, true) < 0.01);
  } finally { setMoodShowOn(false); }
});

test('真的看过去 对 心情：看过去那一眼头跟着眼睛照它自己的来，按它的分量一点点换过去；委屈的样子不让', () => {
  setMoodShowOn(true);
  try {
    const frame = inMood('sad').run(9).at(-1)!, look = (weight: number, recenter?: number) => withRealLook(frame, { weight, aim: { yaw: 0.3, pitch: 0 }, recenter, torso: 0, torsoShown: 0, kind: null } as never).gazeRecenter!;
    const own = frame.gazeRecenter!;
    assert.ok(own < 0.5); assert.equal(look(0, 0.9), own); assert.ok(Math.abs(look(0.5, 0.9) - (own + 0.9) / 2) < 1e-9); assert.ok(Math.abs(look(1, 0.9) - 0.9) < 1e-9);
    const { moodShow: _mood, ...hurt } = frame; assert.equal(withRealLook(hurt as never, { weight: 1, aim: { yaw: 0.3, pitch: 0 }, recenter: 0.9, torso: 0, torsoShown: 0, kind: null } as never).gazeRecenter, own);
    // 没有自己那一眼的分量（头照常跟）：她正看着哪里时，心情让头照平时那样跟着眼睛。
    const her = inMood('sad'); her.run(9); assert.ok(her.run(4, { over: { lookingAt: 'opened' } }).at(-1)!.gazeRecenter! > 0.85);
  } finally { setMoodShowOn(false); }
});

test('小窗真的一帧帧走：偷看你、玩着、在歌里时，难过的低头都让出来（接线在 window-liveliness.ts）', async () => {
  setMoodShowOn(true);
  try {
    const sad = sceneView(cardOf('gene'), 'sad', 'who-first'), share = async (plan: object, when: (beat: string) => boolean) => { let sum = 0, n = 0, step = 0, was: number | null = null;
      await caughtRun('Gene', 30, { on: false, seconds: 14, view: base => ({ ...base, snapshot: sad.snapshot, parameters: sad.parameters, fatigue: sad.fatigue }), ...plan, each: (_t, beat, face) => { const p = face.moodShow.state?.now; if (!p) return; const now = p.pitch + p.neckPitch + p.torsoPitch;
        if (was !== null) step = Math.max(step, Math.abs(now - was) * 30); was = now; if (when(beat)) { sum += now; n++; } } });
      assert.ok(n > 30, `${n} 帧`); assert.ok(step < 60, `${step.toFixed(0)}°/s`); return sum / n; };
    const usual = await share({}, () => true); assert.ok(usual > 3, usual.toFixed(1));
    const env = { shown: true, adjusting: false, voiced: false, speaking: false };
    assert.ok(await share({ input: () => ({ env: { ...env, tasteBusy: true } }) }, () => true) < usual * 0.7, '玩着');
    assert.ok(await share({ input: () => ({ music: { face: {} } }) }, () => true) < usual * 0.7, '在歌里');
    assert.ok(await share({ on: true }, beat => beat === 'peek') < usual * 0.75, '偷看');
  } finally { setMoodShowOn(false); }
});
