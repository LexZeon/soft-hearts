/**
 * Unbound U1: the Unbound window's page (docs/claude/2026-11-12-unbound-u1-part1.md).
 *
 * Her world drawn through the screen-camera, her body (figure.ts) with the companion's idle motion and breath, the cursor test that
 * switches click-through only over her, a reply bubble, and the developer overlay. It talks to the host only through
 * window.unbound (electron/unbound/preload-api.ts).
 */
import { notAppeared } from './page-language'; // first: it sets the language
import { uiText } from '../foundation/ui-language';
import { SRGBColorSpace, Scene, WebGLRenderer } from 'three';
import { fileOrderRenderer } from '../foundation/draw-order';
import { fitCanvas, keepContext } from './canvas-keep';
import type { UnboundApi } from '../../electron/unbound/preload-api';
import { InteractiveToggle } from '../../shared/unbound/hit-test';
import { FigureCatch } from './catch-region';
import { SoftReporter, StagePixelProbe, wholeRenderer } from '../stage'; // SoftReporter: 2026-12-01, the 「软软的」 settings page hears what her stage can do
import { summarize, type UnboundScene } from '../../shared/unbound/scene';
import { addStageLights } from '../stage/model-loading';
import { configureFigurePhysics, FigurePhysicsSync, physicsSettingsFor } from './figure-physics'; // her hair and chest physics
import type { VmdDataTransform } from '../foundation/vmd';
import { pixelsPerUnit, placeholderWorld } from './camera';
import { PageCamera } from './camera-view/page'; // I-271: the user's camera
import { FloorFraming } from './floor-framing'; // the floor follows her (2026-11-21)
import { UNITS_PER_M, UnboundFigure } from './figure';
import { applyBody, clipsFor, keyOfFigure, keyOfMotion, refreshLoadedFigure } from './figure-scene';
import { DebugOverlay } from './overlay';
import { ReplyBubble, SaidLine, SensesLight } from './bubbles'; // Unbound v1 step 2: the reply bubble, the user's line, the senses light
import { HerEmoji } from './emoji'; // 2026-11-30: the standalone emoji beside her head
import { PressFogView } from './press-fog-view'; // 2026-12-05: the glass fog of a kiss that presses (贴 v2)
import { UnboundMouth } from './mouth';
import { MouthJournal } from './mouth-journal';
import { sanitizeFillerShape } from '../../shared/voice'; // 2026-11-20: her short sounds in a call
import { prepareFigure, readFigureCheck } from './figure-next';
import { whileOldStays } from './old-stays';
import { LidShapeFollow } from './model/lid-shape-choice';
import type { StandardBody } from './model/standard-body';
import { ShownReporter } from './shown-reporter'; // read-aloud: tells the host which reply text the bubble has painted
import { ClickReporter } from './click-reporter';
import { UnboundPull } from './pull-input'; // step 5: pulling her
import { createPullDot } from './pull-dot';
import { hearPresses, routePointer } from './pointer-router';
import { STICK_KNOBS } from '../../shared/unbound/pull-stick';
import { NearReturn, nearBodyOf, nearStations } from './pull-near'; // I-159 E: pulled near, the face and eyes stations
import { parsePullAnswer } from '../../shared/unbound/pull';
import { followClamps, reportReady, settleStart, startPlacement, type BodyReport } from './her-spot'; // I-212: screen terms
import { LoadReporter } from './load-progress'; // the entry waits while her first load moves forward (shared/unbound/entry-wait.ts)
import { BodyMeter } from './body-meter';
import { BodyHit } from './body-hit'; // her silhouette: hit test, click part, nearest point (I-164: a VRM's from its own meshes)
import { NEAR_DEFAULT_M } from './camera';
import { Director, type DirectorWorld } from './director/director';
import { PEEK_LENS } from './director/peek-lens';
import { closeMomentAction } from './director/close-moment';
import { SpeechBeat, SpeechBubbleGate } from './director/speech-beat';
import { actionNow, endForPull, type ActionOwners } from './action-now'; // 2026-11-23: the one interruption arbiter, the page's side
import { ProceduralGenerator } from './motion/procedural';
import type { PeekCommand } from '../../shared/unbound/director';
import { takePeekCommand } from './director/peek-command';
import { ActPlayer, type ActEnd } from './director/acts';
import { unboundSpeechBeats } from './speech-beat-player'; // 边说边演
import { PerfManager } from './perf';
import { gpuOfContext, unboundGlOptions } from './gl-options';
import { GroundShadow } from './ground-shadow';
import { setGroundShadowOn } from '../../shared/unbound/ground-shadow';
import { keepLast, startStatsReport } from './stats-report';
import { bubbleLink } from './bubble-link';
import { HeadLocator } from './head-spot'; // where her head is on the window (split out 2026-11-18)
import { overlayText } from './debug-lines';
import { PeekMetrics, peekBonesOf } from './peek-metrics';
import { createProbe } from './probe'; // window.__unboundProbe
import { UnboundIdleLayer, idleWanted } from './motion/unbound-idle'; // the StayStill idle under everything else
import { createBundledIdle, loadBundledIdle } from './motion/bundled-idle';
import { perfKey, type PerfTier } from '../../shared/unbound/perf-tiers';
import { LifePlayer } from './life/player'; // step 4: her own life (docs/claude/2026-11-17-unbound-step4.md)
import { LIFE_ACTION_IDS } from '../../shared/unbound/life/registry';
import { HerOut, herGazeDebug, herTouchable, measureWindowModel, withActs } from './her'; // I-154 follow-up: her face, touch-head by mood, pinch, the snack mouth
import { StagePage } from './company/stage-page'; // I-209
import { FigureSwap } from './figure-swap';
import { FloorCrossing, floorOf } from './floor-crossing'; // I-297: from one screen to another
import type { OwnInvolvement } from '../../shared/unbound/company/extra-pace';
import './camera-view/edit.css';
import { heldClose } from './camera-view/held';
import './her/games.css'; // batch B: the companion window's game overlays on this page (their own style sheets)

