// 主动's wiring, I-188 她认出的时刻 (electron/initiative/moments/): what the moments read from the rest of the app and where they report.
// wireInitiative calls wireInitiativeMoments once, after the inner loop exists (the moments use its sleep reading and rest-reminder
// night). The 1-second clock ticks `innerLoopHost.moments` (electron/wiring/clock-wiring.ts); the cue chain's opening step asks `moments.claims`; the chat
// turn hands the user's message to `momentsChatTurn` (reminders, and with the switch on her own alarms, I-195) and her finished reply's alarm markers to
// `momentsReplyDone`; the note kept about her reply asks and tells her wait through `waitNotePort` (I-304). No module-level side effects: nothing here runs on import.
import path from 'node:path';
import { innerLoopNightKey, isSaidWordsRequest, type SaidWordsRequest } from '../../shared/initiative';
import { describeTrigger, parseAlarmCancel } from '../../shared/behaviors/alarms/prompt';
import { ALARM_GREY_LINE, type HerAlarmsRequest, type HerAlarmsView } from '../../shared/behaviors/alarms/interface';
import { type EarUndoRequest } from '../../shared/foundation/reminder-ear-view';
import { type RepeatRemindersRequest } from '../../shared/behaviors/moments/reminder-repeat-view';
import { isCardMilestoneRequest, isObjectNoteRequest, type CardMilestoneRequest, type ObjectNoteRequest } from '../../shared/cards';
import { cardMilestoneCall } from './card-milestone-call-wiring';
import { cardObjectNoteCall } from './card-objects-call-wiring';
import { isSecretSignalsRequest, type SecretSignalsRequest } from '../../shared/mood';
import { secretSignals, secretSignalsCall, wireSecretSignal } from './secret-signal-wiring';
import { saidTurn, saidWordsCall, takeSaid, type SaidTurn } from './said-words-wiring'; // I-309
import { seriousNow, AlarmStore, AlarmSwitch, RepeatReminders, callNotTakenLine, HerAlarms, MomentHost, MomentStateStore, StageAlarms, UserAnswering, WaitForAnswer, stillSounding, waitSwitchOn, type StageCompany, type StageFollowUp } from '../initiative';
import { asrTask, faceCheck, readingInputSpeech, userActivity, userInputUntil, watchContinuity, watchTogether } from './senses-wiring';
import { screenActivityNow } from './senses-look-wiring';
import { closeCutNotice, unbound } from './unbound-wiring';
import { boxTypingNow } from './touch-room-wiring';
import { byEarAnswered, byEarHeard, byEarDeaf, byEarSpoken, byEarUndo, byEarUndoChanged, byEarUndoKept, wireByEar, type EarTurn } from './reminder-ear-wiring'; // I-317
import { orUnheard } from '../initiative/moments/by-ear/words';
import { userProfiles } from './memory-wiring';
import { halfGesture } from './half-gesture-handle-wiring'; // 半个暗号: a return her hand meets is wordless
import { voiceCallOn } from './voice-cleanup-wiring';
import type { InitiativeNeeds } from './initiative-wiring';
import type { PartIpc } from './ipc-wiring';
import type { SpeakOnlyWaitPort } from '../brain';
import { respondedSince } from '../mood';
import { voiceSpeakerFor } from '../senses';
import { VISITOR_CANCEL_LINE } from '../../shared/senses';
import { innerLoopHost } from './initiative-inner-loop-wiring';
import { poseUses, poseUsesChatTurn } from './senses-pose-uses-wiring';
import { herFolder } from './initiative-together-wiring';
import { assertShownPage, readGone, userProfileManagement } from './memory-wiring';
import { bindEarlyMoments } from './early-features-wiring';
import { fullscreenMomentReading } from '../../shared/behaviors/moments/recognise';

