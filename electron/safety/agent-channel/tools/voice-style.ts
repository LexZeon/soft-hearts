// set_voice_style (docs/claude/2026-12-25-readings-channel.md; moved out of ./voice.ts): Bailian's model, this character + model's voice and
// style, Drama 3's voice id and acting style. Since every card names her own voice, a voice or a pace asked for here has to reach the card too,
// or the answer says "done" and she reads on as before; and 撤回 puts back both. A change that turns free reading into paid reading (her Drama 3
// gets its first voice id, say) takes the user's words and the dialog (docs/claude/2026-12-25-small-paid.md); 撤回 never goes back to paying.
import type { AppSettings } from '../../../../shared/foundation/settings';
import { equalValue } from '../../../../shared/foundation/equal-value';
import { cleanVoiceId, normalizeCharacterVoice, sameCharacterVoice, voiceOnProvider, type CharacterVoice } from '../../../../shared/foundation/character-voice';
import type { TtsProvider } from '../../../../shared/foundation/tts-config';
import { DEFAULT_TTS_CONFIG, FISH_ACTING_STYLE_MAX, TTS_EMOTIONS, characterTtsConfig, cleanFishActingStyle, effectiveTtsConfig, followedVoice, newCharacterVoice, paceIsCards, resolveStyleBinding, type TtsConfig, type TtsEmotion, type VoiceSubject } from '../../../../shared/voice';
import type { AgentCallContext, AgentToolDefinition } from '../registry';
import { argsObject, oneOf } from '../validate';
import { title, unavailable, invalidInput, type ToolContext } from './common';
import { PROVIDER_LABEL, paidVoice } from './setting-values';
import { chosenVoice, leftOwing, sameChoice, voiceStanding, type VoiceStanding } from './voice-standing';
import { uiCopy as say } from '../../../../shared/foundation/ui-language';
import { drama3View, isPaidProvider, passedOverNote, readerOf, readingCostLine, voiceNow, voiceStartsChargingConfirmation } from './voice-spend';

// I-065: Bailian's model (shared by every character) and this character + model's voice, emotion, style text
// and rate, written exactly as the control window's 「百炼语音」 saves them (src/main.ts emotionalVoiceControls onChange). The key,
// the API host and the region are never read or written here.
// I-070: plus Drama 3's fixed voice (`voiceId`, Fish's reference_id; '' = its default voice). Drama 3's key and monthly limit
// are never read or written here either; the rate is the same slider for both.
// I-070 step 2: Drama 3's voice id and acting style belong to this character + model (the global voice id is only the fallback).
export interface VoiceStyle { model: string; voice: string; emotion: TtsEmotion; instruction: string; rate: number; voiceId: string; actingStyle: string;
  /** I-091: this character's own read-aloud provider; '' = follows the global one. Through the channel only '' or a free one ('instrument', 'system') can be set (a paid one is chosen in the control window). */
  provider: '' | TtsProvider }
