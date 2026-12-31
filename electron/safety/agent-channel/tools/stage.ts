// The companion, its window and its model on the internal channel (docs/claude/2026-11-17-app-tools-split.md): show_pet, recover_pet,
// open_control_page, load_model (a file: always the dialog), use_bundled_model, play_preview, the model check (list / set / try
// model capability) and play_her_action (one of her seven small actions).
import { TAKE_ME_THERE } from '../../../../shared/initiative';
import { controlPageRequest, type ControlPageRequest } from './control-page';
import { MODEL_CAPABILITY_IDS, deriveModelCapabilities, type CapabilityChoice, type ModelCapabilityId } from '../../../../shared/stage';
import { CAPABILITY_LABELS, type ModelCapabilityView } from '../../../../shared/stage';
import { approximateActions, fingerReasonWords, fingerWords, missingActionGroups, modelAdaptation, partWords } from '../../../../shared/brain';
import { HER_ACTIONS } from '../../../../shared/actions';
import { recoverySentence } from '../../../../shared/stage';
import { CHAT_ACTION_WORDS, type ChatActionWord } from '../../../../shared/brain';
import type { ChannelActionResult } from '../../../brain';
import { AgentToolError, type AgentCallContext, type AgentToolDefinition } from '../registry';
import { argsObject, assertUnchanged, cardId, inspectLocalFile, localFilePath, noArgs, oneOf, type FileFacts } from '../validate';
import { loadedModelFacts } from './model-outcome';
import { title, unavailable, type ToolContext } from './common';
import { MODEL_FILE_EXTENSIONS } from '../../../../shared/foundation/model-format';
import { uiCopy as say } from '../../../../shared/foundation/ui-language';
import { SLOT_AGENTS } from '../../../../shared/foundation/edition.mjs';

/** I-024: the table the character page shows, for the channel: ids, labels and states only (no part names, no paths). */
function modelCapabilityFacts(view: ModelCapabilityView) {
  const card = deriveModelCapabilities(view.profile, view.record?.choices ?? {}, view.record?.haiku ?? {});
  return {
    model: view.modelKey ? 'loaded' : 'none',
    checked: view.record?.checkedAt ? new Date(view.record.checkedAt).toISOString() : null,
    items: MODEL_CAPABILITY_IDS.map(id => ({ id, label: CAPABILITY_LABELS[id], has: card[id].detected, foundBy: card[id].source,
      choice: card[id].choice ?? 'auto', on: card[id].enabled, missing: [...card[id].missing],
      // Round 3 of finger ownership (Codex T-1916): one arm out, the other whole (能做手势): which side, in the card's part words.
      ...(card[id].sideOut ? { sideOut: { side: card[id].sideOut!.side, missing: [...card[id].sideOut!.missing] } } : {}) })),
    // T-213: her actions on this model by the stage's own pre-play rule, in standard part words (never the model's own names).
    actions: (() => {
      const adaptation = modelAdaptation(view.profile, view.record?.haiku ?? {}, { puff: view.record?.softPuff === true });
      return { total: HER_ACTIONS.length, possible: HER_ACTIONS.filter(id => adaptation.actions[id].ok).length, cannot: missingActionGroups(adaptation),
        // Skeleton step 2: done as an approximation (a face shape it lacks, built from its own near ones), as the character page says.
        approximate: approximateActions(adaptation).map(row => `${row.action}：没有${row.part}，用${row.using.join('、')}${row.lighter ? '拼的，会轻一点' : '代替'}`),
        fingersLeftOut: adaptation.fingerIssues.map(issue => `${fingerWords(issue.finger)}：${fingerReasonWords(issue.reason)}`),
        skeleton: adaptation.structure.map(row => `${partWords(row.bone)}接在${partWords(row.actual)}下（标准是${partWords(row.expected)}下）`) };
    })(),
    note: view.profile ? 'choice: auto 跟着有没有走；on/off 是用户在角色页（或通过 set_model_capability）选的。actions 是按骨骼结构的检查；真正做时还会核对动作轨，适配检查也可能跳过。'
      : '这个模型还没有档案（第一次载入时生成），所以都算没有。',
  };
}
/** load_model's file, and the card it is the new model of (the one the dialog named). */
type ModelLoad = FileFacts & { character?: { id: string; name: string; hadModel: boolean } };
const CHAT_ACTION_NOTICE: Readonly<Record<ChatActionWord, string>> = Object.freeze({
  wave: '让她打招呼', nod: '让她点头', tilt: '让她歪头', heart: '让她比心', clap: '让她鼓掌', wink: '让她眨一只眼', pout: '让她撅嘴' });

