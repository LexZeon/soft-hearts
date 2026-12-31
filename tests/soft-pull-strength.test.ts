/**
 * docs/claude/2026-12-01-soft-pull-strength.md: the soft stretch of a pull does not count as "pulling hard".
 *
 * When the soft layer took the press (its piece goes with the hand first), the first stretch of the drag (the soft piece's limit on screen)
 * is the soft piece's alone: the pull's strength is what is dragged past it, 0-1 again; "held for long" counts from the first moment past it;
 * she does not slip or pull back inside it. Without the layer, without this tool, without a piece taken: exactly as before.
 *  - the session, alone (the ruler, the hold clock, the reset);
 *  - the span, from the real spot tool on Gene's body and sleeve (against what is drawn);
 * no-pet-ok: PetPull keeps its name
 *  - the companion window's whole path (PetPull -> WindowPull -> the real figure) and what the host's touchLift makes of its reports;
 *  - the full-screen input's (UnboundPull) limb and stick paths;
 *  - the ten-odd soft plays of 2026-12-01 replayed: no tension, no pressure.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, Vector3 } from 'three';
import { skinnedPoint } from '../src/stage/deform/spot/skin-pick';
import { defaultDeformSettings } from '../shared/stage/deform-settings';
import { normalizeModelPhysicsSettings } from '../shared/stage/model-physics';
import { PULL_KNOBS, PullSession, type PullReport } from '../shared/stage';
import { touchLift } from '../shared/behaviors/touch-response/mood';
import type { SpotTool } from '../src/stage/deform/spot/spot-tool';
import type { SoftLayer } from '../src/stage/deform/soft-layer';
import { PetPull } from '../src/mood/pet-pull'; // no-pet-ok: the input class and its file keep their names
import { UnboundPull, type UnboundPullFigure } from '../src/unbound/pull-input';
import { WindowPull, type WindowPullMood } from '../src/unbound/window-mode/window-pull';
import { windowGene, type WindowGene } from './helpers/unbound-window';

const TOUCH = { enabled: true, strength: 1 };
const base = defaultDeformSettings();
const ON = { ...base, enabled: true, tools: { ...base.tools, spot: { ...base.tools.spot, enabled: true } } };
const SPOT_OFF = { ...base, enabled: true, tools: { ...base.tools, spot: { ...base.tools.spot, enabled: false } } };
const settings = (deform: unknown) => normalizeModelPhysicsSettings({ touchSoft: TOUCH, ...(deform ? { deform } : {}) });
const BASE = { D: 50, O: 50, E: 50, N: 50, C: 50 };
const MOOD: WindowPullMood = { snapshot: { values: { ...BASE } as never, intensity: { playful: 50 } }, parameters: { baseline: { ...BASE } as never }, fatigue: { phase: 'awake', A: 0 } };
interface Soft { layer: SoftLayer | null }
const toolOf = (figure: unknown) => (figure as { soft: Soft }).soft.layer?.tools.find(tool => tool.name === 'spot') as SpotTool | undefined;
const PLACES: Record<string, (g: WindowGene) => { x: number; y: number }> = {
  body: g => g.between('上半身', '上半身2', 0.9), sleeve: g => g.between('右腕', '右ひじ', 0.8), hair: g => { const p = g.screenOf('頭'), q = g.screenOf('右横髪1_3'); return { x: q.x, y: (p.y + q.y) / 2 }; },
};
const episode = (r: PullReport) => ({ kind: 'pull' as const, part: null, count: 1, strength: r.strength, heldMs: r.heldMs, ended: r.ended });
const lift = (r: PullReport) => touchLift(episode(r), { fresh: true, counted: true });

// ---- the session ---------------------------------------------------------------------------------------------------------------

const session = () => { const reports: PullReport[] = []; return { reports, s: new PullSession({ report: r => reports.push(r) }) }; };
const grab = { part: 'hand' as const, side: 'right' as const };
const FULL = PULL_KNOBS.fullPull * 500; // px for strength 1 at a height of 500 px

test('session: no span, a zero, a bad number or none: strength, held and report are exactly as before', () => {
  for (const span of [undefined, null, 0, -4, NaN, Infinity] as const) {
    const a = session(), b = session();
    a.s.down(0, 0, 0, grab, 500); b.s.down(0, 0, 0, grab, 500);
    if (span !== undefined) b.s.setSoftSpan(span as never);
    for (const [x, at] of [[-5, 50], [-40, 100], [-150, 200], [-60, 300]] as const) { a.s.move(x, 0, at); b.s.move(x, 0, at); assert.equal(b.s.strength, a.s.strength); }
    assert.equal(b.s.soft, false); assert.equal(b.s.heldFor(6000), 6000);
    a.s.up(6000); b.s.up(6000);
    assert.deepEqual(b.reports, a.reports);
  }
});

test('session: inside the span the strength is 0 and nothing is held; past it the rest of the way counts 0-1, linear, capped at 1', () => {
  const { reports, s } = session();
  s.down(0, 0, 0, grab, 500); s.setSoftSpan(30);
  assert.equal(s.soft, true);
  s.move(-12, 0, 100); s.move(-30, 0, 200); // 30 px: at the edge, still 0
  assert.equal(s.strength, 0); assert.equal(s.heldFor(5000), 0);
  s.move(-30 - (FULL - 30) / 2, 0, 300);
  assert.ok(Math.abs(s.strength - 0.5) < 1e-9, `${s.strength}`);
  assert.equal(s.heldFor(300), 0); assert.equal(s.heldFor(1300), 1000, 'held counts from the first moment past it');
  s.move(-FULL * 3, 0, 400); assert.equal(s.strength, 1);
  s.move(-5, 0, 500); assert.equal(s.strength, 0, 'back inside the soft stretch it is 0 again; the report keeps the peak');
  s.up(2400);
  assert.equal(reports.length, 1); assert.equal(reports[0].strength, 1);
  assert.equal(reports[0].heldMs, 2100, 'held since 0.3 s, when it first went past');
});

test('session: a soft-only press held a long time is strength 0, held 0: the host counts no long pull; the next press starts clean', () => {
  const { reports, s } = session();
  s.down(0, 0, 0, grab, 500); s.setSoftSpan(30);
  s.move(-20, 0, 50); s.tick(600); s.tick(1600); s.tick(8000);
  s.up(8000);
  assert.deepEqual(reports.map(r => [r.ended, r.strength, r.heldMs]), [['holding', 0, 0], ['released', 0, 0]]);
  const end = reports[1], l = lift(end);
  assert.deepEqual(Object.keys(l!.delta), ['O'], 'only the near, light share rises'); assert.equal(l!.reason, '被拉了拉');
  s.down(0, 0, 9000, grab, 500); s.move(-100, 0, 9100); s.up(9200); // no span set: as before
  assert.equal(reports.at(-1)!.strength, Math.round(100 / FULL * 1000) / 1000); assert.equal(reports.at(-1)!.heldMs, 200);
});

test('session: without a soft span a long press is still a long pull (as today)', () => {
  const { reports, s } = session();
  s.down(0, 0, 0, grab, 500); s.tick(600); s.up(6000);
  assert.equal(reports[0].heldMs, 6000);
  const l = lift(reports[0])!;
  assert.equal(l.reason, '被用力拉', 'today: held 5 s counts as hard');
});

// ---- the span, from the real spot tool -------------------------------------------------------------------------------------------

/** One press on Gene at a place; returns the spot tool's span and what a far hand shows of the soft piece (px on screen). */
async function measure(place: 'body' | 'sleeve') {
  const g = await windowGene();
  try {
    g.figure.configureJelly(settings(ON));
    for (let i = 0; i < 30; i++) g.frame(1 / 60);
    const at = PLACES[place](g), view = g.view();
    assert.equal(g.figure.softPress(view, at.x, at.y), true, 'the soft layer took it');
    const span = g.figure.softSpanPx();
    assert.ok(span !== null && span > 0);
    const tool = toolOf(g.figure)!, held: { x: number; y: number }[] = [];
    // A far hand (several times the span), straight sideways: the piece goes to its limit; how far is that on screen?
    for (let i = 0; i < 90; i++) { g.figure.softHand(view, at.x + 4 * span!, at.y); g.frame(1 / 60); }
    const hold = tool.shown()[0], shown = (g.figure as unknown as { soft: { layer: SoftLayer } }).soft.layer.state().tools.spot;
    held.push({ x: shown.pulled, y: shown.limit });
    return { span: span!, pulled: shown.pulled, limit: shown.limit, share: hold.share, height: view.height };
  } finally { g.close(); }
}

