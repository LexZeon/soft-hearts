/**
 * Everything soft about a figure, in one place (moved out of figure.ts, which keeps the frame order and forwards to this):
 *  - the jelly (I-147 layers 2 and 3, 「碰了才软」; src/stage/jelly/), and its shader programs compiled ahead (jelly-warm.ts);
 *  - 拉她 (I-136 step 5; src/stage/pull/), which dents the jelly where she is held, unless the soft layer took the press (one touch is one layer's);
 *  - the soft layer (I-238 + I-256; src/stage/deform/): only the drawn shape, after everything else has written the pose. Created when the
 *    settings first switch it on (off in every channel until then) and kept for the model's life; while off it does nothing at all.
 * A VRM's drawn model is posed after the figure's frame (StandardBody.present), so its soft layer runs then (src/stage/deform/models.ts).
 */
import { Vector3, type Bone, type Camera, type SkinnedMesh } from 'three';
import { JellyMaterialPatch, STILL_FACE, SoftLayer, StageJelly, StagePull, TrialTurn, createJellyUniforms, deformOff, findSoftParts, onSoftModelPosed, resolveDeform, type BoxFace, type PinchNow, type PullNow, type SoftLayerState, type SoftSnapshot, type StagePullHit, type StageView } from '../stage/model-physics';
import { MMD_UNIT_M } from '../../shared/unbound/world';
import { DEFORM_TOOLS, type DeformReason, type DeformToolName, type DeformToolStatus, type ModelPhysicsSettings } from '../../shared/stage';
export type { LocalModelPhysics, PinchNow, StagePullHit, StageView } from '../stage/model-physics'; // figure.ts's types, through the one door
import { composePuff, type FacePuff, type PuffInput } from '../stage/model-physics';
import { JellyProgramWarmer } from './jelly-warm'; // step 6: the jelly's programs compiled ahead, not at the first touch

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
  private face: BoxFace | null = null;
  /** Her body's breath and how far her hop has her off the ground (m), as her frame has them. */
  private body: { breath: number; hopM: number } = { breath: 0, hopM: 0 };
  private readonly turn = new TrialTurn();

  constructor(private readonly mesh: SkinnedMesh) {}

  /** The physics switches with the app's soft-layer settings and the model's lab tuning (exactly as before while they turn nothing on). */
  configure(settings: ModelPhysicsSettings): void {
    this.jelly = StageJelly.next(this.jelly, settings.tuning, settings.touchSoft); // step 5d: 碰了才软 as on the companion
    if (!deformOff(settings.deform)) this.look();
    this.layer?.configure(resolveDeform(settings.deform, settings.tuning?.deform));
    this.touch = settings.touchSoft?.enabled ? settings.touchSoft.strength : 0;
    this.warm();
  }

  /** A model without the parts is looked at once: when the settings switch the layer on, or when the settings page asks (nothing is attached or drawn by looking). */
  look(): void {
    if (this.layer || this.looked) return;
    this.looked = true;
    const found = findSoftParts(this.mesh);
    const layer = found && new SoftLayer(found);
    this.said = layer ? layer.state().status : null; // what each tool could not find, kept for the page when the layer as a whole cannot work
    if (layer?.supported) { this.layer = layer; onSoftModelPosed(this.mesh, () => this.frameLayer()); } else layer?.dispose();
  }
  /** What the settings page shows of this model (shared/stage/deform-page.ts SoftReport): not looked at yet, or which tool works and which cannot, with the reason. */
  report(): SoftSnapshot {
    if (this.layer) { const state = this.layer.state(); return { looked: true, supported: state.supported, status: state.status }; }
    if (!this.looked) return { looked: false, supported: false, status: [] };
    const none = DEFORM_TOOLS.map(tool => ({ tool, usable: false, reason: 'no-head' as DeformReason | null, ms: 0 }));
    // A tool that found its parts on a model that has no drawn place for them still cannot work: "no place".
    return { looked: true, supported: false, status: this.said?.map(entry => entry.reason ? entry : { ...entry, usable: false, reason: 'no-place' as const }) ?? none };
  }

  /** Nothing is drawn (hidden): every soft layer clears (nothing on screen to jump from). */
  hide(): void { this.jelly?.hide(); this.layer?.hide(); this.turn.reset(); }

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
  /** After the final pose, before physics; her body's breath now and her hop's height (m). */
  frame(delta: number, breath = 0, hopM = 0): void {
    this.body = { breath, hopM };
    if (this.jelly) { this.jelly.yieldCheeks(this.layer?.hasCheeks === true); this.jelly.yieldBox(this.layer?.usable('box') === true); this.jelly.frame(this.mesh, delta); if (this.jelly.idle) { this.jelly.dispose(); this.jelly = null; this.warm(); } }
    this.delta = delta;
    if (this.layer && this.layer.meshes.includes(this.mesh)) this.frameLayer(); // an MMD model is drawn as posed now; a VRM when its body is
  }
  private frameLayer(): void { this.layer?.update({ dt: this.delta, view: this.view, pinch: this.pinch, pull: this.pull, puff: this.puffInput(),
    breath: this.body.breath, box: this.face || this.body.hopM ? { ...(this.face ?? STILL_FACE), lift: this.body.hopM / MMD_UNIT_M } : null }); }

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
  tryOut(tool: DeformToolName | 'any', side: 1 | -1 = 1): boolean {
    const layer = this.layer;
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
   * The programs each layer needs, compiled ahead: the jelly's, the soft layer's, and (an MMD mesh, where a pinch can start while the last
   * pull still rings) both together. Made when first wanted; a layer that is off keeps what is compiled and asks for nothing more.
   */
  private warm(): void {
    const jelly = !!this.jelly, deform = !!this.layer && !this.layer.idle, layer = this.layer;
    const add = (needs: 'jelly' | 'deform' | 'both', mesh: SkinnedMesh, patch: ConstructorParameters<typeof JellyProgramWarmer>[1]) => {
      if (!this.warmers.some(entry => entry.needs === needs)) return void this.warmers.push({ needs, warmer: new JellyProgramWarmer(mesh, patch) });
    };
    const jellyOn = (materials: Parameters<JellyMaterialPatch['ensure']>[0]) => new JellyMaterialPatch(createJellyUniforms()).ensure(materials);
    if (jelly) add('jelly', this.mesh, jellyOn);
    const meshes = deform && layer ? layer.warmMeshes : this.warmedFor;
    if (meshes.length !== this.warmedFor.length || meshes.some((mesh, i) => mesh !== this.warmedFor[i])) { // another tool is on now: its materials too
      for (const entry of this.warmers) if (entry.needs !== 'jelly') entry.warmer.dispose();
      this.warmers = this.warmers.filter(entry => entry.needs === 'jelly');
    }
    this.warmedFor = meshes;
    if (deform && layer && !this.warmers.some(entry => entry.needs === 'deform'))
      for (const mesh of meshes) this.warmers.push({ needs: 'deform', warmer: new JellyProgramWarmer(mesh, copies => layer.patchCopies(mesh, copies)) });
    if (jelly && deform && meshes.includes(this.mesh)) add('both', this.mesh, copies => { jellyOn(copies); layer!.patchCopies(this.mesh, copies); });
    for (const { warmer, needs } of this.warmers) warmer.setWanted(needs === 'jelly' ? jelly : needs === 'deform' ? deform : jelly && deform);
  }
}
