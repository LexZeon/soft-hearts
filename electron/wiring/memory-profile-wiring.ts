// 记忆's wiring, what she remembers about the user (split from electron/wiring/memory-wiring.ts,
// docs/claude/2026-11-17-split-initiative-memory-wiring.md): the profile and her diary, her look-backs (I-088), her note (I-134), the
// thing that moved her most (I-139 A3), the plans she remembers (P-001), her chat notes (I-021) and recall by meaning (I-111), made by the
// ready-chain step startMemory (top-level, so the wiring golden reads its statements in place); whether a user message may go into the
// profile (currentProfileMessage, acceptProfileMessage). The statements are the ones memory-wiring.ts had. The state is re-exported
// by memory-wiring.ts (live bindings electron/main.ts and the other parts read). wireMemory hands this file its needs first.
// No module-level side effects: nothing here runs on import.
import path from 'node:path';
import { createDiaryCalls, DiaryWriter, generateDiaryWithClaude, MemoryNotes, PROFILE_PAGE_CHANGED, ProfileUpcomingBook, UpcomingHost, UpcomingStore, UserProfileContext, UserProfileManagement, UserProfileStore,
  userProfileScopeId, type PeriodReviewWriter, type UserProfileAcceptance } from '../memory';
import { createHerNote, type HerNoteHost } from '../memory/her-note/wiring';
import { createMovingMemory, type MovingMemoryHost } from '../memory/moving-memory/wiring';
import { createPeriodReviewWriter, createReviewStore, reviewRecallSource } from '../memory/period-review/wiring';
import { createSemanticOrNull, type SemanticParts } from '../memory/memory-semantic/electron-wiring';
import { writerCharacter } from '../memory/writer-character';
import { diaryClearedRegistry, diaryWasCleared, eraseWithList, keptUnreadRegistry, noteRecording, recordingWentOff } from '../memory/privacy-wiring';
import { RecordingClears } from '../memory/recording-clears';
import { recordingAllowed } from '../memory/recording-allowed';
import { claudeCallsInFlight, chatAvailability } from '../brain';
import { noteLineWithClaude, quickLineWithClaude, withoutHandsPromises } from '../initiative';
import { SYSTEM_FATIGUE_CLOCK } from '../mood';
import { memoryProviderScope } from '../foundation/memory-provider-scope';
import { getPromptSwitches } from '../../shared/brain';
import { cardLanguageOf } from '../../shared/cards';
import type { UserProfileExpected } from '../../shared/memory';
import type { SettingsStore } from '../settings';
import type { CompanionService } from '../brain';
import { broadcast } from './shell-wiring';
import { asrTask, userInputUntil, watchTogether } from './senses-wiring';
import { privacyStores } from './memory-recycle-wiring';
import { startUnit, startUnitSync } from './parts-wiring';
import { herDayDiary, startHerDay } from './memory-her-day-wiring';
import type { MemoryNeeds } from './memory-wiring';
import { saidTimes } from '../memory/upcoming/said-at';

// ---- state other parts read (re-exported by memory-wiring.ts; live bindings electron/main.ts imports) ----
export let userProfiles: UserProfileStore | undefined;
/** What is kept under 「允许记录」 may be read now; 感知 asks it for the voiceprint, and is told when the answer changes. */
export const mayReadRecorded = (): boolean => recordingAllowed(userProfiles);
export { onRecordingChanged, recordingKnown } from '../memory/privacy-wiring';
export let userProfileManagement: UserProfileManagement | undefined;
export let userProfileContext: UserProfileContext | undefined;
/** L3 diary (electron/memory/diary/); the inner loop may call diaryWriter?.recentDiaryPoints(scope, now, maxChars). */
export let diaryWriter: DiaryWriter | undefined;
export let reviewWriter: PeriodReviewWriter | undefined; // I-088 第 1 条: her weekly and monthly look-backs (electron/memory/period-review/)
/** I-134 step 3: her nightly note about the user (electron/memory/her-note/). The chat session's openingNote reads herNote?.noteFor(scope). */
export let herNote: HerNoteHost | undefined;
/** I-139 A3: the thing that moved her most (electron/memory/moving-memory/); read only while getPromptSwitches().relaxed is true. */
export let movingMemory: MovingMemoryHost | undefined;
export let memoryNotes: MemoryNotes | null = null; // I-021: electron/memory/memory-notes/
export let semantic: SemanticParts | null = null; // I-111: electron/memory/memory-semantic/
export let upcoming: UpcomingHost | null = null; // P-001: electron/memory/upcoming/ (the plans she remembers, step 1)

