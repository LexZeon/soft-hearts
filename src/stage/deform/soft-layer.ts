/**
 * The soft layer (I-238 + I-256, README.md): a layer after pose, gesture and expression that changes only the drawn shape, for an MMD mesh
 * or every mesh of a VRM. One object per model; tools (tool.ts) register in TOOLS below.
 *
 *   attach: `new SoftLayer({ source, parts })`   → nothing is touched
 *   each frame, after the final pose: `update({ dt, view, pinch, resetSerial })`
 *   hidden: `hide()`; the model goes: `dispose()`
 *
 * While nothing shows, no material is patched and no vertex data is added (she is drawn exactly as without this layer). When a tool starts
 * to show, its meshes get the vertex data and their materials the shader stage, for as long as it shows; then both go again. Only values
 * change meanwhile, so nothing recompiles.
 * Never a jump: the switch fades over FADE_SECONDS; a hard cut (the guard's reset, a too fast step, a pause) clears to zero and gives no
 * impulse. Read only: no bone, no morph weight, no event, no file.
 */
import { BufferAttribute, Vector3, type BufferGeometry, type Material, type SkinnedMesh } from 'three';
import type { DeformReason, DeformToolStatus } from '../../../shared/stage/deform-settings';
import { ACTED_LIMIT, ALWAYS_LIMIT, DEFORM_CAP, defaultDeformKnobs, knobsOff, normalizeDeformKnobs, type DeformKnobs, type DeformToolName } from '../../../shared/stage/deform-tuning';
import { ACTED_UNIFORM, CAP_UNIFORM, DeformMaterialPatch, deformKey, type DeformUniforms } from './deform-shader';
import { CarriedPart } from './space';
import { PINCH_KIND } from './grab/pinch-tool';
import { PUFF_KIND } from './puff/puff-tool';
import type { PuffInput } from './puff/puff-drive';
import { physicsOwned } from './owned';
import { SPOT_KIND } from './spot/spot-tool';
import { BOX_KIND } from './box/box-tool';
import type { BoxInput } from './box/box-drive';
import type { DeformContext, DeformFrame, DeformTool, DeformToolKind, DeformView, PinchNow, SoftPress } from './tool';

export const FADE_SECONDS = 0.3;
/** A longer step is a pause (the window was busy or hidden), a faster head a teleport: neither is motion. */
const MAX_STEP_SECONDS = 0.25, MAX_HEAD_WIDTHS_PER_SECOND = 40;

/** The tools, in the order their moves are added. A new tool: one folder, one line here (README.md). */
export const TOOLS: readonly DeformToolKind[] = [PINCH_KIND, PUFF_KIND, SPOT_KIND, BOX_KIND];

export interface SoftLayerFrame {
  dt: number;
  view: DeformView | null;
  pinch: PinchNow | null;
  /** The continuity guard's count of hard resets (a change is a cut). */
  resetSerial?: number;
  /** For the tools to come (tool.ts DeformFrame); absent: null. */
  breath?: number | null; headSpin?: DeformFrame['headSpin']; pull?: DeformFrame['pull'];
  /** What her face is doing that swells the cheeks (the puff tool reads it); absent: nothing. */
  puff?: PuffInput | null;
  /** What gives the boxes a shape (box/box-drive.ts); absent: nothing. */
  box?: BoxInput | null;
}
export interface SoftLayerState {
  supported: boolean;
  /** Each tool on this model: usable or why not, and what it costs a frame (the settings page reads this). */
  status: readonly DeformToolStatus[];
  /** Something shows now; how much of the switch's fade is in. */
  showing: boolean; gain: number;
  /** Materials patched now, and those whose shader had no place for it. */
  materials: number; unsupported: number;
  tools: Record<string, Record<string, number>>;
}
/** `reach`: per tool, which of the mesh's materials it can move; `live`: the same for what it moves now (a `local` tool's is read from its attribute). */
interface Drawn { mesh: SkinnedMesh; at: number; reach: boolean[][]; live: boolean[][]; attributes: (BufferAttribute | null)[]; versions: number[] }

