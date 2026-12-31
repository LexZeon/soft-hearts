// How a setting of the internal channel reads, and the words that explain it (docs/claude/2026-11-17-app-tools-split.md): its value
// from AppSettings, the active card and the host's extras; what turning it on means (download sizes, the microphone, the user's
// Claude usage); whether a value needs the user's consent; the 「更真实的情绪」 dialog. No tool definitions here: set_setting and
// list_settings are in ./settings.ts. Her chat setting cards and the handbook read these too (electron/brain/chat-settings.ts).
import type { AppSettings } from '../../../../shared/foundation/settings';
import { cleanInstrumentPlay } from '../../../../shared/foundation/instrument-voice';
import { sourceCopy, uiCopy, uiCopyIn, type CopyText } from '../../../../shared/foundation/ui-language';
import { callHangUpMinutes } from '../../../../shared/foundation/call-hang-up';
import { appearancePreference, proactiveTalk } from '../../../../shared/foundation/settings'; // the settings vocabulary (wiring rewrite step 1; was shared/behaviors/inner-rhythm/knobs)
import { headRhythmOf } from '../../../foundation/head-rhythm';
import { crisisRegionPreference } from '../../../../shared/safety/crisis-lines';
import { slowWarmUpOf, type CharacterCardState } from '../../../../shared/foundation/character-card';
import { AGENT_SETTING_STATE_LABELS, AGENT_SETTINGS, settingValueNeedsConsent, type AgentSettingId, type AgentSettingSpec, type AgentSettingValue, type AgentSettingView } from '../../../../shared/safety/agent-channel';
import { MOOD_JUDGE_KNOBS, REACTION_KNOBS, REALER_EMOTIONS_CONSENT } from '../../../../shared/mood';
import { DEFAULT_REALER_DURATION, REALER_DURATION_LABELS, type RealerDuration } from '../../../../shared/mood';
import type { LocalAsrView } from '../../../../shared/senses';
import type { PoseSensingView } from '../../../../shared/senses';
import { ASR_ARCHIVES, SENSEVOICE_REPO } from '../../../foundation/asr-manifest';
import { ownPace, validFishMonthlyCap, type VoiceSubject } from '../../../../shared/voice';
import { softSettingValue } from '../../../../shared/stage';
import type { AgentAppBridge, HostSettingFacts } from './app-bridge';
import { cardAsChosen } from './voice-standing';
import { SLOT_AGENTS } from '../../../../shared/foundation/edition.mjs';
import { earlyFeature } from '../../../../shared/foundation/early-features';
import { CHAT_MODEL_FOLLOW_CLAUDE_CODE, chatModelChoice } from '../../../../shared/brain';

/**
 * Which reading voice is chosen. I-288: anything unknown (and no voice settings at all) is her free instrument voice, the default since
 * 2026-12-11; the system voice only when it is chosen. Only bailian and fish cost money (voice-spend.ts isPaidProvider).
 */
export type PaidVoice = 'instrument' | 'system' | 'bailian' | 'fish';
export const paidVoice = (settings: AppSettings): PaidVoice => {
  const provider = settings.tts?.provider;
  return provider === 'bailian' || provider === 'fish' || provider === 'system' ? provider : 'instrument';
};
export const PROVIDER_LABEL: Readonly<Record<PaidVoice, string>> = { instrument: '她自己的乐器声（免费）', system: '系统声音（免费）', bailian: '百炼（按次付费）', fish: 'Drama 3（Fish Audio，按字节付费）' };

/** Settings that live on the active character card rather than in AppSettings. */
export type SettingCards = Pick<CharacterCardState, 'cards' | 'activeId' | 'voiceOwed'> & { /** `activeId` is someone beside the desktop companion here. */ beside?: true };
/**
 * Settings kept outside AppSettings and the cards: the recycle bin's retention (I-014); the microphone switch and the local
 * recognizer (I-025).
 */