/** The moments host (null until wireInitiativeMoments ran). Read by the clock, the cue chain and the chat turn. */
export let moments: MomentHost | null = null;
/** I-195: her own alarms (null until wireInitiativeMoments ran) and the switch on the user profile page (default off). */
export let herAlarms: HerAlarms | null = null;
/** Whose alarms the page shows (null: nobody can say). */
let onStage: () => string | null = () => null;
let alarmSwitch: AlarmSwitch | null = null;
/** I-304: she waits for the user's answer (null until wireInitiativeMoments ran; the switch is AppSettings.waitForAnswer, default off). */
export let waits: WaitForAnswer | null = null;
let stageFollowUp: ((id: string, facts: string, signal: AbortSignal, clear: () => boolean) => Promise<StageFollowUp>) | null = null;
/** Someone else on the full-screen stage says her one line (electron/wiring/brain-stage-chat-wiring.ts hands it over). */
export function setStageFollowUp(speak: typeof stageFollowUp): void { stageFollowUp = speak; }
let stageCompany: StageCompany | null = null;
/** Who is on the full-screen stage, and one of them saying her own alarm there (brain-stage-chat-wiring.ts hands it over). */
export function setStageAlarms(company: StageCompany): void { stageCompany = company; }
let stageAlarms: StageAlarms | null = null;
/** The user began a turn (typed, said, in a call), with anyone. `visitor`: someone else at the computer said it (nobody is waited for then either). */
export function userTurnBegan(at: number, id?: string, visitor = false, to?: string): void { try { waits?.userTurn(at, id, visitor, to); stageAlarms?.userTurn(); } catch { /* the turn goes on */ } }
/** The private note about each of her replies (brain-wiring.ts): the field that says whether she hopes for an answer. Read at each turn: before the unit is up, or with the switch off, it is not asked. */
export const waitNotePort: SpeakOnlyWaitPort = { field: () => waits?.field() ?? null, said: (turn, value) => { waits?.take(turn.characterId, turn.id, value, turn.userText); } };
/** A window painted the last character of her finished reply. */
export function replyShown(id: string): void { try { waits?.shown(id); } catch { /* display only */ } }

const localMinute = (wallMs: number): number => { const d = new Date(wallMs); return d.getHours() * 60 + d.getMinutes(); };