export type VoiceStylePatch = Partial<VoiceStyle>;
const VOICE_STYLE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/u; // starts as the settings' own check does (electron/voice/tts.ts)
const FISH_VOICE_ID = /^[A-Za-z0-9_-]{1,128}$/u;
const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u;
export function voiceStyleArgs(raw: unknown): VoiceStylePatch {
  const args = argsObject(raw, ['model', 'voice', 'emotion', 'instruction', 'rate', 'voiceId', 'actingStyle', 'provider']);
  const out: VoiceStylePatch = {};
  if (args.provider !== undefined) {
    // I-091: a paid voice for one character costs money like the global switch does, and set_voice_style is the free tier, so only
    // "follow the global one" and the free system voice can be set here. The paid ones: the control window, or set_setting voice_provider.
    if (args.provider === 'bailian' || args.provider === 'fish')
      throw invalidInput('这个角色改用百炼或 Drama 3 会花钱：用 set_character_voice（要用户原话，会弹窗），或请用户自己在控制窗口「角色」页的「她的声音」里选（可以用 open_control_page {"item": "character_voice"} 带过去）；她自己已经选了 Drama 3 时，voiceId 会一起填进「她的声音」；要改新角色的默认声音用 set_setting 的 voice_provider（要用户原话，会弹窗）。');
    if (args.provider !== 'follow' && args.provider !== 'system' && args.provider !== 'instrument') throw invalidInput('provider 只接受 follow（跟随全局）、instrument（她自己的乐器声）或 system（系统语音）。');
    out.provider = args.provider === 'follow' ? '' : args.provider;
  }
  if (args.voiceId !== undefined) {
    if (typeof args.voiceId !== 'string' || (args.voiceId !== '' && !FISH_VOICE_ID.test(args.voiceId)))
      throw invalidInput('voiceId 只接受字母、数字、- 和 _，最多 128 个字符；空字符串表示拿掉编号（没有编号时先用别的声音读，不会用 Drama 3 自带的声音）。');
    out.voiceId = args.voiceId;
  }
  if (args.actingStyle !== undefined) {
    if (typeof args.actingStyle !== 'string' || Array.from(args.actingStyle).length > FISH_ACTING_STYLE_MAX)
      throw invalidInput(`actingStyle 是不超过 ${FISH_ACTING_STYLE_MAX} 字的文字（中文、英文、日文都可以，空字符串表示不加）。`);
    out.actingStyle = cleanFishActingStyle(args.actingStyle);
  }
  for (const key of ['model', 'voice'] as const) if (args[key] !== undefined) {
    if (typeof args[key] !== 'string' || !VOICE_STYLE_ID.test(args[key] as string)) throw invalidInput(`${key} 只接受字母、数字和 . _ -，要以字母或数字开头，最多 120 个字符。`);
    out[key] = args[key] as string;
  }
  if (args.emotion !== undefined) out.emotion = oneOf(args.emotion, TTS_EMOTIONS.map(item => item.id), 'emotion ');
  if (args.instruction !== undefined) {
    if (typeof args.instruction !== 'string' || args.instruction.length > 1000 || CONTROL_CHARS.test(args.instruction)) throw invalidInput('instruction 是不超过 1000 字的文字。');
    out.instruction = args.instruction.trim();
  }
  if (args.rate !== undefined) {
    if (typeof args.rate !== 'number' || !Number.isFinite(args.rate) || args.rate < 0.5 || args.rate > 2) throw invalidInput('rate 只接受 0.5 到 2。');
    out.rate = Math.round(args.rate * 100) / 100;
  }
  if (!Object.keys(out).length) throw invalidInput('至少给一项：model、voice、emotion、instruction、rate、voiceId、actingStyle 或 provider。');
  return out;
}
const ttsOf = (settings: AppSettings): TtsConfig => (settings.tts ?? DEFAULT_TTS_CONFIG) as TtsConfig;
const voiceContextOf = (settings: AppSettings, characterId: string) => ({ characterId, modelPath: settings.model?.path ?? '' });
export function voiceStyleOf(settings: AppSettings, characterId: string): VoiceStyle {
  const tts = ttsOf(settings), { modelPath } = voiceContextOf(settings, characterId);
  const style = characterId && modelPath ? effectiveTtsConfig(tts, characterId, modelPath) : tts;
  return { model: tts.model, voice: style.voice, emotion: style.emotion, instruction: style.instruction, rate: style.rate,
    voiceId: style.fishVoiceId ?? '', actingStyle: style.fishActingStyle ?? '', provider: style.ownProvider ?? '' };
}
/**
 * What a first style for this character and model starts from: the style she has, with the voice and pace of her own card where the card is what
 * reads her (no voice named there: the one found for her). Without it a change of her emotion alone would write the default voice next to it, and
 * her card would follow that as if it were a choice.
 */
