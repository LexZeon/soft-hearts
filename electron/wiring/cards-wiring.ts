// Character handlers and model adoption (wiring rewrite step 4). Read CardsNeeds only when called.
// registerIPC installs these after the recycle host and inside the agent recorder. Character changes
// fan out via cards-sync-wiring.ts. No module-level effects before app.setPath('userData').
import { dialog, nativeImage, type BrowserWindow } from 'electron';
import { writeFile } from 'node:fs/promises';
import { t } from '../../shared/foundation/ui-language';
import { cardModelPorts } from './cards-ready-wiring';
import { type CharacterResponseState, type LanguageState } from '../../shared/cards';
import type { CharacterCard, CharacterCardState } from '../../shared/cards';
import { activateCardCommitted, alreadyWithHer, activeCardModel, linkedCardModel, backupBeforeUpdate, cardExportFileName, importCardAfterCost, readCharacterCardJson, readModelPreview, buildCharacterRoster, CharacterCardUpdater, CharacterSwitchGate, CharacterUnderstandingHost, characterUnderstandingHandlers, bundledReferenceForPath, registerCharacterStickerControls, withCardLint } from '../cards';
import type { CharacterAvatarStore, CharacterCardStore, CharacterCardUpdateResult, CharacterResponseService, CharacterResponseStore, CharacterStickerHost, PersonalizeAuthoring, PersonalizeLanguageStore } from '../cards';
import { realerEmotionsRequest } from '../mood';
import { companionChangeStops, smallCall, type CompanionService } from '../brain';
import { wireCharacterSync } from './cards-sync-wiring';
import { wireModelTrials } from './model-trial-wiring';
import type { UserProfileManagement } from '../memory';
import type { MotionLibrary } from '../actions';
import type { AssetRegistry } from '../foundation/assets';
import { memoryProviderScope } from '../foundation/memory-provider-scope';
import { settledScope } from '../foundation/settled-scope';
import type { SettingsStore } from '../settings';
import type { PartIpc } from './ipc-wiring';
import type { PartHandle } from './parts-wiring';
import { registerPrivacyStores } from './memory-wiring';
import { broadcast } from './shell-wiring';
import type { SensesProvides } from './senses-wiring';
import type { VoiceProvides } from './voice-wiring';
import { wireCardsReady } from './cards-ready-wiring';
import { wireCardModels } from './cards-model-wiring';
import { withVoiceOwed } from '../settings'; // c605: a card whose voice write failed
import { cardVoiceNoticeShown, publishCharacters, saveCardVoiceChoice } from './card-voice-owed-wiring'; // T-1771, T-1773