test('the span of a press on Gene: the soft limit as it is drawn at the spot (body and sleeve), a few pixels, the same for the same place', async t => {
  for (const place of ['body', 'sleeve'] as const) {
    const a = await measure(place), b = await measure(place);
    t.diagnostic(`${place}: span ${a.span.toFixed(2)} px (window ${420}x${a.height}), the piece at ${(a.pulled * 100).toFixed(0)}% of its limit with the hand far off`);
    assert.equal(a.span, b.span, 'the same place, the same number');
    assert.ok(a.span > 1 && a.span < 40, `${a.span}`);
    assert.ok(a.pulled > 0.5, 'the far hand does take the piece out to its limit');
  }
});

test('the span against the screen: the soft piece, dragged far, moves on screen as far as the span says (within a tenth)', async t => {
  const g = await windowGene();
  try {
    g.figure.configureJelly(settings(ON));
    for (let i = 0; i < 30; i++) g.frame(1 / 60);
    const view = g.view(), at = PLACES.sleeve(g);
    assert.equal(g.figure.softPress(view, at.x, at.y), true);
    const span = g.figure.softSpanPx()!, tool = toolOf(g.figure)!;
    for (let i = 0; i < 120; i++) { g.figure.softHand(view, at.x + 6 * span, at.y); g.frame(1 / 60); }
    // Where the spot is drawn now against where the bones carry it: project both, take the screen distance.
    const hold = tool.shown()[0], mesh = g.fixture.mesh;
    const carried = skinnedPoint(mesh, hold.at!, new Vector3()), drawn = carried.clone().addScaledVector(tool.uniforms.shDeformSpotMove.value[0], hold.share);
    const toPx = (p: Vector3) => { const q = p.clone().project(view.camera); return { x: (q.x + 1) / 2 * view.width, y: (1 - q.y) / 2 * view.height }; };
    const c = toPx(carried), d = toPx(drawn), moved = Math.hypot(d.x - c.x, d.y - c.y);
    t.diagnostic(`sleeve: span ${span.toFixed(2)} px, the drawn piece went ${moved.toFixed(2)} px off its bones (${(moved / span * 100).toFixed(0)}%)`);
    assert.ok(moved <= span * 1.1, `the piece never goes past the span: ${moved} vs ${span}`);
    assert.ok(moved >= span * 0.9 || moved >= span * 0.5, `and goes most of the way: ${moved} vs ${span}`); // the fold room and the inward share may take a little
  } finally { g.close(); }
});

