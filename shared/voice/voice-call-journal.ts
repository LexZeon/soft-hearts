// 体验记录 (the experience journal): the voice-call lines of the voice part (声音), moved out of ./journal-entries.ts unchanged
// (2026-12-25, size limit). That file is the part's slice and dispatches its 'voice-call' case here; THE BOUNDARY and the rule for a new
// entry type are written there and in shared/memory/journal.ts: times, closed words and numbers, never a word of chat.
import { FIRST_CHAR_PROCESSES, FIRST_CHAR_REUSES, count, has, ms, unit, type FirstCharProcess, type FirstCharReuse, type JournalTranslate } from '../foundation/journal-fields';
import { CALL_LOOK_ANSWERS, CALL_LOOK_JUDGES, CALL_LOOK_RESULTS, CALL_LOOK_SENSES, callLookLabels, type CallLookFields } from './call-look-journal';
import { ASSISTANT_NAME } from '../foundation/assistant-name';
import { VOICE_CALL_END_REASONS } from './voice-call';
export { VOICE_CALL_END_REASONS };

/** I-091 (shared/voice/voice-call.ts): how a call started and why it ended. */
export const VOICE_CALL_VIAS = ['button', 'chat', 'channel', 'name'] as const; // 'name': she was called by name in Unbound (v1 step 3)
export const VOICE_CALL_END_BYS = ['smart-turn', 'smart-waited', 'silence'] as const;
const VOICE_CALL_END_BY_LABEL: Readonly<Record<(typeof VOICE_CALL_END_BYS)[number], string>> = Object.freeze({
  'smart-turn': '说完了吗模型判断你说完了，马上交给识别', 'smart-waited': '说完了吗模型判断你还没说完，等够了安静才算说完', silence: '按安静时长判断你说完' });
/**
 * What a held clip was, and what interrupted her (shared/behaviors/interrupt/judge.ts). I-204: new lines
 * say 'chars' (three or more recognized characters) and carry the clip's recognized characters and echo match; 'sentence' and 'command'
 * (the 2026-11-19 rule) stay readable in older lines.
 */
export const VOICE_HELD_KINDS = ['filler', 'fragment', 'echo'] as const;
export const VOICE_INTERRUPT_BYS = ['sentence', 'command', 'chars'] as const;
/** I-257: how one line thought about early ended (electron/voice/voice-call/early-think.ts). */
export const CALL_EARLY_OUTCOMES = ['used', 'spoke-on', 'changed', 'late', 'ended'] as const;
export type CallEarlyOutcome = (typeof CALL_EARLY_OUTCOMES)[number];
const CALL_EARLY_LABEL: Readonly<Record<CallEarlyOutcome, string>> = Object.freeze({
  used: '你真说完了，接着用', 'spoke-on': '你接着说了，作废', changed: '说完的和先前听到的不一样，作废', late: '太久没等到你说完，作废', ended: '通话停了，作废',
});
const VOICE_HELD_LABEL: Readonly<Record<(typeof VOICE_HELD_KINDS)[number], string>> = Object.freeze({
  filler: '只有“嗯、啊”这类语气词', fragment: '认出的字不够', echo: '是她自己正在读的话' });
const VOICE_INTERRUPT_LABEL: Readonly<Record<(typeof VOICE_INTERRUPT_BYS)[number], string>> = Object.freeze({
  sentence: '一句完整的话', command: '叫停的话，比如“等一下”', chars: '认出了够数的字' });
/** I-204: a held or interrupting clip's numbers (recognized characters 0–100000, echo match 0–1); absent when not given. */
function gateFields(v: Record<string, unknown>): { chars?: number; match?: number } {
  const chars = count(v.chars, 100_000), match = unit(v.match);
  return { ...(chars === undefined ? {} : { chars }), ...(match === undefined ? {} : { match }) };
}
/** The numbers in words: "；认出 N 个字，和她念的对得上 0.42". */
function gateWords(entry: { chars?: number; match?: number }, tr: JournalTranslate): string {
  return (entry.chars === undefined ? '' : tr('；认出 {0} 个字', String(entry.chars))) + (entry.match === undefined ? '' : tr('；和她正在念的话对得上 {0}', entry.match.toFixed(2)));
}
const VOICE_CALL_END_LABEL: Readonly<Record<(typeof VOICE_CALL_END_REASONS)[number], string>> = Object.freeze({
  user: '你挂的', silence: '很久没人说话，自动挂断', 'voice-off': '语音输入关了', asleep: '她睡着了', hidden: '桌宠不在屏幕上', quit: '应用退出',
  'controls-hidden': '控制窗口收起来了', mic: '麦克风断开了', capture: '收音出了问题', recognition: '语音识别出了问题', 'recognizer-removed': '本机语音识别移除了',
  reply: '她的回复出了问题', 'mic-missing': '没有找到麦克风', 'mic-denied': '没有麦克风权限', 'mic-busy': '麦克风被占用', 'mic-silent': '麦克风没有回应', 'mic-failed': '麦克风没能打开', 'speaker-asleep': '电脑的喇叭一直没醒', 'mic-changed': '系统默认的麦克风换了', character: '换了角色或她的设定', conversation: '开了新对话', message: '你打字发了消息', stopped: '你点了停止',
  settings: '语音或连接设置改了', reset: '恢复了默认设置', suspend: '电脑睡眠过', 'page-gone': '窗口出了问题' });

