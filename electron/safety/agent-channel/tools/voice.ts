// Voice tools of the internal channel (docs/claude/2026-11-17-app-tools-split.md): set_read_aloud, set_voice_style (./voice-style.ts), set_character_voice (2026-11-24: any character's own
// provider, the 「她的声音」 choice; a paid one is spending), voice_preview (a paid voice is spending: the dialog even with the user's
// words). Keys never cross the channel: only whether one is saved. What paid voices cost and read as: ./voice-spend.ts.
import { cleanVoiceId, normalizeCharacterVoice, sameCharacterVoice } from '../../../../shared/foundation/character-voice';
import { voiceLabel } from '../../../../shared/voice';
import { INSTRUMENT_NAMES, INSTRUMENT_PITCH_LIMIT, type InstrumentName } from '../../../../shared/foundation/instrument-voice';
import type { AgentCallContext, AgentToolDefinition } from '../registry';
import { argsObject, cardId, noArgs, oneOf } from '../validate';
import { title, unavailable, invalidInput, type ToolContext } from './common';
import { type PaidVoice, PROVIDER_LABEL, paidVoice } from './setting-values';
import {
  characterVoiceConfirmation, characterVoiceErases, characterVoiceRequest, characterVoiceRows, characterVoiceSpends, drama3View, isPaidProvider, previewVoice, readingCostLine, spokenVoice, voiceNow, type CharacterVoiceChoice, type CharacterVoiceRequest, type Drama3View, type InstrumentChoice, passedOverNote } from './voice-spend';
import { sameChoice, voiceStanding } from './voice-standing';
import { voiceStyleTool } from './voice-style';
import { uiCopy as say } from '../../../../shared/foundation/ui-language';
import { SLOT_AGENTS } from '../../../../shared/foundation/edition.mjs';

export { voiceStyleArgs, voiceStyleOf, withVoiceStyle, type VoiceStyle, type VoiceStylePatch } from './voice-style';

const CHARACTER_VOICE_CHOICES: readonly CharacterVoiceChoice[] = ['instrument', 'system', 'bailian', 'fish', 'default'];
/**
 * set_character_voice's arguments: a card, a provider and, optionally, that provider's voice id (in that provider's own shape). Strict: a key,
 * an address or a region is an unknown argument and refused (2026-11-24; "a key or an address becomes settable" is a mutation check).
 */
export function characterVoiceArgs(raw: unknown): { id: string; provider: CharacterVoiceChoice; voiceId?: string; instrument?: InstrumentChoice } {
  const args = argsObject(raw, ['id', 'provider', 'voiceId', 'instrument', 'pitch']);
  const id = cardId(args.id), provider = oneOf(args.provider, CHARACTER_VOICE_CHOICES, 'provider ');
  // I-288: her instrument and its pitch (whole semitones within an octave), for any provider of her own: free, like the instrument voice itself.
  const instrument: InstrumentChoice = {};
  if (args.instrument !== undefined) instrument.instrument = oneOf(args.instrument, INSTRUMENT_NAMES, 'instrument ') as InstrumentName;
  if (args.pitch !== undefined) {
    if (typeof args.pitch !== 'number' || !Number.isInteger(args.pitch) || Math.abs(args.pitch) > INSTRUMENT_PITCH_LIMIT)
      throw invalidInput(`pitch 是 -${INSTRUMENT_PITCH_LIMIT} 到 ${INSTRUMENT_PITCH_LIMIT} 的整数（半音，正数高、负数低）。`);
    instrument.pitch = args.pitch;
  }
  const named = Object.keys(instrument).length ? { instrument } : {};
  if (provider === 'default' && named.instrument) throw invalidInput('provider 是 default 时不能设乐器和音高：她没有自己的声音，会跟随新角色的默认声音。');
  if (args.voiceId === undefined) return { id, provider, ...named };
  if (provider === 'default') throw invalidInput('provider 是 default 时不用给 voiceId：她会跟随新角色的默认声音。');
  const voiceId = typeof args.voiceId === 'string' ? args.voiceId.trim() : null;
  if (provider === 'instrument' && voiceId) throw invalidInput('她自己的乐器声没有 voiceId：用 instrument（square、hum、ocarina、cello）和 pitch 选。');
  if (voiceId === null || (voiceId && !cleanVoiceId(provider, voiceId)))
    throw invalidInput(provider === 'fish' ? 'Drama 3 的 voiceId 只接受字母、数字、- 和 _，最多 128 个字符。'
      : provider === 'bailian' ? '百炼的 voiceId 是音色 id（字母、数字和 _ . : -），比如 longanhuan_v3.1。' : '系统声音的 voiceId 是声音的名字，不能是路径或链接。');
  return { id, provider, voiceId: voiceId ? cleanVoiceId(provider, voiceId) : '', ...named };
}

