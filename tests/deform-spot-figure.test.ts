/**
 * The pulled piece on her real frame loop (src/unbound/figure.ts + figure-soft.ts), with the companion's own pull input and the window's gates,
 * at 60 and 30 frames a second, and full-screen's input:
 *  - the same hand, the tool off and on: every report to the host, every call on her body layer, every bone and morph of every frame the same;
 *  - the soft part goes first and the bones come after: how far hand and skin are apart with it and without, and how the drawn spot steps
 *    (R29's measure), printed;
 *  - one touch is one layer's: what it takes the jelly does not kick, what it does not take the jelly has as before;
 *  - a tap (never a pull, nothing told) dents and rings back, on a VRM too; let go, cancelled, refused: nothing stays held.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PerspectiveCamera, Vector3 } from 'three';
import { defaultDeformSettings } from '../shared/stage/deform-settings';
import { normalizeModelPhysicsSettings } from '../shared/stage/model-physics';
import type { PullReport } from '../shared/stage';
import { findSoftParts } from '../src/stage/deform/find';
import { skinnedPoint } from '../src/stage/deform/spot/skin-pick';
import type { SpotTool } from '../src/stage/deform/spot/spot-tool';
import type { SoftLayer } from '../src/stage/deform/soft-layer';
import { PetPull } from '../src/mood/pet-pull'; // no-pet-ok: the input class and its file keep their names
import { UnboundFigure } from '../src/unbound/figure';
import { UnboundPull, type UnboundPullFigure } from '../src/unbound/pull-input';
import { WindowPull, type WindowPullMood } from '../src/unbound/window-mode/window-pull';
import { windowGene, type WindowGene } from './helpers/unbound-window';
import { syntheticStandardBody } from './helpers/unbound-vrm';

const TOUCH = { enabled: true, strength: 1 };
const ON = { ...defaultDeformSettings(), enabled: true, tools: { ...defaultDeformSettings().tools, spot: { ...defaultDeformSettings().tools.spot, enabled: true } } };
const settings = (deform: unknown, touchSoft = TOUCH) => normalizeModelPhysicsSettings({ touchSoft, ...(deform ? { deform } : {}) });
interface Soft { layer: SoftLayer | null; jelly: { softLayer: { touchState(): { touching: boolean; held: number | null } } | null } | null; pull: unknown }
const softOf = (figure: unknown) => (figure as { soft: Soft }).soft;
const toolOf = (figure: unknown) => softOf(figure).layer?.tools.find(tool => tool.name === 'spot') as SpotTool | undefined;
const smooth = (x: number) => { const v = Math.min(1, Math.max(0, x)); return v * v * (3 - 2 * v); };
const BASE = { D: 50, O: 50, E: 50, N: 50, C: 50 };
const MOOD: WindowPullMood = { snapshot: { values: { ...BASE } as never, intensity: { playful: 50 } }, parameters: { baseline: { ...BASE } as never }, fatigue: { phase: 'awake', A: 0 } };
const PLACES: Record<string, (g: WindowGene) => { x: number; y: number }> = {
  thigh: g => g.between('右足', '右ひざ', 0.35),
  body: g => g.between('上半身', '上半身2', 0.9), sleeve: g => g.between('右腕', '右ひじ', 0.8), hair: g => { const p = g.screenOf('頭'), q = g.screenOf('右横髪1_3'); return { x: q.x, y: (p.y + q.y) / 2 }; },
};

/** One run: pressed at 1 s, dragged over 0.5 s, let go at 2.6 s. */
async function run(fps: number, deform: unknown, place: keyof typeof PLACES, how: 'pull' | 'tap' = 'pull') {
  const g = await windowGene(), reports: PullReport[] = [], calls: string[] = [], captured = new Set<number>();
  const pull = new WindowPull({ figure: () => g.figure, view: g.view, shown: () => true, mood: () => MOOD, handBusy: () => false });
  const surface = { setPointerCapture: (id: number) => { captured.add(id); }, hasPointerCapture: (id: number) => captured.has(id), releasePointerCapture: (id: number) => { captured.delete(id); } };
  const say = <T>(name: string, value: T): T => { calls.push(`${name} ${JSON.stringify(value)}`); return value; };
  const stage = { pullHit: (x: number, y: number) => pull.hit(x, y), pullStart: (hit: never) => say('start', pull.start(hit)), pullTo: (x: number, y: number) => { say('to', [x, y]); pull.to(x, y); }, pullEnd: () => { say('end', 0); pull.end(); },
    pullStillAllowed: (group: never) => pull.stillAllowed(group), pullMood: () => pull.mood(), setPullStance: (s: { compliance: number; pace: number } | null) => { say('stance', s); pull.setStance(s); },
    softPress: (hit: never, x: number, y: number) => { taken = pull.softPress(hit, x, y); }, softHand: (x: number, y: number) => pull.softHand(x, y), softLetGo: () => pull.softLetGo() };
  let clock = 0, taken = false, lastTick = 0, from = { x: 0, y: 0 };
  const input = new PetPull(surface as unknown as HTMLElement, { stage, send: report => reports.push(report) }, () => clock); // no-pet-ok: the input class keeps its name
  const bones: number[][] = [], morphs: number[][] = [], gaps: { t: number; bones: number; skin: number }[] = [], drawn: Vector3[] = [], carried: Vector3[] = [], jelly: string[] = [];
  try {
    g.figure.configureJelly(settings(deform));
    const width = findSoftParts(g.fixture.mesh)!.parts.head.part!.frame.size;
    let px = { x: 0, y: 0 }, materials = 0, dent = 0;
    for (let frame = 0; frame <= fps * 5; frame++) {
      const t = frame / fps; clock = t * 1000;
      if (frame === fps) { px = from = PLACES[place](g); assert.equal(input.press(1, from), true, 'the press is on her'); }
      if (how === 'pull' && t > 1 && t < 2.6) { px = { x: from.x + 70 * smooth((t - 1) / 0.5), y: from.y + 8 * smooth((t - 1) / 0.5) }; input.move(px); }
      if (frame === Math.round((how === 'pull' ? 2.6 : 1.1) * fps)) input.release();
      if (clock - lastTick >= 100) { input.tick(); lastTick = clock; }
      g.frame(frame ? 1 / fps : 0);
      g.fixture.mesh.updateMatrixWorld(true);
      bones.push(g.fixture.mesh.skeleton.bones.flatMap(b => [...b.matrixWorld.elements]));
      morphs.push([...g.fixture.mesh.morphTargetInfluences ?? []]);
      jelly.push(JSON.stringify(softOf(g.figure).jelly?.softLayer?.touchState() ?? null));
      const tool = toolOf(g.figure), hold = tool?.shown()[0];
      materials = Math.max(materials, g.figure.softState?.materials ?? 0); dent = Math.max(dent, tool?.state().pressed ?? 0);
      if (tool && hold?.at && taken && t > 1) {
        const at = skinnedPoint(g.fixture.mesh, hold.at, new Vector3()), now = at.clone().addScaledVector(tool.uniforms.shDeformSpotMove.value[0], hold.share);
        const depth = at.clone().applyMatrix4(g.camera.matrixWorldInverse).z, hand = new Vector3(px.x / g.view().width * 2 - 1, 1 - px.y / g.view().height * 2, 0.5).unproject(g.camera).applyMatrix4(g.camera.matrixWorldInverse);
        hand.multiplyScalar(depth / hand.z).applyMatrix4(g.camera.matrixWorld);
        if (how === 'pull' && t < 2.6) gaps.push({ t: t - 1, bones: at.distanceTo(hand) / width, skin: now.distanceTo(hand) / width });
        drawn.push(now.divideScalar(width)); carried.push(at.divideScalar(width));
      }
    }
    return { reports, calls, bones, morphs, gaps, drawn, carried, jelly, taken, width, materials, dent, state: g.figure.softState, held: softOf(g.figure).pull };
  } finally { g.close(); }
}
const same = (a: Awaited<ReturnType<typeof run>>, b: Awaited<ReturnType<typeof run>>) => {
  assert.deepEqual(b.reports, a.reports, 'every report to the host'); assert.deepEqual(b.calls, a.calls, 'every call on her body layer');
  a.bones.forEach((frame, i) => assert.ok(frame.every((v, k) => v === b.bones[i][k]), `frame ${i}: a bone differs`)); assert.deepEqual(b.morphs, a.morphs);
};
const steps = (list: readonly Vector3[]) => list.slice(1).map((p, i) => p.distanceTo(list[i]));
const surprise = (list: readonly Vector3[]) => Math.max(...list.slice(2).map((p, i) => p.clone().sub(list[i + 1]).distanceTo(list[i + 1].clone().sub(list[i]))));

