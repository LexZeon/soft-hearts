// Gait.toCome after a stop on one foot (DeepSeek c582 §3, docs/claude/2026-12-14-i192-arrival-after-gait.md): toCome is "how far the gait will
// still move her hips on its own". Two things it got wrong, both checked here against what really happens in the frame loop:
//  A. a single stance within reach of the goal holds her root where it is (updateRoot caps its speed at 0), so the way to the goal is never
//     walked: toCome stayed at that way (5.5 mm) for good. Only the coast of her speed is still to come.
//  B. the hips' forward offset (the COM correction on one foot) goes back to 0 when the other foot is down; that move was not counted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Gait, type GaitBody } from '../src/unbound/gait';

const GENE: GaitBody = { home: [{ x: 0.07, z: -0.013 }, { x: -0.068, z: -0.013 }], ankleHeight: 0.106, legLength: 0.733, hipHeight: 0.839,
  foot: { heel: 0.036, toe: 0.121, halfWidth: 0.036 }, toe: { forward: 0.121, drop: 0.106 } };
const mm = (m: number) => `${(m * 1000).toFixed(2)} mm`;

test('A: after she stops on one foot, nothing is left to come (it was 5.5 mm for good)', () => {
  for (const hz of [60, 30]) for (const brisk of [false, true]) for (const goal of [{ x: 0, z: 0.55 }, { x: 0.2, z: 0.5 }]) {
    const g = new Gait(GENE, { x: 0, z: 0, heading: 0 });
    g.setKnobs({ speedMps: 0.8, stepLengthM: 0.3, brisk }); g.setFacingPoint({ x: 0, z: 10 }); g.setGoal(goal.x, goal.z); g.setStance('left');
    for (let i = 0; i <= 20 * hz; i++) g.step(i ? 1 / hz : 0);
    const c = g.toCome, tag = `${hz} fps ${brisk ? 'brisk' : 'plain'} goal ${goal.x},${goal.z}`;
    assert.ok(!g.moving && !g.stepping && g.stance === 'holding', `${tag}: she stands on one foot, still`);
    assert.ok(Math.abs(c.forward) < 1e-4, `${tag}: forward ${mm(c.forward)}`);
    assert.ok(Math.abs(c.lateral) < 1e-3, `${tag}: lateral ${mm(c.lateral)}`);
  }
});

test('A: while her root coasts to a stop on one foot, toCome is the coast, not the way to the goal', () => {
  for (const hz of [60, 30]) {
    const g = new Gait(GENE, { x: 0, z: 0, heading: 0 });
    g.setKnobs({ speedMps: 0.8, stepLengthM: 0.3 }); g.setFacingPoint({ x: 0, z: 10 }); g.setGoal(0, 0.55); g.setStance('left');
    const frames: { stance: string; z: number; forward: number }[] = [];
    for (let i = 0; i <= 12 * hz; i++) { g.step(i ? 1 / hz : 0); frames.push({ stance: g.stance, z: g.rootState.z, forward: g.toCome.forward }); }
    const end = frames[frames.length - 1].z;
    let checked = 0;
    for (const f of frames) if (f.stance !== 'both') { checked++; assert.ok(Math.abs(f.forward - (end - f.z)) < 1e-3, `${hz} fps: toCome ${mm(f.forward)} against what she moves ${mm(end - f.z)}`); }
    assert.ok(checked > 3 * hz, `${hz} fps: frames on one foot were checked (${checked})`);
  }
});

test('B: the hips\' forward offset on one foot, which goes back when the other foot is down, is counted', () => {
  for (const hz of [60, 30]) {
    const g = new Gait(GENE, { x: 0, z: 0, heading: 0 });
    g.setKnobs({ speedMps: 0.8, stepLengthM: 0.3 }); g.setFacingPoint({ x: 0, z: 10 }); g.setStance('left');
    const frames: { stance: string; hip: number; forward: number }[] = [];
    for (let i = 0; i <= 30 * hz; i++) {
      const f = g.footStates[0]; g.setCom({ x: f.x + 0.03, z: f.z + 0.04 }); // her weight 4 cm ahead of the support foot: the correction leans her hips
      if (i > 12 * hz) g.setStance('both');
      g.step(i ? 1 / hz : 0);
      frames.push({ stance: g.stance, hip: g.rootState.z + g.pelvis.forward, forward: g.toCome.forward });
    }
    const end = frames[frames.length - 1].hip;
    const back = frames.filter(f => f.stance === 'both' && Math.abs(end - f.hip) > 0.005);
    assert.ok(back.length > 0.1 * hz, `${hz} fps: her hips come back more than 5 mm after the other foot is down (${back.length} frames)`);
    for (const f of back) assert.ok(Math.abs(f.forward - (end - f.hip)) < 2e-3, `${hz} fps: toCome ${mm(f.forward)} against what her hips move ${mm(end - f.hip)}`);
  }
});