function startStyle(settings: AppSettings, characterId: string, card: VoiceSubject | null | undefined): VoiceStyle {
  const style = voiceStyleOf(settings, characterId), { modelPath } = voiceContextOf(settings, characterId), own = normalizeCharacterVoice(card?.voice);
  if (!own || !isPaidProvider(own.provider) || !modelPath || resolveStyleBinding(ttsOf(settings), characterId, modelPath)) return style;
  return { ...style, ...(own.provider === 'bailian' ? { voice: VOICE_STYLE_ID.test(own.voiceId) ? own.voiceId : characterTtsConfig(settings, card, modelPath).voice } : {}), ...(own.rate !== undefined ? { rate: own.rate } : {}) };
}
export function withVoiceStyle(settings: AppSettings, characterId: string, patch: VoiceStylePatch, card?: VoiceSubject | null): AppSettings {
  const tts = structuredClone(ttsOf(settings)), { modelPath } = voiceContextOf(settings, characterId);
  const { model, voice, emotion, instruction, rate, voiceId, actingStyle, provider } = { ...startStyle(settings, characterId, card), ...patch };
  const next: TtsConfig = { ...tts, model };
  if (characterId && modelPath) {
    // The Drama 3 fields are written into the binding only when this call sets them or the binding already has them: a Bailian-only
    // change leaves the binding exactly as before, and the global voice id stays the fallback for a character that never set one.
    const own = resolveStyleBinding(tts, characterId, modelPath); // 2026-11-19: another model's binding is the base for the new one
    const fish = {
      ...(patch.voiceId !== undefined ? { fishVoiceId: voiceId } : own?.fishVoiceId !== undefined ? { fishVoiceId: own.fishVoiceId } : {}),
      ...(own?.fishVoiceRemoved ? { fishVoiceRemoved: own.fishVoiceRemoved } : {}), // on the voice page still finds it
      ...(patch.actingStyle !== undefined ? (actingStyle ? { fishActingStyle: actingStyle } : {}) : own?.fishActingStyle ? { fishActingStyle: own.fishActingStyle } : {}),
    };
    next.styleBindings = [
      ...(tts.styleBindings ?? []).filter(binding => binding.characterId !== characterId || binding.modelPath !== modelPath),
      { characterId, modelPath, voice, instruction, emotion, rate, ...fish, ...(provider ? { provider } : {}) },
    ].slice(-64);
  } else {
    Object.assign(next, { voice, instruction, emotion, rate, fishVoiceId: voiceId });
    if (actingStyle) next.fishActingStyle = actingStyle; else delete next.fishActingStyle;
  }
  return { ...settings, tts: next };
}

/**
 * Her own voice as this call wants it, or null when the card is not concerned: a free provider chosen for her, or the voice or Drama 3 id of the paid
 * provider she already reads with (no new spending decision). A setting of a provider she does not read with never touches the card. The pace: planned.
 */