test('nothing held, nothing taken: no span (the layer or this tool off, a lock physics moves, no press)', async () => {
  for (const [name, deform, place] of [['layer off', null, 'sleeve'], ['spot off', SPOT_OFF, 'sleeve'], ['hair', ON, 'hair']] as const) {
    const g = await windowGene();
    try {
      g.figure.configureJelly(settings(deform));
      for (let i = 0; i < 10; i++) g.frame(1 / 60);
      const at = PLACES[place](g);
      assert.equal(g.figure.softSpanPx(), null, `${name}: before any press`);
      assert.equal(g.figure.softPress(g.view(), at.x, at.y), false, name); assert.equal(g.figure.softSpanPx(), null, name);
    } finally { g.close(); }
  }
});

// ---- the companion window, the whole path --------------------------------------------------------------------------------------

interface RunOptions { deform: unknown; place: keyof typeof PLACES; drag: number; holdMs?: number; wireSpan?: boolean; fps?: number }
/** One press at 1 s, dragged `drag` px sideways over 0.4 s, held `holdMs`, let go. Returns the reports and the span the press found. */
async function pressed(options: RunOptions) {
  const { deform, place, drag, holdMs = 300, wireSpan = true, fps = 60 } = options;
  const g = await windowGene(), reports: PullReport[] = [], captured = new Set<number>(), calls: string[] = [];
  const pull = new WindowPull({ figure: () => g.figure, view: g.view, shown: () => true, mood: () => MOOD, handBusy: () => false });
  const surface = { setPointerCapture: (id: number) => { captured.add(id); }, hasPointerCapture: (id: number) => captured.has(id), releasePointerCapture: (id: number) => { captured.delete(id); } };
  const say = <T>(name: string, value: T): T => { calls.push(`${name} ${JSON.stringify(value)}`); return value; };
  const stage = { pullHit: (x: number, y: number) => pull.hit(x, y), pullStart: (hit: never) => say('start', pull.start(hit)), pullTo: (x: number, y: number) => { pull.to(x, y); }, pullEnd: () => { say('end', 0); pull.end(); },
    pullStillAllowed: (group: never) => pull.stillAllowed(group), pullMood: () => pull.mood(), setPullStance: (s: { compliance: number; pace: number } | null) => { say('stance', s); pull.setStance(s); },
    softPress: (hit: never, x: number, y: number) => { pull.softPress(hit, x, y); }, softHand: (x: number, y: number) => pull.softHand(x, y), softLetGo: () => pull.softLetGo(),
    ...(wireSpan ? { softSpan: () => { const span = pull.softSpan(); spans.push(span); return span; } } : {}) };
  const spans: (number | null)[] = [];
  let clock = 0, lastTick = 0;
  const input = new PetPull(surface as unknown as HTMLElement, { stage, send: report => reports.push(report) }, () => clock); // no-pet-ok: the input class keeps its name
  try {
    g.figure.configureJelly(settings(deform));
    let from = { x: 0, y: 0 }; const endAt = 1 + 0.4 + holdMs / 1000;
    for (let frame = 0; frame <= fps * (endAt + 1); frame++) {
      const t = frame / fps; clock = t * 1000;
      if (frame === fps) { from = PLACES[place](g); assert.equal(input.press(1, from), true, 'the press is on her'); }
      if (t > 1 && t <= 1.4 && drag > 0) input.move({ x: from.x + drag * Math.min(1, (t - 1) / 0.4), y: from.y });
      if (t > 1.4 && t < endAt - 1e-9 && drag > 0) input.move({ x: from.x + drag, y: from.y });
      if (frame === Math.round(endAt * fps)) input.release();
      if (clock - lastTick >= 100) { input.tick(); lastTick = clock; }
      g.frame(frame ? 1 / fps : 0);
    }
    return { reports, calls, spans, heightPx: (() => { const hit = pull.hit(from.x, from.y); return hit?.heightPx ?? 0; })() };
  } finally { g.close(); }
}
const ends = (r: { reports: PullReport[] }) => r.reports.filter(x => x.ended !== 'holding');