declare global { interface Window { unbound?: UnboundApi; __unboundProbe?: unknown } }

const PRESENCE_IN_MS = 450;
const PRESENCE_OUT_MS = 300;

const api = window.unbound;
const root = document.getElementById('unbound')!;
// Quality tier (docs/claude/2026-11-23-unbound-quality-tier.md); busy: no self-test then; ?perf=, ?perfquiet=0 are for the measuring script.
const pageParams = new URLSearchParams(location.search);
const perfPin = pageParams.get('perf');
const perf = new PerfManager({
  storage: (() => { try { return window.localStorage; } catch { return null; } })(),
  onTier: tier => applyTier(tier),
  pin: perfPin === 'high' || perfPin === 'medium' || perfPin === 'low' ? perfPin : null,
  quiet: pageParams.get('perfquiet') !== '0', pace: pageParams.get('pace') !== '0', onPixel: fitPixels,
  busy: () => loading || speech.active || speechGate.holding > 0 || bubble.shown || said.shown || emoji.shown || (mouth?.isSpeaking ?? false) || Object.values(current?.senses ?? {}).some(Boolean),
});
const renderer = wholeRenderer(fileOrderRenderer(new WebGLRenderer(unboundGlOptions(perf.startTier.antialias))));
perf.gpu = gpuOfContext(renderer.getContext()); fitPixels();
renderer.outputColorSpace = SRGBColorSpace;
renderer.setClearColor(0x000000, 0);
const ground = new GroundShadow(renderer);
renderer.domElement.className = 'unbound-stage';
root.append(renderer.domElement);
// After a graphics reset (canvas-keep.ts); while it is lost she is not drawn, so no hand is on her and the window lets the mouse through.
const context = keepContext(renderer.domElement, { lost: () => catching.reset(), probe: { forgetContext: () => pixelProbe.forgetContext() }, notice: text => said.showNotice(text) });
const scene = new Scene();
addStageLights(scene);
const eye = new PageCamera(root, api ?? null, { silhouette: () => silhouette.shown, editing: on => { if (on) letGoOfHer(); }, alone: (): boolean => stage.present < 2, held: (): boolean => heldClose(director.active, director.phase, figure?.placement ?? null, current?.world.placement ?? null) }), camera = eye.view; // I-271: eye.lens is her world's
const bubble = new ReplyBubble(root, () => { void api?.showAll().catch(() => {}); });
const shownReport = new ShownReporter(report => { void api?.shown(report).catch(() => {}); }); // read-aloud (docs/claude/2026-11-15-unbound-read-aloud.md)
document.addEventListener('visibilitychange', () => shownReport.reset()); // hidden and shown again: the host forgot; say it once more
const said = new SaidLine(root);
const lights = new SensesLight(root);
const softReporter = new SoftReporter('unbound');
const pressFog = new PressFogView(root);
const emoji = new HerEmoji(root, report => { void api?.emojiShown(report).catch(() => {}); }, [bubble, said, lights]);
let mouth: UnboundMouth | null = null, speakingNow = false, fillerNow: number | null = null;
const mouthLog = new MouthJournal(api ? e => api.stageMouth(e) : null);
const debug = new DebugOverlay(scene, root);

let current: UnboundScene | null = null;
let figure: UnboundFigure | null = null;
/** I-152 step 2: the standard body when she is a VRM (the figure drives its skeleton), else null. */
let standard: StandardBody | null = null;
const swap = new FigureSwap(); // which model is on screen, which was asked for
const lidFollow = new LidShapeFollow(); // I-281 step 2: the 闭眼修整 choice the shown model's lids were made with (a flip while she loads: C-472)
let motionKey = '';
const physics = new FigurePhysicsSync();
let transform: VmdDataTransform | undefined;
const silhouette = new BodyHit(); // her silhouette (body-hit.ts; a VRM's from its own meshes)
const framing = new FloorFraming(eye.lens);
let frustum = eye.through(framing.apply(placeholderWorld(innerWidth, innerHeight)));
const headLocator = new HeadLocator(camera, () => figure, () => frustum);
const headSpot = () => headLocator.spot(), headOnWindow = () => headLocator.onWindow();
// I-154 (src/unbound/her/): touch and snacks only at her body.
const her = new HerOut(root, api ?? null, { camera, worldCamera: eye.lens, floor: framing, pixels: (units, ahead) => units * pixelsPerUnit(frustum, innerHeight, ahead),
  hairEnabled: () => { const h = current?.physics?.hair; return !loading && !!h?.enabled && h.strength > 0; },
  canTouch: touchable, bodyDistance: (x, y) => silhouette.distance(x, y), notice: message => said.showNotice(message), scene, bubble, head: headSpot, pointer: () => swap.changing || eye.editing ? { ...pointer, inside: false } : pointer, others: () => stage.others, home: () => current?.world.placement ?? null }); // B, G