function cardVoiceFor(settings: AppSettings, own: CharacterVoice | null, patch: VoiceStylePatch): CharacterVoice | null {
  if (patch.provider) {
    if (own?.provider === patch.provider) return null;
    const next = voiceOnProvider(own ?? undefined, patch.provider);
    return patch.provider === 'system' && !next.voiceId ? { ...next, voiceId: cleanVoiceId('system', settings.voice.voiceURI) } : next;
  }
  const reads = own?.provider ?? paidVoice(settings), voiceId = reads === 'bailian' ? patch.voice : reads === 'fish' ? patch.voiceId : undefined;
  return isPaidProvider(reads) && voiceId !== undefined ? { ...(own ?? newCharacterVoice(settings)), voiceId } : null;
}
/** The call without the voice her own card takes of it (its provider's). */
function withoutCardFields(patch: VoiceStylePatch, provider: TtsProvider): VoiceStylePatch {
  const { voice, voiceId, ...rest } = patch;
  return { ...rest, ...(provider !== 'bailian' && voice !== undefined ? { voice } : {}), ...(provider !== 'fish' && voiceId !== undefined ? { voiceId } : {}) };
}
/** This character + model's settings as they were before the call. A paid provider that stood there without reading her is not put back: her card would follow it. */
function styleBefore(now: AppSettings, before: AppSettings, characterId: string): AppSettings {
  const { modelPath } = voiceContextOf(now, characterId), tts = ttsOf(now), was = ttsOf(before);
  const others = (tts.styleBindings ?? []).filter(item => item.characterId !== characterId || item.modelPath !== modelPath);
  const old = (was.styleBindings ?? []).find(item => item.characterId === characterId && item.modelPath === modelPath);
  let styleBindings = old ? [...others, structuredClone(old)] : others;
  const reading = resolveStyleBinding({ styleBindings }, characterId, modelPath);
  if (reading?.provider && isPaidProvider(reading.provider)) {
    const { provider: _paid, ...rest } = reading;
    styleBindings = [...others, { ...structuredClone(rest), characterId, modelPath }];
  }
  return { ...now, tts: { ...tts, model: was.model, styleBindings } };
}
const PROVIDER_OF: Readonly<Partial<Record<keyof VoiceStyle, readonly TtsProvider[]>>> = {
  model: ['bailian'], voice: ['bailian'], emotion: ['bailian'], instruction: ['bailian'], voiceId: ['fish'], actingStyle: ['fish'], rate: ['bailian', 'fish'],
};
const FIELD_LABEL: Readonly<Partial<Record<keyof VoiceStyle, string>>> = { model: '模型', voice: '音色', emotion: '情绪', instruction: '风格文字', voiceId: '声音编号', actingStyle: '表演提示', rate: '语速' };

/** A set_voice_style call as it was judged before anything ran: for whom, and whether it starts paid reading (then: which provider). */
export interface VoiceStyleRequest { patch: VoiceStylePatch; characterId: string; modelPath: string; name: string; standing: VoiceStanding; from: TtsProvider; charges: TtsProvider | null }

