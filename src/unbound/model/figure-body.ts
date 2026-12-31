/**
 * I-152 step 2: the one way Unbound's pages load her body. An MMD file as before (the page's own loader); a VRM, as it is, through
 * the stage's public page (loaded lazily: the glTF loader and MToon come only for a VRM) onto the standard body. The caller hands
 * `mesh` to UnboundFigure either way and keeps `standard` to call present() after each frame and dispose() with the figure.
 * I-281 step 1: before anything reads her face, her blink and winks are made to stop where her lids meet (./lid-closing.ts); `lids` says
 * what was read, per lid morph (diagnostics and tests).
 * I-281 step 2: a lid that closes well past its meeting point has its shut shape redrawn in memory instead (`reshaped`). With the
 * character page's 闭眼修整 off for this model (`lidShape`, read by the caller while the file loads: ./lid-shape-choice.ts) her lids
 * are left exactly as the file has them, neither redrawn nor scaled. The file is never touched.
 */
import type { SkinnedMesh } from 'three';
import type { LoadedModel } from '../../stage';
import { modelFormatOf } from '../../../shared/foundation/model-format';
import { fadeLidWash } from './lid-wash';
import { mmdLidBinds, shutLidsAtClosingPoint, type LidRead, type LidSlot } from './lid-closing';
import { LID_SHAPE_DEFAULT, type LidShapeChoice } from './lid-shape-choice';
import { StandardBody } from './standard-body';

export interface FigureBody {
  mesh: SkinnedMesh; textures: Promise<void>; standard: StandardBody | null; lids: Record<LidSlot, LidRead>;
  /** The 闭眼修整 choice the lids were made with (a window loads the model again when the user flips it). */
  lidShape: LidShapeChoice;
}

/** `loadVrm`: tests only (a VRM's bytes parsed in node); default: the stage's own loader (fetch, textures). */
export async function loadFigureBody(url: string, loadMmd: (url: string) => Promise<{ mesh: SkinnedMesh; textures: Promise<void> }>,
  lidShape: LidShapeChoice | PromiseLike<LidShapeChoice> = LID_SHAPE_DEFAULT, loadVrm?: (url: string) => Promise<LoadedModel>): Promise<FigureBody> {
  // The choice is waited for only once the file is in (it is read alongside); a failed read is the default (caught at once, not later).
  const chosen = Promise.resolve(lidShape).then(value => value ?? LID_SHAPE_DEFAULT, () => LID_SHAPE_DEFAULT), choice = () => chosen;
  if (modelFormatOf(url) !== 'vrm') {
    const loaded = await loadMmd(url), shape = await choice();
    const lids = shutLidsAtClosingPoint(slot => mmdLidBinds(loaded.mesh, slot), { asAuthored: !shape.on });
    // Her painted eye fold fades as the lid comes down (./lid-wash.ts); 闭眼修整 off leaves the file's own look.
    if (shape.on) fadeLidWash(slot => mmdLidBinds(loaded.mesh, slot));
    return { ...loaded, standard: null, lidShape: shape, lids };
  }
  const model = await (loadVrm ?? (await import('../../stage')).loadVrmForEngine)(url), shape = await choice(), lids = shutLidsAtClosingPoint(slot => model.expression(slot), { asAuthored: !shape.on });
  if (shape.on) fadeLidWash(slot => model.expression(slot));
  const standard = StandardBody.of(model);
  return { mesh: standard.mesh, textures: Promise.resolve(), standard, lids, lidShape: shape };
}

/** Drops a body that arrived too late (a newer load won). */
export function dropFigureBody(body: FigureBody): void { if (body.standard) body.standard.dispose(); else body.mesh.geometry.dispose(); }
