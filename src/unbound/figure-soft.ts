/**
 * Everything soft about a figure, in one place (moved out of figure.ts, which keeps the frame order and forwards to this):
 *  - the jelly (I-147 layers 2 and 3, 「碰了才软」; src/stage/jelly/), and its shader programs compiled ahead (jelly-warm.ts);
 *  - 拉她 (I-136 step 5; src/stage/pull/), which dents the jelly where she is held, unless the soft layer took the press (one touch is one layer's);
 *  - the soft layer (I-238 + I-256; src/stage/deform/): only the drawn shape, after everything else has written the pose. Created when the
 *    settings first switch it on (off in every channel until then) and kept for the model's life; while off it does nothing at all.
 * A VRM's drawn model is posed after the figure's frame (StandardBody.present), so what moves its skin (the jelly's layer 3, the soft layer)
 * runs then (src/stage/deform/models.ts).
 */
import { Vector3, type Bone, type Camera, type SkinnedMesh } from 'three';
import { STILL_FACE, SoftLayer, StageJelly, StagePull, TrialTurn, deformOff, drawnApart, findSoftParts, jellyCopies, onSoftModelPosed, resolveDeform, type BoxFace, type PinchNow, type PullNow, type SoftLayerState, type SoftSnapshot, type StagePullHit, type StageView } from '../stage/model-physics';
import { MMD_UNIT_M } from '../../shared/unbound/world';
import { DEFORM_TOOLS, type DeformReason, type DeformToolName, type DeformToolStatus, type ModelPhysicsSettings } from '../../shared/stage';
export type { PinchNow, StagePullHit, StageView } from '../stage/model-physics'; // figure.ts's types, through the one door
import type { LocalModelPhysics } from '../stage/model-physics';
import { composePuff, guessedBones, type FacePuff, type PuffInput } from '../stage/model-physics';
import { applyPartPicks, partPicksOn } from '../stage';
import { JellyProgramWarmer } from './jelly-warm'; // step 6: the jelly's programs compiled ahead, not at the first touch

/** The hair and cloth physics the figure runs in its frame: the model's own rigid bodies, or guessed springs (../stage/mmd-spring/). */
export type FigurePhysics = Pick<LocalModelPhysics, 'restore' | 'frame' | 'setVisible' | 'configure' | 'dispose'>;

export class FigureSoft {
  /** I-147 全身果冻 layers 2 and 3 (src/stage/jelly/stage-jelly.ts, the companion's own class); null unless a lab tuning turns one on. */
  private jelly: StageJelly | null = null;
  private warmers: { warmer: JellyProgramWarmer; needs: 'jelly' | 'deform' | 'both' }[] = [];
  /** Step 5 拉她 (src/stage/pull/): the same layer as the companion's, without her legs (the gait and its IK own them). */
  readonly pulling = new StagePull(undefined, { legs: false });
  private layer: SoftLayer | null = null;
  private looked = false;
  private said: readonly DeformToolStatus[] | null = null;
  private view: StageView | null = null;
  private pinch: PinchNow | null = null;
  /** Your hand on her body while the soft layer has hold of a piece of it. */
  private pull: PullNow | null = null;
  /** How strong a plain press dents (the touch switch off: not). */
  private touch = 1;
  private warmedFor: readonly SkinnedMesh[] = [];
  private puffFace: FacePuff | null = null;
  private puffAction = 0;
  private poutAction = 0;
  private delta = 0;
  /** Time the jelly on a VRM's own meshes has not had yet: a pose put on twice in a frame is one step. */
  private owed = 0;
  private face: BoxFace | null = null;
  /** Her body's breath and how far her hop has her off the ground (m), as her frame has them. */
  private body: { breath: number; hopM: number } = { breath: 0, hopM: 0 };
  private readonly turn = new TrialTurn();
  /** The press (贴): how much closer than usual a close moment brought her face now (world units) and the camera; and the lean of its 「试一下」. */
  private closer: { depth: number; camera: Camera | null } | null = null;
  private readonly leanIn = new TrialTurn();

  private guessed: ReadonlySet<Bone>;

  constructor(private readonly mesh: SkinnedMesh) { this.guessed = guessedBones(mesh); }