export class SoftLayer {
  readonly tools: readonly DeformTool[];
  /** One object for the model's whole life (three binds the uniforms a material was compiled with). */
  readonly uniforms: DeformUniforms = { [CAP_UNIFORM]: { value: new Vector3(1, 2, 0.1) }, [ACTED_UNIFORM]: { value: 0.2 } };
  private readonly head: CarriedPart | null;
  private readonly drawn: Drawn[];
  private readonly reasons: readonly { readonly tool: DeformToolName; readonly reason: DeformReason | null }[];
  private readonly cost = new Map<DeformToolName, number>();
  private patch: DeformMaterialPatch | null = null;
  private knobs: DeformKnobs = defaultDeformKnobs();
  private gain = 0;
  private showing = false;
  private readonly shown = new Set<DeformTool>();
  private resets: number | null = null;
  private readonly point = new Vector3();
  private readonly last = new Vector3();
  private hasLast = false;

  constructor(context: DeformContext, kinds: readonly DeformToolKind[] = TOOLS) {
    const { source, parts } = context, head = parts.head.part;
    this.head = head ? CarriedPart.of(source, head.frame.bone, head.frame.size) : null;
    const owned = context.owned ?? physicsOwned(source);
    const made = kinds.map(kind => {
      const missing = kind.missing(context) ?? (this.head ? null : 'no-head'), tool = missing ? null : kind.make({ ...context, owned });
      return { tool, reason: { tool: kind.name, reason: missing ?? (tool ? null : 'no-place' as const) } };
    });
    this.tools = made.flatMap(entry => entry.tool ?? []);
    this.reasons = made.map(entry => entry.reason);
    for (const tool of this.tools) Object.assign(this.uniforms, tool.uniforms);
    this.drawn = source.meshes.flatMap(({ mesh }, m) => {
      const reach = this.tools.map(tool => materialsOf(mesh, tool.reach[m], 1));
      return reach.some(tool => tool.some(Boolean)) ? [{ mesh, at: m, reach, live: reach.map((own, t) => this.tools[t].local ? own.map(() => false) : own), attributes: this.tools.map(tool => {
        const size = tool.attribute.size, values = tool.attribute.values[m];
        return new BufferAttribute(values ?? new Float32Array(mesh.geometry.getAttribute('position').count * size), size);
      }), versions: this.tools.map(() => -1) }] : [];
    });
  }

  get supported(): boolean { return this.tools.length > 0 && this.drawn.length > 0; }
  /** A hand has hold of her cheek, or it still rings: the jelly leaves her cheeks to it (one touch is one layer's). */
  get hasCheeks(): boolean { return this.showing && [...this.shown].some(tool => tool.name === 'grab'); }
  /** This tool exists on this model, the layer and the tool are on: what the card may count on (puff: the cheek-puff action's approximation). */
  usable(name: DeformToolName): boolean { return this.tools.some(tool => tool.name === name) && !knobsOff(this.knobs) && this.knobs[name].enabled; }
  /** How far the held cheek went in the pinch that just ended, 0–1 of this model's and feel's own limit; null when the layer or the grab tool is off (no pinch was shaped, so none is measured). */
  pinchStrength(): number | null {
    return this.supported && this.usable('grab') ? this.tools.find(tool => tool.name === 'grab')?.strength?.() ?? null : null;
  }
  /** Nothing shows and nothing is asked for. */
  get idle(): boolean { return !this.showing && this.gain <= 0 && knobsOff(this.knobs); }

  /** The app's settings with this model's knobs on top (shared/stage/deform-settings.ts resolveDeform); null: off. */
  configure(knobs: DeformKnobs | null | undefined): void {
    this.knobs = knobs ? normalizeDeformKnobs(knobs) : { ...this.knobs, enabled: false };
    for (const tool of this.tools) tool.configure(this.knobs);
  }

