// A tiny browser stand-in so the real-picture tool's page functions (scripts/model-shots/real-shots-page.mjs) run in Node: a fake renderer,
// canvas and document, and three.js objects for her bones. The page module's functions are the very source Playwright sends into the window,
// so this tests what ships. Adapted from DeepSeek's C-487 review harness. Importing this module starts nothing.
import { Bone, Object3D, Quaternion, Vector3 } from 'three';

/** Fake window/document/renderer. `state.frame` is the drawn-frame number; every canvas a grab makes records it. */
export function makeDom() {
  const state = { frame: 0 };
  globalThis.window = { __lookThree: { renderers: [], scenes: [] } };
  globalThis.document = {
    createElement: () => ({ width: 0, height: 0, _frame: state.frame, getContext: () => ({ fillStyle: '', fillRect() {}, drawImage() {} }), toDataURL: () => 'data:image/png;base64,' }),
  };
  const renderer = { domElement: { isConnected: true, width: 480, height: 640 }, render() {} };
  globalThis.window.__lookThree.renderers.push(renderer);
  return { state, renderer };
}

/** A fresh fake window with the page's renderer wrapper installed. */
export function installed(page) {
  const env = makeDom();
  const result = page.installShots({ bg: '#1b1d21', headName: null });
  if (result !== 'ok') throw new Error(`installShots: ${result}`);
  return env;
}

export const ARM_NAMES = ['leftUpperArm', 'leftLowerArm', 'leftHand', 'rightUpperArm', 'rightLowerArm', 'rightHand'];

/** Two arm chains under one root (bones, named as ARM_NAMES), the hands half a metre out from the shoulders, and a head. */
export function makeBody(scene, tag = 'a') {
  const root = new Object3D(); root.name = `body-${tag}`; scene.add(root);
  const add = (name, parent, x = 0, y = 0) => { const bone = new Bone(); bone.name = name; bone.position.set(x, y, 0); parent.add(bone); return bone; };
  const leftUpperArm = add('leftUpperArm', root, 0.2, 1.4), leftLowerArm = add('leftLowerArm', leftUpperArm, 0.25), leftHand = add('leftHand', leftLowerArm, 0.25);
  const rightUpperArm = add('rightUpperArm', root, -0.2, 1.4), rightLowerArm = add('rightLowerArm', rightUpperArm, -0.25), rightHand = add('rightHand', rightLowerArm, -0.25);
  const head = add('head', root, 0, 1.6);
  return { root, leftUpperArm, leftLowerArm, leftHand, rightUpperArm, rightLowerArm, rightHand, head };
}

/** Sets a bone's own turn (degrees about one axis, from its parent). */
export function turn(bone, degrees, axis = 'x') {
  const unit = new Vector3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0);
  bone.quaternion.copy(new Quaternion().setFromAxisAngle(unit, degrees * Math.PI / 180));
}

/** Draws one frame through the wrapped renderer; returns its number. */
export function draw(env, scene) {
  env.state.frame += 1;
  env.renderer.render(scene, {});
  return env.state.frame;
}

/** The frame number whose picture was kept for `label` (null: none). */
export function keptFrame(label) {
  return globalThis.window.__shots?.shots?.[label]?._frame ?? null;
}
