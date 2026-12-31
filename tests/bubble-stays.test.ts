// T-2045 (docs/claude/2026-12-27-bubble-stays.md): one sentence stays where it is relative to her head; it changes place only when that
// place no longer works. The frames are the ones Codex measured (head, cards, bubble); geometry only.
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { BUBBLE_FADE_MS, placeBubbleClear, placeBubbleSteady, type BubbleHold, type BubbleSpot } from '../shared/unbound/bubble-clear';
import { ReplyBubble } from '../src/unbound/bubbles';
import { UnboundCardSurface } from '../electron/unbound/card-surface';
import { PerspectiveCamera, Vector3 } from 'three';
import { asidePx, homeClearOfCards, WalkHome } from '../src/unbound/her/home-clear';
import { HerOutSleep } from '../src/unbound/her/out-sleep';
import { UNITS_PER_M } from '../src/unbound/figure';
import { geneFigure } from './helpers/unbound-gene';
import { rectHitsHead, type BoxSize, type HeadSpot } from '../shared/unbound/typing';
import type { Rect } from '../shared/unbound/world';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WIN = { width: 1536, height: 912 };
const r = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height });
type Scene = { head: HeadSpot; size: BoxSize; card: Rect | null; other: Rect | null; box: Rect | null };
/** One sentence through the frames: where the bubble stands in each, as the page places it. */
function walk(frames: readonly Scene[], steady: boolean): BubbleSpot[] {
  let hold: BubbleHold | null = null;
  return frames.map(f => {
    if (!steady) return placeBubbleClear(f.head, f.size, WIN, f.card, f.other, f.box);
    const next = placeBubbleSteady(hold, f.head, f.size, WIN, f.card, f.other, f.box);
    hold = next.hold;
    return next.spot;
  });
}
/** How far the bubble went against her head between two frames. */
const jump = (a: BubbleSpot, b: BubbleSpot, ha: HeadSpot, hb: HeadSpot) => Math.hypot((b.x - hb.x) - (a.x - ha.x), (b.y - hb.y) - (a.y - ha.y));
const worst = (frames: readonly Scene[], spots: BubbleSpot[]) => Math.max(...spots.slice(1).map((spot, i) => jump(spots[i]!, spot, frames[i]!.head, frames[i + 1]!.head)));

const help = r(34, 34, 352, 266), panel = r(797, 224, 278, 398), note = r(773, 636, 324, 39), said = { width: 281, height: 41 };
const at = (x: number, y: number, radius: number, other: Rect | null, box = panel): Scene => ({ head: { x, y, r: radius }, size: said, card: help, other, box });
const STANDING = [at(1201, 399, 99, note), at(1198, 398, 100, note), at(1194, 398, 99, note), at(1192, 399, 99, note), at(1191, 399, 99, note),
  at(1191, 398, 99, null), at(1192, 398, 99, null), at(1191, 398, 99, null)];

test('the old notice leaving does not take a half-read sentence across the screen (T-2045 frames 14 to 21)', () => {
  assert.ok(worst(STANDING, walk(STANDING, false)) > 400, 'the frames reproduce the jump');
  assert.ok(worst(STANDING, walk(STANDING, true)) < 20);
});

test('it goes with her as she walks, and grows on the side it is on', () => {
  const frames: Scene[] = Array.from({ length: 40 }, (_, i) => ({ head: { x: 500 + i * 12, y: 400, r: 60 }, size: { width: 160 + i * 4, height: 40 + Math.floor(i / 8) * 20 }, card: null, other: null, box: null }));
  const spots = walk(frames, true);
  for (const [i, spot] of spots.entries()) assert.ok(spot.y + frames[i]!.size.height <= frames[i]!.head.y - 60, 'still above her head');
  assert.ok(worst(frames, spots) < 60);
});

test('it changes place when a card lies on it, and then stays there after the card is gone', () => {
  const head = { x: 700, y: 400, r: 60 }, size = { width: 240, height: 80 };
  const lies = r(560, 240, 300, 120);
  const frames = [{ head, size, card: null, other: null, box: null }, { head, size, card: lies, other: null, box: null }, { head, size, card: null, other: null, box: null }];
  const [first, second, third] = walk(frames, true);
  assert.ok(!(second!.x === first!.x && second!.y === first!.y));
  assert.deepEqual(third, second);
});