  /** A press on her, between two frames: a tool takes it (one touch is one layer's: the jelly is then left alone), or not. */
  press(press: SoftPress): boolean {
    return !knobsOff(this.knobs) && this.gain > 0 && this.tools.some(tool => tool.takePress?.(press) === true);
  }

  /** The soft stretch (CSS px) of the press `grip` that a tool took: how far a hand goes before the soft piece is at its limit; null: none held for it. */
  spanOf(grip: object, view: DeformView): number | null {
    for (const tool of this.tools) { const px = tool.span?.(grip, view); if (px !== null && px !== undefined) return px; }
    return null;
  }

  /** 「试一下」: she does it by herself once on that side (no hand, no event, no reward). Only while it is on; false: it cannot now. */
  tryOut(name: DeformToolName, side: 1 | -1 = 1, keep = false): boolean {
    return !knobsOff(this.knobs) && (this.tools.find(tool => tool.name === name)?.tryOut(side, keep) ?? false);
  }

  /** The head turn a tool asks for in its 「试一下」 (rad); 0: none. */
  get trialTurn(): number { return this.tools.reduce((sum, tool) => sum + (tool.trialTurn?.() ?? 0), 0); }

  /** After the final pose (a VRM's: after it was put onto the model's own bones), before render. */
  update(frame: SoftLayerFrame): void {
    const on = this.supported && !knobsOff(this.knobs), { dt } = frame;
    if (!on && this.gain <= 0) { this.resets = frame.resetSerial ?? 0; this.hasLast = false; return; }
    if (!Number.isFinite(dt) || dt < 0) return;
    const head = this.head?.now() ?? null;
    if (!head) { this.cut(true); return; }
    const serial = frame.resetSerial ?? 0;
    if (this.resets !== null && serial !== this.resets) this.cut(true);
    this.resets = serial;
    this.point.setFromMatrixPosition(head.toWorld);
    if (dt > MAX_STEP_SECONDS) this.cut(false);
    else if (dt > 0 && this.hasLast && this.point.distanceTo(this.last) > MAX_HEAD_WIDTHS_PER_SECOND * head.worldWidth * dt) this.cut(true);
    if (dt > 0 || !this.hasLast) { this.last.copy(this.point); this.hasLast = true; }
    this.gain = Math.min(1, Math.max(0, this.gain + (on ? dt : -dt) / FADE_SECONDS));
    (this.uniforms[CAP_UNIFORM].value as Vector3).set(DEFORM_CAP.knee, DEFORM_CAP.limit, ALWAYS_LIMIT).multiplyScalar(head.worldWidth);
    this.uniforms[ACTED_UNIFORM].value = ACTED_LIMIT * head.worldWidth;
    let showing = false;
    const toolFrame: DeformFrame = { dt, gain: this.gain, head, view: frame.view, pinch: frame.pinch, breath: frame.breath ?? null, headSpin: frame.headSpin ?? null, pull: frame.pull ?? null, puff: frame.puff ?? null, box: frame.box ?? null };
    for (const tool of this.tools) {
      const started = performance.now();
      const shows = tool.update(toolFrame);
      if (shows) this.shown.add(tool); else this.shown.delete(tool);
      showing = shows || showing;
      this.cost.set(tool.name, (this.cost.get(tool.name) ?? 0) * 0.95 + (performance.now() - started) * 0.05);
    }
    if (!on && this.gain <= 0) { this.cut(true); this.shown.clear(); showing = false; }
    this.showing = showing;
    if (showing) this.install(); else if (this.patch) this.release();
  }

  /** Not on screen: zero, the vertex data and patch gone. What is held is dropped (the next press starts anew). */
  hide(): void { this.cut(true); this.showing = false; this.shown.clear(); this.gain = knobsOff(this.knobs) ? 0 : this.gain; this.hasLast = false; this.release(); }
  dispose(): void { this.hide(); this.gain = 0; this.knobs = defaultDeformKnobs(); }