export interface SettingExtras { recycleDays?: number | null; voiceInput?: boolean | null; localAsr?: LocalAsrView | null; host?: HostSettingFacts | null; voiceCall?: boolean | null; voiceEngine?: 'local' | 'compatible' | null }

/** I-025 第 3 段: a component's phase (local pose sensing) as its setting reads it, like local_asr. */
export function componentValue(view: { phase: string } | null | undefined): AgentSettingValue | null {
  if (!view) return null;
  if (view.phase === 'unsupported') return 'unsupported';
  if (view.phase === 'downloading' || view.phase === 'installing') return 'downloading';
  return view.phase === 'not-installed' ? 'not-installed' : 'installed';
}
/** I-025 第 3 段: what downloading local pose sensing means (size from the host, sources from its manifest). */
export function poseDownloadText(view: PoseSensingView | null | undefined, say: CopyText = sourceCopy): string {
  const size = view?.downloadBytes && view.downloadBytes > 0 ? say('约 {0} MB', megabytes(view.downloadBytes)) : say('一百多 MB');
  return say('要下载{0}：姿态识别模型（RTMPose，来自 OpenMMLab）和识别运行组件（onnxruntime）。下载后在这台电脑上识别伸懒腰、打哈欠等，画面不上传；下完还要打开摄像头才会用。', size);
}

/** I-025: the local recognizer's phase as the local_asr setting reads it. */
export function localAsrValue(view: LocalAsrView | null | undefined): AgentSettingValue | null {
  if (!view) return null;
  if (view.phase === 'unsupported') return 'unsupported';
  if (view.phase === 'downloading' || view.phase === 'installing') return 'downloading';
  return view.phase === 'not-installed' ? 'not-installed' : 'installed';
}

/** Bytes of the recognition model itself (the SenseVoice files from Hugging Face), from the manifest. */
export const ASR_MODEL_BYTES = ASR_ARCHIVES.filter(archive => archive.kind === 'file').reduce((sum, archive) => sum + archive.networkBytes, 0);
export const megabytes = (bytes: number) => Math.max(1, Math.round(bytes / 1_000_000));

/**
 * I-025: what downloading the local recognizer means, in the words the chat card, the dialog and the handbook show: how much,
 * from where, what it is for. Sizes come from the host's own view (the manifest), never from model text.
 */