let loadGeneration = 0;
/** One rule for every hand on her; not while the next one is prepared. */
function touchable(): boolean { return herTouchable({ peekForcing: false, presence, hidden: document.hidden, changing: swap.changing || context.lost }); }
const loadReport = new LoadReporter(progress => api?.loading(progress));
/** Canvas presence 0..1 (fades, never pops); target and the rate it moves at per ms. */
let presence = 0, presenceTarget = 0, presenceRate = 1 / PRESENCE_IN_MS;
const fade = (to: number, ms: number) => { presenceTarget = to; presenceRate = 1 / ms; };
let clicks = 0;
const meter = new BodyMeter();

// ---- U2: the director (docs/claude/2026-11-12-unbound-peek.md) -----------------------------------------------------------------
// E3 (docs/claude/2026-11-14-unbound-night-e3-speech.md): the opening beat before she speaks; its gate holds her bubble during the turn.
const speech = new SpeechBeat();
const director: Director = new Director([PEEK_LENS, closeMomentAction({ near: () => pullNear(), pressM: () => figure?.softPressReachM() ?? 0, ...her.closeHooks() })], new ProceduralGenerator(), report => { void api?.peekReport(report).catch(() => {}); }, speech);
const speechGate = new SpeechBubbleGate(speech, value => { bubble.receive(value); beats.receive(value); }); // 边说边演: a beat follows the words as the bubble lets them out
her.holdForWords(speech); // her action of a reply waits for its words to come out (window-turn-hands.ts, Codex T-1764)
let nearM = NEAR_DEFAULT_M, softPx = 0;
// U2 E2 (docs/claude/2026-11-14-unbound-night-e2-autonomy.md): her own acts, only the preview probe starts one (`timeScale` slows her clock there).
const acts = new ActPlayer(new ProceduralGenerator(), end => { lastActEnd = end; });
const beats = unboundSpeechBeats(new ProceduralGenerator(), her, api, () => figure, camera); // 边说边演 (I-175 waiting mouths; I-185 kiss/hug ask the host)
const life = new LifePlayer(LIFE_ACTION_IDS, report => { void api?.lifeReport(report).catch(() => {}); }, () => idleLayer.quickBusy);
her.yieldLife = () => life.yieldNow(); // B, G: a game or her sleep: her own life gives way
let lastActEnd: ActEnd | null = null, probeTimeScale = 1;
// Her idle (docs/claude/2026-11-14-staystill-idle.md「接进 Unbound」): the shipped model, read once; unreadable: the procedural idle.
const bundledIdle = loadBundledIdle(location.href);
const idleFor = async (heightM: number) => createBundledIdle(heightM, await bundledIdle, 1 + Math.floor(Math.random() * 1e6));
const idleLayer = new UnboundIdleLayer(idleFor);
const stage: StagePage = new StagePage({ api: api ?? null, figure: () => figure, scene: () => current, shownOnStage: () => her.tellArms(), faceM: () => framing.faceHeightM, dipM: () => director.cameraDipM, closing: () => director.active,
  pulled: () => pulls.active, occupied: () => director.active || pulls.active || life.walking || acts.active || beats.active || nearReturn.busy, unitsPerM: UNITS_PER_M, outline: x => silhouette.halfAcross(x), involvement });
/** I-297: from one screen to another (floor-crossing.ts): nothing of hers keeps the old screen's metres, and she is whole on one of them. */
const crossing = new FloorCrossing({
  edge: async (side, ask) => api?.edge(side, ask), stands: floor => { void api?.floor(floor).catch(() => {}); },
  fade, cut: () => { presence = 0; renderer.domElement.style.opacity = '0'; }, unseen: () => presence === 0,
  loading: () => loading, size: () => ({ width: innerWidth, height: innerHeight }), figure: () => figure, busy: () => director.active || life.walking || beats.active,
  letGo: () => { pulls.cancel(); nearReturn.cancel(); if (her.hairPinch) her.cancelHair(); pointer.inside = false; pointer.buttons = 0; catching.reset(); },
  parts: [director, life, beats, stage, { changeFloor: () => framing.cut() }, eye], clock: () => performance.now(), later: (run, ms) => { setTimeout(run, ms); },
});
const peekMetrics = new PeekMetrics(); // preview metrics (Codex T-246a metrics.md M2 / M5), peek-metrics.ts
/** 2026-11-23: what a press on her meets now, and what a large pull ends (src/unbound/action-now.ts). */
const owners: ActionOwners = { director, speech, acts, beats, life };
function directorWorld(): DirectorWorld | null {
  if (!current) return null;
  const place = current.world.placement;
  return { lens: eye.world(frustum), home: { x: place.xM, z: -place.depthM } };
}
const onPeek = (value: PeekCommand) => takePeekCommand(value, director, directorWorld(), !!figure, () => { catching.reset(); peekMetrics.start(peekBones(), figure!.mesh.morphTargetInfluences ?? []); });
const peekBones = () => peekBonesOf(figure?.mesh);
let peekWasActive = false;
/** After her frame: the near plane follows her nearest point, the lens softness her eye's distance (the knob), the preview's metrics. */
function peekFrame(raw: number): void {
  if (!figure || !current) return;
  const next = eye.near(silhouette.ends, silhouette.radii());
  if (Math.abs(next - nearM) > 1e-5) { nearM = next; frustum = eye.through(framing.apply(current.world, nearM)); }
  const px = peekMetrics.lens(directorWorld()?.lens ?? null, figure.sense?.eyes, director.active, current.peekSoftness ?? 0);
  if (px !== softPx) { softPx = px; renderer.domElement.style.filter = px > 0 ? `blur(${px}px)` : ''; }
  peekMetrics.track(director.active, director.phase, peekBones, figure.mesh.morphTargetInfluences ?? [], raw);
}

