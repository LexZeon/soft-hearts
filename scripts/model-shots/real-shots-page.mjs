// Real-picture shots of a VRM: what runs INSIDE the companion window (docs/claude/2026-12-08-vrm-real-shots.md). Every export is one self-contained
// function (no imports, no closures over this file) because Playwright sends it to the page as source: page.evaluate(installShots, args).
// Nothing here changes the app: three.js announces its renderer to window.__THREE_DEVTOOLS__ (set before the page's own scripts by the
// init script), the renderer's render() is wrapped so the page's own frame is drawn as always, and when asked the same frame is copied to a
// 2D canvas on a plain background (right after the draw, in the same task, while the drawing buffer still holds it). A morph shot draws the
// frame once more with other weights and puts the weights back before the next frame. Importing this module starts nothing.

/** Before any page script: three.js tells this about each renderer and scene it makes. */
export function watchThree() {
  if (window.__lookThree) return;
  const seen = window.__lookThree = { renderers: [], scenes: [] }, target = new EventTarget();
  target.addEventListener('observe', event => { const d = event.detail; if (d?.isScene) seen.scenes.push(d); else if (d && typeof d.render === 'function' && d.domElement) seen.renderers.push(d); });
  window.__THREE_DEVTOOLS__ = target;
}

/** Wraps the renderer once; the helpers the Node side calls live on window.__shots. Returns 'ok' / 'already' / why not. */
export function installShots({ bg, headName }) {
  if (window.__shots) return 'already';
  const T = window.__lookThree;
  if (!T?.renderers.length) return 'no renderer was announced (the init script ran too late)';
  const r = T.renderers.find(x => x.domElement.isConnected) ?? T.renderers[0];
  const S = window.__shots = { r, bg, headName, last: null, frames: 0, shots: {}, peaks: {}, peakOn: false, snap: null, forced: null, track: null, error: null, meshes: [], meshesAt: -1e9 };
  const own = r.render;
  const grab = label => {
    const canvas = document.createElement('canvas'), source = r.domElement;
    canvas.width = source.width; canvas.height = source.height;
    const g = canvas.getContext('2d'); g.fillStyle = S.bg; g.fillRect(0, 0, canvas.width, canvas.height); g.drawImage(source, 0, 0);
    S.shots[label] = canvas;
  };
  const findMeshes = scene => {
    const out = [];
    scene.traverse(o => { if (o.isMesh && o.morphTargetDictionary && o.morphTargetInfluences) out.push(o); });
    return out;
  };
  /**
   * The scene object a file's node name became. three.js's loader gives a repeated name a suffix (Arm, Arm_1) and shares the names with
   * meshes, so: a bone of exactly that name; else a bone of that name with a suffix; else anything of exactly that name. `ambiguous`: more
   * than one bone fitted the rule that chose (the first was taken; only the node index could tell them apart).
   */
  const byName = (scene, name) => {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), suffixed = new RegExp(`^${escaped}_\\d+$`);
    const exact = [], others = [];
    scene.traverse(o => { if (o.name === name) exact.push(o); else if (suffixed.test(o.name)) others.push(o); });
    const exactBones = exact.filter(o => o.isBone), otherBones = others.filter(o => o.isBone);
    if (exactBones.length) return { node: exactBones[0], ambiguous: exactBones.length > 1 };
    if (otherBones.length) return { node: otherBones[0], ambiguous: otherBones.length > 1 };
    return { node: exact[0] ?? null, ambiguous: exact.length > 1 };
  };
  const headOf = scene => {
    let head = S.headName ? byName(scene, S.headName).node : null;
    if (!head) scene.traverse(o => { if (!head && o.isBone && /(^|[^a-z])head$/i.test(o.name) && !/top|end/i.test(o.name)) head = o; });
    return head;
  };
  const inScene = (node, scene) => { for (let at = node; at; at = at.parent) if (at === scene) return true; return false; };
  const position = node => { node.updateWorldMatrix(true, false); const e = node.matrixWorld.elements; return [e[12], e[13], e[14]]; };
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  /** How good a frame is for the action's own moment (higher is better); `angles` the watched bones' turns from rest (radians). */
  const scoreOf = (t, angles) => {
    switch (t.kind) {
      case 'highest': return Math.min(...t.points.map(node => position(node)[1])); // the lower of the hands, so "both up" needs both
      case 'apart': return distance(position(t.points[0]), position(t.points[1]));
      case 'together': return -distance(position(t.points[0]), position(t.points[1]));
      case 'to-face': { const face = position(t.ref); return -Math.min(...t.points.map(node => distance(position(node), face))); }
      default: return angles.reduce((sum, angle) => sum + angle, 0) * 180 / Math.PI;
    }
  };
  r.render = function (scene, camera) {
    let forcedUndo = null, label = null;
    try {
      S.last = { scene, camera }; S.frames++;
      const now = performance.now();
      if (now - S.meshesAt > 500 || !S.meshes.length || !S.meshes[0].parent) { S.meshes = findMeshes(scene); S.meshesAt = now; }
      if (S.peakOn) for (const mesh of S.meshes) for (const [name, index] of Object.entries(mesh.morphTargetDictionary)) { const v = mesh.morphTargetInfluences[index]; if (v > (S.peaks[name] ?? 0)) S.peaks[name] = v; }
      if (S.track) {
        const t = S.track;
        // The bones watched: the named ones (an arm action), else the head. Found once; again, from rest, when any of them is no longer in
        // the scene drawn (a model swapped under them: its bones keep their parents, only the old root left).
        if (!t.nodes || [...t.nodes, ...t.points, ...(t.ref ? [t.ref] : [])].some(node => !inScene(node, scene))) {
          t.ambiguous = [];
          const find = name => { const hit = byName(scene, name); if (hit.ambiguous) t.ambiguous.push(name); return hit.node; };
          t.nodes = t.bones ? t.bones.map(find).filter(Boolean) : [headOf(scene)].filter(Boolean);
          t.points = (t.pick?.points ?? []).map(find).filter(Boolean);
          t.ref = t.pick?.ref ? find(t.pick.ref) : null;
          const enough = t.pick && t.points.length === t.pick.points.length && (!t.pick.ref || t.ref);
          t.kind = enough ? t.pick.kind : 'angle';
          t.rest = null;
        }
        if (t.nodes.length) {
          // An arm: each bone's own joint turn (from its parent), so a shoulder is not counted again in the elbow and the hand. The head:
          // its world turn (a nod is the neck and the head together).
          const turns = t.bones ? t.nodes.map(node => node.quaternion.clone()) : t.nodes.map(node => { node.updateWorldMatrix(true, false); return node.getWorldQuaternion(node.quaternion.clone()); });
          if (!t.rest) t.rest = turns;
          else {
            const angles = turns.map((q, i) => q.angleTo(t.rest[i])), moved = Math.max(...angles) * 180 / Math.PI;
            if (moved > t.moved) t.moved = moved;
            // Only frames where a bone really moved count: below `minMoved` it is the idle's sway, or an action that never played.
            if (moved > 0 && moved >= t.minMoved) {
              const score = scoreOf(t, angles);
              if (score > t.best) { t.best = score; t.angle = angles.reduce((sum, angle) => sum + angle, 0) * 180 / Math.PI; t.at = now - t.t0; t.wantGrab = true; }
            }
          }
        }
      }
      if (S.forced) {
        label = S.forced.label;
        const undo = [];
        for (const mesh of S.meshes) for (const [name, value] of Object.entries(S.forced.weights)) {
          const index = mesh.morphTargetDictionary[name];
          if (index === undefined) continue;
          undo.push([mesh.morphTargetInfluences, index, mesh.morphTargetInfluences[index]]); mesh.morphTargetInfluences[index] = value;
        }
        forcedUndo = undo; S.forced.applied = undo.length;
      }
    } catch (error) { S.error = String(error?.stack ?? error).slice(0, 400); }
    own.call(r, scene, camera);
    try {
      if (forcedUndo) { grab(label); S.forcedDone = { label, applied: S.forced.applied }; S.forced = null; for (const [array, index, value] of forcedUndo) array[index] = value; }
      if (S.snap) { grab(S.snap); S.snap = null; }
      if (S.track?.wantGrab) { grab(S.track.label); S.track.wantGrab = false; }
    } catch (error) { S.error = String(error?.stack ?? error).slice(0, 400); }
  };
  S.names = () => [...new Set(S.meshes.flatMap(mesh => Object.keys(mesh.morphTargetDictionary)))];
  S.png = label => S.shots[label]?.toDataURL('image/png').split(',')[1] ?? null;
  return 'ok';
}