/** What the card wiring reads from the rest of the app (electron/main.ts gives getters; each is read when it is used). */
export interface CardsNeeds {
  readonly store: SettingsStore;
  readonly controls: BrowserWindow | null;
  readonly characterCards: CharacterCardStore;
  readonly characterAvatars: CharacterAvatarStore | null;
  readonly characterResponses: CharacterResponseStore;
  readonly characterResponseService: CharacterResponseService;
  readonly personalizeLanguage: PersonalizeLanguageStore | undefined;
  readonly languageAuthoring: PersonalizeAuthoring | undefined;
  readonly characterStickerHost: CharacterStickerHost | null;
  readonly companion: CompanionService;
  readonly userProfileManagement: UserProfileManagement | undefined;
  /** The factory Gene (electron/actions/bundled-assets.ts BundledAssets): its model (the C1 helpers read its path; syncCharacter loads it). */
  readonly bundledAssets: { readonly directory: string; getDefaultAssets(): Promise<{ readonly model: NonNullable<SettingsStore['current']['model']> }> };
  readonly motionLibrary: MotionLibrary;
  readonly assets: AssetRegistry;
  /** The recycle bin (electron/memory/recycle-wiring.ts RecycleHost): a character is deleted into it. */
  readonly recycleHost: { deleteCharacter(characterId: string, forgetMemories: boolean, removeCard: () => Promise<void>): Promise<{ readonly failed: readonly unknown[] }> } | null;
  readonly pending: ReadonlyMap<string, { readonly kind: string; readonly controller: AbortController; readonly characterId?: string }>;
  readonly speechPlaybackActivity: { readonly busy: boolean };
  readonly ambientSpeakingOwners: { readonly size: number };
  mutate<T>(operation: () => Promise<T>): Promise<T>;
  activateUserProfile(): Promise<void>;
  // What syncCharacter (the fan-out of a character change to every part) stops, clears and tells.
  readonly moodModel: string | null;
  readonly voiceHost: SensesProvides['voiceHost'];
  readonly ambientComments: { clear(): void } | null;
  readonly proactiveSpeechGate: { cancel(reason: 'character'): void };
  readonly speechRuntime: VoiceProvides['speechRuntime'];
  readonly voiceCall: Pick<VoiceProvides['voiceCall'], 'voiceChanged' | 'on'>;
  readonly appJournal: { characters(state: CharacterCardState): void };
  revokeVoice: SensesProvides['revokeVoice'];
  stopSystemAudio: SensesProvides['stopSystemAudio'];
  clearVisionContext: SensesProvides['clearVisionContext'];
  setVisionSupported(value: boolean): void;
  refreshVisionContext: SensesProvides['refreshVisionContext'];
  publishVisionState: SensesProvides['publishVisionState'];
  clearReplySpeech: VoiceProvides['clearReplySpeech'];
  sync(exclude?: number): void;
  replySpeechBusy(): boolean;
  /** A model change makes motion selections made for the old model stale (actions). */
  noteModelSelection(): void;
  /** I-014 三方互通 on (the click is the consent; the explanation is shown once). */
  agentInterconnected(): boolean;
  /** 声音: the speech scope (the language research's identity). */
  speechScope(): string;
}
/** What the rest of the app uses from the cards part. */
export interface CardsProvides {
  /** C1, at start-up before anything reads the current card. */
  splitCharacterFromModelAtStartup(): Promise<void>;
  /** C1, after a model is loaded or imported: the model picks its card. */
  adoptCharacterForModel(model: { path: string } | null | undefined): Promise<string | undefined>;
  /** The agent channel's load_model, in the mutation queue: the model goes on stage and picks its card, or (`forCharacter`) is that card's new file. */
  readonly loadedModels: ReturnType<typeof wireModelTrials>;
  /** The agent channel's import_character_card and update_character_card run these (after their own dialog). */
  importCharacterCardContent(content: string): Promise<CharacterCardState>;
  updateCharacterCardContent(id: string, content: string, expected: string, options?: { useFileVoice?: boolean }): Promise<{ state: CharacterCardState; summary: CharacterCardUpdateResult['summary']; notice?: string }>;
  planCharacterCardUpdate(id: string, content: string): ReturnType<CharacterCardUpdater['plan']>;
  /** After any card change (activation, edits, model links): every part catches up with the active card (see the function). */
  syncCharacter(applyModel: boolean, previousCard: CharacterCard, hint?: string, rollback?: 'rollback'): Promise<CharacterCardState>;
}

/** 「换成她」 still waiting for her to finish a line (electron/cards/character-switch.ts). */
let waitingSwitch: CharacterSwitchGate<CharacterCardState> | null = null;
/**
 * Quit step (角色卡): a switch still waiting is dropped, so nothing changes cards while the app is closing (c648-1). Only the quit: with the
 * control window merely closed the user still asked for that card, and the switch goes ahead.
 */
export function dropWaitingSwitch(): void {
  waitingSwitch?.cancel();
}