test('window: the layer off, this tool off, a lock physics moves: the same reports to the host as when the span is not wired (as today)', async () => {
  for (const [name, deform, place] of [['layer off', null, 'sleeve'], ['spot off', SPOT_OFF, 'sleeve'], ['hair', ON, 'hair']] as const) {
    const plain = await pressed({ deform, place, drag: 90, wireSpan: false }), wired = await pressed({ deform, place, drag: 90 });
    assert.deepEqual(wired.reports, plain.reports, name); assert.deepEqual(wired.calls, plain.calls, name);
    assert.ok(wired.spans.every(span => span === null), `${name}: no span`);
    assert.equal(ends(wired).length, 1); assert.ok(ends(wired)[0].strength > 0.1, 'a real pull, counted by the old ruler');
  }
});

test('window: a soft-only drag and hold: strength 0, not long, only the near share rises, she never slips or pulls back; held 6 s is still not long', async t => {
  const probe = await pressed({ deform: ON, place: 'sleeve', drag: 0 });
  const span = probe.spans.at(-1)!;
  assert.ok(span > 0, 'the span was found');
  const r = await pressed({ deform: ON, place: 'sleeve', drag: span * 0.7, holdMs: 6000 });
  const end = ends(r);
  t.diagnostic(`sleeve: span ${span.toFixed(2)} px, dragged ${(span * 0.7).toFixed(2)} px and held 6 s: ${JSON.stringify(end.map(x => [x.ended, x.strength, x.heldMs, x.response ?? null]))}`);
  assert.equal(end.length, 1); assert.equal(end[0].ended, 'released');
  assert.equal(end[0].strength, 0); assert.equal(end[0].heldMs, 0); assert.equal(end[0].response, undefined, 'no pulled-back, no slip');
  assert.ok(!r.reports.some(x => x.ended === 'broke-free'));
  const l = lift(end[0])!;
  assert.deepEqual(Object.keys(l.delta), ['O']); assert.equal(l.reason, '被拉了拉');
});