test('a place on her face, taken for want of any other, is left as soon as there is one', () => {
  const head = { x: 200, y: 200, r: 90 }, size = { width: 240, height: 120 }, win = { width: 420, height: 420 };
  const tight = placeBubbleSteady(null, head, size, win, r(0, 300, 420, 120));
  const freed = placeBubbleSteady(tight.hold, head, size, { width: 900, height: 600 }, null);
  assert.ok(!rectHitsHead({ ...freed.spot, ...size }, head));
});

test('2000 random scenes: fewer changes of place, and no more frames on her face or on the help card than before', () => {
  let seed = 20451227;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const between = (lo: number, hi: number) => lo + random() * (hi - lo);
  const card = () => r(between(0, WIN.width - 340), between(0, WIN.height - 300), between(200, 340), between(40, 300));
  // `needless`: it moved although the place it had (the same against her head) was still clear of everything and off her face.
  const total = { old: { moves: 0, needless: 0, face: 0, help: 0 }, steady: { moves: 0, needless: 0, face: 0, help: 0 } };
  const meets = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  for (let run = 0; run < 2000; run++) {
    let x = between(150, WIN.width - 150), y = between(150, 600), step = between(-10, 10), height = 40, width = between(120, 340);
    const radius = between(30, 100), frames: Scene[] = [];
    let help: Rect | null = null, other: Rect | null = null, box: Rect | null = null;
    for (let i = 0; i < 60; i++) {
      if (random() < 0.02) step = between(-10, 10);
      x = Math.min(WIN.width - radius, Math.max(radius, x + step));
      if (random() < 0.03) help = help ? null : r(34, 34, 352, between(200, 400));
      if (random() < 0.06) other = other ? null : card();
      if (random() < 0.04) box = box ? null : card();
      if (random() < 0.15) height = Math.min(300, height + 20);
      width = Math.min(340, width + between(0, 3));
      frames.push({ head: { x, y, r: radius }, size: { width, height }, card: help, other, box });
    }
    for (const [name, steady] of [['old', false], ['steady', true]] as const) {
      const spots = walk(frames, steady), sum = total[name];
      for (const [i, spot] of spots.entries()) {
        const f = frames[i]!, drawn = { x: spot.x, y: spot.y, width: Math.min(f.size.width, spot.room?.width ?? f.size.width), height: Math.min(f.size.height, spot.room?.height ?? f.size.height) };
        if (i && jump(spots[i - 1]!, spot, frames[i - 1]!.head, f.head) > 60) {
          sum.moves++;
          const was = { x: spots[i - 1]!.x + f.head.x - frames[i - 1]!.head.x, y: spots[i - 1]!.y + f.head.y - frames[i - 1]!.head.y, ...f.size };
          if (was.x >= 8 && was.y >= 8 && was.x + was.width <= WIN.width - 8 && was.y + was.height <= WIN.height - 8 && !rectHitsHead(was, f.head)
            && ![f.card, f.other, f.box].some(item => item && meets(was, item))) sum.needless++;
        }
        if (rectHitsHead(drawn, f.head)) sum.face++;
        if (f.card && meets(drawn, f.card)) sum.help++;
      }
    }
  }
  console.log(JSON.stringify(total));
  assert.ok(total.steady.moves < total.old.moves * 0.6, 'moves');
  assert.ok(total.steady.needless < total.old.needless / 100, 'needless');
  assert.ok(total.steady.face <= total.old.face, 'face');
  assert.ok(total.steady.help <= total.old.help, 'help');
});

test('the page keeps the sentence in place, and places a new one from the start', () => {
  const node = { hidden: true, textContent: '', offsetWidth: 240, offsetHeight: 80, scrollTop: 0, scrollHeight: 0, className: '',
    style: {} as Record<string, string>, classList: { add() {}, remove() {} }, setAttribute() {}, animate: () => { faded++; } };
  let faded = 0;
  const bubble = new ReplyBubble({ ownerDocument: { createElement: () => node, defaultView: null }, append() {} } as unknown as HTMLElement);
  const head = { x: 700, y: 400, r: 60 }, win = { width: 1400, height: 900 };
  const place = () => { bubble.place(head, win, true); return node.style.transform; };
  bubble.receive({ id: 'a', type: 'delta', text: '我在呢。' });
  const first = place();
  bubble.keepClear({ x: 560, y: 240, width: 300, height: 120 });
  const moved = place();
  assert.notEqual(moved, first);
  assert.equal(faded, 1, 'it comes in at its new place, it does not flash across');
  bubble.keepClear(null);
  assert.equal(place(), moved, 'the card left: the same sentence stays');
  bubble.receive({ id: 'b', type: 'delta', text: '新的一句。' });
  assert.equal(place(), first, 'a new sentence is placed as ever');
  assert.equal(faded, 1);
  bubble.voiceSounding(false);
});