// ---- click-through only over her ----------------------------------------------------------------------------------------------
const roundTrips: number[] = [], hitTimes: number[] = [];
let toggles = 0;
const toggle = new InteractiveToggle(on => {
  toggles++;
  const started = performance.now();
  api?.setInteractive(on).then(() => { keepLast(roundTrips, performance.now() - started); }, () => { /* refused: stays as the host left it */ });
});
const pointer = { x: -1, y: -1, buttons: 0, inside: false };
// Her capsules say "near her"; one block of the drawn frame says "her" (catch-region.ts). The senses light and the game controls take it directly.
const pixelProbe = new StagePixelProbe();
const catching = new FigureCatch({ toggle, pointer, available: () => !!figure && touchable(), probe: (x, y, signal) => pixelProbe.request(x, y, signal),
  bodyDistance: (x, y) => { const t = performance.now(); const d = silhouette.distance(x, y); keepLast(hitTimes, performance.now() - t); return d; },
  otherDistance: (x, y) => { const light = lights.distance(x, y); lights.hover(light <= 0); return Math.min(light, bubble.distance(x, y), her.play?.distance(x, y) ?? Infinity, eye.distance(x, y)); } });
function hitTest(): void { if (!pointer.inside) lights.hover(false); catching.move(pointer.x, pointer.y, pointer.buttons); }
// Step 2: a single click on her is reported once (the host reports the touch and opens the small input box); what she does is hers.
const clicks2 = new ClickReporter({
  nearest: (x, y) => silhouette.nearest(x, y), names: index => silhouette.names(index), head: () => headSpot() ?? null,
  eligible: () => toggle.interactive && touchable(),
  send: report => { void api?.touch(report).catch(() => {}); }, clock: () => performance.now(),
});
// Step 5 (pull-input.ts): a press on her that moves or is held is a pull (a quick one stays the click above); she may walk along.
const nearReturn = new NearReturn();
const pullNear = () => { const world = directorWorld(), body = figure ? nearBodyOf(figure) : null; return world && body ? nearStations(world.lens, body) : null; };
const pulls = new UnboundPull({
  wheelTaken: () => nearReturn.cancel(),
  near: pullNear, viewerDistanceM: () => current?.world.viewerDistanceM ?? 0.55, nearEnd: (outcome, face) => nearReturn.begin(outcome, face, performance.now()),
  figure: () => figure, view: () => ({ camera, width: window.innerWidth, height: window.innerHeight }),
  eligible: () => toggle.interactive && touchable(),
  action: () => actionNow(owners), endAction: kind => { endForPull(kind, owners); }, // 2026-11-23: a small press only sways her; a large one ends what she does
  send: async message => { const answer = await api?.pull(message); return message.phase === 'start' ? parsePullAnswer(answer) : undefined; },
  ...followClamps(() => current, () => figure, () => pullNear()?.eyeDepthM),
  clock: () => performance.now(), refuse: group => her.pullRefused(group), // B: holding hands
  edge: side => { void crossing.push(side); }, // I-297: pushed against this display's edge: the next display
  dot: createPullDot(document, STICK_KNOBS.deadZonePx), holdTouch: () => { clicks2.hold(); }, // I-196 the joystick's dot; I-194 a press held still is a touch
});
// 2026-11-23: the mouse moving never ends anything; a press on her goes to the pull (a tug while she acts).
const readPointer = (event: MouseEvent) => {
  const moved = event.type !== 'mousemove' || event.clientX !== pointer.x || event.clientY !== pointer.y;
  pointer.x = event.clientX; pointer.y = event.clientY; pointer.buttons = event.buttons; pointer.inside = true;
  if (moved) lastPointerAt = performance.now();
  hitTest();
  if (!eye.pointer(event)) routePointer(event, { clicks: clicks2, pulls, pagePress: (run, target) => her.pagePress(run, target), pressTaken: () => nearReturn.cancel() }); // pointer-router.ts
};
window.addEventListener('wheel', event => { lastPointerAt = performance.now(); if (!eye.wheel(event)) pulls.wheel(event.clientX, event.clientY, event.deltaY, event.deltaMode); }, { passive: true }); // I-196
window.addEventListener('mousemove', readPointer, { passive: true });
window.addEventListener('pointermove', event => pulls.passed(event), { passive: true }); // a busy page's folded path
hearPresses(window, (x, y) => her.pressed(x, y));
window.addEventListener('mousedown', readPointer, { passive: true });
window.addEventListener('mouseup', readPointer, { passive: true });
document.documentElement.addEventListener('mouseleave', () => { pointer.inside = false; lights.hover(false); catching.reset(); });
window.addEventListener('click', () => {
  if (!toggle.interactive || eye.editing) return;
  clicks++;
  // U2: a click on her after a peek is an answer to it (the host checks the window and the time).
  if (director.lastId) void api?.peekReport({ id: director.lastId, phase: director.phase ?? 'done', clicked: true }).catch(() => {});
});
function letGoOfHer(): void { if (her.hairPinch) her.cancelHair(); clicks2.cancel(); pulls.cancel(); }
document.addEventListener('visibilitychange', () => { if (document.hidden) { letGoOfHer(); her.hairPinch?.drop(); eye.letGo(); lights.hover(false); catching.reset(); } }); // I-174: covered is not gone

