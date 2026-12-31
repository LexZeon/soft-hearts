// I-307: the real small window stage (WindowStage) in a headless page, on a virtual clock, with the features that move her switched by hand.
// One scenario sheet is played to one stage; per frame the drawn bones, the face morphs, the hair and the soft layer are read, and chosen
// moments are kept as pictures. No app, no profile, no network: assets/bundled and one extra folder given by hand (./run.mjs).
import * as T from 'three';
import { UnboundWindowStage as WindowStage } from '../../../src/unbound/window-mode/window-stage';
import { DEFAULT_SETTINGS } from '../../../shared/foundation/defaults';
import { defaultDeformSettings } from '../../../shared/stage/deform-settings';
import { defaultJellyTuning } from '../../../shared/stage/jelly-tuning';
import { setQuietContentRollEnabled } from '../../../shared/behaviors/performance';
import { setCheekPeekStudyEnabled } from '../../../src/unbound/window-mode/window-pinch';
import { setMotionJoinOn, setMotionStyleOn } from '../../../shared/behaviors/motion-style';
import { setHurtFeelings } from '../../../shared/foundation/mood-hurt';
import { physicsRigSignature } from '../../../src/stage/physics-rig';
import { HairPinch } from '../../../src/stage/hair-pinch';
import { CheekPinchTracker, cheekSessionOf } from '../../../src/mood/CheekPinch';
import { touchFaceView } from '../../../shared/behaviors/touch-response/face';
import { figureBone } from '../../../src/unbound/model/figure-bones';
import { createFatigue, fatigueSnapshot } from '../../../shared/mood/fatigue';
import { cardOf, dispositionsOf, type HurtModel } from '../i263-hurt/scenes';
import { hurtView } from '../../../tests/helpers/hurt-scene';

export interface Flags {
  smile?: boolean; quiet?: boolean; peek?: boolean; pinchHair?: boolean; style?: boolean; hurt?: boolean;
  box?: boolean; press?: boolean; eyes?: boolean; sway?: boolean; follow?: boolean; soft?: boolean;
}
export interface Ask { model: string; card: HurtModel; url: string; flags: Flags; physics: boolean; fps: number; shots: number[]; seconds: number; sheet?: 'smile'; from?: number; w?: number; h?: number; seed?: number }

// ---- the clock -------------------------------------------------------------------------------------------------------------------------
const realNow = performance.now.bind(performance);
let now = 1000;
const frames: FrameRequestCallback[] = [], ticks: { every: number; next: number; run: () => void; id: number }[] = [];
let tickId = 0;
window.requestAnimationFrame = cb => { frames.push(cb); return frames.length; };
window.cancelAnimationFrame = () => { frames.length = 0; };
performance.now = () => now;
const EPOCH = 1_700_000_000_000;
Date.now = () => EPOCH + now;
(window as any).setInterval = (run: () => void, every = 0) => { const id = ++tickId; ticks.push({ every: Math.max(1, every), next: now + every, run, id }); return id; };
(window as any).clearInterval = (id: number) => { const i = ticks.findIndex(t => t.id === id); if (i >= 0) ticks.splice(i, 1); };
const advance = (ms: number) => {
  now += ms;
  for (const t of [...ticks]) while (t.next <= now) { t.next += t.every; t.run(); }
  for (const cb of frames.splice(0)) cb(now);
};
const rest = () => new Promise<void>(r => setTimeout(r, 0));

const BONES = ['センター', '下半身', '上半身', '上半身2', '首', '頭', '左目', '右目', '左腕', '右腕', '左ひじ', '右ひじ', '左手首', '右手首']; // ui-zh-ok: MMD bone names inside the model file

const asleepFatigue = () => ({ ...fatigueSnapshot(createFatigue({ monotonicMs: 0, localMinute: 120 }, { A: 0.95, F: 0.9, phase: 'asleep' })), sleepEntryReady: true });

