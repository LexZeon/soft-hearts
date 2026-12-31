/**
 * T-215: her face shapes (a pout, a wink, a cheek puff…) go to the face exclusive (src/stage/face-exclusive.ts), never the body clips. Moved out
 * of window-motions.ts on 2026-12-20 (one wrist, one owner, second round) so that file stays under the size rule; no behaviour change. The
 * window's motions hand it their state through ports (the model, the face exclusive, the load lifecycle, the mouth queue), read live each
 * time, so a model or a conversation that changed while a shape loaded is seen exactly as before.
 */
import { FACE_EXCLUSIVE_START_WAIT_S, faceTracksByName, faceWriteTracks, resolveFaceMorphs, puffPlan, puffShapes, type FaceExclusive } from '../../stage';
import { loadVmd } from './window-motion-load';
import { HER_ACTION_DETAILS, type HerActionCue, type HerActionResource, type HerActionSpec, type HerActionStatus } from '../../../shared/actions';
import { calibratedWeight } from '../../../shared/stage';
import { closedMouthMustWait } from '../../../shared/behaviors/part-mix/closed-mouth';
import type { WindowMotionEnv } from './window-motion-env';
import type { WindowMotionModel } from './window-motions';
import type { LoadEnd, LoadLifecycle } from './window-load-lifecycle';
import type { MouthActions } from './window-mouth-actions';

type Report = (status: HerActionStatus, missing?: string[], detail?: string) => void;

/** What the window's motions lend the face shapes (each read when it is needed). */
export interface FaceActionPorts {
  model(): WindowMotionModel | null;
  face(): FaceExclusive | null;
  disposed(): boolean;
  loads(): LoadLifecycle;
  mouth(): MouthActions;
  /** The stage's scope now (character and conversation). */
  key(): string;
  now(): number;
  env(): WindowMotionEnv;
  /** Who holds the mouth or the lids now (the companion's faceActionBusy). */
  faceBusy(scope: 'mouth' | 'eyelids', env?: WindowMotionEnv): string;
  resolve(cueId: string): Promise<HerActionResource>;
}

export class WindowFaceActions {
  private readonly clips = new Map<string, Promise<{ morphs?: { morphName: string; frameNum: number; weight: number }[] }>>();
  constructor(private readonly ports: FaceActionPorts) {}

  /** Another model: its loaded shapes are not reused. */
  clear(): void { this.clips.clear(); }

