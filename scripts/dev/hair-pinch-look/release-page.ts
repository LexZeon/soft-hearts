// I-291: her hair let go, frame by frame, on the real small window stage in a headless page: what is drawn in each frame after the hand opens.
// Run it with ./release.mjs. No app, no profile, no network, no sound.
import * as T from 'three';
import { advance, drawnAt, openStage, type Ask } from './stage-page';

interface Release extends Ask {
  /** Presses: [side (-1: left on the picture, 1: right), how far below the middle of her head (head widths)]. */
  at: [number, number][];
  /** Pulls: [outward, down], head widths. */
  pulls: [number, number][];
  frames: number; fps: number; size?: number;
}
(window as any).hairRelease = async (ask: Release) => {
  const { stage, container, errors, meshes, camera, screen } = await openStage(ask), head = stage.hairPinch.body.head as T.Object3D;
  const ray = new T.Raycaster(), canvas = stage.renderer.domElement as HTMLCanvasElement, dt = 1000 / ask.fps;
  const middle = screen(head.getWorldPosition(new T.Vector3())), width = stage.hairPinch.body.frame.world(head, new T.Matrix4()).elements;
  const right = new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize().multiplyScalar(Math.hypot(width[0], width[1], width[2])), at = head.getWorldPosition(new T.Vector3());
  const wide = screen(at.clone().add(right)).x - screen(at.clone()).x, centre = new T.Vector3(width[12], width[13], width[14]);
  Object.assign(centre, screen(centre));
  const side = Math.round(wide * 1.9), x0 = Math.round(centre.x - side / 2), y0 = Math.round(centre.y - side * .47);
  const ratio = canvas.width / ask.w;
  const crop = () => { stage.render(); const c = document.createElement('canvas'); c.width = c.height = ask.size ?? 300; const g = c.getContext('2d', { willReadFrequently: true })!; g.fillStyle = '#98a9a8'; g.fillRect(0, 0, c.width, c.height); g.drawImage(canvas, x0 * ratio, y0 * ratio, side * ratio, side * ratio, 0, 0, c.width, c.height); return c; };
  /** Picture points of bare cheek (the lower half of her face, well inside its outline) with hair drawn over them now: the same frame with the pull taken away shows skin there. */
  const skin = (d: Uint8ClampedArray, i: number) => d[i] > 190 && d[i] - d[i + 2] > 12;
  const onFace = (now: HTMLCanvasElement) => {
    const draw = stage.hairPinch.body.draw.uniforms.shHairOn, was = draw.value; draw.value = 0; const still = crop(); draw.value = was;
    const n = now.width, [a, b] = [now, still].map(c => c.getContext('2d')!.getImageData(0, 0, n, n).data), k = side / n; let count = 0;
    for (let i = 0; i < n * n; i++) {
      const dx = (x0 + (i % n) * k - centre.x) / wide / .5, dy = (y0 + Math.floor(i / n) * k - centre.y) / wide / .6;
      if (dy > 0 && dx * dx + dy * dy < .88 ** 2 && skin(b, i * 4) && !skin(a, i * 4)) count++;
    }
    return count;
  };
  const strips: { name: string; png: string }[] = [], rows: unknown[] = [];
  for (const [way, down] of ask.at) for (const [out, drop] of ask.pulls) {
    // The first hair seen from outside at this height, a little further in.
    const y = centre.y + down * wide; let x = NaN;
    for (let q = centre.x + way * wide * .95; way * (q - centre.x) > 0; q -= way * 2) { ray.setFromCamera(new T.Vector2(q / ask.w * 2 - 1, 1 - y / ask.h * 2), camera); if (drawnAt(meshes, ray)?.hair) { x = q - way * wide * .07; break; } }
    const name = `${way < 0 ? 'left' : 'right'}-${down}-pull-${out}`, hold = Number.isFinite(x) ? stage.hairStart(x, y) : null;
    if (!hold) { rows.push({ name, taken: false }); continue; }
    const list = [crop()], shown: number[] = [], face: number[] = [];
    for (let i = 1; i <= 36; i++) { const k = Math.min(1, i / 18); hold.move(x + way * out * wide * k, y + drop * wide * k); advance(1000 / 60); }
    list.push(crop());
    hold.release(x + way * out * wide, y + drop * wide);
    for (let i = 0; i < ask.frames; i++) { advance(dt); list.push(crop()); face.push(onFace(list.at(-1)!)); shown.push(+(way * (stage.hairPinch.pulls[0]?.shown.x ?? 0)).toFixed(3)); }
    const n = Math.ceil(list.length / 2), one = list[0].width, sheet = document.createElement('canvas'); sheet.width = n * one; sheet.height = 2 * one;
    const g = sheet.getContext('2d')!; g.font = '16px sans-serif';
    list.forEach((c, i) => { const px = (i % n) * one, py = Math.floor(i / n) * one; g.drawImage(c, px, py); g.fillStyle = '#000'; g.fillText(i === 0 ? 'before' : i === 1 ? 'held' : `${i - 1}  ${shown[i - 2]}`, px + 6, py + 18); g.strokeStyle = '#345'; g.strokeRect(px + .5, py + .5, one - 1, one - 1); });
    strips.push({ name, png: sheet.toDataURL('image/png').split(',')[1] }); rows.push({ name, taken: true, x: Math.round(x), y: Math.round(y), shown, face });
    for (let i = 0; i < 200 && stage.hairPinch.active; i++) advance(1000 / 60);
    stage.hairPinch.drop(); for (let i = 0; i < 5; i++) advance(1000 / 60);
  }
  stage.render(); const still = canvas.toDataURL('image/png').split(',')[1];
  stage.dispose(); container.remove();
  return { rows, strips, errors, wide, middle, centre: centre.toArray(), still };
};