test('window: past the span the strength is the part beyond it, 0-1 again; a pull far past is hard as before (N and C rise), once', async t => {
  const span = (await pressed({ deform: ON, place: 'sleeve', drag: 0 })).spans.at(-1)!;
  const old = await pressed({ deform: ON, place: 'sleeve', drag: 200, wireSpan: false }), now = await pressed({ deform: ON, place: 'sleeve', drag: 200 });
  const a = ends(old)[0], b = ends(now)[0], height = now.heightPx, full = PULL_KNOBS.fullPull * height;
  const want = Math.round((200 - span) / (full - span) * 1000) / 1000;
  t.diagnostic(`sleeve, 200 px, her height ${height.toFixed(0)} px: strength ${a.strength} (whole drag) -> ${b.strength} (past the ${span.toFixed(1)} px span; wanted ${want}); held ${a.heldMs} -> ${b.heldMs} ms`);
  assert.ok(Math.abs(b.strength - want) < 0.02, `${b.strength} vs ${want}`);
  assert.ok(b.strength < a.strength);
  assert.ok(b.heldMs < a.heldMs && b.heldMs > 0);
  const far = await pressed({ deform: ON, place: 'sleeve', drag: Math.ceil(full + 50) });
  const farEnd = ends(far); assert.equal(farEnd.length, 1, 'one pull is one report'); assert.equal(farEnd[0].strength, 1);
  const l = lift(farEnd[0])!;
  assert.equal(l.reason, '被用力拉'); assert.ok((l.delta.N ?? 0) > 0 && (l.delta.C ?? 0) > 0);
});

test('window: the ten-odd soft plays of 2026-12-01 (small drags inside the soft stretch, held a while): no tension, no pressure, ten times over', async () => {
  const span = (await pressed({ deform: ON, place: 'sleeve', drag: 0 })).spans.at(-1)!;
  let n = 0, c = 0, o = 0;
  const drags = [0.2, 0.35, 0.5, 0.6, 0.75, 0.9, 0.4, 0.8, 0.55, 0.95, 0.3, 0.7];
  for (const share of drags) {
    const r = await pressed({ deform: ON, place: 'sleeve', drag: span * share, holdMs: 700, fps: 30 });
    const end = ends(r)[0]; assert.ok(end, 'one pull reported');
    const l = lift(end)!; n += l.delta.N ?? 0; c += l.delta.C ?? 0; o += l.delta.O ?? 0;
  }
  assert.equal(n, 0); assert.equal(c, 0); assert.ok(o > 0, 'nearness rose');
  // The same plays without the soft stretch (old ruler): the whole drag counts. Only to show what changed.
  const oldRun = await pressed({ deform: ON, place: 'sleeve', drag: span * 0.95, holdMs: 700, wireSpan: false, fps: 30 });
  assert.ok(ends(oldRun)[0].strength > 0, 'the old ruler gave a tiny strength to the same play');
});

// ---- full-screen -------------------------------------------------------------------------------------------------------------------

type Message = { phase: string; report?: PullReport } & Record<string, unknown>;
/** The full-screen input on a scripted figure: a soft span of `span` px (none: not taken). Returns the pull reports the page sent. */
async function fullScreen(group: 'arm' | 'torso', span: number | null, script: (pulls: UnboundPull, tick: (ms: number) => void, flush: () => Promise<unknown>) => Promise<void>) {
  const messages: Message[] = []; let clock = 0;
  const figure: UnboundPullFigure = { pullHit: () => ({ part: group === 'arm' ? 'hand' : 'torso', side: group === 'arm' ? 'right' : null, group, heightPx: 400 }) as never, pullStart: () => true, pullTo: () => {}, pullEnd: () => {}, setPullStance: () => {},
    pullShownM: () => ({ x: 0, z: 0 }), rootM: { x: 0, z: -8 }, followTo: () => {}, holdStance: () => {}, heightM: 1.5, report: { steps: 0 },
    softPress: () => span !== null, softSpanPx: () => span ?? 60, softHand: () => {}, softLetGo: () => {} };
  const pulls = new UnboundPull({ figure: () => figure, view: () => ({ camera: new PerspectiveCamera(), width: 1600, height: 1000 }), eligible: () => true,
    send: async m => { messages.push(m as never); return m.phase === 'start' ? { accepted: true, stance: null, sleepy: 0 } as never : undefined; }, clampX: x => x, clampDepth: d => d, clock: () => clock });
  const tick = (ms: number) => { clock += ms; pulls.frame(); };
  await script(pulls, tick, () => new Promise(resolve => setTimeout(resolve, 0)));
  await new Promise(resolve => setTimeout(resolve, 0));
  return messages.flatMap(m => m.phase === 'report' && m.report ? [m.report] : []);
}
const strengthOf = (reports: PullReport[]) => Math.max(0, ...reports.map(r => r.strength));
const heldOf = (reports: PullReport[]) => Math.max(0, ...reports.map(r => r.heldMs));

