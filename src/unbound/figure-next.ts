/**
 * The next figure of the full-screen page, made complete beside the one shown: model, face profile, clips and textures (moved out of
 * main.ts loadFigure, 2026-12-24, docs/claude/2026-12-24-swap-keeps-her.md). Nothing reaches the graphics card or the scene here; main.ts
 * swaps it in.
 */
import type { UnboundScene } from '../../shared/unbound/scene';
import type { VmdDataTransform } from '../foundation/vmd';
import { uiText } from '../foundation/ui-language';
import { UnboundFigure, loadModel } from './figure';
import { applyBody, clipsFor } from './figure-scene';
import { startPlacement } from './her-spot';
import { measureWindowModel } from './her';
import type { LoadReporter } from './load-progress';
import { dropFigureBody, loadFigureBody } from './model/figure-body';
import { readLidShape } from './model/lid-shape-choice';
import { headBone } from './model/figure-bones';
import { requestModelProfileCache } from '../stage';
import type { ModelCapabilityView } from '../../shared/stage';

type Measure = typeof measureWindowModel;

/** Share the bounded lid read. Only a matching, previously checked, unnamed MMD head needs the host hint. */
export function readFigureCheck(read: (() => Promise<unknown>) | undefined, url: string) {
  let cache: Awaited<ReturnType<typeof requestModelProfileCache>> = null;
  let matched = false;
  const lidShape = readLidShape(read && (async () => {
    const view = await read() as ModelCapabilityView | null;
    const head = view?.record?.haiku?.bones?.head;
    if (view && head !== undefined) {
      cache = await requestModelProfileCache({ getModelProfile: async () => ({
        modelKey: view.modelKey, modelUrl: view.modelUrl, profile: view.profile, haiku: { bones: { head } },
      }) }, url);
    }
    return view;
  }), url).then(lids => {
    matched = !!lids.modelKey && lids.modelKey === cache?.modelKey;
    return lids;
  });
  const measure: Measure = (mesh, standard, reviewed) => {
    const use = matched && !standard && !reviewed && !headBone(mesh);
    return measureWindowModel(mesh, standard, reviewed, null, use ? cache : null);
  };
  return { lidShape, measure };
}

export interface NextFigurePorts {
  lidShape: ReturnType<typeof readLidShape>;
  measure?: ReturnType<typeof readFigureCheck>['measure'];
  current(): boolean;
  step(name: Parameters<LoadReporter['step']>[0]): void;
  bytes?: (loaded: number, total?: number) => void;
}

/** null: a newer load won. Then, and when something of hers cannot be read, whatever had been made is let go. */
export async function prepareFigure(s: UnboundScene, ports: NextFigurePorts) {
  if (!s.modelUrl) throw new Error(uiText('还没有选模型。'));
  const loaded = await loadFigureBody(s.modelUrl, url => loadModel(url, ports.bytes), ports.lidShape), { mesh, textures, standard } = loaded; // I-152 step 2: MMD or VRM
  if (!ports.current()) { dropFigureBody(loaded); return null; }
  let letGo = () => dropFigureBody(loaded);
  try {
    ports.step('parsed');
    // Measured before her body ever moves (the window's measure): the motion transform (a VRM's, or the retarget of a model that is not the
    // reviewed Gene; none: motions as authored), her face's profile and the painted blush (her/out-page.ts).
    const measured = (ports.measure ?? measureWindowModel)(mesh, standard ?? null, s.reviewed);
    const transform: VmdDataTransform | undefined = measured.transform;
    const next = new UnboundFigure(mesh, startPlacement(s, mesh));
    letGo = () => { next.dispose(); standard?.dispose(); };
    next.setBreath(s.breath);
    applyBody(next, s);
    ports.step('motion');
    const clips = await clipsFor(next, s.motion, transform);
    next.setClips(clips, s.motion.legacy);
    ports.step('textures');
    await Promise.race([textures, new Promise(resolve => setTimeout(resolve, 8_000))]);
    if (!ports.current()) { letGo(); return null; }
    return { loaded, mesh, standard, measured, transform, next, clips };
  } catch (error) { letGo(); throw error; }
}