// ---- her ----------------------------------------------------------------------------------------------------------------------
/** A tier takes effect: the canvas is redrawn at its pixel ratio on the next frame; her physics changes budget in place. */
function fitPixels(): void { fitCanvas(renderer, perf.pixelTier.pixelRatioCap, window); } // 三人同框别卡: one tier lower while she is an idle extra
function applyTier(tier: PerfTier): void {
  fitPixels();
  if (figure && current && keyOfFigure(current) === swap.shown) configureFigurePhysics(figure, physicsSettingsFor(current, tier));
}
function syncPhysics(target: UnboundFigure, s: UnboundScene): void {
  const generation = loadGeneration;
  if (keyOfFigure(s) !== swap.shown) return;
  void physics.sync(target, s, () => perf.tier, () => figure === target && loadGeneration === generation);
}

/** Loads her (first time, or a different model): the old one leaves once the new one is ready. Reports ready to the host on the first load. */
async function loadFigure(s: UnboundScene, first: boolean): Promise<void> {
  const generation = ++loadGeneration;
  const left = swap.changing && presenceTarget === 0; // the one shown was already leaving for a load this one replaces
  swap.changing = !first;
  lidFollow.loading(); // before readLidShape below
  loading = true; // step 1B: the frame-rate governor draws at the full rate while she loads or fades
  swap.asked = keyOfFigure(s);
  const step = (name: Parameters<LoadReporter['step']>[0]) => { if (first) loadReport.step(name); };
  step('model');
  const prepare = () => prepareFigure(s, { ...readFigureCheck(api?.getModelCard ? () => api!.getModelCard() : undefined, s.modelUrl!), current: () => generation === loadGeneration,
    step, bytes: first ? (bytes, total) => loadReport.bytes('model', bytes, total) : undefined });
  // The figure on screen stays, untouched, until the next one is ready (old-stays.ts).
  if (!first) { catching.reset(); pulls.cancel(); if (left && presence > 0) fade(1, PRESENCE_IN_MS); }
  const ready = first ? await prepare() : await whileOldStays(() => fade(0, PRESENCE_OUT_MS), PRESENCE_OUT_MS + 50, () => generation === loadGeneration, prepare)
    .finally(() => { if (generation === loadGeneration) swap.changing = false; });
  if (!ready) return;
  if (generation !== loadGeneration) { ready.next.dispose(); ready.standard?.dispose(); return; }
  const { loaded, mesh, standard: nextStandard, measured, next, clips } = ready;
  transform = ready.transform;
  const now = swap.newest ?? s;
  if (floorOf(now) !== floorOf(s)) next.changeFloor(startPlacement(now, mesh)); // another screen while she loaded
  mouth?.reset(); mouth = UnboundMouth.forMesh(mesh, nextStandard ? null : measured.profile?.profile); mouth?.speaking(speakingNow); mouth?.fillerSound(fillerNow); // Step 2: a new model gets its own mouth
  if (her.hairPinch) { her.cancelHair(); her.hairPinch.clear(); }
  figure?.dispose(); standard?.dispose(); pressFog.clear();
  figure = next; standard = nextStandard; swap.arrived(s); motionKey = keyOfMotion(s); current = s;
  const flippedMeanwhile = lidFollow.loaded(loaded.lidShape); // a flip heard while she loaded: she loads again once this load is done
  idleLayer.attach(next, next.heightM);
  her.attach(next, measured, { reviewed: s.reviewed, url: s.modelUrl! }, nextStandard ?? null); her.setClips(clips, s.motion.legacy, s.motion.pose); // at rest: her scalp is measured
  scene.add(mesh);
  silhouette.measure(mesh);
  next.frame(0);
  bodyNow = settleStart(next, now, stage.measureRadius(next), silhouette.halfAcross(next.placement.xM * UNITS_PER_M) / UNITS_PER_M);
  if (!first) void api?.ready({ ok: true, ...bodyNow }).catch(() => {}); // I-297: another model, another width: the host keeps this one whole now
  standard?.present();
  step('draw');
  syncPhysics(next, s);
  updateCapsules();
  renderer.compile(scene, camera); renderer.render(scene, camera); // drawn before shown
  fade(1, PRESENCE_IN_MS);
  loading = false;
  perf.pause(performance.now()); // a load is not a slow machine
  modelSignature = `${mesh.geometry.attributes.position?.count ?? 0}:${mesh.skeleton.bones.length}`;
  perf.setKey(perfKey(innerWidth, innerHeight, window.devicePixelRatio || 1, modelSignature));
  if (!first) applyScene(now); // what changed while she was prepared is hers now
  if (flippedMeanwhile) swapFigure(now); // fades her out at once: no frame drawn in between
}
/** Another model for the one on screen. It cannot be made: she stays and stands in for the next one (figure-swap.ts), and a line says so. */
function swapFigure(s: UnboundScene): void {
  const generation = loadGeneration + 1;
  void loadFigure(s, false).catch(problem => {
    if (generation !== loadGeneration) return;
    const error = problem instanceof Error ? problem.message : String(problem);
    swap.gaveUp(); lidFollow.stays(); loading = false; fade(1, PRESENCE_IN_MS);
    said.showNotice(uiText('模型载入失败：{0}', error)); void api?.ready({ ok: false, error }).catch(() => {});
    if (swap.newest) applyScene(swap.newest);
    if (figure && current) syncPhysics(figure, current); // one still loading for her was retired with the load
  });
}
let modelSignature = '';
let bodyNow: BodyReport | undefined; // her height and half her width as she stood when she was loaded
// A different display (size or pixel density) means the machine is tested again, from the current tier down (never up).
window.addEventListener('resize', () => { fitPixels(); if (modelSignature) perf.setKey(perfKey(innerWidth, innerHeight, window.devicePixelRatio || 1, modelSignature)); });