test('the way to the goal still counts while she stands on both feet, and a raised foot goes down first when the goal is far', () => {
  for (const hz of [60, 30]) {
    const g = new Gait(GENE, { x: 0, z: 0, heading: 0 });
    g.setKnobs({ speedMps: 0.8, stepLengthM: 0.3 }); g.setFacingPoint({ x: 0, z: 10 }); g.setStance('left'); g.setGoal(0, 0);
    for (let i = 0; i <= 10 * hz; i++) g.step(i ? 1 / hz : 0);
    assert.equal(g.stance, 'holding', 'on one foot, at her goal');
    g.setGoal(0, 0.5);
    g.step(1 / hz);
    assert.ok(Math.abs(g.toCome.forward - 0.5) < 0.02, `${hz} fps: a goal 0.5 m ahead is counted although she still stands on one foot (${mm(g.toCome.forward)})`);
  }
});

test('C: while her raised foot comes back down (the stance is on its way to both), toCome counts the way her root walks once it is down', () => {
  for (const hz of [60, 30]) for (const gz of [0.02, 0.012]) {
    const g = new Gait(GENE, { x: 0, z: 0, heading: 0 });
    g.setKnobs({ speedMps: 0.8, stepLengthM: 0.3 }); g.setFacingPoint({ x: 0, z: 10 }); g.setStance('left'); g.setGoal(0, 0);
    for (let i = 0; i <= 10 * hz; i++) g.step(i ? 1 / hz : 0);
    assert.equal(g.stance, 'holding', 'on one foot, at her goal');
    g.setGoal(0, gz); g.setStance('both'); // the goal is inside the single-stance reach: only the foot going down brings the root there
    const frames: { stance: string; z: number; forward: number }[] = [];
    for (let i = 0; i <= 8 * hz; i++) { g.step(1 / hz); frames.push({ stance: g.stance, z: g.rootState.z, forward: g.toCome.forward }); }
    const end = frames[frames.length - 1].z;
    assert.ok(Math.abs(end - gz) < 1e-3, `${hz} fps: she ends at her goal (${mm(end)})`);
    const lowering = frames.filter(f => f.stance === 'lowering' || f.stance === 'lifting');
    assert.ok(lowering.length > 0.2 * hz, `${hz} fps: frames while the foot goes down were seen (${lowering.length})`);
    for (const f of frames) assert.ok(Math.abs(f.forward - (end - f.z)) < 1.5e-3, `${hz} fps goal ${gz} ${f.stance}: toCome ${mm(f.forward)} against what her root moves ${mm(end - f.z)}`);
  }
});

test('D: a request that goes back to both feet while the other foot is still coming up: the way to the goal counts at once', () => {
  for (const hz of [60, 30]) {
    const g = new Gait(GENE, { x: 0, z: 0, heading: 0 });
    g.setKnobs({ speedMps: 0.8, stepLengthM: 0.3 }); g.setFacingPoint({ x: 0, z: 10 }); g.setGoal(0, 0.02); g.setStance('left');
    const frames: { stance: string; z: number; forward: number }[] = []; let changed = -1;
    for (let i = 0; i <= 12 * hz; i++) {
      if (changed < 0 && g.stance === 'lifting') { g.setStance('both'); changed = i; } // changed her mind while the foot is on its way up
      g.step(i ? 1 / hz : 0); frames.push({ stance: g.stance, z: g.rootState.z, forward: g.toCome.forward });
    }
    const end = frames[frames.length - 1].z;
    assert.ok(frames.some(f => f.stance === 'lifting') && Math.abs(end - 0.02) < 1e-3, `${hz} fps: she lifted, then came down, and stands at her goal (${mm(end)})`);
    assert.ok(changed > 0, `${hz} fps: the foot was coming up`);
    for (const f of frames.slice(changed)) assert.ok(Math.abs(f.forward - (end - f.z)) < 1.5e-3, `${hz} fps ${f.stance}: toCome ${mm(f.forward)} against what her root moves ${mm(end - f.z)}`);
  }
});