export function localAsrDownloadText(view: LocalAsrView | null | undefined, say: CopyText = sourceCopy): string {
  const total = view?.downloadBytes && view.downloadBytes > 0 ? view.downloadBytes : ASR_MODEL_BYTES;
  const runtime = total - ASR_MODEL_BYTES;
  const sizes = [megabytes(total), megabytes(ASR_MODEL_BYTES), SENSEVOICE_REPO] as const;
  return say('{0}下载后免费，声音只在这台电脑上识别、不上传；下载完还要再打开语音输入才会用麦克风。', runtime > 1_000_000 ? say('要下载约 {0} MB：SenseVoice 识别模型约 {1} MB，来自 Hugging Face（{2}）；另有约 {3} MB 的识别运行组件（onnxruntime）。', ...sizes, megabytes(runtime))
    : say('要下载约 {0} MB：SenseVoice 识别模型约 {1} MB，来自 Hugging Face（{2}）。', ...sizes));
}
export const VOICE_INPUT_ON_TEXT = '打开后会用麦克风听你说话，停顿时转成文字发给她；声音只在这台电脑上识别（用本机识别时）。你自己锁屏时，麦克风和摄像头先停，解锁再接着；电脑没人动自己锁的，照旧听着；分不清时，当成你自己锁的。怎么分清：锁屏那一刻读一次你多久没动键盘鼠标，不保存、不发出去、也不告诉她。随时可以关。';
/** The same with 识别方式 set to the compatible address: the recording leaves this computer. */
export const VOICE_INPUT_AWAY_TEXT = '打开后会用麦克风听你说话，停顿时转成文字发给她；识别方式是「兼容接口地址」：每段话会发到你填的识别服务地址，应用不保存录音。你自己锁屏时，麦克风和摄像头先停，解锁再接着；电脑没人动自己锁的，照旧听着；分不清时，当成你自己锁的。怎么分清：锁屏那一刻读一次你多久没动键盘鼠标，不保存、不发出去、也不告诉她。随时可以关。';
/** I-091: what starting a call means (the dialog, her chat card, the handbook). */
export const VOICE_CALL_ON_TEXT = '通话时麦克风一直开着在听（不用按 T），你说完她就接；她说话时你开口，她会放轻声音听着，听出完整的一句话才停，一声「嗯」她会接着说。声音只在这台电脑上识别，不保存录音。你自己锁屏时，麦克风和摄像头先停，解锁再接着，不会挂断；电脑没人动自己锁的，照旧听着；分不清时，当成你自己锁的。怎么分清：锁屏那一刻读一次你多久没动键盘鼠标，不保存、不发出去、也不告诉她。默认没人说话也不挂（可以设几分钟后挂），随时可以挂。朗读用百炼或 Drama 3 时，通话会让朗读次数变多（会计费），她先"嗯"一下的几个小片段也要生成一次；系统声音免费。';
/** The same with 识别方式 set to the compatible address: the call has no local-recognition gate (electron/senses/asr/voice-route.ts). */
export const VOICE_CALL_AWAY_TEXT = '通话时麦克风一直开着在听（不用按 T），你说完她就接；她说话时你开口，她会放轻声音听着，听出完整的一句话才停，一声「嗯」她会接着说。识别方式是「兼容接口地址」：通话里每段话会发到你填的识别服务地址，应用不保存录音。你自己锁屏时，麦克风和摄像头先停，解锁再接着，不会挂断；电脑没人动自己锁的，照旧听着；分不清时，当成你自己锁的。怎么分清：锁屏那一刻读一次你多久没动键盘鼠标，不保存、不发出去、也不告诉她。默认没人说话也不挂（可以设几分钟后挂），随时可以挂。朗读用百炼或 Drama 3 时，通话会让朗读次数变多（会计费），她先"嗯"一下的几个小片段也要生成一次；系统声音免费。';

/** 2026-12-24 知道你别的程序的窗口在哪: what turning it on means. */
export const WINDOW_PLACES_ON_TEXT = '打开后，应用会每秒读一次你别的程序的窗口在屏幕上的位置和大小，还有哪一扇在最前面，好让她在你说「左边那个窗口」、或你切到另一扇窗时，真的往那边看一眼。不读标题、不读是什么程序、不读里面的内容，也不截图；位置只在这台电脑的内存里用，不保存、不发给任何人（也不发给她的大脑），锁屏、你走开、她睡着或关掉时马上清空。要「还在试用的功能」里的「她真的看过去」也开着才有用。随时可以关。';

/**
 * I-025: one line that explains a value needing consent (chat card, dialog, handbook); undefined for the rest. The dialog passes the interface
 * language's `say`; what an agent reads (list_settings, the handbook) stays as written.
 */
