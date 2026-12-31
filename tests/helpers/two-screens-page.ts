// The full-screen page over tests/helpers/two-screens.ts: her real body (the public Gene), the real camera and framing and the real crossing, wired as
// src/unbound/main.ts wires them, at a fixed frame rate on a clock of its own. The window's page keeps the old size for a few frames after a move.
import { Quaternion, Vector3 } from 'three';
import { UNITS_PER_M, type UnboundFigure } from '../../src/unbound/figure';
import { WorldCamera, placeholderWorld } from '../../src/unbound/camera';
import { FloorFraming } from '../../src/unbound/floor-framing';
import { FloorCrossing, type CrossingPorts } from '../../src/unbound/floor-crossing';
import { UNBOUND_REQUESTS, type UnboundScene } from '../../shared/unbound/scene';
import { TRACKED } from './unbound-gene';
import { flush, type ScreenWindow, type twoScreens } from './two-screens';

/** One frame as you see it: how much of her shows, on which screen, and how far she is inside it (px; negative: cut off). */
export interface SeenFrame { t: number; presence: number; screenX: number; insideX: number; insideTop: number; feetFromBottom: number; root: { x: number; z: number }; turns: Quaternion[] }

export function crossingPage(w: ReturnType<typeof twoScreens>, win: ScreenWindow, figure: UnboundFigure, fps: number,
  extra: { parts?: CrossingPorts['parts']; busy?: () => boolean; beforeFrame?: (dt: number) => void; letGo?: () => void } = {}) {
  let clock = 0, presence = 1, target: number = 1, rate = 1 / 450, current: UnboundScene | null = null;
  let timers: { at: number; run: () => void }[] = [];
  const size = { width: win.at.width, height: win.at.height }, sizes: { at: number; width: number; height: number }[] = [];
  const camera = new WorldCamera(), framing = new FloorFraming(camera);
  framing.apply(placeholderWorld(size.width, size.height));
  const frames: SeenFrame[] = [];
  const crossing = new FloorCrossing({
    edge: (side, ask) => w.call(UNBOUND_REQUESTS.edge, win, side, ask), stands: floor => { void w.call(UNBOUND_REQUESTS.floor, win, floor); },
    fade: (to, ms) => { target = to; rate = 1 / ms; }, cut: () => { presence = 0; }, unseen: () => presence === 0, loading: () => false,
    size: () => size, figure: () => figure, busy: () => extra.busy?.() ?? false, letGo: () => extra.letGo?.(),
    parts: [...(extra.parts ?? []), { changeFloor: () => framing.cut() }], clock: () => clock, later: (run, ms) => { timers.push({ at: clock + ms, run }); },
  });
  const apply = (s: UnboundScene) => {
    crossing.arrive(current?.world ?? null, s);
    current = s;
    framing.apply(s.world);
    if (!extra.busy?.()) figure.place(s.world.placement);
    figure.faceToward({ x: 0, z: s.world.viewerDistanceM });
  };
  win.onScene = apply;
  apply(w.scene(win));
  const at = new Vector3();
  const px = (name: string) => {
    const bone = figure.mesh.skeleton.bones.find(b => b.name === name)!;
    bone.getWorldPosition(at).project(camera);
    return { x: (at.x + 1) / 2 * size.width, y: (1 - at.y) / 2 * size.height };
  };
  const frame = async () => {
    clock += 1000 / fps;
    if (sizes.length === 0 && (win.at.width !== size.width || win.at.height !== size.height)) sizes.push({ at: clock + 50, width: win.at.width, height: win.at.height });
    if (sizes[0] && sizes[0].at <= clock) { const next = sizes.shift()!; size.width = next.width; size.height = next.height; }
    const due = timers.filter(t => t.at <= clock); timers = timers.filter(t => t.at > clock);
    for (const t of due) t.run();
    await flush();
    if (!crossing.hold(clock) && presence !== target) presence = target > presence ? Math.min(target, presence + 1000 / fps * rate) : Math.max(target, presence - 1000 / fps * rate);
    extra.beforeFrame?.(1 / fps);
    figure.frame(1 / fps);
    framing.follow(1 / fps, current!.world, figure);
    figure.mesh.updateMatrixWorld(true); camera.updateMatrixWorld(true);
    const points = TRACKED.map(px), xs = points.map(p => p.x), feet = Math.max(px('左足首').y, px('右足首').y);
    frames.push({ t: clock, presence, screenX: win.at.x, insideX: Math.min(Math.min(...xs), size.width - Math.max(...xs)), insideTop: px('頭').y, feetFromBottom: size.height - feet,
      root: { ...figure.rootM }, turns: TRACKED.map(name => figure.mesh.skeleton.bones.find(b => b.name === name)!.quaternion.clone()) });
  };
  return { crossing, frames, frame, run: async (seconds: number) => { for (let i = 0; i < Math.round(seconds * fps); i++) await frame(); }, get world() { return current!.world; }, camera, unitsPerM: UNITS_PER_M };
}