  state(): SoftLayerState {
    return { supported: this.supported, status: this.reasons.map(({ tool, reason }) => ({ tool, usable: !reason, reason, ms: this.cost.get(tool) ?? 0 })), showing: this.showing, gain: this.gain, materials: this.patch?.count ?? 0, unsupported: this.patch?.unsupported ?? 0,
      tools: Object.fromEntries(this.tools.map(tool => [tool.name, tool.state()])) };
  }

  /** The meshes it can draw on; those a tool that is on now can (the program warmer), and the same stage put on copies of one mesh's materials (compiled ahead, never drawn). */
  get meshes(): readonly SkinnedMesh[] { return this.drawn.map(entry => entry.mesh); }
  get warmMeshes(): readonly SkinnedMesh[] { return this.drawn.filter(entry => this.tools.some((_, t) => this.asked(t) && entry.reach[t].some(Boolean))).map(entry => entry.mesh); }
  private asked(t: number): boolean { return this.knobs.enabled && this.knobs[this.tools[t].name].enabled; }
  patchCopies(mesh: SkinnedMesh, copies: readonly Material[]): void {
    const entry = this.drawn.find(drawn => drawn.mesh === mesh), patch = new DeformMaterialPatch(this.tools, this.uniforms);
    copies.forEach((copy, i) => { if (this.tools.some((_, t) => this.asked(t) && entry?.reach[t][i])) patch.ensure(copy); });
  }
  /** What the cache key ends with while this layer is on a material. */
  get keySuffix(): string { return deformKey(this.tools); }

  private cut(drop: boolean): void { for (const tool of this.tools) tool.cut(drop); this.hasLast = false; }

  /** The vertex data and the shader stage (the materials again each frame: other layers swap in their own copies). */
  private install(): void {
    this.patch ??= new DeformMaterialPatch(this.tools, this.uniforms);
    for (const entry of this.drawn) {
      this.tools.forEach((tool, t) => {
        if (entry.versions[t] === tool.attribute.version) return;
        entry.versions[t] = tool.attribute.version; entry.attributes[t]!.needsUpdate = true;
        if (tool.local) entry.live[t] = materialsOf(entry.mesh, tool.attribute.values[entry.at], tool.attribute.size);
      });
      const draws = (i: number) => this.tools.some((tool, t) => this.shown.has(tool) && entry.live[t][i]), materials = entry.mesh.material;
      const list = Array.isArray(materials) ? materials : [materials];
      if (!list.some((_, i) => draws(i))) continue; // a material patched for a spot let go meanwhile keeps its patch and its data till all is still
      this.tools.forEach((tool, t) => { if (entry.mesh.geometry.getAttribute(tool.attribute.name) !== entry.attributes[t]) entry.mesh.geometry.setAttribute(tool.attribute.name, entry.attributes[t]!); });
      list.forEach((material, i) => { if (draws(i)) this.patch!.ensure(material); });
    }
  }

  /** Materials and geometry exactly as before. */
  private release(): void {
    this.patch?.unpatch(); this.patch = null;
    for (const entry of this.drawn) for (const tool of this.tools) if (entry.mesh.geometry.getAttribute(tool.attribute.name)) entry.mesh.geometry.deleteAttribute(tool.attribute.name);
  }
}

/** Per material index of a mesh: does it draw any vertex with a value (`size` numbers each) above 0? */
function materialsOf(mesh: SkinnedMesh, values: Float32Array | null | undefined, size: number): boolean[] {
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material], geometry = mesh.geometry as BufferGeometry;
  if (!values) return materials.map(() => false);
  const index = geometry.index, count = index ? index.count : geometry.getAttribute('position').count;
  const touched = (start: number, length: number) => {
    const end = Math.min(count, start + length);
    for (let i = Math.max(0, start); i < end; i++) { const v = (index ? index.getX(i) : i) * size; for (let k = 0; k < size; k++) if (values[v + k] > 0) return true; }
    return false;
  };
  if (!Array.isArray(mesh.material)) return [touched(0, count)];
  const out = materials.map(() => false);
  for (const group of geometry.groups) if (group.materialIndex !== undefined && group.materialIndex < out.length) out[group.materialIndex] ||= touched(group.start, group.count);
  return out;
}