export function settingDetail(id: AgentSettingId, value: AgentSettingValue, extras?: SettingExtras, say: CopyText = sourceCopy): string | undefined {
  if (id === 'early_feature') { // I-307: each choice says whether that row is on now and what the user will notice.
    const [name, way] = String(value).split(':'), row = extras?.host?.early?.rows.find(item => item.id === name), feature = earlyFeature(name);
    if (!row || !feature) return undefined;
    return say(way === 'on' ? row.restart ? '现在{0}。打开后：{1}（开关后要重开软件才变）' : '现在{0}。打开后：{1}'
      : row.restart ? '现在{0}。关掉的是：{1}（开关后要重开软件才变）' : '现在{0}。关掉的是：{1}', valueWord(row.on ? '开着' : '关着', say), say(feature.notice.zh));
  }
  if (id === 'local_asr' && value === 'installed') return localAsrDownloadText(extras?.localAsr, say);
  if (id === 'local_asr' && value === 'not-installed')
    return localAsrValue(extras?.localAsr) === 'downloading' ? say('取消正在进行的下载。') : say('删除已下载的识别组件（之后要用语音输入得重新下载），不动聊天记录。');
  if (id === 'delete_shots_on_share_off' && value === true) return say('打开后，关掉屏幕共享或说「别看」就马上删一起看时的截图（所有角色的，找不回来）；屏幕共享现在关着的话，留着的当场删。');
  if (id === 'voice_input' && value === true) return say(extras?.voiceEngine === 'compatible' ? VOICE_INPUT_AWAY_TEXT : VOICE_INPUT_ON_TEXT);
  if (id === 'voice_call' && value === true) return say(extras?.voiceEngine === 'compatible' ? VOICE_CALL_AWAY_TEXT : VOICE_CALL_ON_TEXT);
  if (id === 'pose_sensing' && value === 'installed') return poseDownloadText(extras?.host?.pose, say);
  if (id === 'pose_sensing' && value === 'not-installed')
    return componentValue(extras?.host?.pose) === 'downloading' ? say('取消正在进行的下载。') : say('删除已下载的姿态感知组件（之后要用得重新下载），不动任何记录。');
  if (id === 'proactive_vision' && value === true) return say('屏幕共享或摄像头「发图片」开着时，她会看画面主动找话题；画面会交给你的 {0}（占用量）。随时可以关。', SLOT_AGENTS.channel.name);
  if (id === 'feed_recognition' && value === true) return say('喂食时，图会缩小后交给你的 {0} 认一下（占用量），她会说出是什么。随时可以关。', SLOT_AGENTS.channel.name);
  if (id === 'pause_talk' && value === true)
    return say('她每条回复都会多问一次你 {0} 里的 haiku（占用量，普通的一天 30～80 次）：按她的性格和此刻的心情，定说到哪停一下、要不要停下来等你接话。第一个字照样马上出来。随时可以关。', SLOT_AGENTS.channel.name);
  if (id === 'user_activity' && value === true)
    return say('打开后，应用会每秒读一次“距你上次动键盘鼠标过了多少秒”，再加上有没有锁屏、电脑有没有睡眠、她的窗口有没有拿到焦点，据此知道你是不是在专心做事，好让她安静下来做自己的事。不读你按了什么键、在哪个窗口、鼠标去了哪里；秒数不保存，也不发出去。看出来的结论（在专心做事、离开了多久）会写成一句话跟着聊天发出去，锁屏和睡眠的时间可能记在这台电脑上；屏幕共享也开着时，拿不准你方不方便，还会发一张很小的屏幕图。随时可以关。');
  if (id === 'window_places' && value === true) return say(WINDOW_PLACES_ON_TEXT);
  if (id === 'new_reactions' && value === true)
    return say('你每发一句话，你 {0} 里的 haiku 会和她的回答同时看一眼（第一个字不等它），替她从反应清单里挑 0～2 个反应，并给这句话的心情变化（占用量：每句最多一次，每天最多 {1} 次）。开着时心情调整员不再单独看你的每条消息；摸头、喂食这类事发生时，它还会带上最近几句聊天。随时可以关。', SLOT_AGENTS.channel.name, REACTION_KNOBS.callsPerDayMax);
  if (id === 'mood_judge' && value === true)
    return say('她身上发生的事照常马上起作用；过一两分钟，你 {0} 里的 haiku 会按她的性格和此刻的心情再微调一下心情数（占用量，普通的一天约 80 次，每天最多 {1} 次）。会带上最近几句聊天；不发图片和听到的原文。随时可以关。', SLOT_AGENTS.channel.name, MOOD_JUDGE_KNOBS.callsPerDayMax);
  if (id === 'wait_for_answer' && value === true)
    return say('她说完一句可以自己决定等不等你回、等多久；到时你还没回，会多用一次你的 {0}（占用量，每次等待最多一次）；另外，她每回你一句，多半会多用一次小的（haiku），用来判断等不等。随时可以关。', SLOT_AGENTS.channel.name);
  if (id === 'call_early_think' && value === true)
    return say('打电话时，你一停顿她就先想你刚说的那半句（只在用本机自带识别时起作用，声音不离开这台电脑；文字和平时一样交给你的 {0}），等你真说完才出声，出声能快一点。你接着说的话，那次就白想了：会多用一些你的用量；一通电话里老是猜早就自己停。没说出口的不会念、不会显示、不会记下来。随时可以关。', SLOT_AGENTS.channel.name);
  if (id === 'self_look' && value === true)
    return say('摄像头的「发图片」开着时，她想看你时会自己看一眼，你们聊天时她手里没有新鲜的那句话也会在后台看一眼：每看一次是一次你 {0} 里的 haiku（占用量，不限次数，最多大约每分钟一次），画面不保存，看到的那句话只在内存里留 10 分钟。不会替你打开摄像头；你说“别看”她自己会听，真不想让她看就关「发图片」。随时可以关。', SLOT_AGENTS.channel.name);
  // I-222: '' is Opus; another chat model keeps her memory and the chat page.
  if (id === 'chat_model') return say('{0}她的记忆和聊天页不变，说完这句后下一句起用新模型。', value === '' ? say('用 Opus（默认）：回答最细，也最占你的 {0} 用量。', SLOT_AGENTS.channel.name)
    : value === 'haiku' ? say('换成 Haiku：最快、最省用量。') : value === CHAT_MODEL_FOLLOW_CLAUDE_CODE ? say('跟随你 {0} 自己的默认模型（用不了 Opus 的账号选这个）。', SLOT_AGENTS.channel.program)
      : say('换成 {0}。', value === 'sonnet' ? 'Sonnet' : String(value)));
  if (id === 'voice_provider' && value === 'bailian') return say('把新角色的默认声音换成百炼：新建的角色（和还没有自己声音的角色）会用它，每读一句都用你的百炼账号付费；已有的角色用自己的声音，不变。');
  if (id === 'voice_provider' && value === 'fish')
    return say('把新角色的默认声音换成 Drama 3：新建的角色（和还没有自己声音的角色）会用它，每读一句都用你的 Fish Audio 账号按字节付费（11 月 30 日前每百万字节约 10 美元，之后约 50 美元）。默认不设每月上限，花多少由你 Fish Audio 账号里预充的余额决定；你可以在控制窗口给它设一个上限（也可以让你的 {0} 设，同样要你同意），到了就自动换成她自己的乐器声（免费；正在念的这条会念完，所以可能比上限多一点）。', SLOT_AGENTS.channel.name);
  return undefined;
}