// Set by wireMemory (while electron/main.ts is evaluated, before anything below runs).
let needs!: MemoryNeeds;
/** wireMemory calls this first: the needs startMemory reads. */
export function wireMemoryProfile(given: MemoryNeeds): void { needs = given; }

/** A change made on a character's profile page goes on only while that page is the one shown; with no profile part to ask, on no page at all. */
export function assertShownPage(page: unknown): void {
  if (!userProfileManagement) throw Error(PROFILE_PAGE_CHANGED);
  userProfileManagement.assertPage(page);
}

export function currentProfileMessage(expected?: UserProfileExpected): boolean {
  const view = userProfileManagement?.get();
  return !!view?.enabled && !!expected && view.scopeId === expected.scopeId
    && view.generation === expected.generation && view.revision === expected.revision;
}
export function acceptProfileMessage(id: string, text: string, source: 'text' | 'voice-final', expected?: UserProfileExpected): UserProfileAcceptance | null {
  if (!userProfiles || !userProfileManagement?.get()) return null;
  if (userProfileManagement.get()?.enabled && !currentProfileMessage(expected)) return null;
  try { return userProfiles.acceptUserMessage({ requestId: id, messageId: id, source, text, acceptedAt: Date.now() }); }
  catch { return null; } // Unsupported/long input is not silently truncated into a different source.
}

/**
 * Ready-chain step (记忆): the profile with her diary, her look-backs, her note, the thing that moved her most, then (after the profile is
 * active, the text memorials are loaded, R20 and 一起听 are made) the plans she remembers, recall by meaning and her chat notes. The
 * parameters keep the names the ready chain had (the wiring golden reads these statements in place).
 */