  /** The physics switches with the app's soft-layer settings and the model's lab tuning (exactly as before while they turn nothing on). */
  configure(settings: ModelPhysicsSettings): void {
    if (applyPartPicks(this.mesh, partPicksOn(), settings.tuning?.parts)) this.lookAgain(); // I-268
    if (this.guessed !== guessedBones(this.mesh)) { this.guessed = guessedBones(this.mesh); this.lookAgain(); } // I-318: what the guessed springs swing is theirs
    this.jelly = StageJelly.next(this.jelly, settings.tuning, settings.touchSoft); // step 5d: 碰了才软 as on the companion
    if (this.jelly) this.onPosed();
    if (!deformOff(settings.deform)) this.look();
    this.layer?.configure(resolveDeform(settings.deform, settings.tuning?.deform));
    this.touch = settings.touchSoft?.enabled ? settings.touchSoft.strength : 0;
    this.warm();
  }

  /** Its bones read otherwise now: the parts are found again, and a hold on the old reading is let go. */
  private lookAgain(): void {
    this.pulling.bind(null);
    this.layer?.dispose(); this.layer = null; this.said = null; this.looked = false; this.warmedFor = [];
  }

  /** A model without the parts is looked at once: when the settings switch the layer on, or when the settings page asks (nothing is attached or drawn by looking). */
  look(): void {
    if (this.layer || this.looked) return;
    this.looked = true;
    const found = findSoftParts(this.mesh);
    const layer = found && new SoftLayer(found);
    this.said = layer ? layer.state().status : null; // what each tool could not find, kept for the page when the layer as a whole cannot work
    if (layer?.supported) { this.layer = layer; this.onPosed(); } else layer?.dispose();
  }
  /** A VRM: what works on its own meshes runs once they are posed (nothing to ask for on an MMD model). */
  private onPosed(): void { onSoftModelPosed(this.mesh, () => { this.jelly?.posed(this.owed); this.owed = 0; this.frameLayer(); }); }
  /** What the settings page shows of this model (shared/stage/deform-page.ts SoftReport): not looked at yet, or which tool works and which cannot, with the reason. */
  report(): SoftSnapshot {
    if (this.layer) { const state = this.layer.state(); return { looked: true, supported: state.supported, status: state.status }; }
    if (!this.looked) return { looked: false, supported: false, status: [] };
    const none = DEFORM_TOOLS.map(tool => ({ tool, usable: false, reason: 'no-head' as DeformReason | null, ms: 0 }));
    // A tool that found its parts on a model that has no drawn place for them still cannot work: "no place".
    return { looked: true, supported: false, status: this.said?.map(entry => entry.reason ? entry : { ...entry, usable: false, reason: 'no-place' as const }) ?? none };
  }

  /** Nothing is drawn (hidden): every soft layer clears (nothing on screen to jump from). */
  hide(): void { this.jelly?.hide(); this.layer?.hide(); this.turn.reset(); this.leanIn.reset(); }

  /** The pinch the touch input reports, and the view it was made in (null: none). Read only: what it means is judged elsewhere. */
  setPinch(pinch: PinchNow | null, view: { camera: Camera; width: number; height: number } | null): void { this.pinch = pinch; if (view) this.view = view; }

  // ---- a frame, where figure.ts calls it ----------------------------------------------------------------------------------------
  /** Before anything else writes: last frame's follow-through (it ran after the residuals, so it comes off before them). */
  restore(): void { this.jelly?.remove(); }
  /** After the body it rides on, before her feet (the lean moves her weight; the gait steps). */
  framePull(remember: (bone: Bone) => void, delta: number, heightUnits: number): void {
    this.mesh.updateMatrixWorld(true);
    this.pulling.apply({ remember }, delta, heightUnits);
    if (this.pulling.grabbed) this.pulling.soft.pullHold(this.jelly, this.pulling.shownPull(new Vector3()));
  }
  /** The head turn of a 「试一下」 (rad, + her left), eased: 0 unless one is on. Before her pose is final. */
  trialTurn(delta: number): number { return this.turn.step(delta, this.layer?.trialTurn ?? 0); }
  /** The lean of the press's 「试一下」 (rad, her upper body toward the screen), eased: 0 unless one is on. */
  trialLean(delta: number): number { return this.leanIn.step(delta, this.layer?.trialLean ?? 0); }