/** What a caller hands to the writer for a voice-call line (part of VoiceJournalInput). */
export type VoiceCallJournalInput =
  /**
   * I-091 像打语音电话一样和她聊天: a call started (how), ended (why, how long, turns, interruptions), one turn's timing from the
   * user's last voiced moment (ms; null when it did not happen), or her Claude process for a call turn (warm or not, first delta).
   * Numbers and closed categories only; never audio or words.
   */
  | { type: 'voice-call'; characterId: string | null; event: 'start'; via: (typeof VOICE_CALL_VIAS)[number] }
  | { type: 'voice-call'; characterId: string | null; event: 'end'; reason: (typeof VOICE_CALL_END_REASONS)[number]; seconds: number; turns: number; bargeIns: number;
      /** I-177 batch 2 ("先侧耳听，再判断"): with a cloud voice, how the clips said over her ended: she stopped (a sentence or a stop word) or went on. Counts only. */
      ducks?: { stop: number; resume: number } }
  | { type: 'voice-call'; characterId: string | null; event: 'turn'; endpointMs: number | null; handInMs: number | null; textMs: number | null;
      fillerMs: number | null; firstCharMs: number | null; firstSoundMs: number | null; soundAfterCharMs?: number | null; earlyRead?: boolean | null; bargeIn: boolean;
      /** I-099: the user's last speech frame → her first sound (her "嗯" or the reply); `vad`: that frame was found by the call's VAD. */
      endToSoundMs?: number | null; vad?: boolean;
      /** I-099/I-100: how the end was decided: the turn model said finished / it said not yet and the long silence ended it / the plain silence rule. */
      endBy?: (typeof VOICE_CALL_END_BYS)[number];
      /** I-099/I-100: the guard switched the turn model off for the rest of this call (it kept making her wait for nothing). */
      smartTurnOff?: 'guard';
      /** I-161: a segment that asked her to look: the decision, the capture and the tickets (ms; the host's own number). */
      lookMs?: number | null }
  /** 2026-12-01 (docs/claude/2026-12-01-call-cold-turns.md): `reuse`, why this call turn did or did not continue the process before it (closed words). */
  | { type: 'voice-call'; characterId: string | null; event: 'claude'; process: FirstCharProcess; firstDeltaMs: number | null; reuse?: FirstCharReuse; /** I-257: she had begun it at the user's pause. */ early?: true }
  /** I-257: one line thought about at the user's pause in a call: what became of it, how long after, how long hearing it took; `brake`: this call stops trying. */
  | { type: 'voice-call'; characterId: string | null; event: 'early'; outcome: CallEarlyOutcome; ms: number | null; hearMs: number | null; brake?: true }
  /** I-161: one segment that considered a look: by which path, which senses were on, what the judgment answered, and why no look happened. Closed words only. */
  | ({ type: 'voice-call'; characterId: string | null; event: 'look' } & CallLookFields)
  /**
   * a recognized clip that was held (did not interrupt her, was not a turn: fillers only, a fragment, her own echo, or
   * noise heard as "嗯"), whether she was speaking, and whether a call was on in that window; or a clear sentence / stop command that
   * interrupted her. A count with closed categories only; never the words.
   */
  | { type: 'voice-call'; characterId: string | null; event: 'held'; kind: (typeof VOICE_HELD_KINDS)[number]; overHer: boolean; call: boolean; chars?: number; match?: number }
  | { type: 'voice-call'; characterId: string | null; event: 'interrupt'; by: (typeof VOICE_INTERRUPT_BYS)[number]; overHer: boolean; call: boolean; chars?: number; match?: number }
  /**
   * I-197: in a call, a line said after the previous one was handed over and before her voice started was added on to it: how long
   * after (gapMs), whether that request had already been written to her process, how many characters she wrote that were never voiced
   * and so were dropped. Numbers and a flag only.
   */
  | { type: 'voice-call'; characterId: string | null; event: 'add-on'; gapMs: number | null; written: boolean; dropped: number };