async function reloadMotion(s: UnboundScene): Promise<void> {
  const target = figure;
  if (!target) return;
  motionKey = keyOfMotion(s);
  try { const clips = await clipsFor(target, s.motion, transform); if (figure === target && motionKey === keyOfMotion(s)) { target.setClips(clips, s.motion.legacy); her.setClips(clips, s.motion.legacy, s.motion.pose); } }
  catch { /* the previous motion keeps playing */ }
}

function applyScene(s: UnboundScene): void {
  if (her.hairPinch && ((s.characterId ?? swap.characterId) !== swap.characterId || !s.physics?.hair.enabled || !(s.physics.hair.strength > 0))) her.cancelHair();
  crossing.arrive(current?.world ?? null, s);
  current = swap.take(s, current);
  her.face.headRhythm.set(s.headRhythm); // I-269 「待着时头动得多少」
  setGroundShadowOn(current.groundShadow === true);
  frustum = eye.through(framing.apply(current.world, nearM));
  debug.setVisible(s.debug);
  speech.enabled = s.speechBeat === true;
  lights.set(s.senses ?? null);
  if (!figure) return;
  refreshLoadedFigure(figure, swap.standsIn ? current : s, {
    placementHeld: director.active || life.walking || pulls.active || nearReturn.busy,
    figureKey: swap.asked, shownKey: swap.shown, motionKey, characterId: swap.characterId,
    held: { director, press: figure, pulls, fog: pressFog, nearReturn }, // C468-A: another character on the same model ends her pull, the press's fog and her walk back
    loadModel: swapFigure,
    loadMotion: next => { void reloadMotion(next); },
    physics, syncPhysics,
  });
  swap.characterId = current.characterId ?? swap.characterId; // the figure shown stays; its card follows
}

