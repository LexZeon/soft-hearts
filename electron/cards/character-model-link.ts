// C1 角色和模型分开, host side: a model file's own names and the one-time backup before the startup split.
// The decision itself is pure (shared/cards/character-model.ts); paths here come only from the host's own model
// selection (assets.register realpaths), never from the renderer.
import { constants } from 'node:fs';
import { createHash } from 'node:crypto';
import { copyFile, lstat, open, stat } from 'node:fs/promises';
import path from 'node:path';
import { BUNDLED_CHARACTER_MODEL } from '../../shared/cards/character-cards';
import {
  characterNameForModel, decideCharacterForModel, readMmdModelNames, sameModelReference, startupNeedsModelSplit, startupSplitDecision, uniqueCharacterName,
  type CharacterModelCard, type CharacterModelDecision, type StartupSplitDecision,
} from '../../shared/cards/character-model';
import type { CharacterCardStore, ModelAdoptionResult } from './character-cards';
import { bundledModelName, isBundledModelKey } from '../../shared/cards/bundled-characters';
import { bundledReferenceForPath } from './bundled-character-models';
import { glbJsonEnd, readVrmModelName } from '../../shared/foundation/glb-json';

export interface ModelIdentity {
  /** `bundled:gene` for the preinstalled Gene, otherwise the model file's path. */
  reference: string;
  /** Every name rule 2 may match: model names, folder, file name. */
  names: string[];
  /** Rule 3's card name. */
  newName: string;
  /** What the card shows as its model. */
  displayName: string;
}

/** The header is all we need: magic, globals and the two name fields (each at most a few hundred bytes). */
const HEADER_BYTES = 16_384;

export async function readModelIdentity(file: string, options: { bundled: boolean; /** 0.2.0: the key of a preinstalled One / Mumi model. */ bundledKey?: string }): Promise<ModelIdentity> {
  if (isBundledModelKey(options.bundledKey)) { const name = bundledModelName(options.bundledKey); return { reference: options.bundledKey, names: [name], newName: name, displayName: name }; }
  if (options.bundled) return { reference: BUNDLED_CHARACTER_MODEL, names: ['Gene'], newName: 'Gene', displayName: 'Gene' };
  let header = new Uint8Array(0);
  try {
    const handle = await open(file, 'r');
    try {
      const buffer = Buffer.alloc(HEADER_BYTES);
      const { bytesRead } = await handle.read(buffer, 0, HEADER_BYTES, 0);
      header = new Uint8Array(buffer.subarray(0, bytesRead));
      // I-152: a VRM's name is in its JSON chunk (often far longer than the header): read just that chunk, bounded.
      const end = glbJsonEnd(header);
      if (end !== null && end > header.byteLength) {
        const whole = Buffer.alloc(end);
        const { bytesRead: read } = await handle.read(whole, 0, end, 0);
        header = new Uint8Array(whole.subarray(0, read));
      }
    } finally { await handle.close(); }
  } catch { /* The folder and file names still name it. */ }
  const vrmName = readVrmModelName(header);
  const parsed = vrmName !== null ? { local: vrmName, universal: '' } : readMmdModelNames(header);
  const folder = path.basename(path.dirname(file));
  const stem = path.basename(file, path.extname(file));
  const modelNames = parsed ? [parsed.local, parsed.universal] : [];
  return { reference: file, names: [...modelNames, folder, stem].filter(Boolean), newName: characterNameForModel({ modelNames, folder, stem }),
    displayName: path.basename(file) };
}

/**
 * The stage model's identity (moved from electron/wiring/cards-wiring.ts so it is tested as it runs): the factory Gene of this install by its
 * exact path, a bundled model of any install folder by its key (bundledReferenceForPath; 2026-11-26, an update into a new folder made the
 * same Gene look like a stranger's model and the startup split gave her a blank card), else the file's own path and names.
 */
export function stageModelIdentity(modelPath: string, bundled: { directory: string; factoryPath: string | null }): Promise<ModelIdentity> {
  return readModelIdentity(modelPath, { bundled: bundled.factoryPath !== null && modelPath === bundled.factoryPath, bundledKey: bundledReferenceForPath(bundled.directory, modelPath) });
}

/**
 * A new model file for the card that is with the user now (C2 「关联别的模型文件」, and the channel's load_model with a `character`): the same
 * character goes on with her text, memories and voice, and no card is added. The card is linked first, so a card that cannot take the model
 * (the preinstalled Gene) or is no longer the current one refuses before anything on stage changes; when the model then cannot be put on
 * stage, the card gets its old link back. In the app every switch and every model change wait in one queue (MutationQueue), so nobody can come
 * in between; the store's own write may still have waited behind a switch, so who is here is read again before the stage changes.
 */
export async function replaceCardModel(cards: Pick<CharacterCardStore, 'getActive' | 'bindModel'>, id: string, model: { reference: string; name: string }, putOnStage: () => Promise<unknown>): Promise<void> {
  const before = cards.getActive();
  const stillHere = () => { if (cards.getActive().id !== id) throw new Error('当前角色在确认之后换过了，模型没有换。'); };
  stillHere();
  await cards.bindModel(id, model.reference, model.name);
  try { stillHere(); await putOnStage(); }
  catch (error) { await cards.bindModel(id, before.modelPath ?? null, before.modelName).catch(() => undefined); throw error; }
}

export const MODEL_SPLIT_BACKUP = 'characters.before-model-split.json';