test('a setting card nobody touched leaves as a bubble does; a 「带我去」 button goes at once', async () => {
  for (const [kind, fade] of [['chat-setting-card', BUBBLE_FADE_MS], ['take-me-there', undefined]] as const) {
    const hid: (number | undefined)[] = [], waits: (() => void)[] = [];
    const surface = new UnboundCardSurface({ state: () => 'unbound', window: () => ({ x: 0, y: 0, width: 1280, height: 672 }), askHead: async () => null, choose: async () => null,
      view: { show() {}, shape() {}, push() {}, destroy() {}, hide: ms => hid.push(ms) }, timers: { set: run => { waits.push(run); return 0; }, clear() {} } });
    await surface.offer({ kind, proposalId: 'p', offerId: 'p', state: 'open' } as never, Object.assign(() => true, { lastsMs: 1000 }));
    waits[0]!();
    assert.deepEqual(hid, [fade]);
  }
});

test('the card window fades before it goes, and a card shown meanwhile is whole again', async t => {
  const text = (await build({ stdin: { contents: "export { UnboundCardWindow } from './electron/unbound/card-window'; export { seen } from 'electron';", resolveDir: ROOT, loader: 'ts' },
    bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', plugins: [{ name: 'stands', setup: b => {
      b.onResolve({ filter: /^(electron|\.\.\/stage)$/ }, args => (args.path === 'electron' || /unbound[\\/]card-window/u.test(args.importer) ? { path: args.path, namespace: 'stand' } : undefined));
      b.onLoad({ filter: /.*/, namespace: 'stand' }, args => ({ loader: 'js', contents: args.path === 'electron' ? `export const seen = [];
        export class BrowserWindow { constructor() { this.webContents = { id: 3, setWindowOpenHandler() {}, on() {}, send() {}, isDestroyed: () => false }; }
          on() {} isDestroyed() { return false; } isVisible() { return true; } setBounds() {} setAlwaysOnTop() {} showInactive() {} destroy() {} setShape() {} async loadFile() {}
          setOpacity(value) { seen.push(value); } hide() { seen.push('hide'); } }
        export const ipcMain = { handle() {}, removeHandler() {} };`
        : 'export const joinEverySpace = () => {}; export const floatingWindowOptions = () => ({});' }));
    } }] })).outputFiles[0]!.text;
  const module = { exports: {} as any };
  new Function('module', 'exports', 'require', 'process', text)(module, module.exports, createRequire(import.meta.url), { platform: 'win32' });
  const { UnboundCardWindow, seen } = module.exports;
  const window = new UnboundCardWindow({ page: { electronDir: 'e', distDir: 'd' }, choose: async () => null, drawn() {} });
  const card = { kind: 'take-me-there' } as never;
  window.show({ x: 0, y: 0, width: 340, height: 84 }, card, 'end');
  seen.length = 0;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pass = () => { for (let i = 0; i < 8; i++) t.mock.timers.tick(50); };
  window.hide(200);
  pass();
  assert.ok(seen.length >= 4 && seen[0] < 1 && seen.at(-2) === 'hide' && seen.at(-1) === 1, JSON.stringify(seen));
  seen.length = 0;
  window.hide(200);
  window.show({ x: 0, y: 0, width: 340, height: 84 }, card, 'end');
  pass();
  assert.ok(!seen.includes('hide') && seen.at(-1) === 1, JSON.stringify(seen));
});

test('walking back, she stops beside the open panel instead of under it (T-2045 1280 frames 50 to 80)', () => {
  const open = [r(996, 180, 280, 398)], head = { x: 999, y: 333, r: 83 };
  const aside = asidePx(head, open, 1280);
  assert.ok(aside < 0 && aside > -100, String(aside));
  assert.equal(asidePx({ ...head, x: head.x + aside }, open, 1280), 0);
  assert.equal(asidePx({ ...head, x: 500 }, open, 1280), 0, 'clear already');
  assert.equal(asidePx(head, [r(500, 0, 700, 700)], 1280), 0, 'no near place is clear: as ever, never far off or off screen');
});