export function voiceStyleTool(context: ToolContext): AgentToolDefinition<VoiceStylePatch, VoiceStyleRequest> {
  const { bridge, activeId, readBudget, now: clock } = context;
  const cardOf = (id: string) => (bridge.characters().cards.find(item => item.id === id) ?? null) as unknown as VoiceSubject | null;
  const ownVoiceOf = (id: string): CharacterVoice | null => normalizeCharacterVoice(cardOf(id)?.voice) ?? null;
  const standingOf = (settings: AppSettings, id: string): VoiceStanding => voiceStanding(settings, bridge.characters(), id);
  /** The style as she reads with it: her card's own voice, id and pace come before what is kept with the model. */
  const shown = (settings: AppSettings, id: string): VoiceStyle => {
    const style = voiceStyleOf(settings, id), own = ownVoiceOf(id);
    return own ? { ...style, provider: own.provider, ...(own.provider === 'bailian' && own.voiceId ? { voice: own.voiceId } : {}),
      ...(own.provider === 'fish' && own.voiceId ? { voiceId: own.voiceId } : {}), ...(own.rate !== undefined && paceIsCards(settings, cardOf(id)!, settings.model?.path ?? '') ? { rate: own.rate } : {}) } : style;
  };
  /**
   * What this call would write, to the settings and to her card. Writes nothing. It starts from the voice chosen for her last (`hers`): one the card still
   * owes is hers already, and a pace or a style asked for on top of it must not put the voice before it back.
   */
  const planned = (before: AppSettings, patch: VoiceStylePatch, characterId: string) => {
    const standing = standingOf(before, characterId), hers = chosenVoice(standing), onStage = !!(characterId && voiceContextOf(before, characterId).modelPath);
    // With nobody on stage a voice of her own is still what reads her, so the voice and the pace go on her card; the default for new characters keeps its own.
    const { rate, ...rest } = patch, { modelPath } = voiceContextOf(before, characterId), onCard = cardOf(characterId), card = onCard && { ...onCard, voice: hers ?? undefined };
    const voiced = (onStage || hers) && bridge.saveCharacterVoice ? cardVoiceFor(before, hers, rest) : null, theirs = !onStage && voiced ? withoutCardFields(rest, voiced.provider) : rest;
    const styled = (part: VoiceStylePatch) => Object.keys(part).length ? withVoiceStyle(before, characterId, part, card) : before;
    // The pace goes where it counts once the rest of the call is so, and only there (shared/voice/own-pace.ts): on her card, or with the model.
    const voice = voiced ?? hers, paced = rate !== undefined && !!bridge.saveCharacterVoice && !!voice && paceIsCards(styled(theirs), { ...card, id: characterId, voice }, modelPath);
    // Owed and nothing else for her card: this call writes it, as any save of the settings does.
    const wanted = paced ? { ...voice!, rate } : voiced ?? (standing.owed && bridge.saveCharacterVoice ? hers : null), next = styled(paced || rate === undefined ? theirs : { ...theirs, rate });
    const kept = JSON.stringify(voiceStyleOf(next, characterId)) === JSON.stringify(voiceStyleOf(before, characterId));
    return { standing, hers, wanted, next, kept };
  };
  /** The voice a save of `next` moves her card to by itself (followedVoice), or the one she has. */
  const followed = (before: AppSettings, next: AppSettings, characterId: string, hers: CharacterVoice | null): CharacterVoice | null =>
    characterId ? followedVoice(before, next, { id: characterId, voice: hers ?? undefined }) ?? hers : hers;
  /** Who is set to read with these settings and this voice on her card. */
  const reader = (settings: AppSettings, id: string, voice: CharacterVoice | null): TtsProvider => {
    const card = cardOf(id);
    return readerOf(settings, card ? { ...card, voice: voice ?? undefined } : null);
  };
  const judge = (patch: VoiceStylePatch): VoiceStyleRequest => {
    const characterId = activeId(), before = bridge.settings(), { standing, hers, wanted, next, kept } = planned(before, patch, characterId);
    // The card as the save leaves it: what is asked for, else what the settings save moves it to (followedVoice).
    const cardAfter = wanted ?? (kept ? hers : followed(before, next, characterId, hers));
    const from = reader(before, characterId, standing.card), to = reader(kept ? before : next, characterId, cardAfter);
    return { patch, characterId, standing, modelPath: before.model?.path ?? '', from, charges: !isPaidProvider(from) && isPaidProvider(to) ? to : null,
      name: (bridge.characters().cards.find(item => item.id === characterId) as { name?: string } | undefined)?.name ?? '' };
  };
  const bindingOf = (settings: AppSettings, characterId: string) => resolveStyleBinding(ttsOf(settings), characterId, settings.model?.path ?? '');
  /** What is kept with her and this model is the same in both. */
  const sameStyle = (now: AppSettings, then: AppSettings, characterId: string): boolean =>
    now.model?.path === then.model?.path && equalValue(voiceStyleOf(now, characterId), voiceStyleOf(then, characterId)) && equalValue(bindingOf(now, characterId), bindingOf(then, characterId));
  return {
    // I-065: Bailian's model and this character + model's voice and style, saved as the control window saves them.
    name: 'set_voice_style', title: title('set_voice_style'), tier: 'reversible',
    validate: raw => voiceStyleArgs(raw),
    prepare: judge,
    tierFor: request => request.charges ? 'confirm' : 'reversible',
    alwaysConfirmFor: request => !!request.charges,
    confirmation: request => voiceStartsChargingConfirmation(request.name, request.from, request.charges!, drama3View(bridge.settings(), readBudget(), clock()), clock()),
    noticeDetail: request => request.charges ? `朗读改用付费声音（${PROVIDER_LABEL[request.charges]}）` : undefined,
    wordsItem: request => ({ item: 'tts_voice_style', value: request.charges }),
    run: async (request: VoiceStyleRequest, context: AgentCallContext) => {
      const patch = request.patch, characterId = activeId(), before = bridge.settings();
      const onStage = !!(characterId && voiceContextOf(before, characterId).modelPath);
      // A provider of her own is kept with the character and the model on stage; without a model there is nowhere to keep it, and nothing would change.
      if (patch.provider && !onStage)
        throw unavailable('现在没有载入模型，set_voice_style 的 provider 是记在「当前角色和当前模型」上的，这次什么都没有改。可以先载入模型再设，或者用 set_character_voice 直接换这个角色的声音。');
      // Paid reading starts only as it was asked and allowed, and what was allowed for one character and model never lands on another (T-239).
      const now = judge(patch), moved = now.characterId !== request.characterId || now.modelPath !== request.modelPath;
      if ((now.charges && now.charges !== request.charges) || (request.charges && moved) || (!moved && now.standing.owed?.seq !== request.standing.owed?.seq))
        throw unavailable('确认期间角色、模型或声音设置变了，这次什么都没改；需要的话请重新请求。');
      const { standing, hers, wanted, next, kept } = planned(before, patch, characterId), cardBefore = standing.card;
      const previous = shown(before, characterId);
      // What is there when nobody but this call changed anything: at first as it was read, then as its own settings save left it. A save of the user's own can
      // be ahead of either write; compare only her choice and what it depends on, not another character's settings.
      let ours = { settings: before, standing }, saved = false, passed = false;
      const checkWrite = () => {
        passed = false;
        context.check();
        const current = bridge.settings(), at = standingOf(current, characterId);
        const cost = saved ? reader(current, characterId, wanted) !== reader(ours.settings, characterId, wanted) : judge(patch).charges !== now.charges;
        if (activeId() !== characterId || !sameStyle(current, ours.settings, characterId) || !sameChoice(at, ours.standing)
          || (patch.provider === 'system' && current.voice.voiceURI !== before.voice.voiceURI)
          || reader(current, characterId, at.card) !== reader(ours.settings, characterId, at.card) || cost)
          throw unavailable(saved ? '朗读设置已经保存，但角色、模型或声音设置随后变了，没有继续写角色卡。请核对后再试。'
            : '排队期间角色、模型或声音设置变了，可能影响谁来朗读或是否收费，这次什么都没改。请核对后再试。');
        passed = true;
      };
      const own = (settings: AppSettings) => { ours = { settings, standing: leftOwing(standing, followed(before, settings, characterId, hers), settings, characterId) }; saved = true; };
      /**
       * The way back of what this call itself has in place by now, and of nothing else: called where it ends, also half done. A part the user has changed since is
       * theirs. `context.partly`: something of it is in but there is no way back, so the older 撤回 must not stand for it.
       */
      const wayBack = (): { costs: TtsProvider | null } => {
        const after = bridge.settings(), left = standingOf(after, characterId), chosen = chosenVoice(left), set = voiceStyleOf(after, characterId);
        const styleOurs = activeId() === characterId && sameStyle(after, ours.settings, characterId), cardOurs = sameChoice(left, ours.standing);
        const cardMoved = cardOurs && !equalValue(chosen, hers), target = cardMoved ? hers : chosen;
        // 撤回 never goes back to a paid provider (as set_character_voice and set_setting): that would be a spending decision without the words.
        // Also when the company stays and only her id went: she read for money, now she does not.
        const was = target?.provider ?? paidVoice(before);
        const costs = isPaidProvider(was) && (was !== (chosen?.provider ?? paidVoice(after)) || (isPaidProvider(reader(before, characterId, target)) && !isPaidProvider(reader(after, characterId, chosen)))) ? was : null;
        const styleWas = (settings: AppSettings) => onStage ? styleBefore(settings, before, characterId) : withVoiceStyle(settings, characterId, voiceStyleOf(before, characterId));
        const styleMoved = onStage ? JSON.stringify(ttsOf(styleWas(after))) !== JSON.stringify(ttsOf(after)) : !kept;
        if (costs || !styleOurs || !(cardMoved || styleMoved)) { context.partly(); return { costs }; }
        context.offerUndo({ label: '把朗读声音的设置改回去', run: async guard => {
          /** Her card may go back to what was chosen before: nobody chose for her since, and nothing starts to be paid by it. */
          const cardStill = (now: AppSettings, then: AppSettings) => {
            const at = standingOf(now, characterId), voice = chosenVoice(at), old = cardMoved ? hers : voice, back = old?.provider ?? paidVoice(now);
            if (!sameChoice(at, left)) throw unavailable('「她的声音」之后又改过了，没有撤回。');
            if (cardMoved && isPaidProvider(back) && back !== (voice?.provider ?? paidVoice(now))) throw unavailable('新角色的默认声音现在是付费的，改回去会花钱，没有撤回。');
            // A key filled in since, say: what was free to put back then would start paying now.
            if (!isPaidProvider(reader(now, characterId, voice)) && isPaidProvider(reader(then, characterId, old))) throw unavailable('现在改回去，朗读就会开始花钱，没有撤回；要用付费声音请重新设置。');
          };
          /** All of it, judged on what is there: now, and again in the write's own turn (a save of the user's own may go before it). */
          const judged = () => {
            const now = bridge.settings();
            if (activeId() !== characterId || voiceContextOf(now, characterId).modelPath !== voiceContextOf(after, characterId).modelPath || JSON.stringify(voiceStyleOf(now, characterId)) !== JSON.stringify(set))
              throw unavailable('百炼的模型和音色之后又改过了，没有撤回。');
            const old = styleWas(now);
            cardStill(now, styleMoved ? old : now);
            return { now, old };
          };
          const { now, old } = judged();
          // Her card does not follow this one: what was kept with the model may name an older voice than her card, and hers is put back by itself below.
          if (styleMoved) await bridge.saveSettings(old, () => { guard(); judged(); }, now, !!bridge.saveCharacterVoice);
          if (!cardMoved || !bridge.saveCharacterVoice) return;
          if (!styleMoved) { await bridge.saveCharacterVoice(characterId, hers, () => { guard(); judged(); }); return; }
          let kept = '';
          const still = () => { guard(); try { cardStill(bridge.settings(), bridge.settings()); } catch (error) { kept = (error as Error).message; throw error; } };
          try { await bridge.saveCharacterVoice(characterId, hers, still); }
          catch (error) { if (!kept) throw error; return { note: say('和模型一起记着的那一份已经改回去了，她的角色卡没有动：{0}', say(kept)) }; }
        } });
        return { costs: null };
      };
      let cardFailed = false;
      try {
        if (!kept) {
          try { own((await bridge.saveSettings(next, checkWrite, before) as AppSettings | null) ?? bridge.settings()); }
          catch (error) { if (passed && sameStyle(bridge.settings(), next, characterId)) own(bridge.settings()); throw error; } // written, and a later step of the save failed
        }
        // The save moves her card along when the choice itself changed (shared/voice/character-voice-settle.ts). A choice that was already kept with
        // the model while her card named another voice is no change there, so what was asked for is written on the card here.
        if (wanted && !sameCharacterVoice(ownVoiceOf(characterId) ?? undefined, wanted)) {
          try { ours.standing = voiceStanding(ours.settings, await bridge.saveCharacterVoice!(characterId, wanted, checkWrite) ?? bridge.characters(), characterId); }
          catch (error) { context.check(); if (!passed) throw error; cardFailed = true; }
        }
      } catch (error) { if (saved) wayBack(); throw error; }
      const after = bridge.settings(), set = voiceStyleOf(after, characterId), left = standingOf(after, characterId), cardAfter = left.card;
      cardFailed ||= !!left.owed;
      const cardMoved = JSON.stringify(cardAfter) !== JSON.stringify(cardBefore);
      const voice = voiceNow(after, bridge.characters(), drama3View(after, readBudget(), clock()));
      if (!cardMoved && kept) context.unchanged();
      const { costs } = !cardMoved && kept ? { costs: null } : wayBack();
      const unused = (Object.keys(patch) as (keyof VoiceStyle)[]).filter(key => PROVIDER_OF[key] && !PROVIDER_OF[key]!.includes(voice.provider));
      // Nobody on stage: what is kept with a model she had before speaks for her, not the default this call wrote.
      const old = onStage ? undefined : resolveStyleBinding(ttsOf(after), characterId, '');
      const waits = old ? (['emotion', 'instruction', 'rate'] as const).filter(key => patch[key] !== undefined && patch[key] !== old[key] && PROVIDER_OF[key]!.includes(voice.provider) && !(key === 'rate' && cardAfter?.rate !== undefined)) : [];
      // 'follow' clears this model's own choice; a voice on her card still speaks (the resolver reads it first), so say that it did not change.
      const keeps = patch.provider === '' ? cardAfter : null;
      return { previous, ...(keeps ? { stillSpeaksWith: keeps.provider, stillNote: `她的角色卡上有自己的声音（${PROVIDER_LABEL[keeps.provider]}），这一步没有换掉它；要让她跟随新角色的默认声音，用 set_character_voice 的 provider default。` } : {}), ...shown(after, characterId),
        appliesTo: !onStage && cardMoved ? '当前角色自己的声音（记在她的角色卡上）；音色、声音编号、语速以外的写进默认设置（现在没有载入模型）' : kept && cardMoved ? '当前角色自己的声音（记在她的角色卡上，换模型也不变）' : characterId && after.model?.path ? '当前角色和当前模型（模型 id 所有角色共用；Drama 3 的 voiceId 和 actingStyle 只属于当前角色）' : '默认设置（还没有选定角色和模型）',
        ...(cardMoved && cardAfter ? { herOwnVoice: { provider: cardAfter.provider, voiceId: cardAfter.voiceId, note: '她自己的声音（「角色」页「她的声音」）也一起改了。' } } : {}),
        ...voice, ownProvider: cardAfter?.provider ?? set.provider,
        note: [cardFailed ? '她的角色卡这次没有写进去，她还在用原来的声音读，请再试一次。' : '',
          patch.voice !== undefined ? passedOverNote(voice) : '',
          readingCostLine(voice),
          unused.length ? `${unused.map(key => FIELD_LABEL[key]).join('、')}是${unused.every(key => PROVIDER_OF[key]!.includes('bailian')) ? unused.every(key => PROVIDER_OF[key]!.includes('fish')) ? '百炼和 Drama 3' : '百炼' : unused.every(key => PROVIDER_OF[key]!.includes('fish')) ? ' Drama 3 ' : '百炼和 Drama 3 '}用的，先存着，她现在听起来没有变化。要让她换过去，用 set_character_voice（把声音编号一起填在 voiceId 里；会花钱，要用户原话，会弹窗）。` : '',
          waits.length ? `${waits.map(key => FIELD_LABEL[key]).join('、')}写进了默认设置，但她现在用的是以前跟她的模型一起记着的那一份，听起来没有变；载入她的模型以后再设一次。` : '',
          costs ? `这一步不能撤回：她原来用的是${PROVIDER_LABEL[costs]}，回到付费声音得用户自己点（「角色」页「她的声音」，可以用 open_control_page {"item": "character_voice"} 带过去；或者用 set_character_voice，要用户原话，会弹窗）。` : '',
          isPaidProvider(voice.speaksWith) ? '下一句朗读就用新设置；想先听一下可以用 voice_preview（会花一次钱，要用户原话）。' : ''].filter(Boolean).join('') };
    },
  };
}