// ---- every frame ------------------------------------------------------------------------------------------------------------
let lastFrame = 0, fpsFrames = 0, fpsSince = 0, fps: number | null = null;
function updateCapsules(): void {
  silhouette.update(figure?.mesh ?? null, camera, innerWidth, innerHeight, ahead => pixelsPerUnit(frustum, innerHeight, ahead));
}
/** Anything moving or being touched: she walks, a peek or an act runs, she speaks, the pointer is on her or moved lately, a fade runs, a scene loads. */
let lastPointerAt = -1e9, loading = true;
/** 三人同框别卡: what keeps her at full rate on a crowded stage (shared/unbound/company/extra-pace.ts). */
function involvement(): OwnInvolvement {
  return { speaking: speech.active || speechGate.holding > 0 || bubble.shown || said.shown || (mouth?.isSpeaking ?? false) || (mouth?.open ?? 0) > 0, touched: toggle.interactive || pointer.buttons !== 0 || her.busy || pulls.active,
    walking: !!figure && (figure.walking || figure.moving) || acts.active || beats.active || life.walking || her.moving || nearReturn.busy, closing: director.active, dancing: her.face.dancing };
}
function busyNow(now: number): boolean {
  if (loading || !figure || presence !== presenceTarget || crossing.active || eye.busy || pressFog.shown || life.active || life.attending > 0 || stage.busy || Object.values(involvement()).some(Boolean)) return true;
  if (now - lastPointerAt < 1_500) return true;
  const stance = figure.report?.stance ?? 'both';
  return figure.walking || figure.moving || (stance !== 'both' && stance !== 'holding');
}
const frameLog: number[] = [], MEASURING = pageParams.has('perf');
const measuredFrames: { ms: number; quiet: boolean; hx: number; hy: number }[] = [];
function tick(now: number): void {
  requestAnimationFrame(tick);
  shownReport.flush(); // read-aloud: the frame that placed the bubble has been painted by now
  softReporter.tick(figure, swap.characterId); // 「软软的」 page: what the soft layer can do on this model (most frames: nothing)
  const pace = stage.pace(now); perf.setPace(pace.capFps, pace.lowered); // 三人同框别卡: an idle extra draws at 30 and one tier lower
  if (!perf.admit(now, busyNow(now))) return; // step 1B: the quiet rate and the tier's cap skip ticks; anything that moves draws this very tick
  const raw = lastFrame ? (now - lastFrame) / 1000 : 0;
  lastFrame = now;
  if (raw > 0) {
    perf.frame(now, raw * 1000); stage.feed(now, raw * 1000, perf.fps, perf.tier.id); // I-209: the frame-cost guard
    if (!perf.quiet) keepLast(frameLog, raw * 1000, 600);
    if (MEASURING && measuredFrames.length < 200_000) { const head = headOnWindow(); measuredFrames.push({ ms: raw * 1000, quiet: perf.quiet, hx: head.x, hy: head.y }); }
  }
  const delta = Math.min(0.1, Math.max(0, raw)) * probeTimeScale; // the stage's MAX_ANIMATION_DELTA
  if (!fpsSince) fpsSince = now;
  fpsFrames++;
  if (now - fpsSince >= 1000) { fps = fpsFrames * 1000 / (now - fpsSince); fpsFrames = 0; fpsSince = now; }
  fitPixels(); // the window's size, and the screen's scale as it is now
  if (!crossing.hold(now) && presence !== presenceTarget) {
    const step = (presenceTarget > presence ? Math.min(raw * 1000, 50) : raw * 1000) * presenceRate; // a long upload frame does not skip the fade in
    presence = presenceTarget > presence ? Math.min(presenceTarget, presence + step) : Math.max(presenceTarget, presence - step);
    renderer.domElement.style.opacity = presence >= 1 ? '1' : presence.toFixed(4);
  }
  if (figure) {
    const world = directorWorld(), owners = her.wrap(idleLayer.wrap(figure)); // her face lays over what these owners ask (her/out-face.ts)
    if (world) director.frame(delta, world, owners); // U2: layer 1 → layer 2 → targets for layer 3 (her springs), before her frame
    speechGate.poll(); // E3: her bubble comes out when the opening beat lets it
    if (acts.active) { if (director.active) acts.cancel(); else acts.frame(delta, owners); } // E2: a peek takes over; the act winds down
    if (world) life.frame(delta, world, owners, { walking: figure.walking, moving: figure.moving, heightM: figure.heightM, placement: figure.placement }, director.active || speech.active || acts.active || beats.active); // step 4
    pulls.frame(); // step 5: after her own life (a pull owns where she walks while you pull her along)
    // 边说边演: after her own life (talking comes first), never over a pull, a peek, an act, her walk back or the opening beat; a step in or out ends where she stood
    if (world && beats.frame(delta, world.lens, world.home, owners, !swap.changing && !director.active && !acts.active && !pulls.pulling && !nearReturn.busy && !life.walking && speechGate.holding === 0, her.beatGates()) && current) figure.place(current.world.placement);
    nearReturn.frame(performance.now(), figure.rootM, !!figure.sense?.moving, director.active, point => figure!.followTo(point)); // I-159 E: back to the face station
    if (peekWasActive && !director.active && current && !pulls.pulling) figure.place(current.world.placement); // a pull that took her owns where she stands
    peekWasActive = director.active;
    // Her face (mood, a pat, a pinch, the snack mouth, thinking, the blush, drowsy, tears) over the owners' targets, then to the idle layer.
    const faced = her.frame(delta, idleLayer.wrap(figure), withActs({ shown: !document.hidden, adjusting: pulls.active || nearReturn.busy || director.active, voiced: mouth?.voiced === true, voice: mouth?.shownOpen, speaking: speakingNow, walking: figure.walking, pulled: pulls.active,
      breath: current?.breath, pointer: pointer.inside ? pointer : null }, { speech, acts, beats }));
    // The idle under them: in while she just stands, out while anything else drives her (never in one frame).
    idleLayer.frame(delta, idleWanted({ performing: director.active || speech.active || acts.active || beats.active || faced.performing, walking: figure.walking, moving: figure.moving, stance: figure.report?.stance ?? 'both' }), life.idleRate);
    mouth?.restore();
    stage.frame(now); // I-209: her goal kept clear of the others, her body to the stage
    figure.setSoftPress(director.softPressM, camera); // the soft layer's press: how much closer her kiss or hug has her face now
    figure.frame(delta, raw);
    frustum = eye.frame(delta, stage.camera(delta, framing, current?.world ?? null, figure, nearM, director.cameraDipM), current?.world ?? null, figure, framing.faceHeightM, presence > 0.5) ?? frustum; // her own body; a kiss's dip; the user's camera
    pressFog.frame(delta, figure.softPressFog(), camera, innerWidth, innerHeight, director.cancelled !== null, !document.hidden && presenceTarget > 0); // 贴 v2: the glass fog, where the press says (after the camera is set)
    mouth?.apply(delta, faced.mouth, figure); mouthLog.frame(delta, mouth, her.face.face.mouthWord); // I-175; logged
    her.afterBody(delta); // batch C: a face shape of hers over every other face writer
    standard?.present(raw); // I-152: a VRM's pose, face, then its springs (model/standard-body.ts)
    if (her.hairPinch) her.afterHair(raw);
    her.after(innerWidth, innerHeight); // B: props, targets, buttons
    meter.read(figure);
    updateCapsules();
    peekFrame(raw); eye.after();
    catching.refresh(); // she may move under a still cursor
    const spot = headSpot(), win = { width: innerWidth, height: innerHeight }, seen = presence > 0.5;
    bubble.place(spot, win, seen); said.place(spot, win, seen); lights.place(spot, win, seen); emoji.place(spot, win, seen); // Step 2: beside her head, whole reply, the user's line, the senses light
    shownReport.observe(bubble.state()); her.shown(bubble.state(), speakingNow); // read-aloud: what this frame paints, sent at the next frame; her speaking accents
    if (debug.visible && current) {
      debug.update(figure.placement.xM * UNITS_PER_M, -figure.placement.depthM * UNITS_PER_M, overlayText(figure, framing.world(current.world), meter, perf, frameLog, { fps, toggles, roundTrips, clicks, interactive: toggle.interactive }));
      debug.drawCapsules(silhouette.shown, innerWidth, innerHeight, toggle.interactive);
      herGazeDebug(debug, delta, figure, her.face, camera, pointer, innerWidth, innerHeight); // I-169: where she looks (label and dot)
    }
  }
  renderer.render(scene, camera);
  pixelProbe.afterRender(renderer.getContext() as WebGL2RenderingContext, renderer.domElement);
  ground.draw(figure, camera, scene);
}