/** The fixed reason of a voice-call line. */
export function voiceCallReason(entry: VoiceCallJournalInput): string {
  return entry.event === 'start' ? '开始了一通电话' : entry.event === 'end' ? '一通电话挂断了' : entry.event === 'turn' ? '电话里这一轮的时间'
    : entry.event === 'held' ? '听到一段话，没打断她、也没当成你说的' : entry.event === 'interrupt' ? '你说了一句话，打断了她' : entry.event === 'look' ? '这一句话里要不要看画面'
    : entry.event === 'early' ? '你停顿时她先想的一句' : entry.event === 'add-on' ? '她还没出声，你补的一句接到了上一句后面' : '电话里这一轮她的进程';
}

/** A voice-call line, field by field from closed sets; null when anything does not fit. */
export function buildVoiceCallEntry(characterId: string | null, v: Record<string, unknown>): VoiceCallJournalInput | null {
  const type = 'voice-call' as const;
  if (v.event === 'start') { if (!has(VOICE_CALL_VIAS, v.via)) return null; return { type, characterId, event: 'start', via: v.via }; }
  if (v.event === 'end') {
    const seconds = count(v.seconds, 7 * 86_400), turns = count(v.turns, 100_000), bargeIns = count(v.bargeIns, 100_000);
    if (!has(VOICE_CALL_END_REASONS, v.reason) || seconds === undefined || turns === undefined || bargeIns === undefined) return null;
    const d = v.ducks && typeof v.ducks === 'object' ? v.ducks as Record<string, unknown> : null, stop = d ? count(d.stop, 100_000) : undefined, resume = d ? count(d.resume, 100_000) : undefined;
    return { type, characterId, event: 'end', reason: v.reason, seconds, turns, bargeIns, ...(stop !== undefined && resume !== undefined && stop + resume > 0 ? { ducks: { stop, resume } } : {}) };
  }
  if (v.event === 'turn') {
    return { type, characterId, event: 'turn', endpointMs: ms(v.endpointMs), handInMs: ms(v.handInMs), textMs: ms(v.textMs), fillerMs: ms(v.fillerMs),
      firstCharMs: ms(v.firstCharMs), firstSoundMs: ms(v.firstSoundMs), soundAfterCharMs: ms(v.soundAfterCharMs), earlyRead: typeof v.earlyRead === 'boolean' ? v.earlyRead : null, bargeIn: v.bargeIn === true,
      endToSoundMs: ms(v.endToSoundMs), vad: v.vad === true, ...(has(VOICE_CALL_END_BYS, v.endBy) ? { endBy: v.endBy } : {}), ...(v.smartTurnOff === 'guard' ? { smartTurnOff: 'guard' as const } : {}),
      ...(ms(v.lookMs) === null ? {} : { lookMs: ms(v.lookMs) }) };
  }
  if (v.event === 'held') { if (!has(VOICE_HELD_KINDS, v.kind)) return null; return { type, characterId, event: 'held', kind: v.kind, overHer: v.overHer === true, call: v.call === true, ...gateFields(v) }; }
  if (v.event === 'interrupt') { if (!has(VOICE_INTERRUPT_BYS, v.by)) return null; return { type, characterId, event: 'interrupt', by: v.by, overHer: v.overHer === true, call: v.call === true, ...gateFields(v) }; }
  if (v.event === 'add-on') { const dropped = count(v.dropped, 100_000); if (dropped === undefined) return null; return { type, characterId, event: 'add-on', gapMs: ms(v.gapMs), written: v.written === true, dropped }; }
  if (v.event === 'claude') { if (!has(FIRST_CHAR_PROCESSES, v.process)) return null; return { type, characterId, event: 'claude', process: v.process, firstDeltaMs: ms(v.firstDeltaMs), ...(has(FIRST_CHAR_REUSES, v.reuse) ? { reuse: v.reuse } : {}), ...(v.early === true ? { early: true as const } : {}) }; }
  if (v.event === 'early') { if (!has(CALL_EARLY_OUTCOMES, v.outcome)) return null; return { type, characterId, event: 'early', outcome: v.outcome, ms: ms(v.ms), hearMs: ms(v.hearMs), ...(v.brake === true ? { brake: true as const } : {}) }; }
  if (v.event === 'look') {
    if (!has(CALL_LOOK_SENSES, v.rules) || !has(CALL_LOOK_JUDGES, v.judge) || !has(CALL_LOOK_ANSWERS, v.answer) || !has(CALL_LOOK_RESULTS, v.result)) return null;
    return { type, characterId, event: 'look', call: v.call === true, ...(v.chat === true ? { chat: true } : {}), rules: v.rules, judge: v.judge, answer: v.answer, camera: v.camera === true, screen: v.screen === true, result: v.result };
  }
  return null;
}