test('her place is moved only while she is still walking to it, by the same pixels on the screen', () => {
  const camera = new PerspectiveCamera(30, 1280 / 800, 0.1, 1000);
  camera.position.set(0, 1.4 * UNITS_PER_M, 1.5 * UNITS_PER_M); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  const home = { xM: 0.3, depthM: 0.3 }, mesh = { position: { y: 0 } };
  const screen = (xM: number) => (new Vector3(xM * UNITS_PER_M, 1.6 * 0.93 * UNITS_PER_M, -home.depthM * UNITS_PER_M).project(camera).x + 1) / 2 * 1280;
  const cards = [r(screen(home.xM) + 10, 0, 280, 800)];
  const away = { rootM: { x: 0, z: -3 }, heightM: 1.6, mesh };
  const moved = homeClearOfCards(home, away, { open: cards, leaving: [] }, camera, null, 1280, 800);
  assert.ok(moved.xM < home.xM && moved.depthM === home.depthM, JSON.stringify(moved));
  assert.ok(screen(moved.xM) < cards[0]!.x - 20);
  assert.equal(homeClearOfCards(home, { ...away, rootM: { x: home.xM, z: -home.depthM } }, { open: cards, leaving: [] }, camera, null, 1280, 800), home, 'standing there: a panel moves nothing');
  assert.equal(homeClearOfCards(home, away, { open: [], leaving: [] }, camera, null, 1280, 800), home);
});

// T-2057: the same sentence in the real walk. The page measured the dots first, then her words; the panel lies where the words would
// centre, so they stand at the dots' place. Walking away her head goes up the screen, and that place reaches the top edge.
test('a sentence held where the dots stood stays there at the top edge (T-2057 1536 frames 12 to 14)', () => {
  const panel = r(804, 0, 300, 420), dots = { width: 72, height: 44 };
  let hold = placeBubbleSteady(null, { x: 1180, y: 240, r: 85 }, dots, WIN, null).hold;
  const spots = ([[1196.1, 155.9, 72.8], [1189.5, 148, 71.6], [1198.1, 145.8, 70]] as const).map(([x, y, radius]) => {
    const next = placeBubbleSteady(hold, { x, y, r: radius }, said, WIN, help, note, panel);
    hold = next.hold;
    return { x: Math.round(next.spot.x), y: Math.round(next.spot.y) };
  });
  assert.deepEqual(spots, [{ x: 1160, y: 17 }, { x: 1154, y: 9 }, { x: 1162, y: 8 }]);
});

for (const fps of [60, 30]) test(`her real walk at ${fps} fps, up to the top of the screen: the sentence never leaps`, async () => {
  const { figure } = await geneFigure({ xM: 0.55, depthM: 2.6 });
  const camera = new PerspectiveCamera(34, WIN.width / WIN.height, 0.5, 5000);
  camera.position.set(0, 2.05 * UNITS_PER_M, 0.9 * UNITS_PER_M); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  const heads: HeadSpot[] = [], p = new Vector3();
  for (let frame = 0; frame <= fps * 7; frame++) {
    if (frame === fps) figure.place({ xM: 0.62, depthM: 4.8 });
    figure.frame(frame ? 1 / fps : 0);
    figure.head!.getWorldPosition(p); p.y += figure.heightUnits * 0.055;
    const radius = figure.heightUnits * 0.075 * camera.projectionMatrix.elements[5]! * WIN.height / 2 / -p.clone().applyMatrix4(camera.matrixWorldInverse).z;
    p.project(camera);
    heads.push({ x: (p.x + 1) / 2 * WIN.width, y: (1 - p.y) / 2 * WIN.height, r: radius });
  }
  // The window's top is put where her walk takes the bubble to it: the same walk, seen through a window lower on the screen.
  // At the end of the walk the held place would stand 6 px above the screen, with her head still clear under the bubble.
  const rise = heads[0]!.y - heads.at(-1)!.y, up = heads.at(-1)!.y - (heads[0]!.r + 10 + 44) - 2;
  assert.ok(rise > 60, `she goes up the screen: ${rise}`);
  for (const head of heads) head.y -= up;
  const first = heads[0]!, panel = r(first.x - 428, 0, 300, 912);
  let hold = placeBubbleSteady(null, first, { width: 72, height: 44 }, WIN, null).hold, was: { spot: BubbleSpot; head: HeadSpot } | null = null, leap = 0, onFace = 0;
  for (const head of heads) {
    const next = placeBubbleSteady(hold, head, said, WIN, null, null, panel);
    hold = next.hold;
    if (was) leap = Math.max(leap, jump(was.spot, next.spot, was.head, head));
    if (rectHitsHead({ ...next.spot, ...said }, head)) onFace++;
    was = { spot: next.spot, head };
  }
  assert.ok(leap < 30, `largest step against her head: ${leap}`);
  assert.equal(onFace, 0);
});