// ---- numbers for the developer view, and for the preview script ---------------------------------------------------------------
startStatsReport(api, () => ({ toggles, roundTripMs: summarize(roundTrips), fps, hitTestMs: summarize(hitTimes), perf: { tier: perf.tier.id, quiet: perf.quiet, frameMs: summarize(frameLog), drops: perf.drops } }));
window.__unboundProbe = createProbe({
  figure: () => figure, mouth: () => mouth, camera, renderer, lights, pointer, headOnWindow, headSpot, toggle, toggles: () => toggles, clicks: () => clicks, fps: () => fps,
  presence: () => presence, capsules2D: () => silhouette.shown, roundTrips, hitTimes, frameLog, measuredFrames, measuring: MEASURING, meter, perf, idleLayer, director, peekMetrics, wants: () => her.face.wants,
  peekForcing: () => false, nearM: () => nearM, softPx: () => softPx, speech, speechGate, acts, lastActEnd: () => lastActEnd,
  previewProbes: pageParams.get('probe') === 'preview', setTimeScale: value => { probeTimeScale = value; }, stage,
});

// ---- start --------------------------------------------------------------------------------------------------------------------
/** Read through a function: it changes inside callbacks. */
function sceneNow(): UnboundScene | null { return swap.newest; }
(async () => {
  if (!api) return;
  api.onBubble(bubbleLink({ director, gate: speechGate, her, beats })); // src/unbound/bubble-link.ts
  api.onPeek(value => onPeek(value));
  api.onLife(value => life.command(value)); // step 4: her own actions, and her gaze when it is yours
  // Step 2: the user's own line (shown briefly), the host asking where her head is (the typing shortcut), the senses light, her voice.
  api.onSaid(text => { if (typeof text === 'string') { said.show(text); her.userSaid(); } else if (typeof text?.notice === 'string') said.showNotice(text.notice); }); // I-159 D: the entry's one line (what was turned on)
  api.onTyping(command => { if (command?.type === 'where' && typeof command.id === 'string') void api.anchor({ id: command.id, head: headSpot() }).catch(() => {}); });
  api.onSenses(senses => lights.set(senses ?? null));
  api.onEmoji(value => emoji.receive(value));
  softReporter.connect(report => api.softReport(report)); api.onSoftTry(request => softReporter.answer(request, figure, swap.characterId)); // 「软软的」 page (no event, no reward)
  api.onFillerMouth(shape => { fillerNow = sanitizeFillerShape(shape); mouth?.fillerSound(fillerNow); }); // 2026-11-20: her short sounds in a call move her mouth too
  api.onSpeaking(on => { speakingNow = on === true; mouth?.speaking(speakingNow); bubble.voiceSounding(speakingNow); }); // read-aloud: a finished bubble waits while she reads it
  api.onSpeechFace(cue => mouth?.voiceCue(cue)); // I-283: the cloud voice's loudness moves her lips (voice-mouth/)
  const newer = (next: UnboundScene) => { const shown = sceneNow(); return !shown || next.revision >= shown.revision; };
  api.onScene(next => { if (newer(next)) applyScene(next); });
  // I-281 step 2: 闭眼修整 flipped on the character page for the model shown: she loads again (the shut shape is made at load).
  api.onModelCard?.(update => { const shown = sceneNow(); if (lidFollow.heard(update) && shown) swapFigure(shown); });
  try {
    loadReport.step('page');
    const first = await api.getScene(); await eye.start();
    if (newer(first)) applyScene(first);
    fitPixels();
    await loadFigure(sceneNow()!, true);
    applyScene(sceneNow()!); // anything that changed while she loaded
    requestAnimationFrame(tick);
    loadReport.finish();
    stage.start(); // I-209
    await reportReady(api, figure, bodyNow!);
  } catch (error) {
    loadReport.finish();
    await api.ready({ ok: false, error: notAppeared(error) }).catch(() => {});
  }
})();
