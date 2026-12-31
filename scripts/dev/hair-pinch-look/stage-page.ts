// I-291 the hair pinch, measured on the real small window stage in a headless page (after scripts/dev/i307-body/stage-page.ts): a grid of
// presses over the hair she shows; for each one whether the press took hold, of what, and how far the drawn hair went with the drag.
// No app, no profile, no network, no sound. Run it with ./run.mjs.
import * as T from 'three';
import { UnboundWindowStage as WindowStage } from '../../../src/unbound/window-mode/window-stage';
import { DEFAULT_SETTINGS } from '../../../shared/foundation/defaults';
import { defaultDeformSettings } from '../../../shared/stage/deform-settings';
import { HairPinch } from '../../../src/stage/hair-pinch';
import { roleOfName, ROLE_HAIR } from '../../../src/stage/deform/parts/roles';
import { alphaPlane } from '../../../src/stage/hair-alpha';
import { figureBone } from '../../../src/unbound/model/figure-bones';

export interface Ask { model: string; url: string; w: number; h: number; step: number; drag: number; physics: boolean; shots?: number; preset?: 'full' | 'portrait'; only?: { x: number; y: number }[]; soft?: boolean; trace?: boolean }

let now = 1000, tickId = 0;
const frames: FrameRequestCallback[] = [], ticks: { every: number; next: number; run: () => void; id: number }[] = [];
window.requestAnimationFrame = cb => { frames.push(cb); return frames.length; };
window.cancelAnimationFrame = () => { frames.length = 0; };
performance.now = () => now;
Date.now = () => 1_700_000_000_000 + now;
(window as any).setInterval = (run: () => void, every = 0) => { const id = ++tickId; ticks.push({ every: Math.max(1, every), next: now + every, run, id }); return id; };
(window as any).clearInterval = (id: number) => { const i = ticks.findIndex(t => t.id === id); if (i >= 0) ticks.splice(i, 1); };
export const advance = (ms: number) => { now += ms; for (const t of [...ticks]) while (t.next <= now) { t.next += t.every; t.run(); } for (const cb of frames.splice(0)) cb(now); };
export const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

/** What is drawn at a point: the nearest surface whose picture is at least half there (this script's own reading, not the press check's). */
export function drawnAt(meshes: T.Mesh[], ray: T.Raycaster): { name: string; hair: boolean; alpha: number } | null {
  const hits = ray.intersectObjects(meshes, false);
  for (const h of hits) {
    const mesh = h.object as T.Mesh, list = mesh.material as T.Material[] | T.Material;
    const mat = (Array.isArray(list) ? list[h.face!.materialIndex] : list) as any;
    if (!mat?.visible || mat.opacity < .3) continue;
    let alpha = 1;
    const plane = mat.map ? alphaPlane(mat.map.image) : null;
    if (plane && h.uv) {
      const at = mat.map.transformUv(h.uv.clone());
      alpha = plane.alpha[Math.min(plane.height - 1, Math.max(0, Math.floor(at.y * plane.height))) * plane.width + Math.min(plane.width - 1, Math.max(0, Math.floor(at.x * plane.width)))] / 255;
    }
    if (alpha * mat.opacity < .5) continue;
    return { name: mat.name, hair: !!(roleOfName(mat.name) & ROLE_HAIR), alpha };
  }
  return null;
}