// T-2057, the walk back. Codex frames 42 (the three rectangles) and 66 (her head where she stopped), 1536 x 960.
test('an expired notice that is leaving does not keep her under the panel (T-2057 frames 42 and 66)', () => {
  const head = { x: 1204, y: 398, r: 99 }, open = [r(1194, 224, 279, 398), r(34, 34, 352, 266)], leaving = [r(761, 486, 324, 39)];
  assert.equal(asidePx(head, [...open, ...leaving], 1536), 0, 'as it was: no place clear of all three');
  const aside = asidePx(head, open, 1536, leaving);
  assert.ok(aside < -100 && aside > -125, String(aside));
  // Where there is a place clear of everything, the leaving one is kept clear of too.
  const room = asidePx(head, open, 1536, [r(1000, 300, 90, 40)]);
  assert.ok(room !== aside && room !== 0, String(room));
});

const eyeCamera = () => {
  const camera = new PerspectiveCamera(30, 1280 / 800, 0.1, 1000);
  camera.position.set(0, 1.4 * UNITS_PER_M, 1.5 * UNITS_PER_M); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  return camera;
};
const headAt = (camera: PerspectiveCamera, at: { xM: number; depthM: number }, tall: number) =>
  (new Vector3(at.xM * UNITS_PER_M, tall * 0.93 * UNITS_PER_M, -at.depthM * UNITS_PER_M).project(camera).x + 1) / 2 * 1280;

test('a panel opened while she is on her way back moves where she stops; once she stands, nothing does', () => {
  const camera = eyeCamera(), home = { xM: 0.3, depthM: 0.6 }, placed: { xM: number; depthM: number }[] = [];
  const figure = { rootM: { x: 0, z: -3 }, heightM: 1.6, mesh: { position: { y: 0 } }, place: (at: { xM: number; depthM: number }) => { placed.push({ ...at }); } };
  const view = { camera, eye: () => null, width: 1280, height: 800, walking: true, adjusting: false };
  const walk = new WalkHome(), none = { open: [], leaving: [] };
  walk.start(figure, home, none, view);
  walk.frame(figure, none, view);
  assert.deepEqual(placed, [home]);
  const panel = { open: [r(headAt(camera, home, 1.6) + 10, 0, 280, 800)], leaving: [] };
  walk.frame(figure, panel, view);
  walk.frame(figure, panel, view);
  assert.equal(placed.length, 2, 'aimed again once, not every frame');
  assert.ok(placed[1]!.xM < home.xM);
  walk.frame(figure, none, view);
  assert.deepEqual(placed[2], home, 'closed again before she got there');
  walk.frame(figure, none, { ...view, walking: false });
  walk.frame(figure, panel, view);
  assert.equal(placed.length, 3, 'she has stood: a later panel moves nothing, and neither does a later walk of hers');
  for (const why of ['adjusting', 'stop'] as const) {
    walk.start(figure, home, none, view);
    if (why === 'stop') walk.stop(); else walk.frame(figure, none, { ...view, adjusting: true });
    const before: number = placed.length;
    walk.frame(figure, panel, view);
    assert.equal(placed.length, before, why);
  }
});

test('her sleep hands the walk back its cards on every frame of it', () => {
  const camera = eyeCamera(), home = { xM: 0.3, depthM: 0.6 }, placed: { xM: number }[] = [];
  const figure = { rootM: { x: 0, z: -3 }, heightM: 1.6, mesh: { position: { y: 0 } }, place: (at: { xM: number }) => { placed.push({ ...at }); } };
  const sleep = new HerOutSleep(), inner = sleep as unknown as Record<string, unknown>;
  Object.assign(inner, { figure, owned: true, last: { input: { camera, width: 1280, height: 800, walking: true, adjusting: false }, frame: {} } });
  sleep.holdPlace(false, home, { open: [], leaving: [] });
  sleep.holdPlace(false, home, { open: [r(headAt(camera, home, 1.6) + 10, 0, 280, 800)], leaving: [] });
  assert.equal(placed.length, 2);
  assert.ok(placed[1]!.xM < home.xM);
});