/**
 * Before the startup split changes characters.json the first time, its bytes are copied aside once. An existing
 * backup is never overwritten (it holds the oldest state); a missing characters.json has nothing to keep.
 * Throws when the copy fails, so the caller leaves the cards as they are.
 */
export async function backupCharactersOnce(directory: string): Promise<string | null> {
  const source = path.join(directory, 'characters.json'), target = path.join(directory, MODEL_SPLIT_BACKUP);
  try {
    if (!(await stat(target)).isFile()) throw new Error('角色卡备份位置不是文件，没有改动角色卡。');
    return target;
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  try { await stat(source); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error; }
  await copyFile(source, target, constants.COPYFILE_EXCL);
  return target;
}

const localFile = (file: string) => path.isAbsolute(file) && !/^[\\/]{2}/u.test(file);

/** Only the selected file, never its textures. No digest without a stable reading. */
export async function modelDigest(file: string): Promise<string | undefined> {
  if (!localFile(file)) return undefined;
  try {
    const handle = await open(file, 'r');
    try {
      const before = await handle.stat();
      if (!before.isFile() || !before.size) return undefined;
      const hash = createHash('sha256');
      for await (const bytes of handle.createReadStream({ autoClose: false })) hash.update(bytes);
      const after = await stat(file);
      if (before.dev === after.dev && before.ino === after.ino && before.size === after.size &&
          before.mtimeMs === after.mtimeMs && before.ctimeMs === after.ctimeMs) return hash.digest('hex');
    } finally { await handle.close(); }
  } catch { /* no evidence of identity */ }
  return undefined;
}

/** A dangling link, denied lookup or unavailable drive is not evidence of removal. */
export async function absentModel(file: string, lookup: (file: string) => Promise<unknown> = lstat): Promise<boolean> {
  if (!localFile(file)) return false;
  try { await lookup(file); return false; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return false;
    return stat(path.parse(file).root).then(root => root.isDirectory(), () => false);
  }
}

export async function movedCard(all: readonly CharacterModelCard[], digest?: string) {
  if (!digest) return null;
  const matches = all.filter(card => card.modelDigest === digest);
  if (matches.length !== 1) return null;
  const [card] = matches;
  if (!card.modelPath || !await absentModel(card.modelPath)) return null;
  if (all.some(other => other.id !== card.id && sameModelReference(other.modelPath, card.modelPath))) return null;
  return { kind: 'bind' as const, id: card.id, movedFrom: card.modelPath };
}

/** What planning needs from the card store (electron/cards/character-cards.ts). */
export type ModelCardSource = Pick<CharacterCardStore, 'modelCards' | 'publicState' | 'presetGeneId'>;

/** A loaded model's card: null when the current card already goes with it, else the step to take. */
export async function planCardForModel(cards: ModelCardSource, identity: ModelIdentity, allowMove = true): Promise<CharacterModelDecision | null> {
  const all = cards.modelCards(allowMove);
  // A new card never looks like an existing one ("Gene 2" for a copy of Gene's model).
  const decision = decideCharacterForModel({ cards: all, activeId: cards.publicState().activeId, presetGeneId: await cards.presetGeneId(),
    reference: identity.reference, names: identity.names, newName: uniqueCharacterName(identity.newName, all.map(card => card.name)) });
  if (allowMove && (decision.kind === 'create' || decision.kind === 'bind') && all.some(card => card.modelDigest)) {
    const moved = await movedCard(all, await modelDigest(identity.reference));
    if (moved) return moved;
  }
  return decision.kind === 'keep' ? null : decision;
}

/**
 * The startup split: only when the current card is linked to another model than the one on stage. Returns the step
 * (startupSplitDecision: add a card or change the current one, never link an existing card) and the name of the card
 * the model leaves; null leaves everything as it is.
 */
export async function planStartupSplit(cards: ModelCardSource, identity: ModelIdentity): Promise<{ decision: StartupSplitDecision; from: string } | null> {
  const presetGeneId = await cards.presetGeneId(), activeId = cards.publicState().activeId;
  const active = cards.modelCards().find(card => card.id === activeId);
  if (!active || !startupNeedsModelSplit(active, presetGeneId, identity.reference)) return null;
  const planned = await planCardForModel(cards, identity, false);
  const decision = planned ? startupSplitDecision(planned) : null;
  return decision ? { decision, from: active.name } : null;
}

export interface StartupSplitResult extends Omit<ModelAdoptionResult, 'kind'> { kind: StartupSplitDecision['kind'] }

/**
 * Startup split end to end: plan, back up characters.json once, then one card write that only adds a card or changes
 * the current one. Every existing record stays exactly as stored (CharacterCardStore keeps untouched records as read).
 */
export async function splitCardFromModelAtStartup(cards: ModelCardSource & Pick<CharacterCardStore, 'adoptModel' | 'activate'>, identity: ModelIdentity, directory: string):
  Promise<{ result: StartupSplitResult; from: string } | null> {
  const plan = await planStartupSplit(cards, identity);
  if (!plan) return null;
  await backupCharactersOnce(directory); // A failed copy throws: the cards stay as they are.
  if (plan.decision.kind === 'select')
    return { result: { state: await cards.activate(plan.decision.id), id: plan.decision.id, kind: 'select', changed: true }, from: plan.from };
  const adopted = await cards.adoptModel(plan.decision, { modelPath: identity.reference, modelName: identity.displayName });
  return { result: { ...adopted, kind: plan.decision.kind }, from: plan.from };
}