async function open(ask: Ask) {
  let x = ask.seed ?? 19; Math.random = () => ((x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296);
  const f = ask.flags;
  setQuietContentRollEnabled(!!f.quiet); setCheekPeekStudyEnabled(!!f.peek); setMotionStyleOn(!!f.style); setMotionJoinOn(!!f.style); setHurtFeelings(!!f.hurt);
  const container = document.createElement('div');
  container.style.cssText = `position:fixed;left:0;top:0;width:${ask.w ?? 420}px;height:${ask.h ?? 640}px;background:#dfe1dc;`;
  document.body.append(container);
  const host = {
    isBehaviorModelSupported: async () => ask.model === 'gene',
    resolveChatGesture: async () => { throw new Error('none'); }, resolveHerAction: async () => { throw new Error('none'); }, reportHerAction: async () => {},
    getBehaviorBodyPlan: async () => ({ mode: 'closed', reason: 'normal-pool-closed', cue: null }), resolveBehaviorBody: async () => { throw new Error('none'); },
    resolveBehaviorMotion: async () => { throw new Error('none'); }, resolveHerLifeMotion: async () => { throw new Error('none'); },
  };
  const errors: string[] = [];
  const stage: any = new WindowStage(container, { transparent: true, frameUnframed: true, onError: m => errors.push(m) }, host as never);
  if (f.pinchHair) stage.hairPinch = new HairPinch(true);
  const parameters = cardOf(ask.card);
  const view = (over: { kind?: 'none' | 'cross'; coaxed?: ('pat' | 'warm')[]; asleep?: boolean; touchFace?: unknown } = {}) => {
    const v: any = hurtView({ on: !!f.hurt, kind: over.kind ?? 'none', coaxed: over.coaxed ?? [], before: over.kind ? {} : { D: 14, O: 10, E: 8 }, parameters, characterId: `i307-${ask.card}` });
    v.parameters = parameters;
    if (over.asleep) v.fatigue = asleepFatigue();
    if (over.touchFace) v.touchFace = over.touchFace;
    return v;
  };
  const derived = dispositionsOf(ask.card);
  // The join (motion style) only moves what the owner dragged from the card: a livelier and clingier setting than the card's.
  stage.setMotionStyle({ characterId: `i307-${ask.card}`, stored: true, derived, values: { ...derived, lively: Math.min(100, derived.lively + 25), clingy: Math.min(100, derived.clingy + 25) } });
  stage.setMood(view());
  const settings = structuredClone(DEFAULT_SETTINGS) as any;
  settings.model = { id: 'i307', name: ask.model, url: ask.url };
  settings.smileEyesOnReturn = !!f.smile;
  settings.pet.followMouse = true; // no-pet-ok: the existing settings field
  await stage.applySettings(settings);
  const card = Object.fromEntries(['closeEyes', 'blush', 'mouth', 'sleepPose', 'gesture', 'drowsyFace', 'tears'].map(id => [id, { id, detected: true, source: 'name', choice: null, enabled: id !== 'tears', missing: [] }]));
  stage.setModelCapabilities(card);
  const deform = defaultDeformSettings();
  deform.enabled = !!(f.soft || f.box || f.press || f.eyes || f.sway);
  for (const tool of ['box', 'press', 'eyes', 'sway'] as const) deform.tools[tool].enabled = !!f[tool];
  const physics = (tuning: boolean) => {
    const jelly = defaultJellyTuning(); jelly.follow.enabled = !!f.follow; jelly.soft.enabled = !!f.soft;
    const rig = physicsRigSignature(stage.body.figure.mesh);
    stage.setPhysicsSettings({ hair: { enabled: ask.physics, strength: 0.65 }, chest: { enabled: ask.physics, strength: 0.35 }, quality: 'standard',
      deform, ...(tuning && (f.follow || f.soft) ? { tuning: { version: 1, rig, substepHz: 65, collisions: {}, groups: {}, jelly } } : {}) });
  };
  if (!stage.body) throw new Error(`no body: ${errors.join(' | ')}`);
  physics(true);
  return { stage, view, errors, container };
}

const angle = (a: number[], b: number[]) => { const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]); return 2 * Math.acos(Math.min(1, d)) * 180 / Math.PI; };
void angle;

