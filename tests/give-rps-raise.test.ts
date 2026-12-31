// 2026-12-14 (DeepSeek C-552 一.1, docs/claude/2026-12-14-codex-c520-t820.md): on the bundled Gene with her right index (or middle) root
// renamed in memory, the engine's reach cannot carry the offer or the game on her right hand. Before: the snack and its click target sat on
// her hanging right hand and a click counted as taken; the game's state said her hand was up while it hung. Now both use her left hand, which
// really rises, and the click target is on it; with both wrists renamed the offer is refused and the game says her arms are down.
// Real companion-window frame loop (tests/helpers/high-five-run.ts) at 60 and 30 fps. Read only: no model file is touched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from 'three';
import { runHighFive } from './helpers/high-five-run';
import type { GeneEdit } from './helpers/unbound-gene';

const DEG = 180 / Math.PI;
// ui-zh-ok: MMD bone names inside the model file, not interface text
const renamed = (...names: string[]): GeneEdit => d => { for (const b of d.bones) if (names.includes(b.name)) b.name = `renamed-${names.indexOf(b.name)}`; };

/** Per frame: her raised hand, the offer's click target and the left wrist on the window, the left upper arm's world rotation. */
async function run(scene: 'give' | 'rps', fps: number, edit: GeneEdit) {
  const frames: { t: number; up: number; anchor: { x: number; y: number } | null; wrist: { x: number; y: number } | null; arm: Quaternion | null; rps: { arm: boolean; side: string | null } | null }[] = [];
  const result = await runHighFive('gene', fps, scene, { edit, probe: (games, t, camera, figure) => {
    const bone = (name: string) => figure.mesh.skeleton.bones.find(b => b.name === name) ?? null;
    const wrist = bone('左手首'), upper = bone('左腕'); // ui-zh-ok: MMD bone names inside the model file, not interface text
    const p = wrist ? wrist.getWorldPosition(new Vector3()).project(camera) : null;
    frames.push({ t, up: figure.handsUp, anchor: games.giveAnchor(camera, 420, 640), wrist: p ? { x: (p.x + 1) / 2 * 420, y: (1 - p.y) / 2 * 640 } : null,
      arm: upper ? upper.getWorldQuaternion(new Quaternion()) : null, rps: games.rpsState() as never });
  } });
  let step = 0;
  for (let i = 1; i < frames.length; i++) if (frames[i].arm && frames[i - 1].arm) step = Math.max(step, frames[i].arm!.angleTo(frames[i - 1].arm!) * DEG);
  return { result, frames, step };
}

for (const fps of [60, 30]) for (const [label, names] of [['index', ['右人指１']], ['middle', ['右中指１']]] as const) {
  test(`${fps} fps, right ${label} root renamed: the offer is held out with her left hand, the click target on it`, { timeout: 300_000 }, async () => {
    const { result, frames, step } = await run('give', fps, renamed(...names));
    assert.equal(result.started, true);
    const shown = frames.filter(f => f.anchor);
    assert.ok(shown.length > fps, 'the click target shows');
    assert.ok(Math.max(...frames.map(f => f.up)) > 0.95, 'her hand rises');
    for (const f of shown) {
      // The snack (and so its target) shows from early in the reach, as with her right hand (GIVE_MOTION.appearUntil): her hand is on its way.
      assert.ok(f.up > 0.25, `t=${f.t}: her hand is on its way up (${f.up.toFixed(2)}) while the target shows`);
      assert.ok(Math.hypot(f.anchor!.x - f.wrist!.x, f.anchor!.y - f.wrist!.y) < 40, `t=${f.t}: the target is at her left hand`);
    }
    assert.deepEqual(result.outcomes, ['taken']);
    // The arm eases up and back like the high five's left hand (R29: no jump): the largest per-frame turn of her left upper arm.
    if (process.env.GIVE_RPS_REPORT === '1') console.log(`give ${label} ${fps} fps: largest left upper-arm step ${step.toFixed(2)}°, target–wrist ≤ ${Math.max(...shown.map(f => Math.hypot(f.anchor!.x - f.wrist!.x, f.anchor!.y - f.wrist!.y))).toFixed(1)} px`);
    assert.ok(step < (fps === 60 ? 1.5 : 3), `largest step ${step.toFixed(2)}°`);
  });
  test(`${fps} fps, right ${label} root renamed: rock-paper-scissors raises her left hand and says so`, { timeout: 300_000 }, async () => {
    const { frames, step } = await run('rps', fps, renamed(...names));
    const playing = frames.filter(f => f.rps);
    assert.ok(playing.every(f => f.rps!.arm && f.rps!.side === 'left'), 'the state names the hand that is up');
    assert.ok(Math.max(...frames.map(f => f.up)) > 0.95, 'her left hand rises');
    if (process.env.GIVE_RPS_REPORT === '1') console.log(`rps ${label} ${fps} fps: largest left upper-arm step ${step.toFixed(2)}°`);
    assert.ok(step < (fps === 60 ? 2 : 4), `largest step ${step.toFixed(2)}°`);
  });
}

test('both wrists renamed: the offer is refused (no target, nothing taken); the game goes on with her arms down and says so', { timeout: 300_000 }, async () => {
  const give = await run('give', 60, renamed('右手首', '左手首'));
  assert.equal(give.result.started, false);
  assert.ok(give.frames.every(f => !f.anchor && f.up < 1e-3));
  assert.deepEqual(give.result.outcomes, []);
  const rps = await run('rps', 60, renamed('右手首', '左手首'));
  assert.ok(rps.frames.every(f => f.up < 1e-3));
  assert.ok(rps.frames.filter(f => f.rps).every(f => !f.rps!.arm && f.rps!.side === null));
});