for (const fps of [60, 30]) {
  test(`Gene, ${fps} fps: pulled, off and on: every report, every call, every bone the same; the skin goes first, the bones after; no jump`, async t => {
    for (const place of ['body', 'sleeve'] as const) {
      const off = await run(fps, null, place), on = await run(fps, ON, place);
      same(off, on);
      assert.equal(on.reports.filter(r => r.ended !== 'holding').length, 1, 'and there was a real pull'); assert.ok(on.calls.some(c => c.startsWith('start true')));
      assert.equal(on.taken, true); assert.ok(on.materials > 0 && on.state!.materials === 0 && !on.state!.showing && on.held === null, 'let go, nothing stays');
      assert.equal(off.state, null);
      const part = (from: number, to: number, key: 'bones' | 'skin') => { const list = on.gaps.filter(s => s.t >= from && s.t < to); return list.reduce((sum, s) => sum + s[key], 0) / list.length; };
      const pct = (v: number) => (v * 100).toFixed(1);
      const first = on.gaps.find(s => s.t > 0.2)!;
      t.diagnostic(`${place} ${fps} fps: hand and skin apart, of a head width (without → with): first 0.15 s ${pct(part(0, 0.15, 'bones'))} → ${pct(part(0, 0.15, 'skin'))}; at 0.2 s ${pct(first.bones)} → ${pct(first.skin)}; held (after 1.2 s) ${pct(part(1.2, 1.6, 'bones'))} → ${pct(part(1.2, 1.6, 'skin'))}`);
      const a = steps(on.carried), b = steps(on.drawn);
      t.diagnostic(`${place} ${fps} fps: the spot's largest step (bones → drawn) ${pct(Math.max(...a))} → ${pct(Math.max(...b))}% of a head width, unexpected ${pct(surprise(on.carried))} → ${pct(surprise(on.drawn))}%`);
      assert.ok(part(0, 0.15, 'skin') < part(0, 0.15, 'bones') && part(1.2, 1.6, 'skin') < part(1.2, 1.6, 'bones'), 'nearer the hand with it');
      assert.ok(Math.max(...b) < Math.max(...a) + (fps === 60 ? 0.03 : 0.055), 'no frame jumps'); assert.ok(surprise(on.drawn) < (fps === 60 ? 0.025 : 0.045));
      const limit = 0.06 * 1.3 * (1 + 1e-6);
      on.drawn.forEach((p, i) => assert.ok(p.distanceTo(on.carried[i]) <= limit));
    }
  });
}