for (const fps of [60, 30]) test(`her real walk back at ${fps} fps with a panel opened half way: she ends beside it, without a hitch, a jump or a spin`, async () => {
  const run = async (open: boolean) => {
    const { figure } = await geneFigure({ xM: 0.3, depthM: 4.2 });
    const camera = eyeCamera(), home = { xM: 0.3, depthM: 0.6 }, walk = new WalkHome(), at: { x: number; z: number; heading: number }[] = [];
    const panel = r(headAt(camera, home, figure.heightM) + 10, 0, 280, 800);
    const view = () => ({ camera, eye: () => null, width: 1280, height: 800, walking: figure.walking, adjusting: false });
    figure.frame(0);
    walk.start(figure, home, { open: [], leaving: [] }, view());
    for (let frame = 1; frame <= fps * 14; frame++) {
      walk.frame(figure, { open: open && -figure.rootM.z < 2.4 ? [panel] : [], leaving: [] }, view());
      figure.frame(1 / fps);
      at.push({ x: figure.rootM.x, z: figure.rootM.z, heading: figure.heading });
    }
    const step = at.slice(1).map((p, i) => Math.hypot(p.x - at[i]!.x, p.z - at[i]!.z) * fps);
    const turned = at.slice(1).reduce((sum, p, i) => sum + Math.abs(Math.atan2(Math.sin(p.heading - at[i]!.heading), Math.cos(p.heading - at[i]!.heading))), 0);
    const opened = at.findIndex(p => -p.z < 2.4), arrives = at.findIndex(p => -p.z < 1);
    return { end: at.at(-1)!, fastest: Math.max(...step), slowest: Math.min(...step.slice(opened, arrives)), turned, panel, head: headAt(camera, { xM: at.at(-1)!.x, depthM: -at.at(-1)!.z }, figure.heightM) };
  };
  const plain = await run(false), with_ = await run(true);
  console.log(JSON.stringify({ fps, plain: { ...plain, panel: undefined }, open: with_ }));
  assert.ok(with_.head < with_.panel.x - 30, `beside the panel: ${with_.head} ${with_.panel.x}`);
  assert.ok(with_.fastest <= plain.fastest * 1.1, 'no jump');
  assert.ok(with_.slowest >= plain.slowest * 0.8, 'no hitch');
  assert.ok(with_.turned <= plain.turned + 1, `no spin: ${with_.turned} ${plain.turned}`);
});

// The walk of c2749 (docs/claude/2026-12-27-walk-c2749-fixes.md): she had come right up to the screen. Eight of the heads measured there, and what
// the page did: beside her, on her brow, beside her, on her brow... every one to three seconds, about 800 px each time.
test('her face fills the screen: every place is on it, so the sentence stays where it is (walk of c2749)', () => {
  const size = { width: 340, height: 134 }, heads = ([[869, 606, 506], [932, 327, 528], [970, 324, 622], [979, 319, 620], [969, 326, 622], [984, 318, 625], [971, 328, 623], [914, 454, 554]] as const).map(([x, y, r]) => ({ x, y, r }));
  let hold: BubbleHold | null = null, was: { spot: BubbleSpot; head: HeadSpot } | null = null, moved = 0;
  for (let i = 0; i < heads.length - 1; i++) for (let step = 0; step < 30; step++) { // half a second from one to the next
    const a = heads[i]!, b = heads[i + 1]!, k = step / 30, head = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, r: a.r + (b.r - a.r) * k };
    const next = placeBubbleSteady(hold, head, size, WIN, null);
    hold = next.hold; moved += Number(next.moved);
    if (was) assert.ok(jump(was.spot, next.spot, was.head, head) < 30 && next.spot.x < 100, JSON.stringify({ i, step, was, next: next.spot, head }));
    was = { spot: next.spot, head };
  }
  assert.equal(moved, 0);
});

test('she walks up to the screen and her head grows: its edge pushes the sentence ahead of it, no hops', () => {
  const size = { width: 300, height: 90 };
  for (const [x, y, side] of [[500, 200, 'right'], [1300, 200, 'left'], [768, 500, 'above']] as const) {
    let hold: BubbleHold | null = null, was: { spot: BubbleSpot; r: number } | null = null, worst = 0;
    for (let radius = 95; radius < 340; radius += 1.5) {
      const next = placeBubbleSteady(hold, { x, y, r: radius }, size, WIN, null);
      hold = next.hold;
      assert.equal(hold.side, side); assert.ok(!rectHitsHead({ ...next.spot, ...size }, { x, y, r: radius }), `${side} ${radius}`);
      if (was) worst = Math.max(worst, Math.hypot(next.spot.x - was.spot.x, next.spot.y - was.spot.y));
      was = { spot: next.spot, r: radius };
    }
    assert.ok(worst <= 1.6, `${side}: ${worst}`);
  }
});

