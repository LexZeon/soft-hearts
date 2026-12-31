/**
 * A stage with model A on screen and no renderer, for the tests of changing the model (docs/claude/2026-12-24-swap-keeps-her.md): the real
 * applySettings, loadModel, face rules and pull; the models are the synthetic VRM, read through the real loader. The next model's stand
 * (her last missing piece) comes when `stands[n]()` is called.
 */
import type { TestContext } from 'node:test';
import { Scene } from 'three';
import { UnboundWindowStage } from '../../src/unbound/window-mode/window-stage';
import { DEFAULT_CAMERA, WindowView } from '../../src/unbound/window-mode/window-view';
import { WindowBodyFit, WindowLoadFraming } from '../../src/unbound/window-mode/window-load-framing';
import { WindowPull } from '../../src/unbound/window-mode/window-pull';
import { syntheticVrm } from './synthetic-vrm';

export const URL_A = 'http://model.invalid/a.vrm', URL_B = 'http://model.invalid/b.vrm', URL_C = 'http://model.invalid/c.vrm';
export const settingsFor = (url: string, breath?: number) => ({ camera: { ...DEFAULT_CAMERA }, model: { url }, pet: { followMouse: true, breath }, // no-pet-ok: settings key
  motionLayers: { pose: null, gesture: null, expression: null } });
export const tick = async (until: () => boolean) => { for (let i = 0; i < 2000 && !until(); i++) await new Promise<void>(resolve => setImmediate(resolve)); };
/** What must be over without any clock moving (a failed load): a rule that waits for a fade here fails instead of hanging the file. */
export async function over(work: Promise<unknown>, what: string) {
  let done = false, failed: unknown = null;
  work.then(() => { done = true; }, error => { done = true; failed = error; });
  await tick(() => done);
  if (!done) throw new Error(`still waiting: ${what}`);
  return failed;
}
/** Stands in for a part of the stage: any member, any depth, any call. */
export const part = (): any => { const p: any = new Proxy(function () {}, { get: (t: any, key) => key === 'then' ? undefined : key in t && key !== 'name' && key !== 'length' ? t[key] : p, apply: () => p }); return p; };
export const goodModel = () => new Response(syntheticVrm() as BodyInit);
export const lockedModel = () => new Response('locked', { status: 500 });

export function swapStage(t: TestContext, answer: (url: string) => Response | Promise<Response> = goodModel) {
  const was = globalThis.fetch, events = (globalThis as any).ProgressEvent, own = (globalThis as any).self, page = (globalThis as any).document, reads: string[] = [];
  (globalThis as any).self ??= globalThis; (globalThis as any).document ??= { hidden: false };
  globalThis.fetch = async input => { const url = String((input as Request)?.url ?? input); reads.push(url); return answer(url); };
  (globalThis as any).ProgressEvent ??= class { constructor(public type: string, init?: object) { Object.assign(this, init); } };
  t.after(() => { globalThis.fetch = was; (globalThis as any).ProgressEvent = events; (globalThis as any).self = own; (globalThis as any).document = page; });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const view = new WindowView({ clientWidth: 480, clientHeight: 720 } as HTMLElement, { frameUnframed: true }, { cameraSet() {} });
  view.resize(480, 720); view.bounds = { height: 21, width: 12, baseY: 0, centerX: 0 }; view.setCamera(DEFAULT_CAMERA);
  const errors: string[] = [], said: [string, string | undefined][] = [], cards: unknown[] = [], stands: (() => void)[] = [], beats: boolean[] = [];
  /** What reached the figure of A, by name. */
  const asked: string[] = [];
  const hit = { part: 'arm', side: 1, group: 'arm', heightPx: 10 };
  const figure = { mesh: { parent: {} }, setBreath() { asked.push('breath'); }, setClips() {}, pullHit: () => { asked.push('pullHit'); return hit; }, pullStart: () => { asked.push('pullStart'); return true; } };
  let disposed = 0;
  const old = { figure, dispose() { disposed++; } };
  const face = part(); face.setCard = (card: unknown) => { cards.push(card); }; face.speechBeat = (_word: string, allowed: boolean) => { beats.push(allowed); return allowed; };
  const stage = Object.assign(Object.create(UnboundWindowStage.prototype), {
    options: { frameUnframed: true, onError: (s: string) => errors.push(s), onStatus: (s: string, phase?: string) => said.push([s, phase]) }, view, settingsGeneration: 0, modelGeneration: 1, holding: 0, modelUrl: URL_A, motionKey: 'A',
    loaded: { url: URL_A }, pendingModel: Promise.resolve(), tools: { modelCleared() {} }, cameraEdit: { interacting: false }, presence: 1, presenceTarget: 1, loadFraming: new WindowLoadFraming(), bodyFit: new WindowBodyFit(),
    renderer: { domElement: { style: {} }, render() {}, compile() {} }, lively: part(), face, motions: part(), body: old, posedBody: old, moodView: null, modelLeaving: false, pace: { wake() {} }, games: { hands: { active: false }, armsHeld: () => false },
    host: { isBehaviorModelSupported: async () => false, getRestStand: () => new Promise<null>(resolve => { stands.push(() => resolve(null)); }) },
    lidFollow: { loading() {}, loaded: () => false, forget() {}, stays() { asked.push('lids'); } }, idle: Promise.resolve(null), random: () => 0.5,
    clearModel(this: any) { this.body?.dispose(); this.body = this.posedBody = this.loaded = null; this.presence = this.presenceTarget = 0; },
    speakingSources: new Set(), idleHold: part(), reactions: part(), ownLife: part(), physics: part(), readouts: part(), scene: new Scene(),
    refreshBlush() {}, attachHair() {}, gameView: () => null, hostVisible: true, container: { clientWidth: 480, clientHeight: 720 },
  });
  view.interactionRegion = () => ({ x: 1 }) as never; // enough of a head and contact that the one on screen can be touched
  const blush = part(); blush.painter = null;
  Object.assign(stage, { head: {}, contact: {}, blush });
  Object.defineProperty(stage, 'pull', { value: new WindowPull(stage.pullPorts()) }); // the ports its constructor gives the pull
  /** Lets the outgoing body's fade run out. */
  const faded = async () => { await tick(() => stage.presenceTarget === 0); t.mock.timers.tick(400); await new Promise<void>(resolve => setImmediate(resolve)); };
  return { stage, view, errors, said, cards, stands, old, asked, beats, reads, faded, disposed: () => disposed };
}