export function settingValue(id: AgentSettingId, settings: AppSettings, cards?: SettingCards, extras?: SettingExtras): AgentSettingValue | null {
  switch (id) {
    case 'voice_provider': return paidVoice(settings);
    case 'drama3_monthly_limit': return validFishMonthlyCap(settings.tts?.fishMonthlyCapUsd); // 0 = no limit (the control window's field)
    case 'recycle_bin_days': return typeof extras?.recycleDays === 'number' ? extras.recycleDays : null;
    case 'voice_input': return typeof extras?.voiceInput === 'boolean' ? extras.voiceInput : null;
    case 'voice_call': return typeof extras?.voiceCall === 'boolean' ? extras.voiceCall : null;
    case 'local_asr': return localAsrValue(extras?.localAsr);
    case 'click_through': return settings.pet.clickThrough;
    case 'chat_model': return chatModelChoice(settings.provider?.model ?? ''); // I-222: a saved 'opus' reads as '' (both Opus)
    case 'voice_rate': return Math.round(settings.voice.rate * 100);
    case 'character_voice_rate': return ownPace(settings, cards && cardAsChosen(settings, cards, cards.activeId) as unknown as VoiceSubject, cards?.beside ? '' : undefined)?.percent ?? null;
    case 'voice_mood_influence': return Math.round(settings.voice.moodInfluence ?? 50);
    case 'voice_first_chunk': return settings.voice.firstChunk === 'comma' ? 'comma' : 'sentence';
    case 'voice_instrument_style': return cleanInstrumentPlay(settings.voice.instrumentStyle);
    case 'pause_talk': return settings.voice.pauseTalk === true;
    case 'ui_language': return extras?.host?.uiLanguage ?? null;
    case 'developer_mode': return extras?.host?.developerMode ?? null;
    case 'music_strength': return extras?.host?.music ? Math.round(extras.host.music.strength * 100) : null;
    case 'music_always_dance': return extras?.host?.music ? extras.host.music.alwaysDance : null;
    case 'proactive_vision': return extras?.host?.proactiveVision ?? null;
    case 'feed_recognition': return extras?.host?.feedRecognition ?? null;
    case 'mood_judge': return extras?.host?.moodJudge ?? null;
    case 'new_reactions': return extras?.host?.reactions ?? null;
    case 'user_activity': return extras?.host?.userActivity ?? null;
    case 'window_places': return extras?.host?.windowPlaces ?? null;
    case 'unbound_default_place': return extras?.host?.unboundDefaultPlace ?? null;
    case 'her_own_time_quota': return extras?.host?.ownTimeQuota ?? null;
    case 'her_day': return extras?.host?.herDay ?? null;
    case 'pose_sensing': return componentValue(extras?.host?.pose);
    case 'head_rhythm': return headRhythmOf(settings); // I-269: what is in force (the channel's default while nothing is chosen)
    case 'physics_hair': return extras?.host?.physics ? extras.host.physics.hair.enabled : null;
    case 'physics_chest': return extras?.host?.physics ? extras.host.physics.chest.enabled : null;
    case 'physics_quality': return extras?.host?.physics ? extras.host.physics.quality : null;
    case 'soft_layer': case 'soft_feel': case 'soft_grab': case 'soft_grab_amount': case 'soft_grab_rebound': case 'soft_puff': case 'soft_puff_amount': case 'soft_spot': case 'soft_spot_amount': case 'soft_spot_rebound': case 'soft_box': case 'soft_box_amount': case 'soft_box_breath': case 'soft_press': case 'soft_press_amount': case 'soft_eyes': case 'soft_eyes_amount': case 'soft_sway': case 'soft_sway_amount': case 'soft_sway_rebound': return softSettingValue(id, extras?.host?.physics?.deform); // 「软软的」 (2026-12-01)
    case 'slow_warm_up': {
      const active = cards?.cards.find(card => card.id === cards.activeId);
      return active ? slowWarmUpOf(active) : null;
    }
    case 'realer_emotions': {
      const active = cards?.cards.find(card => card.id === cards.activeId);
      return active ? active.realerEmotions === true : null;
    }
    case 'voice_call_hang_up': return callHangUpMinutes(settings.callHangUpMin);
    case 'proactive_talk': return proactiveTalk(settings.proactiveTalk);
    case 'self_look': return settings.selfLook !== false;
    case 'smile_eyes_on_return': return settings.smileEyesOnReturn === true; // T-956
    case 'easy_stand': return settings.easyStand !== false; // I-292
    case 'ground_shadow': return settings.groundShadow === true;
    case 'delete_shots_on_share_off': return settings.deleteShotsOnShareOff === true;
    case 'early_feature': return extras?.host?.early ? extras.host.early.rows.filter(row => row.on).map(row => row.id).join(',') || 'none' : null; // I-307
    case 'call_early_think': return settings.callEarlyThink === true; // I-257
    case 'wait_for_answer': return settings.waitForAnswer === true; // I-304
    case 'appearance': return appearancePreference(settings.appearance); // I-264
    case 'crisis_region': return crisisRegionPreference(settings.crisisRegion);
    case 'experience_journal': return settings.experienceJournal === true;
    case 'read_aloud': return settings.voice.enabled;
    case 'readout_volume': return Math.round(settings.voice.volume * 100);
    case 'pet_visible': return settings.pet.visible;
    case 'always_on_top': return settings.pet.alwaysOnTop;
    case 'follow_mouse': return settings.pet.followMouse;
    case 'breath': return Math.round(settings.pet.breath * 100);
    case 'fps': return settings.pet.fps;
  }
}