/** Starts watching the morph weights she really shows (the peaks per morph name). */
export function peaksStart() { const S = window.__shots; S.peaks = {}; S.peakOn = true; }
export function peaksStop() { const S = window.__shots; S.peakOn = false; return S.peaks; }
/** The head's bone found? (true when a head object was found in the scene) */
export function headFound() { const S = window.__shots; return !!S.last && !!(S.headName ? S.last.scene.getObjectByName(S.headName) : null); }
/**
 * Starts keeping the frame that best shows an action. Call, wait a moment, then trigger the action.
 * - `bones`: scene node names whose own joint turns are watched (an arm action); null: the head, by its world turn.
 * - `pick`: which frame is the action's moment, { kind, points, ref } with scene node names: 'highest' (the lowest of `points` is
 *   highest), 'apart' / 'together' (the two points furthest apart / nearest), 'to-face' (a point nearest `ref`). null, or a point not found:
 *   the frame where the watched bones turned furthest, added up.
 * - `minMoved` (degrees): a frame counts only once some watched bone turned at least this far from where it started.
 */
export function trackStart({ label, bones = null, pick = null, minMoved = 0 }) {
  const S = window.__shots; delete S.shots[label];
  S.track = { label, bones, pick, minMoved, kind: 'angle', nodes: null, points: [], ref: null, ambiguous: [], rest: null, best: -Infinity, angle: 0, moved: 0, at: 0, t0: performance.now(), wantGrab: false };
}
/**
 * Stops. `degrees`: the watched bones' turns added up at the kept frame; `moved`: the largest single-bone turn seen (degrees); `kind`: how
 * the frame was chosen; `bones`: how many watched bones were found; `ambiguous`: names more than one bone answered to.
 */
