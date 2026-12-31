// Pictures of ./scenes.ts, drawn in headless Edge (./capture.mjs): her window's own view and a closer look from her side and back.
import * as T from 'three';
import { loadVrmForEngine } from '../../../src/stage';
import { fileOrderRenderer } from '../../../src/foundation/draw-order';
import { addStageLights } from '../../../src/stage/model-loading';
import { loadBundledIdle } from '../../../src/unbound/motion/bundled-idle';
import { SCENES, runScene, type SceneName } from './scenes';

(window as unknown as { hairShots: unknown }).hairShots = async (ask: { url: string; scene: SceneName; fps: number }) => {
  const random = Math.random; let x = 19; Math.random = () => ((x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296);
  const idle = await loadBundledIdle(`${location.origin}/src/unbound/index.html`), model = await loadVrmForEngine(ask.url);
  const W = 420, H = 640, renderer = fileOrderRenderer(new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }));
  renderer.setPixelRatio(1); renderer.setSize(W, H); renderer.outputColorSpace = T.SRGBColorSpace;
  const canvas = new OffscreenCanvas(W * 3, H), g = canvas.getContext('2d')!;
  const stills: { t: number; image: string }[] = [], { seconds, stills: at } = SCENES[ask.scene], near = new T.PerspectiveCamera(30, W / H, 0.1, 3000);
  let lit = false, taken = 0;
  await runScene(ask.scene, model, idle, { fps: ask.fps, seconds, onFrame: async ({ t, standard, scene, camera }) => {
    if (!lit) { lit = true; scene.background = new T.Color('#c9ccc4'); addStageLights(scene); }
    if (taken >= at.length || t < at[taken] - 1e-6) return;
    taken++;
    await new Promise(r => setTimeout(r, 300)); // embedded textures
    const head = standard.model.bone('head')!.getWorldPosition(new T.Vector3()), chest = standard.model.bone('upperBody2')!.getWorldPosition(new T.Vector3());
    const look = head.clone().add(chest).multiplyScalar(0.5);
    // Her own front, from the hips' turn, so "from behind" stays behind while she turns.
    const front = new T.Vector3(0, 0, 1).applyQuaternion(standard.standardBone('lowerBody')!.getWorldQuaternion(new T.Quaternion())).setY(0).normalize();
    const views: T.PerspectiveCamera[] = [camera];
    for (const degrees of [80, 150]) {
      const from = front.clone().applyAxisAngle(new T.Vector3(0, 1, 0), degrees * Math.PI / 180).multiplyScalar(22).add(look); from.y += 6;
      const cam = near.clone(); cam.position.copy(from); cam.lookAt(look); cam.updateMatrixWorld(true); views.push(cam);
    }
    g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, H);
    views.forEach((cam, k) => { renderer.render(scene, cam); g.drawImage(renderer.domElement, k * W, 0); });
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 }), b = new Uint8Array(await blob.arrayBuffer());
    let s = ''; for (let j = 0; j < b.length; j += 32768) s += String.fromCharCode(...b.subarray(j, j + 32768));
    stills.push({ t, image: btoa(s) });
  } });
  renderer.dispose(); Math.random = random;
  return stills;
};