test('2000 close-ups, half a minute each, she sways: a sentence changes place at most once or twice, never onto her face from a free place, never under the help card', () => {
  let seed = 2749;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32), between = (lo: number, hi: number) => lo + random() * (hi - lo);
  const meets = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  let moves = 0, restless = 0, worse = 0, help = 0;
  for (let run = 0; run < 2000; run++) {
    const x = between(500, 1100), y = between(280, 600), radius = between(300, 680), ax = between(4, 30), ay = between(2, 12), ar = between(0, 5), period = between(4, 10), phase = between(0, 9);
    const card = run % 2 ? r(34, 34, 352, between(200, 400)) : null;
    let hold: BubbleHold | null = null, was: { spot: BubbleSpot; head: HeadSpot; face: boolean } | null = null, changes = 0, height = 40, width = between(120, 340);
    for (let i = 0; i < 240; i++) {
      const t = i / 8;
      if (i % 6 === 0 && height < 200) height += 20;
      width = Math.min(340, width + 3);
      const head = { x: x + ax * Math.sin(2 * Math.PI * t / period + phase), y: y + ay * Math.sin(2 * Math.PI * t / (period * 0.7)), r: radius + ar * Math.sin(2 * Math.PI * t / (period * 1.3)) };
      const next = placeBubbleSteady(hold, head, { width, height }, WIN, card), spot = next.spot;
      const drawn = { x: spot.x, y: spot.y, width: Math.min(width, spot.room?.width ?? width), height: Math.min(height, spot.room?.height ?? height) }, face = rectHitsHead(drawn, head);
      if (was && jump(was.spot, spot, was.head, head) > 60) { changes++; if (face && !card) worse++; }
      if (card && meets(drawn, card)) help++;
      hold = next.hold; was = { spot, head, face };
    }
    moves += changes; if (changes >= 3) restless++;
  }
  console.log(JSON.stringify({ moves, restless, worse, help }));
  assert.ok(moves < 900, `moves ${moves}`); assert.ok(restless < 40, `restless ${restless}`);
  assert.equal(worse, 0); assert.equal(help, 0);
});

test('a settled card tells her page it is on its way out, and the page counts it apart from what can be tapped', async () => {
  const told: unknown[][] = [];
  const surface = new UnboundCardSurface({ state: () => 'unbound', window: () => ({ x: 0, y: 0, width: 1280, height: 672 }), askHead: async () => null, choose: async () => null,
    view: { show() {}, shape() {}, push() {}, destroy() {}, hide() {} }, tellCard: (...args) => told.push(args), timers: { set: () => 0, clear() {} } });
  const card = { kind: 'chat-setting-card', proposalId: 'p', state: 'open' };
  await surface.offer(card as never);
  surface.drawn({ rects: [{ x: 8, y: 8, width: 300, height: 100 }] });
  assert.equal(told.at(-1)![1], undefined, 'open: it can be tapped');
  await surface.offer({ ...card, state: 'expired' } as never);
  assert.equal(told.at(-1)![1], true);

  let hear: (command: unknown) => void = () => {};
  const node = { hidden: true, textContent: '', style: {}, classList: { add() {}, remove() {} }, setAttribute() {} };
  const bubble = new ReplyBubble({ ownerDocument: { createElement: () => node, defaultView: { unbound: { onTyping: (run: typeof hear) => { hear = run; return () => {}; } } } }, append() {} } as unknown as HTMLElement);
  const rect = r(1, 2, 3, 4), panel = r(5, 6, 7, 8);
  hear({ type: 'card', rect, beside: true, leaving: true });
  hear({ type: 'card', rect: panel, beside: false, box: true });
  assert.deepEqual(bubble.cardsUp(), { open: [panel], leaving: [rect] });
  hear({ type: 'card', rect, beside: true });
  assert.deepEqual(bubble.cardsUp(), { open: [panel, rect], leaving: [] });
});