test('one touch is one layer\'s: what it took the jelly does not kick or hold; what it did not take (hair physics moves) is the jelly\'s as before', async () => {
  const touched = (r: Awaited<ReturnType<typeof run>>) => r.jelly.some(s => s.includes('"touching":true'));
  const offBody = await run(30, null, 'thigh'), onBody = await run(30, ON, 'thigh');
  assert.equal(touched(offBody), true, 'without it, the jelly dents there'); assert.equal(touched(onBody), false, 'with it, only one of them');
  const offHair = await run(30, null, 'hair'), onHair = await run(30, ON, 'hair');
  assert.equal(onHair.taken, false, 'a lock physics moves is left to its bones'); same(offHair, onHair); assert.deepEqual(onHair.jelly, offHair.jelly); assert.equal(onHair.materials, 0);
});

test('a tap on Gene: never a pull, nothing told, nothing of her moves but the drawn dent; by the touch strength, none when that switch is off', async () => {
  const off = await run(60, null, 'sleeve', 'tap'), on = await run(60, ON, 'sleeve', 'tap');
  same(off, on); assert.deepEqual(on.reports, []); assert.deepEqual(on.calls, []);
  assert.equal(on.taken, true); assert.ok(on.dent > 0.8); assert.equal(on.state!.showing, false); assert.equal(on.state!.materials, 0); assert.equal(on.held, null);
});