(window as unknown as { i307: unknown }).i307 = async (ask: Ask) => {
  const { stage, view, errors, container } = await open(ask);
  const fps = ask.fps, dt = 1000 / fps;
  // let Ammo, textures and the soft layer come in (real time passes between virtual frames), then settle.
  for (let i = 0; i < 90; i++) { advance(dt); await new Promise(r => setTimeout(r, 15)); }
  const mesh = () => stage.body.figure.mesh as T.SkinnedMesh;
  const bones = BONES.map(name => figureBone(mesh(), [name]) ?? null);
  const hairBones = (stage.physics.movingBones() as T.Bone[]).slice();
  const head = bones[BONES.indexOf('頭')]!; // ui-zh-ok: a bone name
  const rows: any[] = [], shots: { t: number; image: string }[] = [];
  const canvas = stage.renderer.domElement as HTMLCanvasElement;
  const size = () => ({ width: container.clientWidth, height: container.clientHeight });
  // ---- the sheet's state
  let pointer = { x: 0.05, y: 0.15 }, contact: any = null, tracker: CheekPinchTracker | null = null, cheekAt: { x: number; y: number } | null = null;
  let feedback: any = null, touchFace: any = null, moodKey = 'calm', speaking = false, hair: any = null, hairFrom: { x: number; y: number } | null = null, hairKind = '', outward = 1;
  const notes: Record<string, unknown> = {};
  const emptyContact = { contact: false, feeding: false, prepared: false, x: 0, y: 0, velocityX: 0, velocityY: 0, speed: 0 };
  const setView = () => stage.setMood(view({ ...(moodKey === 'hurt' ? { kind: 'cross' as const } : moodKey === 'coaxed' ? { kind: 'cross' as const, coaxed: ['pat', 'pat'] as ('pat')[] } : moodKey === 'sleep' ? { asleep: true } : {}), ...(touchFace ? { touchFace } : {}) }));
  const mood = (key: string) => { moodKey = key; setView(); };
  const say = (on: boolean) => { speaking = on; stage.setSpeaking(on); stage.speechFaceCue(on ? { kind: 'start', key: 'i307', text: '今天真好', voiced: true } : { kind: 'stop' }); if (!on) stage.speechBeatsRelease('ended'); };
  const region = () => stage.getInteractionRegion();
  const pressCheek = () => {
    const cheek = region()?.cheeks?.find((c: any) => c.side === 'left') ?? region()?.cheeks?.[0];
    if (!cheek) { notes.noCheek = true; return; }
    tracker = new CheekPinchTracker({ onState: () => {}, onFeedback: v => { feedback = v; }, onEvent: () => {} });
    cheekAt = { x: cheek.x, y: cheek.y };
    if (!tracker.press(cheek.x, cheek.y, now, region()!.cheeks!)) { notes.pressRefused = true; tracker = null; return; }
    contact = { ...emptyContact, contact: false, pinch: { ...tracker.feedback, spot: tracker.spot } };
  };
  const dragCheek = (dx: number, dy: number) => {
    if (!tracker || !cheekAt) return;
    tracker.move(cheekAt.x + dx, cheekAt.y + dy, now, 1);
    contact = { ...emptyContact, pinch: { ...tracker.feedback, spot: tracker.spot } };
  };
  const faceAnswer = () => {
    const spot = tracker?.spot; if (!spot) return;
    touchFace = touchFaceView(`touch-pinch-${cheekSessionOf(spot)}`, 'pinch' as never, 'beam' as never, Date.now(), 20_000, null, cheekSessionOf(spot));
    setView();
  };
  const release = () => { tracker?.release?.(now); tracker?.cancel(); tracker = null; contact = null; touchFace = null; setView(); };
  // a point on her body away from the cheeks, for the tap and the pull
  const bodyPoint = () => {
    const chest = bones[BONES.indexOf('上半身2')] ?? bones[BONES.indexOf('上半身')]; // ui-zh-ok: bone names
    const p = chest!.getWorldPosition(new T.Vector3()).project(stage.camera); const s = size();
    return { x: (p.x + 1) / 2 * s.width, y: (1 - p.y) / 2 * s.height };
  };
  const facePoint = () => {
    const c = region()?.cheeks ?? []; if (c.length < 2) return null;
    return { x: c[0].x, y: c[0].y };
  };
  let pull: { from: { x: number; y: number }; started: boolean } | null = null;

  type Ev = [number, () => void];
  const events: Ev[] = [
    // talking with beats
    [12, () => stage.setSpeechPreparing(true)], [12.5, () => { stage.setSpeechPreparing(false); say(true); }],
    [13, () => stage.speechBeat('smile-warm')], [16, () => stage.speechBeat('content')], [19, () => stage.speechBeat('tilt')], [20.5, () => stage.speechBeat('nod')], [21.5, () => say(false)],
    // a smile, you look aside and come back
    [23, () => stage.speechBeat('smile-warm')], [23.4, () => { pointer = { x: 0.9, y: 0.1 }; }], [24.6, () => { pointer = { x: 0.0, y: 0.15 }; }],
    [27, () => stage.speechBeat('content')], [27.4, () => { pointer = { x: -0.9, y: 0.1 }; }], [28.6, () => { pointer = { x: 0.0, y: 0.15 }; }],
    // pinch her cheek, keep still, let go
    [31, pressCheek], [31.2, faceAnswer], [31.5, () => dragCheek(8, 3)], [32, () => dragCheek(10, 4)], [37.5, release],
    // a tap on her face
    [41, () => { const p = facePoint(); if (!p) return; const hit = stage.tapHit(p.x, p.y); notes.tap = hit?.part ?? null; if (hit) stage.tapAnswer(p.x, p.y, hit); }],
    // pull her
    [44, () => { const p = bodyPoint(); const hit = stage.pullHit(p.x, p.y); if (hit && stage.pullStart(hit)) { pull = { from: p, started: true }; stage.softPress(hit, p.x, p.y); notes.pulled = true; } }],
    [47, () => { if (pull) { stage.pullEnd(); stage.softLetGo(); pull = null; } }],
    // a hand on her head
    [51, () => { contact = { ...emptyContact, contact: true, x: 0, y: 0.6 }; stage.setMoodContact(contact); }], [54.5, () => { contact = null; stage.setMoodContact(emptyContact); }],
    // a snack
    [57, () => { contact = { ...emptyContact, feeding: true, near: 0.5, prepared: true }; }], [58.5, () => { contact = { ...emptyContact, feeding: true, near: 1, accepted: true, prepared: true }; }], [61, () => { contact = null; stage.setMoodContact(emptyContact); }],
    // hurt, then coaxed
    [63, () => mood('hurt')], [70, () => { contact = { ...emptyContact, contact: true, x: 0, y: 0.6 }; stage.setMoodContact(contact); mood('coaxed'); }], [72.5, () => { contact = null; stage.setMoodContact(emptyContact); }],
    [80, () => mood('calm')],
    // falls asleep, wakes
    [85, () => mood('sleep')], [115, () => mood('calm')],
    // a press on her hair (the hair pinch), a click then a slow drag
    [125, () => hairPress('click')], [127, () => hairPress('slow')], [132, () => hairPress('fast')],
  ];
  const hairPress = (kind: string) => {
    const s = size();
    if (!head) return;
    const at = head.getWorldPosition(new T.Vector3()).project(stage.camera);
    const hx = (at.x + 1) / 2 * s.width, hy = (1 - at.y) / 2 * s.height;
    // search a grid around her head for a place where a strand takes the press
    const tried: { x: number; y: number }[] = [];
    for (let dy = -10; dy <= 140; dy += 8) for (let dx = 0; dx <= 110; dx += 8) for (const sx of [-1, 1]) {
      const x = hx + sx * dx, y = hy + dy; if (x < 0 || y < 0 || x > s.width || y > s.height) continue;
      tried.push({ x, y });
    }
    let n = 0;
    for (const p of tried) {
      const h = stage.hairStart(p.x, p.y); n++;
      if (h) { hair = h; hairFrom = p; hairKind = kind; outward = p.x >= hx ? 1 : -1; notes[`hair-${kind}`] = { tried: n, x: Math.round(p.x), y: Math.round(p.y) }; return; }
      if (n > 260) break;
    }
    notes[`hair-${kind}`] = null;
  };
  // the second sheet: smiles far enough apart to be alone, you look aside and come back; the same while she is hurt
  const smileSheet: Ev[] = [6, 14, 30].flatMap((at): Ev[] => [[at, () => stage.speechBeat(at === 14 ? 'content' : 'smile-warm')], [at + 0.4, () => { pointer = { x: 0.9, y: 0.1 }; }], [at + 1.6, () => { pointer = { x: 0, y: 0.15 }; }]]);
  smileSheet.push([22, () => mood('hurt')]);
  if (ask.sheet === 'smile') events.splice(0, events.length, ...smileSheet);
  let e = 0;
  events.sort((a, b) => a[0] - b[0]);
  const total = Math.round(ask.seconds * fps), shotAt = new Set(ask.shots.map(t => Math.round(t * fps)));
  let hairAge = 0;
  for (let i = 0; i <= total; i++) {
    const t = i / fps;
    while (e < events.length && events[e][0] <= t) { events[e][1](); e++; }
    stage.setPointer(pointer);
    if (contact) stage.setMoodContact(contact);
    if (tracker && contact?.pinch) { dragCheek(10, 4); }
    if (pull) { const k = Math.min(1, (t - 44) / 1.0); stage.pullTo(pull.from.x + 90 * k, pull.from.y + 10 * k); stage.softHand(pull.from.x + 90 * k, pull.from.y + 10 * k); }
    if (hair && hairFrom) {
      hairAge += 1 / fps;
      if (hairKind === 'click') { hair.release(hairFrom.x, hairFrom.y); hair = null; hairAge = 0; }
      else {
        const long = hairKind === 'slow' ? 2.5 : 0.25, k = Math.min(1, hairAge / long);
        const to = { x: hairFrom.x + outward * (hairKind === 'slow' ? 80 : 160) * k, y: hairFrom.y + 20 * k };
        if (hairAge < long + (hairKind === 'slow' ? 1 : 0.1)) hair.move(to.x, to.y);
        else { // the fast one lets go far outside the window
          const out = hairKind === 'fast' ? { x: -400, y: -200 } : to; hair.release(out.x, out.y); hair = null; hairAge = 0; }
      }
    }
    const began = realNow();
    advance(dt);
    const cost = realNow() - began;
    const m = mesh();
    m.updateMatrixWorld(true);
    const q = bones.map(b => b ? b.getWorldQuaternion(new T.Quaternion()).normalize().toArray().map(v => +v.toFixed(5)) : null);
    const morph: Record<string, number> = {};
    const names = Object.keys(m.morphTargetDictionary ?? {});
    for (const name of names) { const v = m.morphTargetInfluences![m.morphTargetDictionary![name]]; if (Math.abs(v) > 1e-3) morph[name] = +v.toFixed(3); }
    const headPos = head ? head.getWorldPosition(new T.Vector3()) : new T.Vector3();
    const headInv = head ? head.getWorldQuaternion(new T.Quaternion()).invert() : new T.Quaternion();
    const strands = hairBones.map(b => b.getWorldPosition(new T.Vector3()).sub(headPos).applyQuaternion(headInv));
    const soft = stage.body.figure.softState as any, jelly = stage.body.figure['soft'].jelly?.getState?.() ?? null;
    rows.push({ t: +t.toFixed(3), q, morph, head: headPos.toArray().map(v => +v.toFixed(4)), cost: +cost.toFixed(2),
      hair: strands.map(v => [+v.x.toFixed(4), +v.y.toFixed(4), +v.z.toFixed(4)]),
      soft: soft ? JSON.parse(JSON.stringify(soft, (_k, v) => typeof v === 'number' ? +v.toFixed(5) : v)) : null,
      jelly, pinchActive: stage.hairPinch?.active === true, study: (() => { const r = stage.face.beats.reaction; return r ? { live: r.live, rel: r.releasedAt, back: r.returned, open: r.openForReturn, side: r.side, age: +r.age.toFixed(2) } : null; })() });
    if (shotAt.has(i)) shots.push({ t, image: (await composite(canvas, ask.w ?? 420, ask.h ?? 640)) });
    if (i % 15 === 0) await rest();
  }
  const info = { heightUnits: stage.body.figure.heightUnits, hairBones: hairBones.length, errors, notes, softState: stage.body.figure.softState ? { supported: stage.body.figure.softState.supported, status: stage.body.figure.softState.status } : null,
    bones: BONES.filter((_n, i) => bones[i]) };
  stage.dispose(); container.remove();
  return { rows, shots, info };
};

async function composite(source: HTMLCanvasElement, w: number, h: number): Promise<string> {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!;
  g.fillStyle = '#dfe1dc'; g.fillRect(0, 0, w, h); g.drawImage(source, 0, 0, w, h);
  return c.toDataURL('image/jpeg', 0.86).split(',')[1];
}
