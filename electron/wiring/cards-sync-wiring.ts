// 角色卡's wiring, the fan-out of a character change to every part (moved from electron/wiring/cards-wiring.ts on 2026-12-21, its 40 KB
// limit; before that from electron/main.ts, wiring rewrite step 5), and what a call does while her character or model changes (I-298).
// What it reads comes through CardsNeeds, read when called. No module-level side effects.
import { compileCharacterPersona, effectiveCharacterMood } from '../../shared/cards';
import type { CharacterCard, CharacterCardState } from '../../shared/cards';
import { cardModelAsset, linkedCardModel } from '../cards';
import { companionChangeStops } from '../brain';
import { memoryProviderScope } from '../foundation/memory-provider-scope';
import { withVoiceOwed } from '../settings'; // c605: a card whose voice write failed
import { cardModelPorts } from './cards-ready-wiring';
import type { CardsNeeds, CardsProvides } from './cards-wiring';
import { broadcast } from './shell-wiring';
import { leftWithHer } from './left-with-her-handle-wiring';
import { t } from '../../shared/foundation/ui-language';

/**
 * Runs a change of the model on stage that may pick her card too (loading a model): a call hands over before the model is stored, because
 * her voice scope has the model in it, and goes on once the change is done. Outside a call nothing is different.
 */
export async function whileSheChanges<T>(voiceHost: { changing(): (ok?: boolean) => void }, change: () => Promise<T>): Promise<T> {
  const arrived = voiceHost.changing();
  let done = false;
  try { const result = await change(); done = true; return result; } finally { arrived(done); }
}

export function wireCharacterSync(needs: CardsNeeds): Pick<CardsProvides, 'syncCharacter'> {
  /**
   * After any card change (activation, edits, model links; moved from electron/main.ts, wiring rewrite step 5): a new context (another
   * card, scope, name, greeting, persona or model) revokes her voice, sound, vision, reading and chat first, before any model I/O; then the
   * card's model, the persona, her mood context and profile; the journal and the control window get the new state.
   * I-298: a call goes on (electron/voice/voice-handover.ts): its microphone moves to the one who comes, once all of this is done.
   */
  async function syncCharacter(applyModel: boolean, previousCard: CharacterCard, hint?: string): Promise<CharacterCardState> {
    const { characterCards, companion, store, moodModel, userProfileManagement, voiceHost, ambientComments, proactiveSpeechGate, speechRuntime, pending,
      bundledAssets, assets, motionLibrary, appJournal, revokeVoice, stopSystemAudio, clearVisionContext, setVisionSupported, clearReplySpeech,
      noteModelSelection, sync, activateUserProfile, refreshVisionContext, publishVisionState } = needs; // read when called
    const card = characterCards.getActive();
    const persona = compileCharacterPersona(card);
    const moodParameters = effectiveCharacterMood(card);
    const moodChanged = JSON.stringify(moodParameters) !== JSON.stringify(effectiveCharacterMood(previousCard));
    // Library metadata is not a new active context. Match the renderer's effective
    // card identity too: legacy personas can keep identical text after a rename.
    let scopeChanged = true;
    try {
      const previousScope = companion?.currentScope();
      scopeChanged = !previousScope || previousScope.characterId !== card.id
        || previousScope.providerScope !== memoryProviderScope(store.current.provider);
    } catch { /* An unresolved context fails closed instead of keeping old media. */ }
    const resetContext = applyModel || scopeChanged || previousCard.id !== card.id
      || previousCard.name !== card.name || previousCard.greeting !== card.greeting
      || persona !== store.current.persona || (store.current.model?.path ?? null) !== moodModel;
    let arrived: ((ok: boolean) => void) | undefined, done = false;
    try {
      if (resetContext) {
        if (scopeChanged) userProfileManagement?.suspendScope();
        else userProfileManagement?.cancelPending();
        voiceHost.history = null;
        arrived = voiceHost.changing();
        if (!needs.voiceCall.on) revokeVoice('scope-change', false, 'character');
        // Explicit activation and real active changes revoke before any model I/O.
        stopSystemAudio(); ambientComments?.clear(); proactiveSpeechGate.cancel('character');
        clearVisionContext();
        setVisionSupported(false);
        speechRuntime.stop();
        clearReplySpeech();
        needs.voiceCall.voiceChanged(); // the old voice's short sounds end
        for (const task of pending.values()) if (task.kind === 'chat' && companionChangeStops(task.characterId, previousCard.id)) task.controller.abort(); // I-209 step 2: hers only
      }
      let model = store.current.model;
      let notice: string | undefined;
      // C1: the preinstalled Gene card always brings the preinstalled Gene, even when its link was removed earlier.
      const linkedModel = applyModel ? await linkedCardModel(card, () => characterCards.presetGeneId()) : undefined; // a bundled model linked by an old install's path loads this install's copy
      if (applyModel && linkedModel) {
        try {
          model = await cardModelAsset(linkedModel, cardModelPorts()); // the factory Gene, One and Mumi checked, a user's model granted
        } catch { notice = t('角色已启用，但关联模型不可用，暂时保留当前模型。'); }
      }
      const modelChanged = model?.path !== store.current.model?.path;
      if (persona !== store.current.persona || model?.url !== store.current.model?.url) { // another model, or the same file with other bytes now (c638-4)
        if (modelChanged) { store.movedMotions?.remember(previousCard.id, store.current); noteModelSelection(); motionLibrary.cancel(); }
        await store.update(current => ({ ...current, persona, model, ...(modelChanged ? { motion: null, motionLayers: undefined } : {}) }));
        sync();
      }
      const state = withVoiceOwed({ ...characterCards.publicState(), ...(notice ? { notice } : {}), ...(hint ? { hint } : {}) }); // DeepSeek c608 1.4: the same state carries the debts and set-aside notices as every other broadcast
      if (resetContext || moodChanged) {
        await companion?.context(card.id, store.current.provider, persona, moodParameters);
        await activateUserProfile();
        refreshVisionContext();
        publishVisionState();
      }
      appJournal.characters(state); // 体验记录: activation, edits and model links (ids only)
      broadcast('desk:characters', state);
      done = true;
      return state;
    } finally { arrived?.(done); }
  }
  // The failed card is also "previous" when restoring. Only a completed switch changes the mounted box.
  return { syncCharacter: async (applyModel, previous, hint, rollback) => {
    const state = await syncCharacter(applyModel, previous, hint);
    if (!rollback && previous.id !== state.activeId) void leftWithHer.recipientChanged(); // not waited for: a big folder, or one on a slow drive, is no reason to hold the change of character
    return state;
  } };
}