test('her words arrive as the dots\' place crosses the screen\'s edge: it slides along the edge; and it does not hop back when the panel closes', () => {
  const panel = r(804, 0, 300, 420), dots = placeBubbleSteady(null, { x: 1180, y: 240, r: 85 }, { width: 72, height: 44 }, WIN, null);
  const head = { x: 1198.1, y: 145.8, r: 70 };
  const first = placeBubbleSteady(dots.hold, head, said, WIN, null, null, panel);
  assert.deepEqual({ x: Math.round(first.spot.x), y: first.spot.y }, { x: 1162, y: 8 });
  assert.deepEqual(placeBubbleSteady(first.hold, head, said, WIN, null).spot, first.spot);
});

// An outside review of the change above (docs/claude/2026-12-27-walk-c2749-fixes.md 「独立审查」); the numbers are the review's.
const wideOf = (spot: BubbleSpot, size: BoxSize) => Math.min(size.width, spot.room?.width ?? size.width);
const tallOf = (spot: BubbleSpot, size: BoxSize) => Math.min(size.height, spot.room?.height ?? size.height);
const under = (spot: BubbleSpot, size: BoxSize, card: Rect) => Math.max(0, Math.min(spot.x + wideOf(spot, size), card.x + card.width) - Math.max(spot.x, card.x));

test('the panel opens over the whole sentence and no place is quite free: it goes where only its edge is covered (review 1)', () => {
  const win = { width: 1024, height: 468 }, size = { width: 296, height: 41 }, help = r(24, 24, 372, 420), panel = r(688, 16, 304, 436);
  const first = placeBubbleSteady(null, { x: 550, y: 170, r: 116 }, size, win, help);
  const next = placeBubbleSteady(first.hold, { x: 550, y: 190, r: 116 }, size, win, help, null, panel);
  assert.ok(under(next.spot, size, panel) <= 10, `${under(next.spot, size, panel)} px under the panel`);
  assert.equal(under(next.spot, size, help), 0);
});

test('up close she sways 24 px between two places that each just fit: the sentence does not cross her face and back (review 3)', () => {
  const size = { width: 340, height: 134 };
  for (const middle of [768, 760, 776]) {
    const frames: Scene[] = Array.from({ length: 40 }, (_, i) => ({ head: { x: middle + (i % 2 ? 12 : -12), y: 400, r: 420 }, size, card: null, other: null, box: null }));
    const spots = walk(frames, true), hops = spots.slice(1).filter((spot, i) => jump(spots[i]!, spot, frames[i]!.head, frames[i + 1]!.head) > 60).length;
    assert.ok(hops <= 1, `${hops} times`);
  }
});

test('a bubble squeezed beside the card stays squeezed there, frame after frame: it does not come in again and again (review 4)', () => {
  let faded = 0;
  const node = { hidden: true, textContent: '', offsetWidth: 340, offsetHeight: 111, scrollTop: 0, scrollHeight: 0, className: '',
    style: {} as Record<string, string>, classList: { add() {}, remove() {} }, setAttribute() {}, animate: () => { faded++; } };
  const bubble = new ReplyBubble({ ownerDocument: { createElement: () => node, defaultView: null }, append() {} } as unknown as HTMLElement);
  const place = () => { bubble.place({ x: 280, y: 234, r: 105 }, { width: 540, height: 468 }, true); return [node.style.transform, node.style.maxWidth]; };
  bubble.keepClear(r(24, 24, 372, 420));
  bubble.receive({ id: 'a', type: 'delta', text: '我在呢。' });
  const first = place();
  for (let i = 0; i < 10; i++) assert.deepEqual(place(), first);
  assert.equal(faded, 0);
  bubble.keepClear(null);
  assert.equal(place()[1], '', 'the card is gone: it has its own width again');
  assert.equal(faded, 1);
  bubble.voiceSounding(false);
});

test('a window narrower than the bubble: the second frame is as narrow as the first (review 9)', () => {
  const size = { width: 340, height: 111 }, win = { width: 320, height: 700 }, head = { x: 160, y: 460, r: 80 }, card = r(24, 24, 272, 420);
  let hold: BubbleHold | null = null;
  for (let i = 0; i < 4; i++) {
    const next = placeBubbleSteady(hold, head, size, win, card); hold = next.hold;
    assert.ok(next.spot.x + wideOf(next.spot, size) <= 312.5, `frame ${i}: its right edge at ${next.spot.x + wideOf(next.spot, size)}`);
    assert.ok(next.spot.y + tallOf(next.spot, size) <= 692.5);
    assert.equal(next.moved, false);
  }
});