const PREVIEW_LINE ='你好，我会在这里，陪你度过平常的一天。';
const PREVIEW_DETAIL: Readonly<Record<PaidVoice, string>> = { instrument: '语音方案：她自己的乐器声（免费，这台电脑上现合成）。', system: '语音方案：系统声音（免费）。', bailian: '语音方案：百炼。会用你的百炼账号产生一次付费调用。',
  fish: '语音方案：Drama 3。会用你的 Fish Audio 账号产生一次付费调用（这一句约几十个字节，计入本月上限）。' };
const PREVIEW_NOTICE: Readonly<Record<PaidVoice, string>> = { instrument: '她自己的乐器声（免费）', system: '系统声音（免费）', bailian: '百炼（一次付费调用）', fish: 'Drama 3（一次付费调用）' };

/** The preview's money line. Past the limit (or a record that cannot be read, with one set) the instrument voice reads it: no paid call to announce. */
function previewDetail(provider: PaidVoice, view: () => Drama3View): string {
  const drama3 = provider === 'fish' ? view() : null;
  if (!drama3?.reachedLimit) return say(PREVIEW_DETAIL[provider]);
  return `${say('语音方案：Drama 3。')}\n${say(drama3.recordUnreadable ? '本月的花费记录读写不了、又设了每月上限：没有调高上限的话，这次会用她自己的乐器声试听，不花钱；调高了上限，就会用你的 Fish Audio 账号产生一次付费调用。'
    : '本月已经到每月上限：没有调高上限的话，这次会用她自己的乐器声试听，不花钱；调高了上限，就会用你的 Fish Audio 账号产生一次付费调用。')}`;
}