  /**
   * The press (贴, src/stage/deform/press/): how much closer than usual the director brings her face now (m; 0: not at all) and the camera that
   * sees her. Read only: what it is judged by is the director's (close-target.ts asks `pressReachM` first).
   */
  setPress(closerM: number, camera: Camera | null): void {
    const depth = Number.isFinite(closerM) && closerM > 0 ? closerM / MMD_UNIT_M : 0;
    this.closer = depth > 0 || camera ? { depth, camera } : null;
  }
  /** Cut only the old character's press spring, even during a return. */
  cutPress(): void {
    this.closer = null;
    this.layer?.tools.find(tool => tool.name === 'press')?.cut(true);
  }
  /** How much closer than usual her face may come (m): 0 unless the soft layer and its press are on and her face was found here. */
  pressReachM(): number { const reach = this.layer?.pressReach() ?? 0; return Number.isFinite(reach) && reach > 0 ? reach * MMD_UNIT_M : 0; }
  /** The press's glass fog (src/stage/deform/press/press-fog.ts): where it forms now, null when the layer or the press is off. Read only. */
  pressFog(): ReturnType<SoftLayer['pressFog']> { return this.layer?.pressFog() ?? null; }
  /** After the final pose, before physics; her body's breath now and her hop's height (m). */
  frame(delta: number, breath = 0, hopM = 0): void {
    this.body = { breath, hopM };
    if (this.jelly) { this.jelly.yieldCheeks(this.layer?.hasCheeks === true); this.jelly.yieldBox(this.layer?.usable('box') === true); this.jelly.frame(this.mesh, delta); if (this.jelly.idle) { this.jelly.dispose(); this.jelly = null; this.warm(); } }
    this.delta = delta; this.owed = this.jelly && Number.isFinite(delta) ? this.owed + delta : 0;
    if (this.layer && this.layer.meshes.includes(this.mesh)) this.frameLayer(); // an MMD model is drawn as posed now; a VRM when its body is
  }
  private frameLayer(): void { this.layer?.update({ dt: this.delta, view: this.view, pinch: this.pinch, pull: this.pull, puff: this.puffInput(),
    breath: this.body.breath, box: this.face || this.body.hopM ? { ...(this.face ?? STILL_FACE), lift: this.body.hopM / MMD_UNIT_M } : null, press: this.closer }); }

  // ---- 拉她 ---------------------------------------------------------------------------------------------------------------------
  pullHit(view: StageView, x: number, y: number, heightUnits: number): StagePullHit | null { this.pulling.bind(this.mesh); return this.pulling.hit(view, x, y, heightUnits); }
  pullStart(hit: StagePullHit, view: StageView): boolean {
    const started = this.pulling.start(hit, view);
    if (started && !this.pull) this.pulling.soft.pullStart(this.jelly, hit.point, view.camera); // 5d: the touched spot gives (the soft layer took it: not the jelly's)
    return started;
  }
  pullEnd(): void { this.pulling.end(); this.pulling.soft.pullEnd(this.jelly); this.letGo(); }
  /** A press on her at this point (CSS px): the soft layer takes the piece under it (true) and it goes with the hand until let go; looks only. */
  pressBody(view: StageView, x: number, y: number): boolean {
    this.letGo();
    const grip = {};
    try { if (!this.layer?.press({ grip, view, x, y, strength: this.touch })) return false; } catch { return false; } // a touch is never an error
    this.view = view; this.pull = { grip, x, y };
    return true;
  }
  /** How far (CSS px) the hand goes before the piece it holds is at its soft limit, for the press just taken; null: it holds nothing. The pull counts only what is past it. */
  bodySpan(): number | null { return this.pull && this.view ? this.layer?.spanOf(this.pull.grip, this.view) ?? null : null; }
  handTo(view: StageView, x: number, y: number): void { if (this.pull) { this.view = view; this.pull = { grip: this.pull.grip, x, y }; } }
  letGo(): void { this.pull = null; }