export function trackStop() {
  const S = window.__shots, t = S.track; S.track = null;
  return t ? { degrees: Math.round(t.angle * 10) / 10, moved: Math.round(t.moved * 10) / 10, kind: t.kind, atMs: Math.round(t.at), bones: t.nodes?.length ?? 0, ambiguous: t.ambiguous, found: !!S.shots[t.label] } : null;
}
/** The next drawn frame, copied to a picture called `label`. */
export function snapNext(label) { const S = window.__shots; delete S.shots[label]; S.snap = label; }
/** The next drawn frame, drawn with these morph weights (name -> value) and put back at once. */
export function forceNext({ label, weights }) { const S = window.__shots; delete S.shots[label]; S.forcedDone = null; S.forced = { label, weights, applied: 0 }; }
export function shotState(label) { const S = window.__shots; return { have: !!S.shots[label], applied: S.forcedDone?.label === label ? S.forcedDone.applied : null, error: S.error, size: S.shots[label] ? [S.shots[label].width, S.shots[label].height] : null }; }
export function shotPng(label) { return window.__shots.png(label); }
export function morphNames() { return window.__shots.names(); }
/**
 * The canvas' own head readout, in window pixels (null until the model reports it), with what says how fresh it is: `stamp` is what the app wrote
 * with it (n = drawn frames seen, cam = the camera key it was computed with, window-region-readout.ts) and `camNow` is the key of the camera the
 * page is drawing with right now (the same text, built the same way). `fresh` = the readout was computed with the camera being drawn now.
 */
export function headRegionNow() {
  const canvas = document.querySelector('#stage canvas');
  let region; try { region = JSON.parse(canvas?.dataset.interactionRegion ?? 'null'); } catch { region = null; }
  if (!region || !['x', 'y', 'axisXX', 'axisXY', 'axisYX', 'axisYY'].every(key => Number.isFinite(region[key]))) return null;
  let stamp; try { stamp = JSON.parse(canvas?.dataset.interactionRegionStamp ?? 'null'); } catch { stamp = null; }
  const stageEl = document.querySelector('#stage'), rect = stageEl.getBoundingClientRect(), camera = window.__shots?.last?.camera;
  let camNow = null;
  if (camera) {
    const r = v => Math.round(v * 1e4) / 1e4, p = camera.position, q = camera.quaternion;
    // The projection also depends on the aspect: the window size alone can lag it by one frame after a resize.
    const aspect = typeof camera.aspect === 'number' && Number.isFinite(camera.aspect) ? camera.aspect : stageEl.clientWidth / stageEl.clientHeight;
    camNow = [p.x, p.y, p.z, q.x, q.y, q.z, q.w, camera.fov, aspect, stageEl.clientWidth, stageEl.clientHeight].map(r).join(',');
  }
  // Stage-relative pixels (the camera is centred on the stage); `stage` says where the stage sits in the page (cheeks and the mouse need page pixels).
  return { region: { x: region.x, y: region.y, axisXX: region.axisXX, axisXY: region.axisXY, axisYX: region.axisYX, axisYY: region.axisYY, cheeks: region.cheeks ?? [] },
    stamp: stamp && typeof stamp.cam === 'string' ? { n: stamp.n, cam: stamp.cam } : null, camNow, fresh: !!stamp && !!camNow && stamp.cam === camNow,
    window: { width: rect.width, height: rect.height }, stage: { left: rect.left, top: rect.top, width: rect.width, height: rect.height }, page: { width: innerWidth, height: innerHeight } };
}

/** Panels side by side with a label under each and a title on top: [{ label, png (base64) | null }] -> a PNG (base64). `layout` from mosaicLayout. */
export async function composeMosaic({ layout, title, panels, width, height }) {
  const canvas = document.createElement('canvas');
  canvas.width = layout.width; canvas.height = layout.height;
  const g = canvas.getContext('2d');
  g.fillStyle = '#1b1d21'; g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = '#fff'; g.font = '16px sans-serif'; g.textBaseline = 'middle'; g.fillText(title, 8, layout.title / 2);
  for (let i = 0; i < panels.length; i++) {
    const cell = layout.cells[i], panel = panels[i];
    if (panel.png) {
      const image = new Image();
      await new Promise(resolve => { image.onload = resolve; image.onerror = resolve; image.src = `data:image/png;base64,${panel.png}`; });
      g.drawImage(image, cell.x, cell.y, width, height);
    } else { g.fillStyle = '#33363c'; g.fillRect(cell.x, cell.y, width, height); g.fillStyle = '#e59'; g.font = '14px sans-serif'; g.fillText('没拍成', cell.x + 10, cell.y + height / 2); }
    g.fillStyle = '#ddd'; g.font = '13px sans-serif'; g.fillText(panel.label, cell.x + 2, cell.y + height + layout.label / 2);
  }
  return canvas.toDataURL('image/png').split(',')[1];
}