/** wireInitiative calls this once, after wireInitiativeInnerLoop. */
export function wireInitiativeMoments(needs: InitiativeNeeds): void {
  const dir = () => needs.store ? needs.store.directory : null;
  const clock = () => needs.companion?.mood.clock() ?? Date.now(); // her mood's: reading it is what notices a moved clock (MomentHost.clockMoved)
  const reminders = new AlarmStore(() => { const d = dir(); return d ? path.join(d, 'reminders.json') : null; }); // the user's reminders and her own alarms: one file, kept apart inside
  const repeats = new RepeatReminders(() => { const d = dir(); return d ? path.join(d, 'reminder-repeats.json') : null; }, () => reminders, undefined, undefined, undefined,
    id => { if (!needs.characterCards) return true; try { needs.characterCards.getCard(id); return true; } catch { return false; } }); // I-317
  // The test hook (the real-chat acceptance's throw-away profile): SOFT_HEARTS_HER_ALARMS=1 turns the switch on for that run; it never turns it off and writes nothing.
  alarmSwitch = new AlarmSwitch(() => { const d = dir(); return d ? path.join(d, 'her-alarms.json') : null; }, undefined, () => process.env.SOFT_HEARTS_HER_ALARMS === '1');
  onStage = () => needs.companion?.mood.get().characterId ?? null;
  herAlarms = new HerAlarms({ clock, store: reminders, characterId: onStage, on: () => alarmSwitch?.on === true,
    stage: () => stageCompany?.ids() ?? [],
    journal: row => { needs.appJournal.record({ type: 'moment', ...row }); },
    compare: row => { needs.appJournal.record({ type: 'cancel-compare', ...row }); } });
  // 「让她自己决定做什么」 holds everything of her own, not the reminder the user set; 「暂停自动表现」 holds both.
  const expressive = () => !!needs.store && !!needs.companion && needs.companion.mood.get().expressions;
  const enabled = () => expressive() && needs.store!.current.innerLoop !== false;
  const typing = () => Date.now() < userInputUntil || [...needs.pending.values()].some(task => task.kind === 'chat');
  const answering = new UserAnswering({ typing, boxTyping: () => boxTypingNow(), speaking: () => readingInputSpeech, recognising: () => !!asrTask || needs.foregroundAsr.foregroundBusy });
  waits = new WaitForAnswer({
    clock,
    answering: () => answering.now(),
    on: () => waitSwitchOn({ speaksByHerself: enabled(), waitForAnswer: needs.store?.current.waitForAnswer }),
    characterId: () => needs.companion?.mood.get().characterId ?? null,
    conversation: owner => needs.companion?.conversationOf(owner) ?? null,
    call: () => voiceCallOn(),
    sounding: () => stillSounding({ replyBusy: needs.replySpeechBusy(), playing: needs.speechPlaybackActivity.busy, unread: needs.journalExtras?.readingLedger?.waiting }),
    presence: () => userActivity?.presence() ?? null,
    quiet: () => innerLoopHost.loop.quietNow().quiet,
    contacts: owner => owner === needs.companion?.mood.get().characterId ? [...needs.companion.mood.recentContacts(), ...(needs.touchBrain?.pokesAndPulls(owner) ?? [])] : [],
    respondedSince: (owner, at) => respondedSince(needs.companion?.mood, owner, at, true),
    unanswered: (owner, key) => { needs.companion?.mood.moments.note('spoke-unanswered', owner, key); },
    speakOnStage: (owner, facts, signal, clear) => stageFollowUp ? stageFollowUp(owner, facts, signal, clear) : Promise.resolve('not-shown'),
    journal: row => { needs.appJournal.record({ type: 'moment', ...row }); },
  });
  stageAlarms = new StageAlarms(herAlarms, StageAlarms.company(() => stageCompany));
  moments = new MomentHost({
    clock,
    characterId: () => needs.companion?.mood.get().characterId ?? null,
    deskName: () => needs.characterCards?.getActive().name ?? null,
    nameOf: id => needs.characterCards?.getCard(id).name ?? null,
    heldWaiting: id => innerLoopHost.opening?.held.peek(clock())?.characterId === id,
    visitor: () => !!voiceSpeakerFor(faceCheck), // I-135: only the check that is already on; no camera is opened for it
    localMinute,
    enabled,
    remindersEnabled: expressive,
    serious: () => seriousNow(needs.companion?.mood), // I-313
    typing,
    call: () => voiceCallOn(),
    asleep: () => innerLoopHost.loop.asleep(),
    visible: () => needs.herOnScreen(),
    presence: () => userActivity?.presence() ?? null,
    idleSeconds: () => userActivity?.idleSeconds() ?? null,
    lastInteractionAt: () => needs.companion?.mood.get().snapshot.lastInteractionAt ?? null,
    nightKey: now => innerLoopNightKey(now, localMinute(now)),
    restUsed: night => innerLoopHost.reminders?.used(night) ?? false,
    state: new MomentStateStore(() => { const d = dir(); return d ? path.join(d, 'moments-state.json') : null; }),
    reminders,
    repeats,
    alarms: herAlarms,
    stageAlarms,
    waits,
    english: () => needs.characterCards?.getActive().language === 'en',
    compare: row => { needs.appJournal.record({ type: 'cancel-compare', ...row }); }, // I-309: numbers only
    closeMoments: () => needs.companion?.mood.moments.recent ?? [], // her kisses and hugs (I-195: an alarm may wait for one)
    // A reminder she promised: only the hard state (promiseAttention); every other moment: the welcome rules (interval, hourly cap).
    askSpeech: mode => !!needs.companion && !(mode !== 'promise' && typeof halfGesture !== 'undefined' && halfGesture.met()) && (mode === 'promise' ? needs.companion.mood.promiseAttention() : needs.companion.mood.welcomeAttention()),
    watching: () => watchTogether?.session.watchingNow() === true,
    screen: id => watchTogether?.session.screenEvent(id) ?? null,
    filmPlaying: id => screenActivityNow() === 'video' && watchTogether?.session.playing(id) === true, // both already read here: no look, no model call
    unbound: () => fullscreenMomentReading(unbound?.view()),
    drowsy: () => { const phase = needs.companion?.mood.get().fatigue?.phase; return phase === 'drowsy' || phase === 'falling-asleep'; },
    pose: now => poseUses?.moment(now) ?? null, // I-189: slumped / close, staring, sitting long (local pose only), information through the same gate
    closeCut: closeCutNotice(), // I-203: a kiss / hug of her reply was interrupted: one immediate turn with the facts (no cooldown: not autonomous)
    // I-247: a folder of her own (electron/initiative/her-folder/own.ts): the ask once a day until she asked, the user's tap once.
    ownFolder: { ask: (id, now) => herFolder?.own.askMoment(id, now) ?? null, reply: id => herFolder?.own.replyMoment(id) ?? null, live: (kind, id) => herFolder?.own.live(kind, id) ?? false,
      ended: (kind, id, outcome, why, said) => { herFolder?.own.ended(kind, id, outcome, why, said); } },
    journal: row => { needs.appJournal.record({ type: 'moment', ...row }); },
  });
  wireByEar({ noLine: sender => !!needs.pet && !needs.pet.isDestroyed() && sender === needs.pet.webContents.id, host: moments, reminders, repeats, // I-317: 提醒让小模型来听 (nothing with the switch off) // no-pet-ok: the companion window's existing name
    characterId: () => needs.companion?.mood.get().characterId ?? null, recording: () => !!userProfiles?.view().enabled,
    danger: () => needs.safety.pressing() || needs.safety.yielding() !== null, claude: () => needs.store?.current.provider.kind === 'claude',
    chatBusy: () => [...needs.pending.values()].some(task => task.kind === 'chat'), herAlarms: () => !!herAlarms?.list().items.length,
    onTurnsRemoved: listener => { needs.companion?.memory.onTurnsRemoved((_scope, turns) => listener(new Set(turns))); } });
  wireSecretSignal(needs); // 只有你们懂的暗号 (default off)
  bindEarlyMoments(alarmSwitch, enabled); // I-307
  innerLoopHost.moments = moments; // the 1-second clock ticks it through the inner loop's host (electron/wiring/clock-wiring.ts reads only what it is handed)
}