  /** 「试一下」: she does one of the soft layer's tools by herself once ('any': the first that can); false: not now (off, or not on this model). */
  tryOut(tool: DeformToolName | 'any' | 'poke', side: 1 | -1 = 1): boolean {
    const layer = this.layer;
    if (tool === 'poke') return layer?.poke(side) === true; // a tap on that cheek (src/stage/deform/grab/): a small give
    return !!layer && (tool === 'any' ? DEFORM_TOOLS.some(name => layer.tryOut(name, side)) : layer.tryOut(tool, side));
  }

  /** What her face and mood show that gives the boxes a shape (src/stage/deform/box/box-drive.ts), read only. Null: nothing. */
  setFace(face: BoxFace | null): void { this.face = face; }
  /** What her face is doing that swells the cheeks (the puff tool reads it; src/stage/deform/puff/puff-drive.ts): a pout, a chew, how free her mouth is. Null: nothing. */
  setPuff(face: FacePuff | null): void { this.puffFace = face; }
  /** The cheek-puff action's shape this frame when no morph of the model plays it, and a pout action's strength (the face exclusive's virtual shapes). */
  setPuffAction(puff: number, pout = 0): void { this.puffAction = Number.isFinite(puff) ? puff : 0; this.poutAction = Number.isFinite(pout) ? pout : 0; }
  /** The cheek-puff action may be done by the soft layer here. */
  get puffReady(): boolean { return this.layer?.usable('puff') === true; }
  private puffInput(): PuffInput | null { return composePuff(this.puffFace, this.puffAction, this.poutAction); }
  /** How far the held cheek went in the pinch that just ended (0–1 by the hand's drag), for the pinch's steps and release report; null: the soft layer or the pinch tool is off. */
  pinchStrength(): number | null { return this.layer?.pinchStrength() ?? null; }
  /** The soft layer as it is (the probe, the settings page to come, tests), or null while it was never on. */
  get state(): SoftLayerState | null { return this.layer?.state() ?? null; }

  dispose(): void {
    this.jelly?.dispose(); this.jelly = null;
    onSoftModelPosed(this.mesh, null);
    this.layer?.dispose(); this.layer = null;
    for (const { warmer } of this.warmers) warmer.dispose();
    this.warmers = [];
  }

  /**
   * The programs each layer needs, compiled ahead: the jelly's, the soft layer's, and (where a pinch can start while the last pull still
   * rings) both together. Made when first wanted; a layer that is off keeps what is compiled and asks for nothing more.
   */
  private warm(): void {
    const jelly = !!this.jelly, deform = !!this.layer && !this.layer.idle, layer = this.layer;
    const has = (needs: 'jelly' | 'deform' | 'both') => this.warmers.some(entry => entry.needs === needs);
    const add = (needs: 'jelly' | 'deform' | 'both', mesh: SkinnedMesh, patch: ConstructorParameters<typeof JellyProgramWarmer>[1]) => { this.warmers.push({ needs, warmer: new JellyProgramWarmer(mesh, patch) }); };
    const touched = jelly ? jellyCopies(this.mesh) : []; // which of her meshes a touch may dent (a VRM is read for it here, while she loads, not at the first touch)
    if (!has('jelly')) for (const { mesh, patch } of touched) add('jelly', mesh, patch);
    const meshes = deform && layer ? layer.warmMeshes : this.warmedFor;
    if (meshes.length !== this.warmedFor.length || meshes.some((mesh, i) => mesh !== this.warmedFor[i])) { // another tool is on now: its materials too
      for (const entry of this.warmers) if (entry.needs !== 'jelly') entry.warmer.dispose();
      this.warmers = this.warmers.filter(entry => entry.needs === 'jelly');
    }
    this.warmedFor = meshes;
    if (deform && layer && !has('deform')) for (const mesh of meshes) add('deform', mesh, copies => layer.patchCopies(mesh, copies));
    if (deform && layer && !has('both')) for (const { mesh, patch } of touched) if (meshes.includes(mesh)) add('both', mesh, copies => { patch(copies); layer.patchCopies(mesh, copies); });
    for (const { warmer, needs } of this.warmers) warmer.setWanted(needs === 'jelly' ? jelly : needs === 'deform' ? deform : jelly && deform);
  }
}