export function voiceTools(context: ToolContext): AgentToolDefinition<any, any>[] {
  const { bridge, setReadAloud, activeId, rendererAction, controlsReady, card, targetCardStill, readBudget, now } = context;
  const ownVoiceOf = (id: string) => normalizeCharacterVoice((bridge.characters().cards.find(item => item.id === id) as { voice?: unknown } | undefined)?.voice) ?? null;
  const standing = (id: string) => voiceStanding(bridge.settings(), bridge.characters(), id);
  const voiceName = (request: Pick<CharacterVoiceRequest, 'next' | 'provider'>) =>
    request.next ? PROVIDER_LABEL[request.provider] : `跟随新角色的默认声音（${PROVIDER_LABEL[request.provider]}）`;
  return [
    {
      name: 'set_read_aloud', title: title('set_read_aloud'), tier: 'reversible',
      validate: raw => oneOf(argsObject(raw, ['state']).state, ['on', 'off'] as const, 'state '),
      run: async (state: 'on' | 'off', context: AgentCallContext) => {
        const previous = bridge.settings().voice.enabled;
        const readAloud = await setReadAloud(state === 'on', context.check);
        if (readAloud !== previous) context.offerUndo({ label: previous ? '重新打开朗读' : '关掉朗读', run: async guard => {
          if (bridge.settings().voice.enabled !== readAloud) throw unavailable('朗读之后又改过了，没有撤回。');
          await setReadAloud(previous, guard);
        } });
        if (readAloud === previous) context.unchanged();
        // Who reads, and what that costs: a switch the user flips by a sentence should not start a bill in silence.
        const voice = voiceNow(bridge.settings(), bridge.characters(), drama3View(bridge.settings(), readBudget(), now()));
        return { readAloud, ...(readAloud ? { ...voice, note: readingCostLine(voice) } : {}) };
      },
    },
    voiceStyleTool(context),
    {
      // 2026-11-24: the 角色页's 「她的声音」 provider, for any character (not only the active one), through the
      // page's own save. Tier: a paid result (Bailian or Drama 3, or 'default' while the default for new characters is paid) is spending:
      // the user's words AND the dialog with its price (tierFor + alwaysConfirmFor), and no undo (going back would be a spending decision
      // too). A free result is reversible: direct, with an undo while what it replaced was free. Keys, addresses and regions never cross.
      name: 'set_character_voice', title: title('set_character_voice'), tier: 'reversible', interconnectOnly: true,
      validate: characterVoiceArgs,
      prepare: (input: { id: string; provider: CharacterVoiceChoice; voiceId?: string; instrument?: InstrumentChoice }): CharacterVoiceRequest => {
        if (!bridge.saveCharacterVoice) throw unavailable('这个版本还不能通过通道换角色的声音；可以用 open_control_page {"item": "character_voice"} 带用户去「她的声音」自己选。');
        return characterVoiceRequest(bridge.settings(), bridge.characters(), card(input.id), input.provider, input.voiceId, input.instrument);
      },
      tierFor: (request: CharacterVoiceRequest) => characterVoiceSpends(request) || characterVoiceErases(request) ? 'confirm' : 'reversible',
      alwaysConfirmFor: (request: CharacterVoiceRequest) => characterVoiceSpends(request) || characterVoiceErases(request),
      confirmation: (request: CharacterVoiceRequest) => characterVoiceConfirmation(request, drama3View(bridge.settings(), readBudget(), now()), now()),
      noticeDetail: (request: CharacterVoiceRequest) => `「${request.name}」的声音：${voiceName(request)}`,
      wordsItem: (request: CharacterVoiceRequest) => ({ item: 'character_voice', value: request.next ? request.provider : 'default' }),
      run: async (request: CharacterVoiceRequest, context: AgentCallContext) => {
        // The user's save can still be ahead of us. Check the same choice when the card write gets its turn.
        const checkWrite = () => {
          context.check();
          targetCardStill(request);
          if (JSON.stringify(ownVoiceOf(request.id)) !== JSON.stringify(request.before))
            throw unavailable(`确认期间「${request.name}」的声音变了，这次什么都没改；需要的话请重新请求。`);
          if (standing(request.id).owed?.seq !== request.standing.owed?.seq)
            throw unavailable('设置中刚选的声音还没写进这个角色，这次没有改动。请核对后再试。');
          if (!request.next && paidVoice(bridge.settings()) !== request.provider)
            throw unavailable('确认期间「新角色的默认声音」变了，这次什么都没改；需要的话请重新请求。');
        };
        checkWrite();
        if (!request.changed) context.unchanged();
        // 「跟随默认」 is written also for a card that has no voice yet: the mark it leaves keeps a later start from giving her one.
        // As this write left it, read in its own turn: a save of the user's own may be right behind it.
        const left = voiceStanding(bridge.settings(), (request.changed || !request.next ? await bridge.saveCharacterVoice!(request.id, request.next, checkWrite) : null) ?? bridge.characters(), request.id);
        const written = ownVoiceOf(request.id), back = request.chosen;
        // 撤回 only back to a free voice, and never to "the default" once the default has become a paid one. Back is what was chosen for her last, on her card or still owed.
        if (request.changed && !isPaidProvider(request.previousProvider)) context.offerUndo({ label: `把「${request.name}」的声音改回原来的`, run: async guard => {
          const checkUndo = () => {
            const now = standing(request.id);
            if (!sameChoice(now, left)) throw unavailable(now.owed ? '设置中刚选的声音还没写进这个角色，没有撤回。' : `「${request.name}」的声音之后又改过了，没有撤回。`);
            if (!back && isPaidProvider(paidVoice(bridge.settings()))) throw unavailable('新角色的默认声音现在是付费的，改回去会花钱，没有撤回。');
          };
          checkUndo();
          await bridge.saveCharacterVoice!(request.id, back, () => { guard(); checkUndo(); });
        } });
        const drama3 = drama3View(bridge.settings(), readBudget(), now());
        const row = characterVoiceRows(bridge.settings(), bridge.characters(), drama3).find(item => item.id === request.id);
        return { id: request.id, name: request.name, active: request.active, previous: spokenVoice(request.before), voice: spokenVoice(written), provider: request.provider,
          paid: isPaidProvider(request.provider), ...(request.changed ? {} : { unchanged: true }), speaksWith: row?.speaksWith ?? null, ...(row?.because ? { because: row.because } : {}),
          note: [request.changed ? '' : '她的声音本来就是这样，什么都没改。',
            request.standing.owed && !sameCharacterVoice(request.standing.owed.voice, request.next ?? undefined) ? `设置里先前选的「${voiceLabel(request.standing.owed.voice)}」一直没有写进她的角色卡，这次以新的为准，那一份不再写了；用户要的是那一个的话，请再设一次。` : '',
            request.ready ? '' : `${request.provider === 'fish' ? 'Drama 3 ' : '百炼'}的 Key 还没有填，填好之前她先用别的声音读；可以用 open_control_page（page: ${request.provider === 'fish' ? 'fish-key' : 'bailian-key'}）带用户去自己填（Key 不经过内部通道）。`,
            passedOverNote(row),
            request.active ? '' : '她现在没在陪着用户，换到她时才会用这个声音。',
            isPaidProvider(request.provider) && !request.instrumentOnly ? `${row && !isPaidProvider(row.speaksWith) ? `现在先用${PROVIDER_LABEL[row.speaksWith]}读，不计费；等${PROVIDER_LABEL[request.provider]}能用了，` : '以后'}她每读一句都会计费；改回免费的声音用 set_character_voice 的 provider instrument（她自己的乐器声）或 system（系统声音），不需要原话。` : ''].filter(Boolean).join('') || undefined };
      },
    },
    {
      name: 'voice_preview', title: title('voice_preview'), tier: 'confirm', validate: noArgs,
      // T-653: the voice the 「试听」 click plays (hers, resolved as the button does), not the default for new characters.
      prepare: () => { controlsReady(false); return previewVoice(bridge.settings(), bridge.characters()); },
      // 敏感操作弹窗 (2026-11-12): a paid voice's preview is spending: the dialog as well. The free system voice keeps the words-only path.
      alwaysConfirmFor: (provider: PaidVoice) => isPaidProvider(provider),
      confirmation: (provider: PaidVoice) => ({
        title: say('{0} 请求试听语音', SLOT_AGENTS.channel.name),
        detail: `${previewDetail(provider, () => drama3View(bridge.settings(), readBudget(), now()))}\n${say('试听内容：“{0}”', PREVIEW_LINE)}`,
      }),
      noticeDetail: (provider: PaidVoice) => provider === 'fish' && drama3View(bridge.settings(), readBudget(), now()).reachedLimit ? 'Drama 3（上限内用不了，改用她的乐器声）' : PREVIEW_NOTICE[provider],
      run: (provider: PaidVoice, context: AgentCallContext) => {
        if (previewVoice(bridge.settings(), bridge.characters()) !== provider) throw unavailable('语音方案在确认之后变了，已取消。');
        if (!rendererAction({ kind: 'voice-preview' }, context)) throw unavailable('控制窗口尚未就绪。');
        context.unchanged();
        return { requested: true, provider };
      },
    },
  ];
}