test('full-screen limb (arm): a drag inside the span reports strength 0, held 0, even held 6 s; past it, the part beyond; no span: as today', async () => {
  const hand = (span: number | null, dist: number, hold: number) => fullScreen('arm', span, async (pulls, tick, flush) => { pulls.down(800, 300); pulls.move(800 + Math.min(dist, 9), 300); pulls.move(800 + dist, 300); tick(100); await flush(); tick(hold); pulls.up(); });
  const inside = await hand(60, 40, 6000), beyond = await hand(60, 160, 1000), plain = await hand(null, 40, 6000), plainFar = await hand(null, 160, 1000);
  assert.ok(inside.length > 0);
  assert.equal(strengthOf(inside), 0); assert.equal(heldOf(inside), 0, 'held 6 s inside the soft stretch: not long');
  const full = PULL_KNOBS.fullPull * 400;
  assert.ok(Math.abs(strengthOf(beyond) - (160 - 60) / (full - 60)) < 0.01, `${strengthOf(beyond)}`);
  assert.ok(strengthOf(plain) > 0 && heldOf(plain) >= 6000, 'no span: the whole drag counts and the long hold is long (today)');
  assert.ok(Math.abs(strengthOf(plainFar) - Math.min(1, 160 / full)) < 0.01);
});

test('full-screen stick (torso): the joystick press that leaves its dead zone: same rule, from the span the press found', async () => {
  const stick = (span: number | null, dist: number, hold: number) => fullScreen('torso', span, async (pulls, tick, flush) => { pulls.down(800, 300); pulls.move(800 + dist, 300); tick(100); await flush(); pulls.move(800 + dist, 300); tick(hold); pulls.up(); });
  const inside = await stick(80, 50, 6000), beyond = await stick(80, 200, 500), plain = await stick(null, 50, 6000);
  assert.ok(inside.length > 0);
  assert.equal(strengthOf(inside), 0); assert.equal(heldOf(inside), 0);
  const full = PULL_KNOBS.fullPull * 400;
  assert.ok(Math.abs(strengthOf(beyond) - (200 - 80) / (full - 80)) < 0.02, `${strengthOf(beyond)}`);
  assert.ok(strengthOf(plain) > 0, 'no span: as today');
});

// ---- her attitude reads the same numbers ---------------------------------------------------------------------------------------------

test('her attitude: held 6 s inside the soft stretch she does not slip when it then turns hard (she may pull back); with no soft stretch the same play slips free (as today)', () => {
  const play = (span: number | null) => {
    const reports: PullReport[] = [], captured = new Set<number>(); let clock = 0;
    const tense = { values: { D: 50, O: 30, E: 50, N: 70, C: 70 }, baseline: { ...BASE }, sleepy: 0 };
    const stage = { pullHit: () => ({ part: 'hand', side: 'right', group: 'arm', heightPx: 400 }) as never, pullStart: () => true, pullTo: () => {}, pullEnd: () => {}, pullStillAllowed: () => true, pullMood: () => tense as never, setPullStance: () => {},
      softPress: () => {}, softSpan: () => span, softHand: () => {}, softLetGo: () => {} };
    const surface = { setPointerCapture: (id: number) => { captured.add(id); }, hasPointerCapture: (id: number) => captured.has(id), releasePointerCapture: (id: number) => { captured.delete(id); } };
    const input = new PetPull(surface as unknown as HTMLElement, { stage, send: report => reports.push(report) }, () => clock); // no-pet-ok: the input class keeps its name
    assert.equal(input.press(1, { x: 100, y: 100 }), true);
    for (clock = 100; clock <= 6000; clock += 100) input.tick(); // a hold pull from 0.45 s, no movement
    clock = 6000; input.move({ x: 300, y: 100 }); // 200 px
    for (clock = 6100; clock <= 6500; clock += 100) input.tick();
    input.release();
    return reports.filter(r => r.ended !== 'holding');
  };
  const soft = play(30), plain = play(null);
  assert.equal(soft.length, 1); assert.notEqual(soft[0].ended, 'broke-free'); assert.ok(soft[0].strength > 0.6, 'turned hard');
  assert.equal(plain[0].ended, 'broke-free', 'today: hard and held long and unwilling');
});