/**
 * The chat turn's private lines (electron/wiring/brain-chat-wiring.ts): the reminder line ("提醒我…" noted, "不用提醒了" cancelled), then with the
 * switch on her alarms' lines (the marker sentence, her list, a woken one, a cancel), then the local pose lines (I-189: a nod answer's note,
 * "画面里好像还有一个人", sitting numbers when asked, a reading that ended unheard). '' when there is nothing. The words that take her alarms away
 * are not also read as taking the user's reminder away (moments/host.ts chatTurn).
 */
export function momentsChatTurn(text: unknown, owner: string | null = null, startedAt?: number | null, turn?: SaidTurn, ear?: EarTurn | null): string {
  let reminder = '', alarm = '', wait = '';
  try { const old = () => moments?.chatTurn(text, false, owner) ?? ''; reminder = ear?.line ?? moments?.remind?.turn(owner, old) ?? old(); } catch { reminder = ''; } // I-309: the old way, with the reminders' list beside it; I-317: unless the small model has the sentence
  if (ear?.owed) reminder = [ear.owed, reminder].filter(Boolean).join('\n');
  try { alarm = herAlarms?.chatTurn(text, owner, turn?.id) ?? ''; } catch { alarm = ''; }
  reminder = orUnheard(reminder, alarm, ear?.unheard); // I-317: a stop that did not get through, and nothing else acted: she is told so
  if (!reminder && !alarm) reminder = byEarDeaf(text, owner); // I-317: 「允许记录」 off
  try { wait = waits?.chatTurn(owner, startedAt) ?? ''; } catch { wait = ''; } // I-304: '' with the switch off
  let watch = ''; try { watch = watchContinuity?.takeNotes(owner) ?? ''; } catch { watch = ''; } // 2026-11-24 (续): 一起看 paused / resumed / a lost share nobody could be told at once: facts, once
  let signal = ''; try { signal = secretSignals?.chatTurn(owner) ?? ''; } catch { signal = ''; } // 暗号: '' with the switch off, and for anyone else on the stage
  return [reminder, alarm, wait, signal, turn?.scope ? saidTurn(turn.scope.characterId, turn) : '', poseUsesChatTurn(text, owner), watch].filter(Boolean).join('\n\n');
}