export function wireCards(needs: CardsNeeds): PartHandle<CardsProvides> & { register(ipc: PartIpc): void } {
  const { syncCharacter } = wireCharacterSync(needs);
  wireCardsReady(needs); // the ready steps (electron/wiring/cards-ready-wiring.ts) read the same needs
  // 数据地图 (wiring rewrite step 4d): the stores 角色卡 owns go into her recycle-bin entry with the card (characterForget 'with-card').
  registerPrivacyStores('cards', { recycle: () => ({ cards: needs.characterCards, responses: needs.characterResponses, avatars: needs.characterAvatars, stickers: needs.characterStickerHost?.repository ?? null }), recordingOff: () => ({}) });
  let provided: { cardUpdates: CharacterCardUpdater; importCharacterCardContent: CardsProvides['importCharacterCardContent']; updateCharacterCardContent: CardsProvides['updateCharacterCardContent'] } | null = null;
  const registered = () => { if (!provided) throw new Error('角色卡尚未就绪。'); return provided; };
  // Which model goes with which card (electron/wiring/cards-model-wiring.ts).
  const cardModels = wireCardModels(needs, syncCharacter);
  const { currentModelIdentity, adoptCharacterForModel, loadedModels, splitCharacterFromModelAtStartup, startup } = cardModels;
  return {
    id: 'cards',
    units: ['cards', 'responses', 'personalize-language', 'switch', 'roster', 'avatars', 'card-update', 'understanding', 'stickers'],
    /** Plan section 3: the card store is never switched off (overhaul step 7); nor the reaction profiles, read by her conversation from its first turn. */
    core: ['cards', 'responses'],
    ipc: { stickers: ['getCharacterStickers', 'beginCharacterStickerReference', 'acceptCharacterStickerReference', 'generateCharacterSticker', 'saveCharacterSticker', 'previewCharacterSticker', 'retireCharacterStickerReference', 'cancelCharacterSticker'],
      'personalize-language': ['getPersonalizeLanguage', 'openLanguageAuthoring', 'researchLanguage', 'cancelLanguageAuthoring', 'closeLanguageAuthoring', 'savePersonalizeLanguage', 'undoPersonalizeLanguage'] },
    register(ipc: PartIpc): void {
      const { host, scopedHost } = ipc;
      // What the handlers read: each is set before the ready chain registers (registerIPC, after the recycle bin) and not replaced later.
      const { controls, characterCards, characterAvatars, characterResponses, characterResponseService, personalizeLanguage, languageAuthoring, characterStickerHost,
        companion, userProfileManagement, store, bundledAssets, motionLibrary, assets, recycleHost, pending, speechPlaybackActivity, ambientSpeakingOwners,
        mutate, activateUserProfile, replySpeechBusy, noteModelSelection, agentInterconnected } = needs;
      if(characterStickerHost)registerCharacterStickerControls(host,characterStickerHost);
      scopedHost('getCharacterCards', sender => {
        // C1: the startup split's hint reaches the control window once.
        const hint = controls && !controls.isDestroyed() && sender === controls.webContents.id ? startup.characterHint : undefined;
        if (hint) startup.characterHint = undefined;
        return { ...withVoiceOwed(characterCards.publicState()), ...(hint ? { hint } : {}) };
      }, false);
      scopedHost('cardVoiceNoticeShown', (_sender, keys) => mutate(() => cardVoiceNoticeShown(store, characterCards, keys))); // T-1771: control window only
      host('getCharacterResponse', id => characterResponseService.get(id));
      host('getPersonalizeLanguage', id => personalizeLanguage!.get(id));
      scopedHost('openLanguageAuthoring', (sender, id, revision) => {
        if (!languageAuthoring) throw Error('语言研究尚未就绪。');
        return languageAuthoring.open(sender, id, revision);
      });
      scopedHost('researchLanguage', (sender, request) => {
        if (!languageAuthoring) throw Error('语言研究尚未就绪。');
        return languageAuthoring.research(sender, request);
      });
      scopedHost('cancelLanguageAuthoring', (sender, id) => languageAuthoring?.close(sender, id));
      scopedHost('closeLanguageAuthoring', (sender, id) => languageAuthoring?.close(sender, id));
      const publishLanguage = (state: LanguageState) => {
        languageAuthoring?.invalidate();
        if (controls && !controls.isDestroyed()) controls.webContents.send('desk:personalize-language', state); // saved all the same when the window has gone meanwhile
        return state;
      };
      host('savePersonalizeLanguage', (id, profile, revision) => mutate(async () =>
        publishLanguage(await personalizeLanguage!.save(id, profile, revision))));
      host('undoPersonalizeLanguage', (id, revision) => mutate(async () =>
        publishLanguage(await personalizeLanguage!.undo(id, revision))));
      const publishResponse = (state: CharacterResponseState) => {
        companion.mood.responseProfileChanged(state.characterId);
        broadcast('desk:character-response', state);
        return state;
      };
      host('saveCharacterResponse', (id, profile, expectedRevision) => mutate(async () =>
        publishResponse(await characterResponseService.save(id, profile, expectedRevision))));
      host('copyCharacterResponse', (sourceId, targetId) => mutate(async () =>
        publishResponse(await characterResponseService.copy(sourceId, targetId))));
      host('saveCharacterCard', (draft, id) => mutate(async () => {
        const previous = characterCards.getActive();
        await characterCards.save(draft, id);
        return syncCharacter(false, previous);
      }));
      // 熟悉度: only "慢慢熟悉" of one card changes; the agent channel's chat setting card reuses this exact handler.
      host('setCharacterSlowWarmUp', (id, value) => mutate(async () => {
        const previous = characterCards.getActive();
        await characterCards.setSlowWarmUp(id, value);
        return syncCharacter(false, previous);
      }));
      // F6 "更真实的情绪" of one card. This operation has no dialog: the agent channel reuses it (set_setting asks first, confirm tier).
      const saveRealerEmotions = (id: string, value: boolean, duration?: Parameters<CharacterCardStore['setRealerEmotions']>[2]) => mutate(async () => {
        const previous = characterCards.getActive();
        await characterCards.setRealerEmotions(id, value, duration ?? undefined);
        return syncCharacter(false, previous);
      });
      host('setCharacterRealerEmotions', (id, value, duration) => saveRealerEmotions(id, value, duration));
      // The card editor's checkbox: turning it on shows what it does first (electron/mood/realer-emotions-host.ts) and saves only on "我知道了，打开".
      host('requestCharacterRealerEmotions', realerEmotionsRequest({ cards: () => characterCards.publicState(), save: saveRealerEmotions,
        confirm: async options => (controls && !controls.isDestroyed() ? await dialog.showMessageBox(controls, options) : await dialog.showMessageBox(options)).response, // I-112 B: the button index (0 declines, 1..4 the durations)
        // I-014 三方互通: the click here is the consent; the explanation is shown once, not waited for.
        interconnected: agentInterconnected, inform: options => { void (controls && !controls.isDestroyed() ? dialog.showMessageBox(controls, options) : dialog.showMessageBox(options)).catch(() => {}); } }));
      // Switch lock (docs/claude/2026-11-23-switch-lock.md): a switch her conversation did not take puts the card store back on the
      // character it is still with (activateCardCommitted), so the 角色页 never shows 「正在陪着你」 for her before the switch commits.
      // Choosing the one who is here (the 角色页, 启用此角色, activate_character): nothing is stopped, cleared or started anew.
      const isHer = (id: string) => alreadyWithHer(id, { activeId: () => characterCards.getActive().id, conversationCharacter: () => settledScope(companion)?.characterId ?? null,
        cardModel: async () => linkedCardModel(characterCards.getActive(), () => characterCards.presetGeneId()),
        stageModel: async () => store.current.model ? currentModelIdentity(store.current.model).then(found => found.reference, () => null) : null,
        modelAvailable: () => activeCardModel(characterCards, cardModelPorts()).then(() => true, () => false) });
      const stays = (): CharacterCardState => ({ ...withVoiceOwed(characterCards.publicState()), alreadyHere: true });
      const activateCard = async (id: string) => {
        const previous = characterCards.getActive();
        if (await isHer(id)) return stays();
        userProfileManagement?.suspendScope();
        const settled = needs.voiceHost.handover.hold(); // I-298: a call waits for the switch, and for the way back when it fails
        try {
          return await activateCardCommitted(previous.id, id, { activate: target => characterCards.activate(target), catchUp: () => syncCharacter(true, previous),
            conversationCharacter: () => settledScope(companion)?.characterId ?? null,
            restore: async back => { const failed = characterCards.getActive(); await characterCards.activate(back); await syncCharacter(true, failed, undefined, 'rollback'); } });
        } finally { try { await activateUserProfile(); } finally { settled(); } }
      };
      host('activateCharacterCard', id => mutate(() => activateCard(id)));
      // C2: the character page's switch runs the same steps (activateCard above).
      // C2 "换成她": waits for her current line (a chat turn or her reply being read aloud), then the same activation.
      const characterSwitch = waitingSwitch = new CharacterSwitchGate<CharacterCardState>({
        busy: () => [...pending.values()].some(task => task.kind === 'chat') || replySpeechBusy() || speechPlaybackActivity.busy || ambientSpeakingOwners.size > 0,
        activate: activateCard, queue: mutate,
        waiting: id => { publishCharacters({ ...characterCards.publicState(), ...(id ? { switchingTo: id } : {}) }); },
      });
      host('switchCharacter', async id => {
        if (typeof id !== 'string' || !characterCards.publicState().cards.some(card => card.id === id)) throw new Error('角色卡不存在。');
        // She is here already: nothing waits for her line, and a switch still waiting for it is dropped (this is the newer choice).
        if (await mutate(async () => { const here = await isHer(id); if (here) characterSwitch.cancel(); return here; })) return stays();
        return await characterSwitch.request(id) ?? characterCards.publicState();
      });
      host('getCharacterRoster', () => buildCharacterRoster({
        cards: () => characterCards.rosterCards(), activeId: () => characterCards.publicState().activeId,
        revision: () => characterCards.publicState().revision ?? 0, presetGeneId: () => characterCards.presetGeneId(), englishGeneId: () => characterCards.presetGeneId(true),
        avatar: id => characterAvatars?.read(id) ?? Promise.resolve(null),
        previewImage: async file => { const bytes = await readModelPreview(file), image = bytes && nativeImage.createFromBuffer(bytes); if (!image || image.isEmpty()) return null;
          const size = image.getSize(), ratio = Math.min(1, 160 / Math.max(size.width, size.height));
          return image.resize({ width: Math.max(1, Math.round(size.width * ratio)), height: Math.max(1, Math.round(size.height * ratio)), quality: 'good' }).toDataURL(); },
        knownDay: id => companion.relationship.knownDay(id),
        lastChatAt: id => companion.memory.lastActivity({ characterId: id, providerScope: memoryProviderScope(store.current.provider) }),
        pendingSwitchId: () => characterSwitch.pending,
      }));
      cardModels.register(host); // a card for the model on stage, a model file for a card, the card's small picture
      host('deleteCharacterCard', id => mutate(async () => {
        const previous = characterCards.getActive();
        const active = previous.id === id;
        if (typeof id !== 'string' || !characterCards.publicState().cards.some(card => card.id === id)) throw new Error('角色卡不存在。');
        if (!recycleHost) throw new Error('回收站还没准备好，什么都没删，稍后再试。');
        if (active) userProfileManagement?.suspendScope();
        try {
          // I-144b: no window calls this any more; like deleteCharacter (card only), the card goes into the recycle bin first.
          let state: CharacterCardState | null = null, notice: string | undefined;
          await recycleHost.deleteCharacter(id, false, async () => { notice = (await characterResponseService.remove(id)).notice; state = await syncCharacter(active, previous); });
          const done = state ?? await syncCharacter(false, previous);
          return notice ? { ...done, notice } : done;
        } finally { if (active) await activateUserProfile(); }
      }));
      host('deleteCharacter', (id, options) => mutate(async () => {
        // C2 角色页: only the card by default; her memories go only when "同时删除她的记忆" was ticked.
        if (options !== undefined && (!options || typeof options !== 'object' || Array.isArray(options)
          || Object.keys(options).some(key => key !== 'forgetMemories') || typeof (options as { forgetMemories?: unknown }).forgetMemories !== 'boolean'))
          throw new Error('删除选项不正确。');
        const forget = (options as { forgetMemories?: boolean } | undefined)?.forgetMemories === true;
        const previous = characterCards.getActive();
        const active = previous.id === id;
        if (typeof id !== 'string' || !characterCards.publicState().cards.some(card => card.id === id)) throw new Error('角色卡不存在。');
        if (!recycleHost) throw new Error('回收站还没准备好，什么都没删，稍后再试。');
        if (active) { userProfileManagement?.suspendScope(); for (const task of pending.values()) if (task.kind === 'chat' && companionChangeStops(task.characterId, id)) task.controller.abort(); }
        try {
          // I-144: the card, its picture and, ticked, all she remembered go into one bin entry first (数据地图: every
          // row of electron/foundation/data-map.ts the bin keeps); she is switched away from before her memories leave their stores.
          let state: CharacterCardState | null = null, notice: string | undefined;
          const outcome = await recycleHost.deleteCharacter(id, forget, async () => {
            notice = (await characterResponseService.remove(id)).notice;
            state = await syncCharacter(active, previous);
          });
          if (outcome.failed.length) notice = t('角色卡已放进回收站；她的一部分记忆没能从原处删掉，回收站里有完整的一份。');
          const done = state ?? await syncCharacter(false, previous);
          broadcast('desk:memory-changed', undefined);
          return notice ? { ...done, notice } : done;
        } finally { if (active) await activateUserProfile(); }
      }));
      host('bindCharacterModel', (id, enabled) => mutate(async () => {
        const previous = characterCards.getActive();
        if (typeof enabled !== 'boolean') throw new Error('模型关联开关不正确。');
        if (enabled && !store.current.model) throw new Error('请先载入一个 MMD 模型。');
        const model = store.current.model;
        const factory = enabled ? await bundledAssets.getDefaultAssets() : null;
        await characterCards.bindModel(id, enabled ? (model!.path === factory!.model.path ? 'bundled:gene' : bundledReferenceForPath(bundledAssets.directory, model!.path)) : null, model?.name);
        return syncCharacter(false, previous);
      }));
      host('importCharacterCard', async () => {
        const result = await dialog.showOpenDialog(controls!, { title: t('导入角色卡 JSON'), properties: ['openFile'], filters: [{ name: t('角色卡 JSON'), extensions: ['json'] }] });
        if (result.canceled || !result.filePaths[0]) return null;
        return importCardAfterCost(await readCharacterCardJson(result.filePaths[0]), new Date(), async question => (await dialog.showMessageBox(controls!, question)).response, importCharacterCardContent);
      });
      const importCharacterCardContent = (content: string): Promise<CharacterCardState> => mutate(async () => {
          const previous = characterCards.getActive();
          const existingCardNames = characterCards.publicState().cards.map(card => card.name);
          userProfileManagement?.suspendScope();
          try {
            const result = await characterResponseService.import(content);
            const state = await syncCharacter(false, previous);
            const response = characterResponseService.get(result.characterId);
            broadcast('desk:character-response', result.retryProfile
              ? { ...response, pendingProfile: result.retryProfile, notice: result.notice }
              : response);
            return withCardLint(result.notice ? { ...state, notice: result.notice } : state, content, existingCardNames);
          } finally { await activateUserProfile(); }
        });
      host('exportCharacterCard', async id => {
        const content = characterResponseService.export(id);
        const name = cardExportFileName(characterCards.publicState().cards.find(card => card.id === id)!.name);
        const result = await dialog.showSaveDialog(controls!, { title: t('导出角色卡'), defaultPath: name, filters: [{ name: t('角色卡 JSON'), extensions: ['json'] }] });
        if (result.canceled || !result.filePath) return false;
        await writeFile(result.filePath, content, 'utf8');
        return true;
      });
      // C3 用角色卡文件原地更新 (electron/cards/character-card-update.ts): the same card, the same id, so her chats, diary, profile,
      // familiarity and everything else kept by id stay hers. The 角色页 previews, the user confirms on her tile, then exactly
      // that file updates exactly that card; the agent channel's update_character_card runs the same update after its dialog.
      const cardUpdates = new CharacterCardUpdater({ cards: characterCards, responses: characterResponses, directory: store.directory });
      const applyCardUpdate = async (update: () => Promise<CharacterCardUpdateResult>): Promise<{ state: CharacterCardState; result: CharacterCardUpdateResult }> => {
        const previous = characterCards.getActive();
        const result = await update();
        if (result.response) publishResponse(result.response);
        const state = await syncCharacter(false, previous);
        return { state: result.notice ? { ...state, notice: result.notice } : state, result };
      };
      host('previewCharacterCardUpdate', async id => {
        if (typeof id !== 'string' || !characterCards.publicState().cards.some(card => card.id === id)) throw new Error('角色卡不存在。');
        const result = await dialog.showOpenDialog(controls!, { title: t('用角色卡文件更新'), properties: ['openFile'], filters: [{ name: t('角色卡 JSON'), extensions: ['json'] }] });
        if (result.canceled || !result.filePaths[0]) return null;
        const file = result.filePaths[0];
        return cardUpdates.preview(id, await readCharacterCardJson(file));
      });
      host('applyCharacterCardUpdate', (token, options) => mutate(async () => (await applyCardUpdate(() => cardUpdates.confirm(token, options))).state));
      // I-162 step 2: her voice from the character page; only her card's voice is written, nothing is spoken or spent.
      host('saveCharacterVoice', (id, voice) => mutate(async () => { const state = await saveCardVoiceChoice(store, characterCards, id, voice); needs.voiceCall.voiceChanged(); broadcast('desk:characters', state); return state; })); // overrules a settings choice it owed (T-1773)
      host('discardCharacterCardUpdate', token => { cardUpdates.discard(token); });
      const updateCharacterCardContent = (id: string, content: string, expected: string, options: { useFileVoice?: boolean } = {}) => mutate(async () => { // I-173: the file's voice on the user's words
        const { state, result } = await applyCardUpdate(() => cardUpdates.update(id, content, expected, { useFileVoice: options.useFileVoice === true }));
        return { state, summary: result.summary, ...(result.notice ? { notice: result.notice } : {}) };
      });
      // I-018 理解讨论 (electron/cards/character-understanding.ts): Claude talks the card over with the user (only this card and this
      // discussion, never her chats); only the user's OK saves, into the same card through the in-place update (backup first).
      const understanding = new CharacterUnderstandingHost({ card: id => characterCards.publicState().cards.find(card => card.id === id),
        fingerprint: id => characterCards.cardFingerprint(id), model: () => store.current.provider.model, stream: smallCall,
        publish: view => { if (controls && !controls.isDestroyed()) controls.webContents.send('desk:character-understanding', view); },
        save: (id, change, expected) => mutate(async () => { const previous = characterCards.getActive();
          await characterCards.updateInPlace(id, change, { expected, backup: () => backupBeforeUpdate(store.directory, 'characters.json') });
          return syncCharacter(false, previous); }) });
      for (const [name, operation] of Object.entries(characterUnderstandingHandlers(understanding))) host(name, operation);
      provided = { cardUpdates, importCharacterCardContent, updateCharacterCardContent };
    },
    provides: {
      splitCharacterFromModelAtStartup,
      adoptCharacterForModel, loadedModels,
      importCharacterCardContent: content => registered().importCharacterCardContent(content),
      updateCharacterCardContent: (id, content, expected, options) => registered().updateCharacterCardContent(id, content, expected, options),
      planCharacterCardUpdate: (id, content) => registered().cardUpdates.plan(id, content),
      syncCharacter,
    },
  };
}