/** One plain line for a voice-call entry. */
export function describeVoiceCallEntry(entry: VoiceCallJournalInput, reason: string, tr: JournalTranslate): string {
  let body: string;
  const sec = (n: number | null) => n === null ? tr('没有') : tr('{0} 秒', (n / 1000).toFixed(2));
  if (entry.event === 'start') body = tr('{0}（{1}）', reason, tr(entry.via === 'button' ? '点了通话按钮' : entry.via === 'chat' ? '在聊天里说的' : `你的 ${ASSISTANT_NAME} 替你开的，你在弹窗里允许了`));
  else if (entry.event === 'end') body = tr('{0}（{1}，打了 {2} 秒，{3} 轮，打断她 {4} 次）', reason, tr(VOICE_CALL_END_LABEL[entry.reason]), String(entry.seconds), String(entry.turns), String(entry.bargeIns))
    + (entry.ducks ? tr('；你开口时她先放低声音 {0} 次：停下听你 {1} 次、接着说 {2} 次', String(entry.ducks.stop + entry.ducks.resume), String(entry.ducks.stop), String(entry.ducks.resume)) : ''); // I-177 batch 2
  else if (entry.event === 'turn') body = tr('{0}：从你最后一个字的声音算起，判断说完 {1}、交给识别 {2}、出字 {3}、她先"嗯" {4}、回复第一个字 {5}、第一个声音 {6}{7}{8}{9}{10}', reason,
    sec(entry.endpointMs), sec(entry.handInMs), sec(entry.textMs), sec(entry.fillerMs), sec(entry.firstCharMs), sec(entry.firstSoundMs),
    entry.soundAfterCharMs == null ? '' : tr('（写出第一个字后 {0} 秒开口，{1}）', (entry.soundAfterCharMs / 1000).toFixed(2), entry.earlyRead ? tr('开口时整条回复还没写完') : tr('开口时整条回复已写完')),
    entry.endToSoundMs === undefined ? '' : tr('；你说完到她出声共 {0}（{1}）', sec(entry.endToSoundMs), tr(entry.vad ? '语音检测判断你说完' : '按音量判断你说完')),
    entry.endBy ? tr('；{0}', tr(VOICE_CALL_END_BY_LABEL[entry.endBy])) + (entry.smartTurnOff ? tr('（说完了吗模型这通电话已关掉：老让她白等）') : '') : '',
    entry.bargeIn ? tr('；这一轮是你打断她开始的') : '') + (entry.lookMs == null ? '' : tr('；请她看画面，截图附图用了 {0}', sec(entry.lookMs)));
  else if (entry.event === 'held') body = tr('{0}（{1}；{2}）', reason, tr(VOICE_HELD_LABEL[entry.kind]), tr(entry.overHer ? '她正在说话' : '她没在说话') + (entry.call ? tr('，通话中') : '') + gateWords(entry, tr));
  else if (entry.event === 'interrupt') body = tr('{0}（{1}）', reason, tr(VOICE_INTERRUPT_LABEL[entry.by]) + (entry.overHer ? tr('，她正在说话') : '') + (entry.call ? tr('，通话中') : '') + gateWords(entry, tr));
  else if (entry.event === 'look') { const w = callLookLabels(entry); body = tr('{0}（{1}；开着：{2}；句式规则要看：{3}；语义判断：{4}，答：{5}；结果：{6}）', reason, tr(entry.chat ? '一条消息（打字或语音转文字）' : entry.call ? '通话中' : '语音输入'), tr(w.on), tr(w.rules), tr(w.judge), tr(w.answer), tr(w.result)); }
  else if (entry.event === 'add-on') body = tr('{0}（隔了 {1}；{2}；没念出来就丢掉的字：{3}）', reason, sec(entry.gapMs),
    tr(entry.written ? '上一句已经交给她的进程：停下那一轮，两句一起回' : '上一句还没交给她的进程，并成同一条'), String(entry.dropped));
  else if (entry.event === 'early') body = tr('{0}：{1}（听清用了 {2}，留了 {3}）', reason, tr(CALL_EARLY_LABEL[entry.outcome]), sec(entry.hearMs), sec(entry.ms)) + (entry.brake ? tr('；总是猜早，这通电话不再提前想') : '');
  else body = tr('{0}：{1}，第一个字 {2}', reason, tr(entry.process === 'warm' ? '进程热着' : entry.process === 'prewarmed' ? '提前待命的新进程' : '临时新开的进程'), sec(entry.firstDeltaMs))
    + (entry.reuse === undefined || entry.reuse === 'warm' ? '' : tr('；没接上：{0}', entry.reuse)) // 2026-12-01: why a new process
    + (entry.early ? tr('；你停顿时已经先想了') : '');
  return body;
}