/** A figure with the layer on, pressed at a place on the page. */
async function one() {
  const standard = await syntheticStandardBody('1.0', new Uint8Array(await readFile('assets/bundled/one/one.vrm'))), figure = new UnboundFigure(standard.mesh, { xM: 0, depthM: 0 });
  figure.configureJelly(settings(ON));
  const camera = new PerspectiveCamera(32, 0.7, 0.1, 3000);
  const frame = (n: number, each: (i: number) => void = () => {}) => { for (let i = 0; i < n; i++) { each(i); figure.frame(1 / 60); standard.present(1 / 60); } };
  frame(30);
  const at = standard.model.bone('upperBody2')!.getWorldPosition(new Vector3()), head = findSoftParts(standard.mesh)!.parts.head.part!.frame.size;
  camera.position.copy(at).add(new Vector3(0, 0, 25)); camera.lookAt(at); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  const view = { camera, width: 700, height: 1000 };
  const screen = (slot: 'upperBody2' | 'elbowLeft' | 'wristLeft' | 'armLeft') => { const p = standard.model.bone(slot)!.getWorldPosition(new Vector3()).project(camera); return { x: (p.x + 1) / 2 * view.width, y: (1 - p.y) / 2 * view.height }; };
  return { standard, figure, view, frame, screen, head, close: () => { figure.dispose(); standard.dispose(); } };
}

test('One (a VRM): a tap on her sleeve dents and rings back, dragged it goes with the hand, on her own meshes; the strength knob and its switch count', async t => {
  const o = await one();
  try {
    const a = o.screen('armLeft'), b = o.screen('elbowLeft'), at = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const dent = (touch: typeof TOUCH) => { o.figure.configureJelly(settings(ON, touch)); assert.equal(o.figure.softPress(o.view, at.x, at.y), true); let most = 0; o.frame(8, () => { most = Math.max(most, toolOf(o.figure)!.state().pressed); }); o.figure.softLetGo(); o.frame(150, () => { most = Math.max(most, toolOf(o.figure)!.state().pressed); }); assert.equal(o.figure.softState!.showing, false); return most; };
    const full = dent(TOUCH), half = dent({ enabled: true, strength: 0.5 }), none = dent({ enabled: false, strength: 1 });
    assert.ok(full > 0.8 && Math.abs(half - full / 2) < 0.05 && none === 0, `${full} ${half} ${none}`);
    o.figure.configureJelly(settings(ON));
    assert.equal(o.figure.softPress(o.view, at.x, at.y), true);
    o.frame(40, i => o.figure.softHand(o.view, at.x + i, at.y));
    const state = o.figure.softState!;
    t.diagnostic(`One: pulled ${(state.tools.spot.pulled * 100).toFixed(0)}% of ${(state.tools.spot.limit * 100).toFixed(1)}% of a head width, ${state.materials} materials (surface and outline), found in ${state.tools.spot.pressMs.toFixed(1)} ms`);
    assert.ok(state.tools.spot.pulled > 0.9 && state.materials >= 2 && state.unsupported === 0);
    o.figure.softLetGo(); o.frame(150);
    assert.equal(o.figure.softState!.materials, 0);
    // Hidden while held: gone, and the hand that is still down has nothing.
    o.figure.softPress(o.view, at.x, at.y); o.frame(20, i => o.figure.softHand(o.view, at.x + 2 * i, at.y));
    o.figure.hidePhysics(); o.frame(20, i => o.figure.softHand(o.view, at.x + 40 + i, at.y)); assert.equal(toolOf(o.figure)!.state().pulled, 0);
    // A pull let go by the body layer lets the piece go too.
    o.figure.softLetGo(); assert.equal(o.figure.softPress(o.view, at.x, at.y), true); o.frame(10); o.figure.pullEnd(); o.frame(2); assert.equal(toolOf(o.figure)!.state().held, 0);
  } finally { o.close(); }
});