export function stageTools(context: ToolContext): AgentToolDefinition<any, any>[] {
  const { bridge, fs, platform, rendererAction, controlsReady, card, activeId } = context;
  /** load_model with `character`: the file is this character's new model, so her card takes it and none is added; 撤回 gives her the old one back. */
  const replaceModelOf = async (her: NonNullable<ModelLoad['character']>, file: string, context: AgentCallContext) => {
    if (activeId() !== her.id) throw unavailable('当前角色在确认之后换过了，已取消；需要的话请重新请求。');
    const previous = bridge.settings().model;
    const loaded = await bridge.loadModel(file, context.check, her.id), facts = loadedModelFacts(loaded.outcome);
    const now = bridge.settings().model;
    if (previous && now && previous.path !== now.path) context.offerUndo({ label: `把「${her.name}」的模型换回「${previous.name}」`, run: async guard => {
      if (bridge.settings().model?.path !== now.path) throw unavailable('模型之后又换过了，没有撤回。');
      if (activeId() !== her.id) throw unavailable(`已经换成别的角色了，没有撤回；先换回「${her.name}」再试。`);
      loadedModelFacts((await bridge.loadModel(previous.path, guard, her.id)).outcome);
      if (!her.hadModel) await bridge.unbindCharacterModel?.(her.id, guard); // her card went with no file before, so it does not now
    } });
    if (previous?.path && previous.path === now?.path && her.hadModel) context.unchanged();
    return { model: { name: loaded.name }, ...(previous ? { previousModel: { name: previous.name } } : {}), character: { id: her.id, name: her.name }, ...facts };
  };
  /** After a plain load: another card is here now, so the agent never takes a new card for the character who was here. */
  const cardHereNow = (before: ReturnType<typeof bridge.characters>) => {
    const { cards, activeId: id } = bridge.characters(), current = cards.find(item => item.id === id);
    return current && id !== before.activeId ? { character: { id, name: current.name, newCard: !before.cards.some(item => item.id === id) },
      note: '这个模型有它自己的角色卡，当前角色已经换成她。如果这其实是原来那个角色的新模型文件，先撤回，再带上 character（原来那个角色的 id）载入。' } : {};
  };
  return [
    {
      name: 'play_preview', title: title('play_preview'), tier: 'reversible',
      validate: raw => oneOf(argsObject(raw, ['kind']).kind, ['surprise', 'shy'] as const, 'kind '),
      prepare: (kind: 'surprise' | 'shy') => { controlsReady(true); return kind; },
      run: (kind: 'surprise' | 'shy', context: AgentCallContext) => {
        if (!rendererAction({ kind: 'play-preview', recipe: kind }, context)) throw unavailable('控制窗口尚未就绪。');
        context.unchanged();
        return { requested: true, kind, note: '已请求控制窗口播放；结果显示在模型预览下方。' };
      },
    },
    {
      // I-024 这个模型能做什么 (the character page's table, the same host operations).
      name: 'list_model_capabilities', title: title('list_model_capabilities'), tier: 'read', validate: noArgs,
      run: async () => {
        if (!bridge.modelCapabilities) throw unavailable('这个版本还没有模型体检。');
        return modelCapabilityFacts(await bridge.modelCapabilities());
      },
    },
    {
      name: 'set_model_capability', title: title('set_model_capability'), tier: 'reversible',
      validate: raw => { const args = argsObject(raw, ['id', 'value']);
        return { id: oneOf(args.id, MODEL_CAPABILITY_IDS, 'id '), value: oneOf(args.value, ['on', 'off'] as const, 'value ') }; },
      prepare: async (input: { id: ModelCapabilityId; value: 'on' | 'off' }) => {
        if (!bridge.modelCapabilities || !bridge.setModelCapabilityChoice) throw unavailable('这个版本还不能这样开关。');
        const view = await bridge.modelCapabilities();
        if (!view.modelKey) throw unavailable('请先载入一个模型。');
        const label = CAPABILITY_LABELS[input.id];
        const card = deriveModelCapabilities(view.profile, view.record?.choices ?? {}, view.record?.haiku ?? {});
        if (input.value === 'on' && !card[input.id].detected) throw unavailable(`这个模型没有「${label}」需要的部位，打不开。`);
        return { ...input, label, modelKey: view.modelKey, previous: (view.record?.choices?.[input.id] ?? null) as CapabilityChoice };
      },
      noticeDetail: (target: { label: string; value: 'on' | 'off' }) => `${target.value === 'on' ? '打开' : '关掉'}了「${target.label}」（只对现在这个模型）`,
      run: async (target: { id: ModelCapabilityId; value: 'on' | 'off'; label: string; modelKey: string; previous: CapabilityChoice }, context: AgentCallContext) => {
        await bridge.setModelCapabilityChoice!(target.modelKey, target.id, target.value, context.check);
        if (target.previous === target.value) context.unchanged();
        else context.offerUndo({ label: `把「${target.label}」改回原来的样子`, run: async guard => {
          const now = await bridge.modelCapabilities!();
          if (now.modelKey !== target.modelKey) throw unavailable('模型之后换过了，没有撤回。');
          if ((now.record?.choices?.[target.id] ?? null) !== target.value) throw unavailable(`「${target.label}」之后又改过了，没有撤回。`);
          await bridge.setModelCapabilityChoice!(target.modelKey, target.id, target.previous, guard);
        } });
        return { id: target.id, label: target.label, value: target.value, note: '只对现在这个模型；存在本机，不改模型文件。' };
      },
    },
    {
      name: 'try_model_capability', title: title('try_model_capability'), tier: 'reversible',
      validate: raw => oneOf(argsObject(raw, ['id']).id, MODEL_CAPABILITY_IDS, 'id '),
      prepare: (id: ModelCapabilityId) => {
        if (!bridge.previewModelCapability) throw unavailable('这个版本还不能试。');
        return id;
      },
      noticeDetail: (id: ModelCapabilityId) => `试了一下「${CAPABILITY_LABELS[id]}」`,
      run: async (id: ModelCapabilityId, context: AgentCallContext) => {
        const result = await bridge.previewModelCapability!(id, context.check);
        context.unchanged();
        const note = result === 'shown' ? '桌宠上演了一次，演完回到原样。' : result === 'pet-hidden' ? '桌宠没在显示，先 show_pet 再试。'
          : '没演：这个模型做不了、这一项关着，或者她正忙着别的（先用 list_model_capabilities 看）。';
        return { id, label: CAPABILITY_LABELS[id], result, note };
      },
    },
    {
      // 通用骨架第 5 步 · 通道: the seven small actions she may pick in a reply, for the user's own Claude. A show,
      // not a setting: reversible, no privacy effect, no dialog (like try_model_capability). It cannot speak or change anything.
      name: 'play_her_action', title: title('play_her_action'), tier: 'reversible',
      validate: raw => oneOf(argsObject(raw, ['action']).action, CHAT_ACTION_WORDS, 'action '),
      prepare: (word: ChatActionWord) => {
        if (!bridge.playChatAction) throw unavailable('这个版本还不能让她做小动作。');
        return word;
      },
      noticeDetail: (word: ChatActionWord) => CHAT_ACTION_NOTICE[word],
      run: async (word: ChatActionWord, context: AgentCallContext) => {
        let result: ChannelActionResult;
        try { result = await bridge.playChatAction!(word, context.check); }
        catch (error) { throw error instanceof AgentToolError ? error : unavailable('控制窗口尚未就绪，或这个版本还不能让她做小动作。'); }
        context.unchanged();
        return { action: word, played: result.played, status: result.status, ...(result.missing.length ? { missing: result.missing } : {}),
          note: result.played ? '她开始做了。' : `没做：${result.reason}` };
      },
    },
    {
      name: 'show_pet', title: title('show_pet'), tier: 'reversible', validate: noArgs,
      run: async (_input: unknown, context: AgentCallContext) => {
        const wasVisible = bridge.settings().pet.visible;
        await bridge.setPetVisible(true, context.check);
        if (wasVisible) context.unchanged();
        else context.offerUndo({ label: '再把桌宠藏起来', run: async guard => {
          if (!bridge.settings().pet.visible) throw unavailable('桌宠已经藏起来了。');
          await bridge.setPetVisible(false, guard);
        } });
        return { petVisibleSetting: bridge.settings().pet.visible, pet: bridge.windows().pet };
      },
    },
    {
      // I-065: take the user to a page of the control window, the same move as her 「带我去」 (I-051). Navigation only.
      // I-173: or an item of the handbook (its page, and the element there flashes); a card id opens that card's 「更多」 (deleting).
      name: 'open_control_page', title: title('open_control_page'), tier: 'reversible',
      validate: raw => controlPageRequest(raw),
      prepare: (request: ControlPageRequest) => {
        const character = request.focus?.character ? card(request.focus.character) : null; // a card that does not exist is refused before anything opens
        return character ? { ...request, characterName: character.name } : request;
      },
      noticeDetail: (request: ControlPageRequest) => request.item ? `带你去「${request.item.label}」` : `带你去「${TAKE_ME_THERE[request.page].title}」`,
      run: async (request: ControlPageRequest & { characterName?: string }, context: AgentCallContext) => {
        if (!bridge.openControlPage) throw unavailable('这个版本还不能这样打开控制窗口的某一页。');
        if (request.focus) await bridge.openControlPage(request.page, context.check, request.focus);
        else await bridge.openControlPage(request.page, context.check);
        context.unchanged();
        return { opened: request.page, title: TAKE_ME_THERE[request.page].title, ...(request.item ? { item: request.item.id, label: request.item.label } : {}),
          ...(request.characterName ? { character: request.characterName } : {}),
          note: '只打开了这一页，没有改任何设置。' + (request.focus?.anchor ? '那一项会闪一下。' : '') + (request.characterName ? `「${request.characterName}」的「更多」菜单已经打开，删除在里面，要用户自己点。` : '') };
      },
    },
    {
      name: 'load_model', title: title('load_model'), tier: 'confirm', touchesFiles: true, alwaysConfirm: true,
      validate: raw => {
        const args = argsObject(raw, ['path', 'character']);
        return { file: localFilePath(args.path, MODEL_FILE_EXTENSIONS, platform), // .pmx .pmd .vrm (I-152)
          ...(args.character === undefined ? {} : { character: cardId(args.character) }) };
      },
      // X-435: before the OK only the path checks and the file's stat; nothing of the model is read (no fingerprint either). After
      // the OK its size and time are checked and the path is handed on to the loader, which reads it (and its textures) itself.
      // `character`: this file is the new model of the character who is here now. Without it the model picks its card (C1,
      // shared/cards/character-model.ts), and a file no card knows gets a card of its own, which is right for someone new only.
      prepare: async (input: { file: string; character?: string }): Promise<ModelLoad> => {
        const target = input.character === undefined ? null : card(input.character);
        if (target && target.id !== activeId()) throw unavailable(`「${target.name}」不是当前角色。先用 activate_character 换成她，再换她的模型文件。`);
        const facts = await inspectLocalFile(input.file, MODEL_FILE_EXTENSIONS, 1024 * 1024 * 1024, fs, platform);
        return target ? { ...facts, character: { id: target.id, name: target.name, hadModel: !!target.modelName } } : facts;
      },
      confirmation: (facts: ModelLoad) => facts.character ? {
        title: say('{0} 请求给「{1}」换一个模型文件', SLOT_AGENTS.channel.name, facts.character.name),
        detail: [say('角色：{0}', facts.character.name), say('文件：{0}', facts.name), say('位置：{0}', facts.directory), '',
          say('载入后会替换当前模型，并清除当前动作；以后换到她时载入这个文件。她的人设、记忆和声音不变，原来的模型文件不会被修改。')].join('\n'),
      } : {
        title: say('{0} 请求载入一个模型（MMD 或 VRM）', SLOT_AGENTS.channel.name),
        detail: [say('文件：{0}', facts.name), say('位置：{0}', facts.directory), '', say('载入后会替换当前模型，并清除当前动作；贴图从同一目录读取，原文件不会被修改。')].join('\n'),
      },
      noticeDetail: (facts: ModelLoad) => facts.character ? `「${facts.character.name}」换成 ${facts.name}` : facts.name,
      run: async (facts: ModelLoad, context: AgentCallContext) => {
        await assertUnchanged(facts, fs);
        if (facts.character) return replaceModelOf(facts.character, facts.file, context);
        const cardsBefore = bridge.characters();
        // I-014: the model it replaces is remembered, so 撤回 can load it again (the original files are never changed).
        const previous = bridge.settings().model;
        const loaded = await bridge.loadModel(facts.file, context.check), staged = loadedModelFacts(loaded.outcome), here: { note?: string } = cardHereNow(cardsBefore);
        const now = bridge.settings().model;
        if (previous && now && previous.path !== now.path) context.offerUndo({ label: `换回模型「${previous.name}」`, run: async guard => {
          if (bridge.settings().model?.path !== now.path) throw unavailable('模型之后又换过了，没有撤回。');
          loadedModelFacts((await bridge.loadModel(previous.path, guard)).outcome);
        } });
        if (previous?.path && previous.path === now?.path && JSON.stringify(cardsBefore) === JSON.stringify(bridge.characters())) context.unchanged();
        return { model: { name: loaded.name }, ...(previous ? { previousModel: { name: previous.name } } : {}), ...here, ...staged, ...(here.note && staged.note ? { note: here.note + staged.note } : {}) };
      },
    },
    {
      // I-025 第 3 段: the control window's 「一键恢复桌宠」.
      name: 'recover_pet', title: title('recover_pet'), tier: 'reversible', validate: noArgs,
      prepare: () => { if (!bridge.recoverPet) throw unavailable('这个版本还不能这样恢复桌宠。'); return null; },
      run: async (_input: unknown, context: AgentCallContext) => {
        const did = await bridge.recoverPet!(context.check);
        return { recovered: true, did: [...did], note: `${recoverySentence(did)}桌宠居中显示，大小和镜头是默认的；模型和连接没变。` };
      },
    },
    {
      // I-025 第 3 段: 「使用预装 Gene」 (replaces the model, like load_model; 撤回 loads the previous one again).
      name: 'use_bundled_model', title: title('use_bundled_model'), tier: 'confirm', validate: noArgs,
      // T-239: the dialog names the model it replaces; a different model loaded meanwhile is not replaced under that OK.
      prepare: (): { name: string | null; path: string | null } => {
        if (!bridge.useBundledModel) throw unavailable('这个版本还不能这样换回预装模型。');
        const model = bridge.settings().model;
        return { name: model?.name ?? null, path: model?.path ?? null };
      },
      confirmation: (shown: { name: string | null }) => ({ title: say('{0} 请求换回预装的 Gene 模型', SLOT_AGENTS.channel.name),
        detail: [...(shown.name ? [say('现在的模型：{0}', shown.name)] : []), say('换回后会清除当前动作；原来的模型文件不会被修改，可以撤回。')].join('\n') }),
      noticeDetail: () => '换回预装 Gene',
      run: async (shown: { name: string | null; path: string | null }, context: AgentCallContext) => {
        if ((bridge.settings().model?.path ?? null) !== shown.path) throw unavailable('当前模型在确认之后变了，已取消；需要的话请重新请求。');
        const previous = bridge.settings().model;
        await bridge.useBundledModel!(context.check);
        const now = bridge.settings().model;
        if (previous && now && previous.path !== now.path) context.offerUndo({ label: `换回模型「${previous.name}」`, run: async guard => {
          if (bridge.settings().model?.path !== now.path) throw unavailable('模型之后又换过了，没有撤回。');
          loadedModelFacts((await bridge.loadModel(previous.path, guard)).outcome);
        } });
        if (previous?.path && previous.path === now?.path) context.unchanged();
        return { model: now ? { name: now.name } : null, ...(previous ? { previousModel: { name: previous.name } } : {}) };
      },
    },
  ];
}