/** The small window stage with this model on it, standing, two seconds in. */
export async function openStage(ask: Ask) {
  let seed = 19; Math.random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
  const container = document.createElement('div');
  container.style.cssText = `position:fixed;left:0;top:0;width:${ask.w}px;height:${ask.h}px;background:#dfe1dc;`;
  document.body.append(container);
  const no = async () => { throw new Error('none'); };
  const host = { isBehaviorModelSupported: async () => ask.model === 'gene', resolveChatGesture: no, resolveHerAction: no, reportHerAction: async () => {},
    getBehaviorBodyPlan: async () => ({ mode: 'closed', reason: 'normal-pool-closed', cue: null }), resolveBehaviorBody: no, resolveBehaviorMotion: no, resolveHerLifeMotion: no };
  const errors: string[] = [];
  const stage: any = new WindowStage(container, { transparent: true, frameUnframed: true, onError: (m: string) => errors.push(m) }, host as never);
  stage.hairPinch = new HairPinch(true);
  const settings = structuredClone(DEFAULT_SETTINGS) as any;
  settings.model = { id: 'hair', name: ask.model, url: ask.url };
  settings.pet.followMouse = false; // no-pet-ok: the existing settings field
  await stage.applySettings(settings);
  if (!stage.body) throw new Error(errors.join(' | '));
  const deform = defaultDeformSettings(); deform.enabled = ask.soft === true;
  stage.setPhysicsSettings({ hair: { enabled: ask.physics, strength: 0.65 }, chest: { enabled: ask.physics, strength: 0.35 }, quality: 'standard', deform });
  if (ask.preset) stage.frame(ask.preset);
  const dt = 1000 / 60;
  for (let i = 0; i < 120; i++) { advance(dt); await wait(12); }
  const root = stage.body.figure.mesh as T.SkinnedMesh, meshes: T.Mesh[] = [];
  root.traverse(o => { if ((o as T.Mesh).isMesh) meshes.push(o as T.Mesh); });
  const head = figureBone(root, ['頭'])!; // ui-zh-ok: a bone name
  const camera = stage.camera as T.Camera, screen = (v: T.Vector3) => { v.project(camera); return { x: (v.x + 1) / 2 * ask.w, y: (1 - v.y) / 2 * ask.h }; };
  return { stage, container, errors, dt, root, meshes, head, camera, screen };
}

