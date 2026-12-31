// 2026-12-25 (docs/claude/2026-12-25-stand-side-by-side.md): being asked aside is a walk, through the real frame loop: the public Gene twice, each her own
// UnboundFigure and stage page, the real coordinator (StageWorld, Standings) between them, reports and views delayed like IPC. One ended up right in front of the
// other: she walks aside with a start and a stop, at 60 and 30 fps, never jumps, never fades, and then stands. Busy: she does not start.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { StagePage } from '../src/unbound/company/stage-page';
import { StageWorld } from '../electron/unbound/company/stage-world';
import { Standings } from '../electron/unbound/company/standing';
import { UNITS_PER_M } from '../src/unbound/figure';
import { BodyHit } from '../src/unbound/body-hit';
import { UNBOUND_BODY_DEFAULTS, type UnboundScene } from '../shared/unbound/scene';
import type { StageBody, StageView } from '../shared/unbound/company';
import { INVOLVEMENT_KINDS, type OwnInvolvement } from '../shared/unbound/company/extra-pace';
import { outlineOf, airBetween } from '../shared/unbound/company/side-by-side';
import { geneFigure } from './helpers/unbound-gene';
import { userWorld } from './helpers/unbound-arrival';

const OWN_NONE = Object.fromEntries(INVOLVEMENT_KINDS.filter(kind => kind !== 'focused').map(kind => [kind, false])) as unknown as OwnInvolvement;
const IPC_MS = 12, IDS = ['a', 'b'] as const;
/** You drag `b` somewhere from `from` to `to` seconds, while the first `speaking` seconds she is saying something (nothing walks her aside then). */
interface Drag { speaking: number; from: number; to: number; at: { x: number; z: number } }
async function run(fps: number, seconds: number, busy = false, drag?: Drag) {
  let pulled = false, speaking = busy;
  let askedAtRelease = false;
  const world = userWorld({ xM: 0.5, depthM: 3.2 }), scene = { world } as UnboundScene;
  const at = { a: { xM: 0.5, depthM: 3.2 }, b: { xM: 0.42, depthM: 2.3 } };
  const figs = { a: await geneFigure(at.a), b: await geneFigure(at.b) };
  let now = 0, walks = 0;
  const queue: { at: number; run: () => void }[] = [], later = (go: () => void) => queue.push({ at: now + IPC_MS, run: go });
  const pages = {} as Record<'a' | 'b', StagePage>, her = { a: { placement: at.a, heightM: null, halfWidthShare: null, outlineM: null, byUser: false, stood: 1 }, b: { placement: at.b, heightM: null, halfWidthShare: null, outlineM: null, byUser: false, stood: 2 } };
  const coordinator: StageWorld = new StageWorld({ ids: () => [...IDS], send: (id, view: StageView) => later(() => pages[id as 'a']!.receive(view, now)), raise: () => {}, placement: () => null, leaving: () => false, clock: () => now, stand: id => standings.askOf(id) });
  const standings: Standings = new Standings({ keys: () => [...IDS], her: id => her[id as 'a'], world: () => world, body: id => coordinator.reported(id), display: () => undefined, first: id => id === 'a', held: () => false, ask: id => { walks++; coordinator.tellOne(id); }, clock: () => now });
  const lastBody = {} as Record<string, StageBody>;
  for (const id of IDS) {
    const { figure } = figs[id], hit = new BodyHit(); hit.measure(figure.mesh);
    pages[id] = new StagePage({
      api: { stageBody: async (body: StageBody) => { later(() => { lastBody[id] = body; if (!coordinator.report(id, body)) return; if ((body as { arrived?: boolean }).arrived) { her[id] = { ...her[id], placement: { xM: body.xM, depthM: body.depthM }, stood: 3 }; standings.done(id); } else standings.look(); }); }, stageLeft: async () => {}, onStage: () => () => {}, companyGuard: async () => {}, stageFrames: async () => {} },
      figure: () => figure, scene: () => scene, faceM: () => figure.heightM * 0.92, dipM: () => 0, closing: () => false, pulled: () => id === 'b' && pulled, occupied: () => id === 'b' && pulled, unitsPerM: UNITS_PER_M, outline: x => hit.halfAcross(x), involvement: () => ({ ...OWN_NONE, speaking: id === 'b' && speaking }),
    });
  }
  coordinator.changed();
  const dt = 1 / fps, roots: { x: number; z: number }[][] = [[], []];
  for (let f = 0; f < fps * seconds; f++) {
    now += dt * 1000;
    if (drag) {
      const sec = f / fps;
      speaking = sec < drag.speaking;
      if (sec >= drag.from && sec < drag.to) { pulled = true; figs.b.figure.followTo(drag.at); }
      else if (pulled) { // you let go: that is her place now, and yours
        pulled = false; const r = figs.b.figure.rootM; askedAtRelease = !!standings.askOf('b');
        her.b = { ...her.b, placement: { xM: r.x, depthM: -r.z }, byUser: true, stood: 3 };
      }
    }
    for (const id of IDS) pages[id].frame(now);
    for (const id of IDS) figs[id].figure.frame(dt);
    for (const item of queue.splice(0).filter(q => { if (q.at <= now) return true; queue.push(q); return false; })) item.run();
    IDS.forEach((id, i) => { const r = figs[id].figure.rootM; roots[i]!.push({ x: r.x, z: r.z }); });
    if (f % 8 === 0) await new Promise(resolve => setImmediate(resolve));
  }
  const steps = roots.map(list => list.slice(1).map((p, i) => ({ x: p.x - list[i]!.x, z: p.z - list[i]!.z })));
  const len = (v: { x: number; z: number }) => Math.hypot(v.x, v.z) * 100, all = steps.flat();
  const surprise = Math.max(...steps.flatMap(list => list.slice(1).map((s, i) => len({ x: s.x - list[i]!.x, z: s.z - list[i]!.z }))));
  const outline = (id: 'a' | 'b') => outlineOf(world, lastBody[id]!)!;
  const b = figs.b.figure.rootM, off = drag ? Math.hypot(b.x - drag.at.x, b.z - drag.at.z) : 0;
  const out = { asked: askedAtRelease, off, walks, step: Math.max(...all.map(len)), surprise, moved: roots.map(list => Math.hypot(list.at(-1)!.x - list[0]!.x, list.at(-1)!.z - list[0]!.z)), air: airBetween(outline('a'), outline('b')), half: lastBody.a!.halfM, lastSecond: Math.max(...steps.flatMap(list => list.slice(-fps * 3).map(len))) };
  for (const id of IDS) { figs[id].figure.dispose(); figs[id].fixture.close(); }
  return out;
}
for (const fps of [60, 30]) test(`right in front of the other: she walks aside once, with a start and a stop, and stands (${fps} fps)`, async () => {
  const r = await run(fps, 14);
  console.log(`[stand side by side] ${fps} fps: largest step ${r.step.toFixed(2)} cm, largest unexpected step ${r.surprise.toFixed(3)} cm, moved ${r.moved.map(m => m.toFixed(2))} m, air ${(r.air * 100).toFixed(1)}% of the width, half outline ${r.half?.toFixed(3)} m`);
  assert.equal(r.walks, 1);
  assert.ok(r.moved[0]! < 0.02 && r.moved[1]! > 0.2, `the later one walked: ${r.moved}`);
  assert.ok(r.air > 0.01, `air between them now: ${r.air}`);
  assert.ok(r.half! > 0.1 && r.half! < 0.3, `her outline is measured: ${r.half}`);
  assert.ok(r.step <= UNBOUND_BODY_DEFAULTS.walkSpeedMps * 160 / fps, `no jump: ${r.step} cm`);
  assert.ok(r.surprise < 1, `smooth: ${r.surprise} cm`);
  assert.ok(r.lastSecond < 0.05, 'and then she stands');
});
test('you drag her while an ask to walk aside still waits: where you let her go is hers', async () => {
  const r = await run(30, 16, false, { speaking: 9, from: 4, to: 7, at: { x: -0.55, z: -2.3 } });
  assert.ok(r.asked, 'the ask was still waiting when you let go');
  assert.ok(r.off < 0.15, `she walked off again: ${r.off.toFixed(2)} m from where you took her`);
});
test('she is saying something: nothing walks her aside', async () => { const r = await run(30, 6, true); assert.ok(Math.max(...r.moved) < 0.02, JSON.stringify(r)); });
test('her outline is what is drawn: within 3% of her farthest vertex, standing', async () => {
  const { figure, fixture } = await geneFigure({ xM: 0.3, depthM: 3 }), hit = new BodyHit(), v = new Vector3();
  hit.measure(figure.mesh); for (let i = 0; i < 40; i++) figure.frame(1 / 60);
  const root = figure.rootM.x * UNITS_PER_M, count = figure.mesh.geometry.attributes.position!.count;
  let far = 0; for (let i = 0; i < count; i++) far = Math.max(far, Math.abs(figure.mesh.getVertexPosition(i, v).applyMatrix4(figure.mesh.matrixWorld).x - root));
  assert.ok(Math.abs(hit.halfAcross(root) / far - 1) < 0.03, `${hit.halfAcross(root)} of ${far}`);
  figure.dispose(); fixture.close();
});