export async function startMemory(store: SettingsStore, companion: CompanionService, activateUserProfile: () => Promise<void>, initTextMemorials: () => Promise<void>,
  initR20ProactiveOffers: () => void, initAmbientAudio: () => Promise<void>, directory: string): Promise<void> {
  // P-001: the plans she remembers are files of their own beside the profile files (never part of them, so a previous build reads the profiles as ever).
  const upcomingStore = new UpcomingStore(path.join(store.directory, 'user-profiles'), { recording: () => recordingAllowed(userProfiles) }); // the bin asks it too, while the profile is closed for something being found back
  const reviewStore = createReviewStore(path.join(store.directory, 'user-profiles'), () => userProfileManagement?.get()?.enabled === true); // I-088 第 1 条: their own files beside the profile files
  userProfiles = new UserProfileStore(path.join(store.directory, 'user-profiles'), {
    onInvalidated: reason => { userProfileContext?.invalidate(reason); }, upcoming: upcomingStore, reviews: reviewStore,
  });
  userProfileContext = new UserProfileContext(userProfiles);
  const recordingClears = new RecordingClears(store.directory, { withoutPromises: withoutHandsPromises }); // cut short, the next start finishes it (ready-wiring.ts)
  userProfileManagement = new UserProfileManagement(userProfiles, page => { broadcast('desk:user-profile-changed', page); noteRecording(recordingAllowed(userProfiles)); diaryWriter?.tick(); reviewWriter?.tick(); }, () => {
    try {
      const scope = companion.currentScope();
      return scope.characterId === needs.characterCards.getActive().id && scope.providerScope === memoryProviderScope(store.current.provider)
        ? { characterId: scope.characterId, providerScope: scope.providerScope } : null;
    } catch { return null; }
  }, { // 数据地图: every 'kept-unread' row of electron/foundation/data-map.ts (docs/claude/2026-12-25-off-is-not-delete.md)
    off: () => recordingWentOff(() => keptUnreadRegistry(privacyStores())),
    diaryCleared: scope => diaryWasCleared(diaryClearedRegistry(privacyStores()), scope), // G1 / I-019: the match counts and what she was fed go with the diary
    erase: async () => eraseWithList(recordingClears, keptUnreadRegistry(privacyStores())) }); // a part that is not there refuses before anything goes
  diaryWriter = new DiaryWriter({ profiles: userProfiles, scope: () => userProfileManagement?.get() ? companion.currentScope() : null,
    messages: (scope, start, end) => companion.memory.conversationMessages(scope, start, end),
    character: scope => writerCharacter(needs, scope),
    model: () => store.current.provider.kind === 'claude' ? store.current.provider.model : null,
    generate: (request, signal) => generateDiaryWithClaude(request, signal), calls: createDiaryCalls(path.join(store.directory, 'diary-calls.json')),
    herLife: (scope, start, end) => companion.herLife.diaryLine(scope.characterId, start, end, SYSTEM_FATIGUE_CLOCK.localMinute),
    games: (scope, start, end) => needs.rps.host.diaryLine(scope.characterId, start, end), // G1 猜拳: what they played that day
    feeds: (scope, start, end) => needs.feeding.host.diaryLine(scope.characterId, start, end), // I-019: what the user fed her that day
    extra: (scope, date) => herDayDiary?.extra(scope.characterId, date) ?? null, // I-287: the evening wrap-up rides on this one call (nothing while her day's switch is off)
    written: date => { userProfileManagement?.publishCurrent(); try { companion.mood.moments.note('diary', companion.currentScope().characterId, date); } catch { /* 心情第二批: writing it down eases C a little */ } try { void companion.relationship.noteQuality(companion.currentScope().characterId, date); } catch { /* A moment that changed scope is not counted. */ } } });
  reviewWriter = createPeriodReviewWriter({ profiles: userProfiles, store: reviewStore, scope: () => userProfileManagement?.get() ? companion.currentScope() : null, // I-088 第 1 条: one call a week and one a month, the diary's model and path
    notes: (scope, start, end) => memoryNotes?.notesBetween(scope, start, end) ?? [], talk: (scope, id) => companion.memory.conversationMessages(scope, 0, Number.MAX_SAFE_INTEGER, id),
    character: scope => writerCharacter(needs, scope),
    model: () => store.current.provider.kind === 'claude' ? store.current.provider.model : null,
    generate: (request, signal) => generateDiaryWithClaude(request, signal), diaryBusy: () => diaryWriter?.busy === true,
    changed: () => userProfileManagement?.publishCurrent(), journal: entry => { if (entry) needs.appJournal.record(entry); } });
  herNote = createHerNote(path.join(store.directory, 'user-profiles'), { // I-134 step 3: consent is the diary's "允许记录" (the diary ticket); one call a day at most, the diary's model, no tools
    enabled: () => needs.LONG_CHAT.enabled, // I-134: the note is written only where the new chat is on (development, source runs)
    profiles: userProfiles, scope: () => userProfileManagement?.get() ? companion.currentScope() : null,
    messages: (scope, start, end) => companion.memory.conversationMessages(scope, start, end),
    character: scope => writerCharacter(needs, scope),
    model: () => store.current.provider.kind === 'claude' ? store.current.provider.model : null,
    lastChatAt: () => { const at = companion.mood.get().snapshot.lastInteractionAt; return typeof at === 'number' ? at : null; } });
  movingMemory = createMovingMemory(path.join(store.directory, 'user-profiles'), { // I-139 A3: the diary's "允许记录" is the consent; at most one short call a day, in the background, her note's model and path
    enabled: () => getPromptSwitches().relaxed === true,
    profiles: userProfiles, scope: () => userProfileManagement?.get() ? companion.currentScope() : null,
    messages: (scope, start, end) => companion.memory.conversationMessages(scope, start, end),
    character: scope => writerCharacter(needs, scope),
    model: () => store.current.provider.kind === 'claude' ? store.current.provider.model : null,
    busy: () => claudeCallsInFlight() > 0 || needs.pending.size > 0 });
  startUnitSync('memory', 'her-day', () => startHerDay(needs, companion, store.directory, { model: () => store.current.provider.kind === 'claude' ? store.current.provider.model : null, gate: () => noteGate })); // I-287: her day's time bar; 「她的世界」 is the one call (world-writer.ts), behind the notebook's gate
  companion.memory.setReviewRecall(reviewRecallSource(reviewStore)); // her look-backs are offered as a memory when the user's words point at one
  // Overhaul step 7: each unit's start runs through the part runner (one failing is switched off alone; electron/wiring/parts-wiring.ts).
  await startUnit('memory', 'user-profiles', () => activateUserProfile());
  await startUnit('memory', 'text-memorials', () => initTextMemorials());
  startUnitSync('initiative', 'r20-offers', () => initR20ProactiveOffers());
  await startUnit('senses', 'ambient-audio', () => initAmbientAudio());
  // P-001 step 1: marks a chat segment "may record" while the switch is on, and keeps what she remembers of the user's plans (electron/memory/upcoming/).
  // The notebook and the plan memory's early look (two quiet minutes after a plan is said) share one set of gates.
  const noteGate = { userBusy: () => {
      const { exiting, pending, replySpeechBusy, speechPlaybackActivity, ambientSpeakingOwners, proactiveSpeechGate, voiceHost, foregroundAsr } = needs; // read when called
      return exiting || pending.size > 0 || Date.now() < userInputUntil || replySpeechBusy() || speechPlaybackActivity.busy || ambientSpeakingOwners.size > 0
      || proactiveSpeechGate.busy || voiceHost.busy || foregroundAsr.busy || !!asrTask; },
    modelBusy: () => claudeCallsInFlight() > 0 || !chatAvailability.isAvailable(),
    lastActivityAt: () => companion.mood.get().snapshot.lastInteractionAt };
  await startUnit('memory', 'upcoming', async () => {
  upcoming = new UpcomingHost({ directory: path.join(store.directory, 'user-profiles'), book: new ProfileUpcomingBook(upcomingStore, () => userProfileManagement?.get()?.scopeId ?? null), recording: () => userProfileManagement?.get()?.enabled === true,
    scopeOf: key => { try { const owner = companion.memory.ownerOfScope(key); return owner ? userProfileScopeId(owner) : null; } catch { return null; } }, changed: () => userProfileManagement?.publishCurrent(),
    ask: { hour: () => new Date().getHours(), asleep: () => needs.innerLoopHost.loop.quietNow().asleep === true, userState: () => companion.userState.current(companion.mood.get().characterId)?.state ?? null,
      hurt: () => companion.mood.get().snapshot.hurt !== undefined, language: () => cardLanguageOf(needs.characterCards.getActive()) }, // P-001 steps 2-3; I-263: not while she is hurt
    saidAt: saidTimes(companion.memory, () => needs.characterCards.publicState().cards.map(card => card.id)), // "明天" counts from its own sentence
    early: { archive: companion.memory, write: async (prompt, system, signal) => (await quickLineWithClaude(prompt, system, signal)).text, ...noteGate },
    journal: (event, count, via) => { const hands = needs.hands; if (event === 'recorded' && hands) hands.host.planNoted(via); /* I-087: a plan just said → her pinky */ try { needs.appJournal.record({ type: 'upcoming', characterId: needs.journalCharacterId(), event, count, ...(via ? { via } : {}) }); } catch { /* the journal never changes what she remembers */ } } });
  await upcoming.start().catch(error => console.error('Plan memory could not start:', error));
  });
  companion.memory.onTurnBegun(info => { userProfiles?.noteUserTurn(); upcoming?.turnBegun(info); }); // while 「允许记录」 is off: what the clock says when something is said (recording-gaps.ts)
  // I-021: one note per finished chat segment, old ones filled in slowly; only while the user is not with her and no other model call runs.
  // I-111: recall by meaning; off by default, nothing is downloaded or computed until the user turns it on.
  await startUnit('memory', 'memory-semantic', async () => {
  semantic = createSemanticOrNull({ directory, profileDirectory: store.directory, publish: view => broadcast('desk:memory-semantic', view), archive: companion.memory,
    currentScope: () => companion.currentScope(), userBusy: noteGate.userBusy,
    herNames: () => { const id = companion.currentScope().characterId, card = needs.characterCards.getActive();
      return [...(card.id === id && card.name ? [card.name] : []), ...companion.relationship.herNicknames(id)]; } });
  await semantic?.host.init().catch(() => undefined);
  });
  companion.setSemanticPrefetch(semantic ? text => semantic!.prefetch(text) : null);
  await startUnit('memory', 'memory-notes', async () => {
  memoryNotes = new MemoryNotes({ directory: store.directory, archive: companion.memory, write: noteLineWithClaude,
    userBusy: noteGate.userBusy, modelBusy: noteGate.modelBusy, lastActivityAt: noteGate.lastActivityAt, scope: () => companion.currentScope(),
    changed: () => broadcast('desk:memory-changed', undefined), developerMode: () => !!companion?.mood.isDeveloperMode(),
    keywords: watchTogether?.keywords, previousLines: needs.recentLines, upcoming: upcoming?.hooks(), /* step 7: the plans may be off; the notes go on without them */ semantic: semantic?.recall });
  await memoryNotes.start().catch(error => console.error('Memory notes could not start:', error));
  });
  companion.setTodayNotes((scope, start, end) => memoryNotes?.notesBetween(scope, start, end) ?? []); // I-115 A: one or two of today's chat notes join her situation text
}