  /** T-215: a face shape goes to the face exclusive (its own lease on the mouth or the eyelids), never the body clips. */
  async play(cue: HerActionCue, spec: HerActionSpec, report: Report, hold: (busy: string) => boolean): Promise<void> {
    const p = this.ports, model = p.model(), face = p.face(), key = p.key(), faceSpec = spec.face!, scope = faceSpec.scope;
    if (!model || !face) { report('failed', [], HER_ACTION_DETAILS.noModel); return; }
    if (model.standard && !model.standardFace) { report('failed', [], HER_ACTION_DETAILS.noTracks); return; } // a VRM without its face view (I-164)
    const epoch = p.loads().epoch, mouthGen = p.loads().mouthGeneration;
    const stale = () => p.disposed() || p.model() !== model || p.face() !== face || p.loads().epoch !== epoch || p.key() !== key || p.now() > cue.expiresAt
      || (scope === 'mouth' && p.loads().mouthGeneration !== mouthGen); // a cancelled reply voids only the mouth
    const env = p.env();
    if (scope === 'mouth' ? env.mouthOff : env.eyesOff) { report('failed', [], scope === 'mouth' ? HER_ACTION_DETAILS.mouthOff : HER_ACTION_DETAILS.eyesOff); return; }
    const profile = model.profile?.profile ?? null, mesh = model.mesh;
    const resolved = resolveFaceMorphs(faceSpec, { names: mesh.morphTargetDictionary, count: mesh.morphTargetInfluences?.length ?? 0,
      slot: slot => profile ? profile.morphs[slot]?.index ?? -1 : null, displaces: index => face.displaced(index).length > 0 });
    // No cheekPuff shape of its own: the soft layer swells the cheeks instead, when it is on here and found them (近似; the model's own shape is always first).
    const plan = puffPlan(faceSpec, resolved.missing.length > 0, model.figure.softPuffReady), soft = plan.soft;
    if (resolved.missing.length && !soft) { report('missing', resolved.missing); return; }
    const busy = p.faceBusy(scope);
    // I-175: while she speaks, a pout talks through (her face shows it, lip-sync opens on top); a closed-mouth shape loads and waits for a pause.
    // Read-aloud off, mid-sentence (T-258 C01): nobody holds the mouth, but a closed-mouth shape still waits for the sentence end.
    const speaking = this.mouthWaits(scope, busy, env) ? p.mouth().kind(cue.action) : null;
    if (speaking === 'talk-through') { this.talkThrough(cue.action, spec, report); return; }
    if (busy && speaking !== 'closed') { if (!hold(busy)) report('busy', [], busy); return; }
    // Hidden: answered while still current. She left the context it came in (round 3E): answered once, whatever the scope says now.
    const ended = (why: LoadEnd) => { if (p.now() < cue.expiresAt && (why === 'left' || !stale())) report('busy', [], why === 'left' ? HER_ACTION_DETAILS.turnGone : HER_ACTION_DETAILS.hidden); };
    const unhide = p.loads().onEnd(ended);
    try {
      const resource = await p.resolve(cue.id);
      if (stale()) return;
      if (resource?.action !== cue.action || resource.sha256 !== spec.sha256 || typeof resource.url !== 'string') { report('failed', [], HER_ACTION_DETAILS.resource); return; }
      let pending = this.clips.get(resource.sha256);
      if (!pending) {
        pending = loadVmd(resource.url); // morph keys only: no clip is built, nothing binds to the mixer
        this.clips.set(resource.sha256, pending);
        const held = pending;
        void held.catch(() => { if (this.clips.get(resource.sha256) === held) this.clips.delete(resource.sha256); });
      }
      const vmd = await pending;
      if (stale()) return;
      const keys = faceTracksByName(vmd.morphs ?? []), tracks = faceWriteTracks(resolved.writes, keys);
      // The clip's own key also tells the soft layer how far the swelling or the pout is: no morph to write, it reads the value (face exclusive virtual shapes).
      const virtual = puffShapes(plan, faceSpec.morphs[0].track, keys);
      if (!tracks.length && !virtual.length) { report('failed', [], HER_ACTION_DETAILS.noTracks); return; }
      const still = p.faceBusy(scope), kind = this.mouthWaits(scope, still, p.env()) ? p.mouth().kind(cue.action) : null;
      if (kind === 'talk-through') { this.talkThrough(cue.action, spec, report); return; }
      // A natural blink in progress: the lids' shape waits for it to open (at most the companion's wait).
      const delay = scope === 'eyelids' && p.env().blink > 0 ? 0.2 : 0;
      const scales = model.profile?.scales, duration = spec.durationFrames / 30;
      const request = { id: cue.id, scope, key, duration, tracks, virtual, delay, calibrate: (index: number, value: number) => calibratedWeight(scales, index, value) };
      if (kind === 'closed') { // I-175: waits for the next pause or the end of the reading (window-mouth-actions.ts); dropped 3 s after, or with a cancelled reply
        p.mouth().queue.push({ request, face, played: () => p.mouth().granted(cue.id, cue.action, p.now() + duration * 1000) }, p.now() / 1000);
        report('played', [], HER_ACTION_DETAILS.queued); return;
      }
      if (still) { if (!hold(still)) report('busy', [], still); return; }
      if (delay > FACE_EXCLUSIVE_START_WAIT_S) { report('busy', [], HER_ACTION_DETAILS.blinking); return; }
      const granted = face.request(request);
      if (granted === true) { p.mouth().granted(cue.id, cue.action, p.now() + duration * 1000); report('played', [], resolved.approximations.length || soft ? HER_ACTION_DETAILS.approximate : ''); }
      else report(granted === 'busy' ? 'busy' : 'failed', [], granted === 'busy' ? HER_ACTION_DETAILS.previousFace : HER_ACTION_DETAILS.noTracks);
    } catch {
      if (!stale()) report('failed', [], HER_ACTION_DETAILS.load);
    } finally { unhide(); }
  }

  /** Speaking (the face gate says so) or, read-aloud off, mid-sentence with nobody else holding the mouth: a mouth shape goes by the speaking rules. */
  mouthWaits(scope: 'mouth' | 'eyelids', busy: string, env: WindowMotionEnv): boolean {
    return scope === 'mouth' && (busy === HER_ACTION_DETAILS.speaking || (busy === '' && closedMouthMustWait({ held: false, sentenceOpen: env.sentenceOpen === true })));
  }

  /** I-175: a pout while she speaks plays as her face's pout expression (lip-sync opens on top); refused only when her face cannot show it. */
  private talkThrough(action: string, spec: HerActionSpec, report: Report): void {
    if (this.ports.mouth().talkThrough(action, spec.durationFrames / 30)) report('played');
    else report('busy', [], HER_ACTION_DETAILS.speaking);
  }
}