test('full-screen: the press, the hand and the let-go reach the soft half; what she is told is the same with it and without it; a wheel takes no piece', async () => {
  const script = async (soft: boolean) => {
    const messages: unknown[] = [], calls: string[] = []; let clock = 0;
    const figure: UnboundPullFigure = { pullHit: () => ({ part: 'torso', side: null, group: 'torso', heightPx: 400 }), pullStart: () => { calls.push('start'); return true; }, pullTo: () => {}, pullEnd: () => { calls.push('end'); }, setPullStance: () => {}, pullShownM: () => ({ x: 0, z: 0 }),
      rootM: { x: 0, z: -8 }, followTo: () => {}, holdStance: () => {}, heightM: 1.5, report: { steps: 0 },
      ...(soft ? { softPress: (_v: unknown, x: number, y: number) => { calls.push(`press ${x},${y}`); return true; }, softHand: (_v: unknown, x: number, y: number) => { calls.push(`hand ${x},${y}`); }, softLetGo: () => { calls.push('let go'); } } : {}) };
    let accept = true;
    const pulls = new UnboundPull({ figure: () => figure, view: () => ({ camera: new PerspectiveCamera(), width: 1600, height: 1000 }), eligible: () => true, send: async m => { messages.push(m); return m.phase === 'start' ? { accepted: accept, stance: null, sleepy: 0 } as never : undefined; }, clampX: x => x, clampDepth: d => d, clock: () => clock });
    const flush = () => new Promise(resolve => setTimeout(resolve, 0));
    pulls.down(800, 300); clock += 60; pulls.up(); // a click: a tap
    pulls.down(800, 300); pulls.move(803, 300); pulls.move(900, 300); clock += 100; pulls.frame(); await flush(); clock += 100; pulls.frame(); pulls.move(930, 320); clock += 100; pulls.up();
    accept = false; pulls.down(800, 300); pulls.move(900, 300); await flush(); pulls.move(950, 300);
    accept = true; pulls.wheel(800, 300, -100); await flush(); pulls.move(400, 300); clock += 5000; pulls.frame(); pulls.cancel();
    return { messages, calls };
  };
  const without = await script(false), withIt = await script(true);
  assert.deepEqual(withIt.messages, without.messages);
  assert.deepEqual(withIt.calls.filter(c => c === 'start' || c === 'end'), without.calls);
  const soft = withIt.calls.filter(c => /press|hand|let go/.test(c));
  assert.deepEqual(soft.filter(c => c.startsWith('press')), ['press 800,300', 'press 800,300', 'press 800,300'], 'one for each press of the mouse, none for the wheel');
  assert.ok(soft.includes('hand 803,300') && soft.includes('hand 930,320'), 'from the first pixel on');
  const refused = soft.lastIndexOf('press 800,300');
  assert.equal(soft.indexOf('let go', refused) > refused && !soft.slice(soft.indexOf('let go', refused)).some(c => c.startsWith('hand')), true, 'refused (asleep): let go, the hand has nothing more; the wheel neither');
  assert.equal(soft.at(-1), 'let go');
});

test('the window\'s gates: only a hit this window made on the figure shown, awake, her hand free; nothing else reaches the soft half', () => {
  const calls: string[] = [], make = () => ({ pullHit: () => ({ part: 'hand', side: 'left', group: 'arm', bone: 0, heightPx: 400, point: new Vector3() }), pullStart: () => true, pullTo() {}, pullEnd() {}, setPullStance() {}, holdStance() {}, pullEngaged: false,
    softPress: () => { calls.push('press'); return true; }, softHand: () => { calls.push('hand'); }, softLetGo: () => { calls.push('let go'); } }) as never;
  const state = { figure: make(), shown: true, mood: MOOD, handBusy: false };
  const pull = new WindowPull({ figure: () => state.figure, view: () => ({ camera: new PerspectiveCamera(), width: 1, height: 1 }), shown: () => state.shown, mood: () => state.mood, handBusy: () => state.handBusy });
  const hit = pull.hit(1, 1)!;
  assert.equal(pull.softPress(hit, 1, 1), true); assert.deepEqual(calls, ['press']);
  for (const [name, change] of [['made up', () => pull.softPress({ ...hit }, 1, 1)], ['hidden', () => { state.shown = false; return pull.softPress(hit, 1, 1); }], ['asleep', () => { state.shown = true; state.mood = { ...MOOD, fatigue: { phase: 'asleep', A: 1 } }; return pull.softPress(hit, 1, 1); }],
    ['her hand is held', () => { state.mood = MOOD; state.handBusy = true; return pull.softPress(hit, 1, 1); }], ['another figure', () => { state.handBusy = false; state.figure = make(); return pull.softPress(hit, 1, 1); }]] as [string, () => boolean][]) assert.equal(change(), false, name);
  assert.deepEqual(calls, ['press']);
});