(window as any).hairLook = async (ask: Ask) => {
  const { stage, container, errors, dt, meshes, head, camera, screen } = await openStage(ask);
  const region = stage.getInteractionRegion();
  const canvas = stage.renderer.domElement as HTMLCanvasElement;
  const ray = new T.Raycaster();
  // Which vertices are drawn as hair (by the material of the triangles that use them).
  const hairVerts = meshes.map(mesh => {
    const g = mesh.geometry, mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material], set = new Set<number>();
    const groups = Array.isArray(mesh.material) ? g.groups : [{ start: 0, count: g.index?.count ?? g.attributes.position.count, materialIndex: 0 }];
    for (const group of groups) if (mats[group.materialIndex ?? 0]?.visible && roleOfName(mats[group.materialIndex ?? 0].name) & ROLE_HAIR)
      for (let j = group.start; j < group.start + group.count; j++) set.add(g.index ? g.index.getX(j) : j);
    return { mesh, ids: [...set] };
  }).filter(m => m.ids.length);
  const v = new T.Vector3();
  const positions = () => hairVerts.map(({ mesh, ids }) => { const out = new Float32Array(ids.length * 2); mesh.updateWorldMatrix(true, false); ids.forEach((id, k) => { mesh.getVertexPosition(id, v).applyMatrix4(mesh.matrixWorld).add(stage.hairPinch.shift(mesh, id)); const p = screen(v); out[k * 2] = p.x; out[k * 2 + 1] = p.y; }); return out; });
  const pixels = () => { const c = document.createElement('canvas'); c.width = ask.w; c.height = ask.h; const g = c.getContext('2d', { willReadFrequently: true })!; g.fillStyle = '#dfe1dc'; g.fillRect(0, 0, ask.w, ask.h); g.drawImage(canvas, 0, 0, ask.w, ask.h); return { c, data: g.getImageData(0, 0, ask.w, ask.h).data }; };
  const h0 = screen(head.getWorldPosition(new T.Vector3()));
  const points: { x: number; y: number }[] = ask.only ?? [];
  if (!ask.only) {
    const r = region ? Math.max(40, region.referenceWidth ?? region.radius * 2) : 80;
    for (let y = Math.max(2, h0.y - r * 1.4); y < Math.min(ask.h, h0.y + r * 1.6); y += ask.step) for (let x = Math.max(2, h0.x - r * 1.2); x < Math.min(ask.w, h0.x + r * 1.2); x += ask.step) points.push({ x: Math.round(x), y: Math.round(y) });
  }
  const rows: any[] = [], shots: string[] = [];
  for (const p of points) {
    ray.setFromCamera(new T.Vector2(p.x / ask.w * 2 - 1, 1 - p.y / ask.h * 2), camera);
    const seen = drawnAt(meshes, ray);
    const covered = stage.hairPinch.blocks(stage.gameView(), p.x, p.y);
    if (!seen?.hair && !ask.only) { const held = stage.hairStart(p.x, p.y); if (held) { rows.push({ ...p, seen: seen?.name ?? null, hair: false, covered, taken: true }); held.cancel(); } continue; }
    const row: any = { ...p, seen: seen?.name ?? null, hair: !!seen?.hair, covered };
    const hold = stage.hairStart(p.x, p.y);
    row.taken = !!hold;
    if (hold) {
      const lock = stage.hairPinch.pulls[0]?.lock;
      row.along = +lock.along.toFixed(2); row.limit = +lock.limit.toFixed(2);
      const out = p.x >= h0.x ? 1 : -1;
      for (let i = 1; i <= 40; i++) { const k = Math.min(1, i / 12); hold.move(p.x + out * ask.drag * k, p.y + ask.drag * .15 * k); advance(dt); }
      const a = pixels(), moved = positions();
      stage.hairPinch.body.draw.uniforms.shHairOn.value = 0; stage.render();
      const b = pixels(), still = positions();
      let n = 0; for (let i = 0; i < a.data.length; i += 4) if (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) > 36) n++;
      const far: number[] = []; let near = Infinity, grip = 0;
      moved.forEach((m, k) => { for (let i = 0; i < m.length; i += 2) { const d = Math.hypot(m[i] - still[k][i], m[i + 1] - still[k][i + 1]); far.push(d); const q = Math.hypot(still[k][i] - p.x, still[k][i + 1] - p.y); if (q < near) { near = q; grip = d; } } });
      row.max = +far.reduce((x, y) => Math.max(x, y), 0).toFixed(1); row.over3 = far.filter(d => d > 3).length; row.changed = n; row.grip = +grip.toFixed(1);
      if (shots.length < (ask.shots ?? 0)) shots.push(b.c.toDataURL('image/png').split(',')[1], a.c.toDataURL('image/png').split(',')[1]);
      if (ask.trace) { // the strand held, root to tip: where it is and how far it is drawn moved (px)
        const S = stage.hairPinch.body.strands, hit = stage.hairPinch.pulls[0].hit, own = S.pointOf[S.meshes.indexOf(hit.mesh)], by = new Map<number, [number, number]>();
        hairVerts.forEach((h, k) => { const o = S.pointOf[S.meshes.indexOf(h.mesh)]; h.ids.forEach((id, i) => by.set(o[id], [k, i])); });
        const chain: number[] = []; for (let q = own[hit.vertices[0]]; q >= 0; q = S.before[q]) chain.unshift(q);
        for (let q = chain[chain.length - 1]; ;) { let n = -1; for (let i = S.start[q]; i < S.start[q + 1]; i++) if (S.fromRoot[S.near[i]] > (n < 0 ? S.fromRoot[q] : S.fromRoot[n])) n = S.near[i]; if (n < 0) break; chain.push(q = n); }
        row.trace = chain.filter((q, i) => i % 3 === 0 && by.has(q)).map(q => { const [k, i] = by.get(q)!; return [S.fromRoot[q], still[k][i * 2], still[k][i * 2 + 1], moved[k][i * 2] - still[k][i * 2], moved[k][i * 2 + 1] - still[k][i * 2 + 1]].map(n => +n.toFixed(2)).join(' '); });
      }
      hold.release(p.x + out * ask.drag, p.y);
      for (let i = 0; i < 100 && stage.hairPinch.active; i++) advance(dt);
      row.left = stage.hairPinch.active;
      stage.hairPinch.drop();
      for (let i = 0; i < 5; i++) advance(dt);
    }
    rows.push(row);
    if (rows.length % 10 === 0) await wait(0);
  }
  const info = { errors, head: h0, region, hairBones: stage.physics.movingBones().map((b: T.Bone) => b.name), materials: [...new Set(meshes.flatMap(m => ([] as T.Material[]).concat(m.material)).map(m => `${m.name}${roleOfName(m.name) & ROLE_HAIR ? ' *' : ''}`))],
    points: stage.hairPinch.body?.strands.points, riders: stage.hairPinch.body ? (stage.hairPinch.body.strands.finish(), stage.hairPinch.body.strands.on.filter((q: number) => q >= 0).length) : 0, worn: [...(stage.hairPinch.body?.strands.worn ?? [])].map((m: any) => m.name), unsupported: errors.length, still: (stage.render(), pixels()).c.toDataURL('image/png').split(',')[1] };
  stage.dispose(); container.remove();
  return { rows, shots, info };
};
