// 角色卡's "which model goes with which card" (docs/claude/2026-12-29-split-wiring.md; moved from cards-wiring.ts, nothing changed): a loaded
// model picks its card, a card gets a new model file, the current card and the model on stage are parted at startup, and the three
// handlers that start from a model (a card for the model on stage, a model file for a card, the card's small picture).
// No module-level side effects: nothing here runs on import.
import { dialog } from 'electron';
import path from 'node:path';
import { t } from '../../shared/foundation/ui-language';
import { effectiveCardModel, sameModelReference, uniqueCharacterName, type CharacterModelDecision } from '../../shared/cards';
import { avatarBytesFromDataUrl, bundledReferenceForPath, planCardForModel, replaceCardModel, stageModelIdentity, splitCardFromModelAtStartup } from '../cards';
import { whileSheChanges } from './cards-sync-wiring';
import { modelNeedingPictures, wireModelTrials } from './model-trial-wiring';
import type { AssetRef } from '../../shared/foundation/settings';
import type { PartIpc } from './ipc-wiring';
import { broadcast } from './shell-wiring';
import { ModelRelinkRefused } from '../stage';
import { modelLinkRead } from '../foundation/model-link-read';
import { lastWrites } from '../foundation/at-once';
import { withVoiceOwed } from '../settings'; // c605: a card whose voice write failed
import { publishCharacters } from './card-voice-owed-wiring'; // T-1771, T-1773
import { MODEL_DIALOG_EXTENSIONS, isModelFileExtension } from '../../shared/foundation/model-format'; // I-152

import type { CardsNeeds, CardsProvides } from './cards-wiring';