/** What it does and for how long, line by line (each line is looked up on its own). */
const realerDetail = (duration: RealerDuration): string => [...REALER_EMOTIONS_CONSENT.detail.split('\n').map(line => line && uiCopy(line)), '',
  uiCopy(REALER_EMOTIONS_CONSENT.durationLine('{0}', duration === 'forever'), uiCopy(REALER_DURATION_LABELS[duration]))].join('\n');
/** F6: the consent dialog for "更真实的情绪", the same words the card editor's dialog shows (shared/mood/realer-emotions.ts). */
export function realerEmotionsConfirmation(cards: SettingCards | null | undefined, duration?: RealerDuration): { title: string; detail: string; buttons: readonly [string, string] } {
  return realerEmotionsConfirmationFor(cards?.cards.find(card => card.id === cards.activeId)?.name, duration);
}
/** T-239: the same dialog for the card the request was made for (its name taken before the dialog). */
export function realerEmotionsConfirmationFor(cardName: string | null | undefined, duration: RealerDuration = DEFAULT_REALER_DURATION): { title: string; detail: string; buttons: readonly [string, string] } {
  return { title: uiCopy(REALER_EMOTIONS_CONSENT.message('{0}'), cardName ?? uiCopy('当前角色')), detail: realerDetail(duration),
    buttons: [uiCopy(REALER_EMOTIONS_CONSENT.decline), uiCopy(REALER_EMOTIONS_CONSENT.accept)] };
}