/**
 * Someone other than the user has this turn: their lines are not asked for, and her reply to it does not count as having told an earlier one's. A new
 * reminder in `text` is still noted, and the line about it is the one thing returned: it says only what was just said.
 */
export function momentsNotTold(text?: unknown): string {
  try { secretSignals?.notTold(); } catch { /* nothing kept */ }
  try {
    const line = moments?.chatTurn(text, true) ?? ''; // a new reminder in the same words is noted all the same
    return parseAlarmCancel(text) === null || line.includes(VISITOR_CANCEL_LINE) ? line : VISITOR_CANCEL_LINE + line; // "取消你的闹钟": hers stay too
  } catch { return ''; }
}

/** Her archive took the user's spoken words (`said`: all of this utterance so far): a reminder they ask for is noted, one they take away is cancelled. Someone else's do neither. */
export function spokenWordsTaken(id: string, said: string, visitor: boolean): void {
  const other = visitor || !!voiceSpeakerFor(faceCheck);
  // I-317: the small model reads it, unless the app already acted on an earlier part of these words.
  if (!other && typeof byEarHeard === 'function' && !moments?.spoken.acted(id) && byEarHeard(id, said)) return;
  moments?.spoken.take(id, said, other);
}
/** The same words, told to her as someone else's: what they did not do ('' when they were the user's a moment ago and did something: she hears it with the user's next words). */
export function spokenNotTaken(said: string, id?: string): string { return id && moments?.spoken.acted(id) ? '' : callNotTakenLine(said, Date.now()); }

/**
 * A spoken turn's lines (a call, push-to-talk): what can be agreed out loud as in typing, and what the user said that she keeps (I-309). '' while those are
 * off, and what the app noted or cancelled by these words (`spokenWordsTaken` did it, when her archive took them); null when someone else is speaking (nothing is agreed, nothing of the user's is read).
 * `turn` has no scope for words in no archive yet (a line thought ahead at the user's pause).
 */
export function momentsSpokenTurn(turn?: Partial<SaidTurn> & { readonly id: string; readonly owner: string | null; readonly said?: string }): string | null {
  if (voiceSpeakerFor(faceCheck)) { momentsNotTold(); return null; }
  let signal = ''; try { signal = secretSignals?.chatTurn() ?? ''; } catch { signal = ''; }
  let reminder = ''; try { reminder = turn?.said ? moments?.spoken.line(turn.id) ?? '' : ''; } catch { reminder = ''; }
  if (turn && typeof byEarSpoken === 'function') reminder = [reminder, byEarSpoken(turn.id, turn.said, !!reminder, turn.owner)].filter(Boolean).join('\n'); // I-317
  return [reminder, signal, turn?.owner ? saidTurn(turn.owner, turn) : ''].filter(Boolean).join('\n\n');
}

/**
 * Her completed reply's alarm markers (the speech-beats filter already took them out of her text): read, kept, and the chat's grey line when she set one
 * (the line only, never what she wrote). `owner`: whose reply it is, as for momentsChatTurn; `turn`: the user's turn it answers. `listed` false: a spoken reply, which was shown no list. Null when nothing was set (including the switch off: the markers are simply dropped).
 */
export function momentsReplyDone(markers: readonly string[] | undefined, owner: string | null = null, turn?: SaidTurn, listed = true): string | null {
  try { if (listed) moments?.remind?.reply(markers, owner); else if (turn) moments?.spoken?.told(turn.id); } catch { /* only a comparison */ }
  if (turn && typeof byEarAnswered === 'function') byEarAnswered(turn.id); // the typeof guards keep tests that lift parts of this file working // I-309: nothing is cancelled by it
  if (turn?.scope) takeSaid(markers, { owner: turn.scope.characterId, turnId: turn.id, scope: turn.scope }); // I-309: what the user said on this turn, kept by the one who answered
  let signal: string | null = null; try { signal = secretSignals?.takeMarkers(markers, owner) ?? null; } catch { signal = null; } // 暗号: kept, and said so under the reply
  try { return [herAlarms?.takeMarkers(markers, owner, listed, turn?.id) ? ALARM_GREY_LINE : '', signal ?? ''].filter(Boolean).join('\n') || null; } catch { return signal; }
}