/** wireCards calls this once; `register` installs the three handlers at their old place in the card handlers' order. */
export function wireCardModels(needs: CardsNeeds, syncCharacter: CardsProvides['syncCharacter']) {
  /** The hint after loading a model. */
  function modelCardHint(kind: CharacterModelDecision['kind'], name: string, sameCard = false): string | undefined {
    if (kind === 'bind' && sameCard) return t('已把这个模型关联到「{0}」。', { 0: name });
    if (kind === 'switch') return t('已换成「{0}」：这个模型关联的是她。', { 0: name });
    if (kind === 'bind') return t('已把这个模型关联到「{0}」，并换成她。', { 0: name });
    if (kind === 'create') return t('给这个模型新建了角色卡「{0}」。可以去「角色」页补人设，或者导入角色卡。', { 0: name });
    return undefined;
  }
  /** The startup split's hint, until the control window has had it (getCharacterCards, cards-wiring.ts). */
  const startup: { characterHint?: string } = {};
  /** The model a card goes with and its names (electron/cards/character-model-link.ts); the factory Gene is `bundled:gene`. */
  async function currentModelIdentity(model: { path: string }) {
    const { bundledAssets } = needs; // read when called
    const factory = await bundledAssets.getDefaultAssets().catch(() => null);
    return stageModelIdentity(model.path, { directory: bundledAssets.directory, factoryPath: factory?.model.path ?? null });
  }
  /**
   * C1: after a model is loaded or imported (inside the mutation queue, after it is persisted), it picks its card:
   * a card linked to it, an unlinked card with its name, or a new card (shared/cards/character-model.ts). The current card
   * stays when it already goes with this model.
   */
  async function adoptCharacterForModel(model: { path: string } | null | undefined): Promise<string | undefined> {
    const { characterCards, userProfileManagement, activateUserProfile } = needs; // read when called
    if (!model || !characterCards) return undefined;
    const identity = await modelLinkRead(() => currentModelIdentity(model));
    const decision = await modelLinkRead(() => planCardForModel(characterCards, identity));
    if (!decision) return undefined; // The current card already goes with this model.
    const previous = characterCards.getActive();
    // Linking the current card itself is no switch: her profile scope (and its "允许记录") stays as it is.
    const switching = !(decision.kind === 'bind' && decision.id === previous.id);
    if (switching) userProfileManagement?.suspendScope();
    try {
      let result;
      try { result = await characterCards.adoptModel(decision, { modelPath: identity.reference, modelName: identity.displayName }); }
      catch (error) {
        if (error instanceof ModelRelinkRefused) throw error;
        if (decision.kind === 'bind' && decision.movedFrom)
          throw new ModelRelinkRefused(error instanceof Error ? error.message : String(error));
        // E.g. the card limit: the model is loaded, the cards stay; the control window says why.
        publishCharacters({ ...characterCards.publicState(), notice: error instanceof Error ? error.message : String(error) });
        return undefined;
      }
      const hint = modelCardHint(result.kind, characterCards.getActive().name, !switching);
      await syncCharacter(false, previous, hint);
      if (decision.kind === 'bind' && decision.movedFrom) {
        const { store } = needs, from = decision.movedFrom;
        await store.update(current => store.movedMotions.restore(current, decision.id, from, model.path));
        needs.sync();
      }
      return hint;
    } finally { if (switching && !lastWrites.ending) await activateUserProfile(); }
  }
  /** She stands there with the picked model (electron/wiring/model-trial-wiring.ts): it picks its card, or (`forCharacter`) is that card's new file. */
  const keepLoadedModel = (asset: AssetRef, forCharacter?: string): Promise<void> => whileSheChanges(needs.voiceHost, async () => { // I-298: a call goes on
    const { characterCards } = needs; // read when called
    if (forCharacter === undefined) { await adoptCharacterForModel(asset); return; }
    const previous = characterCards.getActive();
    await replaceCardModel(characterCards, forCharacter, { reference: (await modelLinkRead(() => currentModelIdentity(asset))).reference, name: asset.name }, async () => {});
    await syncCharacter(false, previous, modelCardHint('bind', previous.name, true));
  });
  const loadedModels = wireModelTrials({ get store() { return needs.store; }, get voiceHost() { return needs.voiceHost; }, mutate: change => needs.mutate(change), sync: () => needs.sync(),
    noteModelSelection: () => needs.noteModelSelection(), activeCard: () => needs.characterCards?.getActive().id ?? '', keep: keepLoadedModel });
  /**
   * C1 migration, at startup before anything reads the current card: when the current card is linked to another model
   * than the one on stage (e.g. the Gene card with someone else's model), the model picks its card by the same rules.
   * characters.json is copied aside first; only cards are added or the current card changes. Chats with the old card
   * stay with it (not copied). Any failure leaves the cards as they were.
   */
  async function splitCharacterFromModelAtStartup(): Promise<void> {
    const { store, characterCards } = needs; // read when called
    const model = store.current.model;
    if (!model) return;
    try {
      const split = await splitCardFromModelAtStartup(characterCards, await currentModelIdentity(model), store.directory);
      if (!split) return;
      const { result, from } = split, name = characterCards.getActive().name, active = { name: from };
      startup.characterHint = t(result.kind === 'select' ? '现在的模型和「{0}」分开了：换成了名字对得上的「{1}」。她还没有关联这个模型，可以去「角色」页关联。之前以「{0}」身份聊过的记录留在「{0}」那边。' : result.kind === 'create' ? '现在的模型和「{0}」分开了：给它新建了角色卡「{1}」。之前以「{0}」身份聊过的记录留在「{0}」那边。可以去「角色」页补人设，或者导入角色卡。' : '现在的模型和「{0}」分开了：换成了它关联的「{1}」。之前以「{0}」身份聊过的记录留在「{0}」那边。', { 0: active.name, 1: name });
    } catch (error) {
      console.warn('C1 角色和模型分开：启动时没有改动角色卡。', error instanceof Error ? error.message : error);
    }
  }
  function register(host: PartIpc['host']): void {
    // Read as cards-wiring.ts's register reads them: each is set before the ready chain registers and not replaced later.
    const { controls, characterCards, characterAvatars, store, bundledAssets, motionLibrary, assets, userProfileManagement, mutate, activateUserProfile, noteModelSelection } = needs;
      // C2 新增角色 · 用现在的模型: a new card that goes with the model on stage, and she becomes the current one.
      host('createCharacterForCurrentModel', () => mutate(async () => {
        const model = store.current.model;
        if (!model) throw new Error('请先载入一个 MMD 模型。');
        const identity = await currentModelIdentity(model), previous = characterCards.getActive();
        const name = uniqueCharacterName(identity.newName, characterCards.publicState().cards.map(card => card.name));
        userProfileManagement?.suspendScope();
        try {
          await characterCards.adoptModel({ kind: 'create', name }, { modelPath: identity.reference, modelName: identity.displayName });
          return await syncCharacter(false, previous, t('给这个模型新建了角色卡「{0}」。可以去「角色」页补人设，或者导入角色卡。', { 0: name }));
        } finally { await activateUserProfile(); }
      }));
      // C2 关联别的模型 / 模型文件不在了，重新选: a model file for this card; the current card also puts it on stage.
      host('bindCharacterModelFile', async id => {
        if (typeof id !== 'string' || !characterCards.publicState().cards.some(card => card.id === id)) throw new Error('角色卡不存在。');
        const selected = await dialog.showOpenDialog(controls!, { title: t('选择模型（MMD 或 VRM，保留同目录纹理）'), properties: ['openFile'],
          filters: [{ name: t('模型（MMD / VRM）'), extensions: [...MODEL_DIALOG_EXTENSIONS] }] }); // I-152: .vrm too
        if (selected.canceled || !selected.filePaths[0]) return null;
        if (!isModelFileExtension(path.extname(selected.filePaths[0]))) throw new Error('不支持的资源格式。');
        const asset = await assets.register(selected.filePaths[0], undefined, modelNeedingPictures());
        const saved = await mutate(async () => {
          const previous = characterCards.getActive();
          if (previous.id === id && store.current.model?.url !== asset.url) {
            await characterCards.checkModelLink(id, (await currentModelIdentity(asset)).reference);
            noteModelSelection(); motionLibrary.cancel();
            await loadedModels.persistModel(asset, id);
            needs.sync();
            return null;
          }
          // Linking an inactive card or the same model does not change the stage.
          const factory = await bundledAssets.getDefaultAssets().catch(() => null);
          await characterCards.bindModel(id, factory && asset.path === factory.model.path ? 'bundled:gene' : bundledReferenceForPath(bundledAssets.directory, asset.path), asset.name);
          return syncCharacter(false, previous);
        });
        if (saved) return saved;
        // Settling needs the mutation queue: never wait for the stage while holding it.
        const result = await loadedModels.modelOutcome(asset.url);
        if (result.state === 'replaced') return null;
        const state = withVoiceOwed(characterCards.publicState());
        if (result.state === 'failed') return { ...state, notice: t('「{0}」没能载入，文件可能坏了，或者不是能用的模型。', { 0: result.name }) };
        if (result.state === 'waiting') return { ...state, notice: t('「{0}」还在载入，她站上来以后角色卡会跟着换。', { 0: result.name }) };
        return state;
      });
      // C2 小头像: the control window's half-body shot of the current card on the model it goes with; kept on this computer only.
      host('saveCharacterAvatar', async (id, modelUrl, dataUrl) => {
        const bytes = avatarBytesFromDataUrl(dataUrl);
        const card = characterCards.getActive(), model = store.current.model;
        if (typeof id !== 'string' || id !== card.id || !model || modelUrl !== model.url) throw new Error('角色或模型已经换了，头像没有保存。');
        const identity = await currentModelIdentity(model);
        if (!sameModelReference(effectiveCardModel(card, await characterCards.presetGeneId()), identity.reference)) throw new Error('这张角色卡没有关联现在的模型，头像没有保存。');
        await characterAvatars!.save(id, bytes);
        broadcast('desk:character-roster', undefined);
        return true;
      });
  }
  return { currentModelIdentity, adoptCharacterForModel, loadedModels, splitCharacterFromModelAtStartup, startup, register };
}