export function settingViews(settings: AppSettings, cards?: SettingCards, extras?: SettingExtras): AgentSettingView[] {
  return AGENT_SETTINGS.map(spec => ({ ...structuredClone(spec), value: settingValue(spec.id, settings, cards, extras) }));
}

/**
 * The row as an agent outside gets it: without what only her own chat reads (how the user may word it, when it counts, the card).
 * That was a sixth of the whole list, and over the result limit (AGENT_MAX_RESULT_BYTES) list_settings returns nothing at all.
 */
export function forAgent(view: AgentSettingView): AgentSettingView {
  const { chatWords: _words, chat: _chat, cardConsent: _card, ...rest } = view;
  return rest;
}

/**
 * A row of list_settings with nothing said twice (every added setting ran into the result limit): the usual level (reversible) is left out,
 * so are a boolean's two values (true and false; its label says what true is), and a choice is [value, name]. The tool's description says
 * so (agent-channel-catalog.json). An unusual level, and every value that may be set, stay.
 */
export function compactRow<Row extends Partial<Pick<AgentSettingView, 'tier' | 'kind'>> & { readonly choices?: readonly Named[]; readonly presets?: readonly Named[] }>(row: Row) {
  const { tier, choices, presets, ...rest } = row;
  const pairs = (list: readonly Named[]) => list.map(item => [item.value, item.label] as const);
  return { ...rest, ...(tier !== undefined && tier !== 'reversible' ? { tier } : {}),
    ...(row.kind !== 'boolean' && choices?.length ? { choices: pairs(choices) } : {}), ...(presets?.length ? { presets: pairs(presets) } : {}) };
}
type Named = { readonly value: unknown; readonly label: string };

