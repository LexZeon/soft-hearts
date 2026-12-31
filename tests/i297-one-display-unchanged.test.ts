// I-297 step 2: with one display, or the 「三人同框」 switch off,
// everything on stage is exactly as before step 2. The same scripted run (enter, two more come out, bodies reported, pushes against the edge,
// the display's metrics change, a click, one sent back, leave and come back with the standing choice) through the real stage
// (tests/helpers/stage-world.ts); what each window got and where everyone stood is compared with what main gave before step 2
// (tests/fixtures/i297-one-display-golden.json, written once on 84bbdf06d with I297_WRITE_GOLDEN=1;
// written anew 2026-12-25: whoever comes out stands beside the others as you see them, docs/claude/2026-12-25-stand-side-by-side.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stageWorld, ONE_DISPLAY, flush, type StageWindow, type StageWorldOptions } from './helpers/stage-world';
import { UNBOUND_EVENTS, UNBOUND_REQUESTS, type UnboundScene } from '../shared/unbound/scene';
import { UNBOUND_STAGE_EVENTS, UNBOUND_STAGE_REQUESTS, type StageBody, type StageView } from '../shared/unbound/company';

const GOLDEN = path.join(import.meta.dirname, 'fixtures', 'i297-one-display-golden.json');
const r = (n: number) => Math.round(n * 1e6) / 1e6;
const body = (over: Partial<StageBody> = {}): StageBody => ({ xM: 0, depthM: 8, radiusM: 0.25, heightM: 1.6, faceM: 1.47, dipM: 0, vxM: 0, vdM: 0, pulled: false, closing: false, free: true, ...over });

async function run(options: StageWorldOptions): Promise<unknown[]> {
  const w = stageWorld(options), out: unknown[] = [];
  const sceneOf = async (win: StageWindow) => {
    const s = await w.call(UNBOUND_REQUESTS.getScene, win) as UnboundScene;
    return { window: s.world.window, workArea: s.world.workArea, x: r(s.world.placement.xM), d: r(s.world.placement.depthM), eye: r(s.world.eyeHeightM), start: s.start ? { across: r(s.start.across), size: r(s.start.size) } : null };
  };
  const viewOf = (win: StageWindow) => {
    const v = win.of(UNBOUND_STAGE_EVENTS.stage).at(-1) as StageView | undefined;
    return v ? { present: v.present, self: v.self, focus: v.focus ?? null, leave: v.leave ?? false, others: v.others.map(o => [o.id, r(o.xM), r(o.depthM)]) } : null;
  };
  const main = await w.enter();
  out.push(['main', await sceneOf(main)]);
  const a = await w.bringOut('vrm-a', 1.7), b = await w.bringOut('pmx-b', 1.5);
  out.push(['a', await sceneOf(a)], ['b', await sceneOf(b)], ['keys', w.stage.keys()]);
  await w.call(UNBOUND_STAGE_REQUESTS.body, main, body({ xM: -1, depthM: 9 }));
  await w.call(UNBOUND_STAGE_REQUESTS.body, a, body({ xM: 0.2, depthM: 6, heightM: 1.7, goal: { xM: 1.1, depthM: 8 } }));
  await w.call(UNBOUND_STAGE_REQUESTS.body, b, body({ xM: 1.2, depthM: 8, heightM: 1.5 }));
  out.push(['views', [main, a, b].map(viewOf)], ['stack', w.stage.world.stack], ['raised', w.raised.length]);
  await w.call(UNBOUND_STAGE_REQUESTS.body, a, { ...body({ xM: 0.6, depthM: 6.5, heightM: 1.7 }), arrived: true }); // her step aside ended: her last place
  for (const win of [main, a, b]) { await w.call(UNBOUND_REQUESTS.edge, win, 1); await w.call(UNBOUND_REQUESTS.edge, win, -1); }
  await flush();
  out.push(['after-push', await sceneOf(main), await sceneOf(a), await sceneOf(b)]);
  if (options.displays) { w.setDisplays(options.displays); await flush(); out.push(['after-metrics', await sceneOf(main), await sceneOf(a), await sceneOf(b)]); }
  await w.call(UNBOUND_REQUESTS.touch, a, { part: 'head', side: null });
  out.push(['focus', [main, a, b].map(viewOf)]);
  await w.host.company.set('pmx-b', false); await flush();
  out.push(['b-back', viewOf(b), viewOf(main), w.stage.keys()]);
  await w.call(UNBOUND_STAGE_REQUESTS.left, b); await flush();
  out.push(['b-gone', w.stage.keys(), [main, a].map(viewOf)]);
  w.host.speaking(true);
  out.push(['mouth', [main, a].map(win => win.of(UNBOUND_EVENTS.speaking))]);
  w.host.exit(); await flush();
  out.push(['left', w.stage.keys(), w.windows.every(win => win.destroyed)]);
  const main2 = await w.enter();
  const a2 = await w.ready(1.7);
  out.push(['again', await sceneOf(main2), await sceneOf(a2), w.stage.keys()]);
  out.push(['bounds', w.windows.map(win => win.bounds)]);
  w.host.exit(); await flush(); w.host.quit();
  return out;
}

const cases: Record<string, () => StageWorldOptions> = {
  'one display, no ids (as before I-297)': () => ({}),
  'one display, no ids, place files': () => ({ placeDir: fs.mkdtempSync(path.join(os.tmpdir(), 'i297-one-')) }),
  'one display with its id, the cursor on it, place files': () => ({ displays: [{ id: 7, ...ONE_DISPLAY }], cursor: () => 7, placeDir: fs.mkdtempSync(path.join(os.tmpdir(), 'i297-one-')) }),
};

test('one display: the scripted stage run gives exactly what it gave before step 2', async () => {
  const got: Record<string, unknown> = {};
  for (const [name, options] of Object.entries(cases)) {
    const made = options();
    try { got[name] = JSON.parse(JSON.stringify(await run(made))); } finally { if (made.placeDir) fs.rmSync(made.placeDir, { recursive: true, force: true }); }
  }
  if (process.env.I297_WRITE_GOLDEN === '1') { fs.writeFileSync(GOLDEN, `${JSON.stringify(got, null, 1)}\n`); return; }
  const golden = JSON.parse(fs.readFileSync(GOLDEN, 'utf8')) as Record<string, unknown>;
  for (const name of Object.keys(cases)) assert.deepEqual(got[name], golden[name], name);
});