/** The user profile page's call (the control window only): the switch and her waiting alarms; the switch is the user's own click. */
export function registerHerAlarms(ipc: PartIpc): void {
  const view = (): HerAlarmsView => {
    const now = Date.now(), list = herAlarms?.list() ?? { on: false, items: [] };
    return { on: list.on, items: list.items.map(item => ({ id: item.id, when: describeTrigger(item, now, '你'), note: item.note })),
      // I-317: the user's repeating reminders ride along (their list stands under hers).
      // and the one-off ones, in the same section.
      repeats: { items: moments?.repeats?.page(now) ?? [], once: moments?.once?.list() ?? [] } };
  };
  ipc.host('herAlarms', async (request: HerAlarmsRequest | RepeatRemindersRequest | EarUndoRequest | CardMilestoneRequest | ObjectNoteRequest | SecretSignalsRequest | SaidWordsRequest) => {
    if (!request || typeof request !== 'object') throw new Error('Invalid request.');
    if (isSecretSignalsRequest(request)) return { ...view(), secretSignals: await secretSignalsCall(request) }; // 暗号: the same page, the same channel (the preload may not grow)
    if (isSaidWordsRequest(request)) return { ...view(), saidWords: await saidWordsCall(request, { assertShown: assertShownPage, settled: () => userProfileManagement?.settled() }) }; // I-309: what she keeps of the user's words
    if (isObjectNoteRequest(request)) return { ...view(), objectNote: await cardObjectNoteCall(request) }; // I-208: the archive page edits or deletes one of her margin notes (same channel: the preload may not grow)
    if (isCardMilestoneRequest(request)) return { ...view(), milestone: await cardMilestoneCall(request) }; // I-207: the same page, the same channel (the preload may not grow)
    if (request.action === 'switch') { if (typeof request.on !== 'boolean') throw new Error('Invalid request.'); await alarmSwitch?.set(request.on); }
    else if (request.action === 'cancel') { if (typeof request.id !== 'string' || !request.id) throw new Error('Invalid request.'); assertShownPage(request.page); herAlarms?.cancel(request.id); readGone(onStage()); } // her turns listed it: it leaves her chat process too
    else if (request.action === 'repeat-stop') { if (typeof request.id !== 'string' || !request.id) throw new Error('Invalid request.'); assertShownPage(request.page); if (moments?.repeats?.stopAll(request.id, Date.now())) readGone(onStage()); } // I-317
    else if (request.action === 'once-stop' || request.action === 'once-restore') { if (typeof request.id !== 'string' || !request.id) throw new Error('Invalid request.'); assertShownPage(request.page); const answer = request.action === 'once-stop' ? moments?.once.stop(request.id, Date.now()) : moments?.once.restore(request.id, Date.now()); if (answer === 'stopped' || answer === 'back') readGone(onStage()); const now = view(); return { ...now, repeats: { ...now.repeats, answer } }; }
    else if (request.action === 'ear-undo') { if (typeof request.token !== 'string' || !request.token) throw new Error('Invalid request.'); if (!byEarUndo(request.token)) return { ...view(), earUndone: false, earChanged: byEarUndoChanged() }; readGone(onStage()); return { ...view(), earUndone: true, earKept: byEarUndoKept() }; } // I-317
    else if (request.action === 'repeat-unskip') { if (typeof request.id !== 'string' || !request.id || typeof request.day !== 'string') throw new Error('Invalid request.'); assertShownPage(request.page); if (moments?.repeats?.unskipAll(request.id, request.day, Date.now())) readGone(onStage()); }
    else if (request.action === 'repeat-restore') { if (typeof request.id !== 'string' || !request.id) throw new Error('Invalid request.'); assertShownPage(request.page); if (moments?.repeats?.restoreAll(request.id, Date.now())) readGone(onStage()); }
    else if (request.action !== 'view') throw new Error('Invalid request.');
    else await userProfileManagement?.settled();
    return view();
  });
}