/** I-014: the informational box shown once (not waited for) when "更真实的情绪" turned on without its dialog. */
export function realerEmotionsInformation(cards: SettingCards | null | undefined, cardName?: string, duration: RealerDuration = DEFAULT_REALER_DURATION): { title: string; detail: string } {
  const name = cardName ?? cards?.cards.find(card => card.id === cards.activeId)?.name ?? uiCopy('当前角色');
  return { title: uiCopy('已给「{0}」打开“更真实的情绪”', name), detail: realerDetail(duration) };
}

/** One word for a setting's value: 关闭 is “Off” here, not the “Close” of a button. */
const valueWord = (word: string, say: CopyText): string => say === sourceCopy ? word : uiCopyIn('设置值', word);
/** A value in words (its choice's name, a number with its unit). `say`: the dialog's language; an agent reads it as written. */
export function describe(spec: AgentSettingSpec, value: AgentSettingValue | null, say: CopyText = sourceCopy): string {
  if (value === null) return valueWord('未知', say);
  if (spec.id === 'drama3_monthly_limit' && value === 0) return say('不设上限');
  if (spec.kind === 'number') return say(`{0}${spec.unit}`, value);
  const word = spec.choices.find(choice => choice.value === value)?.label ?? AGENT_SETTING_STATE_LABELS[String(value)] ?? String(value);
  return valueWord(word, say);
}

/**
 * I-025: whether this value of the setting needs the user's consent (confirm tier). In her chat a card that shows what happens
 * (`cardConsent`) is that consent already; "更真实的情绪" keeps its own dialog there too, as before.
 */
export function settingNeedsConsent(spec: AgentSettingSpec, value: AgentSettingValue, via: 'agent' | 'chat'): boolean {
  if (!settingValueNeedsConsent(spec, value)) return false;
  return !(via === 'chat' && spec.cardConsent === true);
}

/**
 * A shorter stay in the recycle bin makes what is deleted from now on go for good sooner, so it takes the user's words and the dialog.
 * It removes nothing that is in the bin (memory-recycle-bin.ts setRetentionDays); this channel has no way to. An unknown value now is taken as shortening.
 */
export const shortensRecycleStay = (from: AgentSettingValue | null, to: AgentSettingValue): boolean => typeof from !== 'number' || (to as number) < from;
/** The dialog for a shorter stay: from, to, and what happens to what is in the bin already (numbers only). */
export function recycleShortenConfirmation(from: AgentSettingValue | null, to: number, entries: readonly { deletedAt: number }[], at: number): { title: string; detail: string } {
  const gone = entries.filter(entry => entry.deletedAt + to * 86_400_000 < at).length;
  return { title: uiCopy('{0} 请求把回收站保留天数改短为 {1} 天', SLOT_AGENTS.channel.name, to),
    detail: [uiCopy('从：{0}', typeof from === 'number' ? uiCopy('{0} 天', from) : uiCopyIn('设置值', '未知')), uiCopy('改为：{0}', uiCopy('{0} 天', to)),
      uiCopy('回收站里现在的东西照原来的日子留着，一项也不会马上删；以后删的满 {0} 天就永久删除。', to),
      ...(gone ? [uiCopy('其中 {0} 项已经超过 {1} 天。要现在就永久删掉它们，只能你自己到回收站里点「永久删除」。', gone, to)] : [])].join('\n') };
}

/** The values settingViews needs beyond AppSettings and the cards (each read on its own; a failing read is unknown). */
export function settingExtras(bridge: Pick<AgentAppBridge, 'memories' | 'perception' | 'localAsr' | 'hostSettings' | 'voiceCall'> & Partial<Pick<AgentAppBridge, 'settings'>>): SettingExtras {
  const read = <T>(work: () => T | undefined): T | null => { try { return work() ?? null; } catch { return null; } };
  return { recycleDays: read(() => bridge.memories?.days()), voiceInput: read(() => bridge.perception?.().microphone), localAsr: read(() => bridge.localAsr?.()),
    host: read(() => bridge.hostSettings?.()), voiceCall: read(() => bridge.voiceCall?.()),
    voiceEngine: read(() => bridge.settings?.().voiceInput?.engine) };
}
