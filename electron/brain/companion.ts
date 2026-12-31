import { buildCompanionPersona } from './conversation-context';
import type { CardLanguage } from '../../shared/foundation/character-card';
import { DraftFillLines } from './draft-fill';
import { CareAskedTracker, turnSpeaker, visitorOpenedTags } from '../../shared/senses';
import { createHash, randomUUID } from 'node:crypto';
import type { ProviderConfig } from '../../shared/foundation/settings';
import type { StreamEvent } from '../../shared/brain/stream-event';
import type { MemoryScope, MemoryTurnHandle, RecentChat } from '../../shared/memory';
import { MemoryStore, TurnSettlement, recallLateCheck, withMoodNow } from '../memory';
import { MoodHost, MoodReplyProtocol, quietJournal, withMoodWords, type HerFolderOption, type SettingProposalOption } from '../mood';
import type { OpeningMode } from './reply-opening';
import { asksForEnglish, chatLooksChinese, draftFilterLine, speakersFromPersona } from './reply-draft-guard';
import { herLastSaid, talkInEnglish } from './talk-language';
import { appendBounded } from './reply-latency';
import type { MoodView } from '../../shared/mood';
import { validateMoodParameters, type MoodParameters } from '../../shared/foundation/mood';
import type { SpeechMood } from '../mood';
import { VoiceCompanionGroup, prepareVoiceLeg, type PreparedVoiceLeg } from '../voice';
import { EmphasisStream } from '../../shared/voice';
import { UserStateDiagnostics, UserStateStore } from '../senses';
import { DayReadStore } from '../memory';
import { RelationshipHost } from '../memory';
import { HerLifeHost } from '../stage';
import { HerNeedsHost, type HerNeedsHostOptions } from '../mood';
import { InteractionBudgetHost, type InteractionBudgetHostOptions } from '../initiative';
import type { MoodInteractionNote } from '../mood';
import { PoseReactionHost, type PoseReactionHostOptions, type PoseSimulation, type PoseSimulationResult } from '../mood';
import { SYSTEM_FATIGUE_CLOCK } from '../mood';
import { ownTimeTick, worriedFor } from './own-time';
import type { HerLifeActivity, HerLifeSwitchOffer, HerLifeWatchKind } from '../../shared/stage';
import { scanDanceRequest } from '../../shared/actions';
import type { UserActivityView } from '../../shared/senses';
import { BlushJournal, blushMomentInput, blushStageInput, draftFilterInput, fatiguePhaseInput, replyCheckInput } from '../memory/journal/extras'; // direct: through ./memory (the index) this would close an import cycle (docs/claude/2026-11-16-overhaul-parts-2.md)
import { MoodJournal, herLifeInput, herNeedInput, herNeedReliefInput, poseInput, relationshipInput, userStateInput, type JournalSink } from '../memory';
import path from 'node:path';
import { speechBeatsFor, type SpeechBeatsHost } from './speech-beats/host';
import { recentChatOf } from './recent-chat';
import { isLookOffer } from '../../shared/senses';
import type { ChatActionWord } from '../../shared/brain/chat-actions';
import { moodNowCompact } from '../../shared/foundation/mood-guide';
import { explicitWakeRequest, worrySerious } from '../../shared/mood';
import { SPEAK_ONLY_REPLY_INSTRUCTION, type SpeakOnlyTurnKind } from './speak-only/rules';
import { SpeakOnlyJudge } from './speak-only/judge-host';
import type { SpeakOnlyJudgeOptions, SpeakOnlyOutcome } from './speak-only/judge-host';
import { speakOnlyJudgment } from './speak-only/judgment';
import { tailOffers } from './speak-only/tail-extras';
import { lineMark } from './speak-only/second-read';
import { settingsCatalogFor } from './chat-settings';
import { getPromptSwitches } from '../../shared/brain/prompt-switches';
import { recentLengthLine, RECENT_LENGTH_TURNS } from '../../shared/brain/recent-length';
import { recentAskingLine } from '../../shared/brain/recent-asking';
import { todayLines } from '../mood';
import { RHYTHM_LINE, i139Text } from '../../shared/foundation/i139-texts';
import { boundaryKinds, routedWhyBlock } from '../../shared/brain/prompt-route';
import { ContextLock } from './context-lock';
import { replyCounted } from './reply-counted'; import { OpenTurns } from './open-turns';
import { ScopeConversations } from './scope-conversations';
import { TurnOwners, switchStops, type OwnersStopped } from './turn-owner/owners';
import { StageMoods, type StageMoodView } from '../mood';
import { StreamGapProbe, streamGapsInput } from './stream-gaps';

import { lastWrites } from '../foundation/at-once';
import { keepSealed, type SealedWords } from './keep-sealed';
import { memoryProviderScope } from '../foundation/memory-provider-scope'; // foundation since the wiring rewrite step 2
export { memoryProviderScope };

export type { ChatActionPort, CompanionSafetyPort, CompanionTurn } from './companion-turn'; // I-209 step 2: the turn's shape lives beside it (this file only shrinks)
import type { ChatActionPort, CompanionSafetyPort, CompanionTurn } from './companion-turn';

import { budgetCreditKind, poseCharacter, withRealerEmotions } from './companion-pure';
export { budgetCreditKind, poseCharacter, withRealerEmotions };

const scopeKey = (scope: MemoryScope) => JSON.stringify([scope.characterId, scope.providerScope]);
const sameScope = (a: MemoryScope | null, b: MemoryScope) => a?.characterId === b.characterId && a.providerScope === b.providerScope;

/** Private state and text persistence, kept outside providers and renderer permissions. */
export class CompanionService {
  readonly mood: MoodHost;
  readonly memory: MemoryStore;
  /** 边说边演: the grey lines of replies that were only a performance (recentChat reads them by turn id). */
  private readonly speechBeats: SpeechBeatsHost;
  /** Her short-lived read of how the user is now: memory only, per character, fades (electron/senses/user-state.ts). */
  readonly userState: UserStateStore;
  /** I-089 item 5: the day's gentle read of the user from signals already on (voice tone, her look's tag, the hour, message rhythm): memory only, one private line. */
  readonly dayRead = new DayReadStore();
  /** 熟悉度 (docs/claude/2026-11-02-familiarity-plan.md): per character, survives a change of chat model, never exported with a card. */
  readonly relationship: RelationshipHost;
  /** 她自己的生活 (docs/claude/2026-11-02-her-life.md): per character, `<profile>/her-life.json`. */
  readonly herLife: HerLifeHost;
  /** 她也会需要你 (docs/claude/2026-11-03-she-needs-you.md): per character, `<profile>/her-needs.json` (only today's counts). */
  readonly herNeeds: HerNeedsHost;
  /**
   * I-010 互动余额 (docs/claude/2026-11-05-i010-interaction-budget.md): how much room she has, now, for the things she does on her own,
   * from your recent interactions and her character. Memory only, per character.
   */
  readonly budget: InteractionBudgetHost;
  /** P1 第二阶段 (docs/claude/2026-11-03-pose-sensing-stage2.md): her reactions to the local pose signals; memory only. */
  readonly pose: PoseReactionHost;
  private relationshipOpened = '';
  /** 外号 (electron/memory/relationship/nickname-route.ts): called once a reply is done; reads haiku's verdict for that message. Null: none. */
  private nicknameRoute: ((requestId: string, characterId: string, userText?: string) => void) | null = null;
  setNicknameRoute(route: ((requestId: string, characterId: string, userText?: string) => void) | null): void { this.nicknameRoute = route; }
  private realerSource: (characterId: string) => boolean = () => false;
  /** 体验记录 (electron/memory/journal/): the mood side of the journal; null when no journal was given (tests). */
  private readonly moodJournal: MoodJournal | null;
  private scope: MemoryScope | null = null;
  private requestedScope: MemoryScope | null = null;
  private requestedContextKey = '';
  private conversation: string = randomUUID();
  /** Per scope, the conversation she is in, in this run (scope-conversations.ts): switching back to her carries on that one, never an older one it replaced. */
  private readonly conversations: ScopeConversations;
  /** Switch lock (electron/brain/context-lock.ts): every context change bumps it at once and settles it however its step ends. */
  private readonly lock = new ContextLock();
  /** I-209 step 2 (electron/brain/turn-owner/): per character, whether her turns are still current; the seats of the others on stage. */
  private readonly owners = new TurnOwners();
  /** I-209 step 2: a live mood for everyone on stage (electron/mood/stage-moods.ts). */
  readonly stageMoods: StageMoods;
  private recalling = new Map<string, string>();
  private readonly activeTurns = new OpenTurns<Pick<CompanionTurn, 'id' | 'scope' | 'finish'>>(id => this.safety?.over?.(id));
  private operations: Promise<unknown> = Promise.resolve();
  private pendingOperations = 0;
  private readonly contextListeners = new Set<() => void>();
  /** Round 3D: runs once each change of context has settled, the lock free (the windows learn her conversation: conversation-key.ts). */
  afterChange: (() => void) | null = null;
  /** Developer mode only: one count line per reply the draft filter cut something from (reply-draft-guard.ts draftFilterLine). */
  private readonly draftFilterLog: string;

  /** `herNeeds`: a clock, a random source or a replacement trigger for 她也会需要你 (tests and the T-106 swap); the app passes none. */
  constructor(directory: string, changed: (view: MoodView) => void, options: { herNeeds?: Pick<HerNeedsHostOptions, 'clock' | 'random' | 'trigger' | 'limits' | 'balance'>; journal?: JournalSink;
    pose?: Pick<PoseReactionHostOptions, 'clock' | 'random' | 'id' | 'policy'>; budget?: InteractionBudgetHostOptions } = {}) {
    const { all: journal, mood: moodSink } = options.journal ? quietJournal(options.journal, () => this.mood.worry.hushed()) : { all: null, mood: null };
    this.draftFilterLog = path.join(directory, 'dev', 'reply-draft-filter.jsonl');
    this.moodJournal = moodSink ? new MoodJournal(moodSink) : null;
    this.mood = new MoodHost(directory, view => { changed(view); if (!this.mood?.worry.hushed()) this.moodJournal?.view(view); });
    if (this.moodJournal) { const moodJournal = this.moodJournal; this.mood.setJournalObserver(event => moodJournal.event(event)); }
    this.stageMoods = new StageMoods(this.mood);
    const note = (input: Parameters<JournalSink['record']>[0]) => { try { const who = (input as { characterId?: unknown }).characterId; journal?.record(withMoodNow(input, (typeof who === 'string' && this.mood.liveOf(who)) || this.mood.get())); } catch { /* Keeping a record never blocks her (I-209 step 2: her own mood in her line). */ } };
    this.journalNote = note;
    if (journal) { // 体验记录 第一批新记录项: a blush moment and a sleepiness phase change (electron/memory/journal/extras.ts)
      const blushJournal = this.blushJournal = new BlushJournal(journal);
      this.mood.setBlushJournal(moment => blushJournal.moment(blushMomentInput(moment)));
      this.mood.setFatigueJournal(change => note(fatiguePhaseInput(change)));
    }
    this.memory = new MemoryStore(directory);
    this.conversations = new ScopeConversations(this.memory);
    this.memory.onTurnsRemoved((key, turns, talks) => { this.safety?.chatRemoved?.(turns); this.chatRemoved(key, talks); });
    this.speechBeats = speechBeatsFor(directory);
    this.speechBeats.languageFrom(id => this.language(id)); // the cut marker of a cut reply reads in her chat's language
    // The only file this ever writes is the developer-mode diagnostic line (time, state, confidence).
    const diagnostics = new UserStateDiagnostics({ enabled: () => this.mood.isDeveloperMode(), file: () => path.join(directory, 'dev', 'user-state.jsonl') });
    this.userState = new UserStateStore({ changed: id => this.mood.userStateChanged(id), record: (entry, id) => { diagnostics.record(entry); note(userStateInput(id, entry)); } });
    this.mood.setUserStateSource(id => this.userState.view(id));
    this.relationship = new RelationshipHost({ directory, developerMode: () => this.mood.isDeveloperMode(), changed: id => this.mood.relationshipChanged(id),
      journal: (id, entry) => note(relationshipInput(id, entry)) });
    this.relationship.listen(this.memory);
    this.mood.setRelationshipSource(id => this.relationship.view(id));
    this.herLife = new HerLifeHost({ file: () => path.join(directory, 'her-life.json'), diagnosticsFile: () => path.join(directory, 'dev', 'her-life.jsonl'),
      developerMode: () => this.mood.isDeveloperMode(), changed: id => this.mood.herLifeChanged(id), journal: (id, entry, test) => note(herLifeInput(id, entry, test)),
      // P1 第二阶段: her own small moments while the user was at the computer join her own-life material for the diary.
      moments: (id, start, end) => this.pose?.diaryLine(id, start, end) ?? '' });
    this.mood.setHerLifeSource(id => this.herLife.view(id));
    // I-010 互动余额: every real interaction the mood model accepts is counted here once; her own initiatives ask it for room.
    this.budget = new InteractionBudgetHost({ ...(options.herNeeds?.clock ? { clock: options.herNeeds.clock } : {}), ...options.budget });
    this.mood.setBudgetObserver((id, note) => { this.budget.credit(id, budgetCreditKind(note), note.contact ? `contact:${note.contact}` : note.id, note.at); try { if (note.id !== this.visitorTurn) { this.userAt = note.at; this.interactionTap?.(id, note); } } catch { /* never changes the mood */ } });
    this.mood.setBudgetSource(id => this.budget.view(id));
    this.herNeeds = new HerNeedsHost({ file: () => path.join(directory, 'her-needs.json'), diagnosticsFile: () => path.join(directory, 'dev', 'her-needs.jsonl'),
      developerMode: () => this.mood.isDeveloperMode(), changed: id => this.mood.herNeedChanged(id), lift: (id, lift) => this.mood.lift(lift, id),
      balance: id => this.budget.room(id, 'need').factor, spent: (id, need, at) => { this.budget.spend(id, 'need', `need:${need}:${at}`); }, ...options.herNeeds,
      journal: (id, event) => note(event.type === 'relieved' ? herNeedReliefInput(id, event.relief) : herNeedInput(id, event)) });
    this.mood.setHerNeedSource(id => this.herNeeds.view(id));
    this.pose = new PoseReactionHost({ changed: id => this.mood.poseChanged(id), presence: (id, relief, eventId, awayMs) => { this.mood.presence({ id: eventId, relief }, id); this.mood.moments.arrive(id, awayMs ?? null); },
      journal: (id, event, kind) => note(poseInput(id, event, kind)), caughtWave: id => { this.mood.moments.note('waved', id); }, interactionsSince: (id, at) => this.budget.interactionsSince(id, at), ...options.pose });
    this.mood.setPoseSource(id => this.pose.view(id));
    this.mood.onClockMoved(this.herLife, this.budget, this.herNeeds);
    this.mood.setInteractionObserver((id, kind, amount) => { void this.relationship.noteTouch(id); this.herLife.interact(id); this.herNeeds.interact(id, kind, amount); });
  }
  /** F6: whether the card of a character has "更真实的情绪" on (main.ts reads the card store; off when it cannot tell). */
  setRealerEmotionsSource(source: (characterId: string) => boolean): void { this.realerSource = source; }
  /** I-117: reads each message for danger signals (nothing kept) and gives this turn's private safety lines (electron/safety/wiring.ts). */
  setSafety(port: CompanionSafetyPort | null): void { this.safety = port; }
  private safety: CompanionSafetyPort | null = null;
  private async safetyLines(id: string, text: string, characterId: string, visitor: boolean): Promise<string> {
    try { await this.safety?.before?.(id, text, visitor, characterId); return this.safety?.turn(id, text, this.realerEmotions(characterId), this.language(characterId), visitor, characterId) ?? ''; } catch { return ''; }
  }
  /** I-006 第 1 步: whether the user is absorbed (electron/senses/user-activity.ts). The mood host slows her boredom by it; her own life weighs by it. Memory only. */
  setUserActivitySource(source: () => UserActivityView | null): void { this.userActivityFor = source; this.mood.setUserActivitySource(source); }
  private userActivityFor: () => UserActivityView | null = () => null;
  /** I-006 第 3 步: what the user is watching or playing on the shared screen (electron/senses/watch-along.ts; null with sharing off). She follows it in her own life. Memory only. */
  setWatchSource(source: () => HerLifeWatchKind | null): void { this.watchFor = source; }
  private watchFor: () => HerLifeWatchKind | null = () => null;
  /**
   * Skeleton step 5 (electron/brain/chat-actions-host.ts): the small actions this model can do now (offered in the tail), and where her pick
   * goes (one cue; the stage decides). A new message drops a pick still waiting for her to finish speaking. Absent: nothing offered.
   */
  setChatActions(port: ChatActionPort | null): void { this.chatActions = port; }
  /** I-111: turns the user's line into a vector for recall by meaning; it is started at once and waited for (a few ms) just before the recall. Absent: nothing. */
  setSemanticPrefetch(prefetch: ((text: string) => Promise<void>) | null): void { this.semanticPrefetch = prefetch; }
  private semanticPrefetch: ((text: string) => Promise<void>) | null = null;
  /** 她的一天 (I-287): told each real interaction the mood model accepted (time and kind only, any character). */
  setInteractionTap(tap: ((characterId: string, note: MoodInteractionNote) => void) | null): void { this.interactionTap = tap; }
  private visitorTurn = ''; // the last turn that was not the user's: no chat of theirs in her day
  userAt: number | null = null; // the user's own last words or touch: they are there (presence.ts)
  private readonly openingTag = visitorOpenedTags();
  private interactionTap: ((characterId: string, note: MoodInteractionNote) => void) | null = null;
  /** The tail's one line of her numbers now and her card's baselines (shared/foundation/mood-guide.ts; docs/claude/2026-11-11-mood-batch1.md); '' when unknown. */
  /** Evaluation only (scripts/lib/mood-guide-ab.ts, the first-token A/B): the tail's mood sentences as before the shared guide. The app never sets it. */
  setTailGuideBefore(value: boolean): void { this.tailGuideBefore = value === true; }
  private tailGuideBefore = false;
  /**
   * I-115 A: where the situation text gets one or two of today's chat notes (the notebook's own title and summary, from electron/memory/memory-notes).
   * The host gives the reader (electron/main.ts); without one, or when it fails, the situation simply has no "today" line.
   */
  setTodayNotes(read: ((scope: MemoryScope, start: number, end: number) => readonly { title: string; summary: string }[]) | null): void { this.todayNotes = read; }
  private todayNotes: ((scope: MemoryScope, start: number, end: number) => readonly { title: string; summary: string }[]) | null = null;
  private lastTodayLines: string[] = [];
  private todayForSituation(scope: MemoryScope): string[] {
    if (!this.todayNotes) return [];
    try {
      const now = Date.now(), day = new Date(now); day.setHours(0, 0, 0, 0);
      const lines = todayLines(this.todayNotes(scope, day.getTime(), now + 1), Math.random, this.lastTodayLines);
      this.lastTodayLines = lines;
      return lines;
    } catch { return []; }
  }
  private tailMoodNow(characterId?: string): string {
    try { const view = characterId ? this.mood.liveOf(characterId) : this.mood.get(); return view?.characterId ? moodNowCompact(view.snapshot.values, view.parameters.baseline) : ''; } catch { return ''; }
  }
  /**
   * F4: with this on, a reply the draft filter left empty gets one short line of her own (electron/brain/draft-fill.ts) instead of failing
   * the chat. Off by default (the host turns it on), so the older failed-reply path stays what the tests of it cover.
   */
  setDraftFill(on: boolean): void { this.draftFill = on ? (this.draftFill ?? new DraftFillLines()) : null; }
  private draftFill: DraftFillLines | null = null;
  /**
   * I-046: every chat turn (typed and voice) asks for an opening marker, and only what she writes after it is shown, read aloud and
   * archived (electron/brain/reply-opening.ts). Off by default (the host turns it on with REPLY_OPENING_ENABLED), so the tests of the
   * protocol without it keep what they cover.
   */
  /** I-071: her language now (the host's chat language setting); English mode adds one line to the session opening and is judged as English chat by the draft guard. */
  setLanguageSource(source: (characterId?: string) => CardLanguage): void { this.languageSource = source; this.relationship.setLanguageSource(source); }
  private languageSource: (characterId?: string) => CardLanguage = () => 'zh-CN';
  /** I-209 step 2: a turn's own character's card language (none: the desktop companion's). */
  private language(characterId?: string): CardLanguage { try { return this.languageSource(characterId); } catch { return 'zh-CN'; } }
  setReplyOpening(on: boolean | OpeningMode): void { this.replyOpening = on === true ? 'turn' : on; }
  /**
   * I-098 speak-only (electron/brain/speak-only/rules.ts): on with the judge's call, off with null (the default: every prompt and every mood
   * write as before). Typed chat only; a voice group keeps its tail.
   */
  setSpeakOnly(options: SpeakOnlyJudgeOptions | null): void { this.speakOnlyJudge?.dispose(); this.speakOnlyJudge = options ? new SpeakOnlyJudge(options) : null; }
  private speakOnlyJudge: SpeakOnlyJudge | null = null;
  private replyOpening: OpeningMode | false = false;
  /** I-017: the kinds of care she asked in each conversation's current stretch (categories only, memory only). */
  private readonly careAsked = new CareAskedTracker();
  private chatActions: ChatActionPort | null = null;
  private journalNote: ((input: Parameters<JournalSink['record']>[0]) => void) | null = null;
  private blushJournal: BlushJournal | null = null;
  /** The companion window's answer to a new blush cue (could the stage show it?); the experience journal only. */
  noteBlushStage(stage: unknown): void {
    try { const id = this.mood.get().characterId; if (id) this.blushJournal?.moment(blushStageInput(id, stage)); } catch { /* never blocks her */ }
  }
  /** I-006 第 3 步: chats and interactions of the past hour (the interaction budget's own count), which raise the hourly count of browser looks. 0 when unknown. */
  interactionsLastHour(now = Date.now()): number {
    try { const id = this.mood.get().characterId; return id ? this.budget.interactionsSince(id, now - 3_600_000) : 0; } catch { return 0; }
  }
  private realerEmotions(characterId: string): boolean {
    try { return this.realerSource(characterId) === true; } catch { return false; }
  }
  async load(): Promise<void> {
    // MoodHost preserves an unreadable source and exposes storageError while
    // blocking saves. Text memory can still work with an in-memory mood profile.
    await this.mood.load().catch(() => {});
    await this.herLife.load();
    await this.herNeeds.load();
    await this.memory.load();
  }
  /** 她自己的生活: the existing one-second mood tick (after MoodHost.tick), with the same canExpress gate. */
  herLifeTick(canExpress: boolean, now = Date.now()): void { ownTimeTick({ mood: this.mood, budget: this.budget, herLife: this.herLife, herNeeds: this.herNeeds, pose: this.pose, activity: () => this.userActivityFor(), watch: () => this.watchFor() }, canExpress, now); }
  /** Developer test command ("测试：我打了个哈欠" …): as if local sensing saw it (electron/mood/pose-reactions/host.ts simulate). */
  poseSimulate(kind: PoseSimulation, now = Date.now()): PoseSimulationResult {
    let view: MoodView;
    try { view = this.mood.get(); } catch { return 'no-character'; }
    if (!view.characterId) return 'no-character';
    if (!view.expressions) return 'expressions-off';
    this.pose.tick(view.characterId, { now, expressions: view.expressions, canExpress: true, character: poseCharacter(view) });
    return this.pose.simulate(kind, now);
  }
  /**
   * The user is typing to her (the chat box of either window; pretrial issue 6). Like a touch, it lifts her out of her own
   * thing at once: she looks up, and the message being typed hears what she was doing. Nothing else counts it.
   */
  noteTyping(now = Date.now()): void {
    let characterId: string | null = null;
    try { characterId = this.mood.get().characterId; } catch { characterId = null; } // Before any character is active.
    if (characterId) this.herLife.interact(characterId, now);
  }
  /** "换件事做" for the inner loop: what she may switch to now (the host's own gates), or null. */
  herLifeOffer(characterId: string, canExpress: boolean, now = Date.now()): HerLifeSwitchOffer | null {
    const view = this.mood.get();
    if (view.characterId !== characterId) return null;
    return this.herLife.offer(characterId, { now, expressions: view.expressions, canExpress: canExpress && !worrySerious(view), phase: view.snapshot.phase,
      fatigue: view.fatigue?.phase, parameters: view.parameters });
  }
  herLifeSwitch(characterId: string, activity: HerLifeActivity, canExpress: boolean, now = Date.now()): boolean {
    const view = this.mood.get();
    if (view.characterId !== characterId) return false;
    return this.herLife.switchTo(characterId, activity, { now, expressions: view.expressions, canExpress, phase: view.snapshot.phase,
      fatigue: view.fatigue?.phase, parameters: view.parameters });
  }
  /**
   * Developer test command ("测试：发呆", electron/safety/test-commands/): start one of her own states now; `null` = she picks by her
   * own rules. 'expressions-off': with "自动表现" paused she stays where she is, so nothing would show.
   */
  herLifeStartNow(activity: HerLifeActivity | null, now = Date.now()): { ok: true; activity: HerLifeActivity } | { ok: false; reason: 'no-character' | 'expressions-off' } {
    let view: MoodView;
    try { view = this.mood.get(); } catch { return { ok: false, reason: 'no-character' }; } // Before any character is active there is no mood yet.
    if (!view.characterId) return { ok: false, reason: 'no-character' };
    if (!view.expressions) return { ok: false, reason: 'expressions-off' };
    const chosen = this.herLife.startNow(view.characterId, activity, { parameters: view.parameters, mood: view.snapshot.primary,
      localMinute: SYSTEM_FATIGUE_CLOCK.localMinute(now) });
    return chosen ? { ok: true, activity: chosen } : { ok: false, reason: 'no-character' };
  }
  currentScope(): MemoryScope {
    if (!this.scope) throw new Error('角色记忆尚未就绪。');
    if (this.lock.switching) throw new Error('角色或对话正在切换，请稍后再试。');
    return { ...this.scope };
  }
  /** Once no change is under way. */
  settledChange(): Promise<void> { return this.lock.free(); }
  /** Opaque, runtime-only voice authority; a new conversation cannot borrow its predecessor. */
  /** I-040: the conversation now (a new one starts on "new conversation" and on a character switch). */
  get conversationId(): string { return this.conversation; }
  currentSpeechScope(): string {
    const scope = this.currentScope();
    return createHash('sha256').update(JSON.stringify([scopeKey(scope), this.conversation, this.lock.generation])).digest('hex');
  }
  /**
   * I-209 step 2 (docs/claude/2026-11-24-i209-step2.md): whose turn this is. None, or the desktop companion's: today's scope and conversation
   * (throws while switching). Someone else on the full-screen stage: her seat. Anyone else is not here to answer.
   */
  private turnSeat(characterId?: string): { scope: MemoryScope; conversationId: string; own: boolean; current: () => boolean } {
    const companion = this.currentScope(), own = !characterId || characterId === companion.characterId;
    const seat = own ? null : this.owners.seat(characterId!);
    if (!own && !seat) throw new Error('她不在台上，这一轮不能由她来回。');
    const scope = seat ? { characterId: seat.characterId, providerScope: seat.providerScope } : companion;
    const conversationId = seat ? seat.conversationId : this.conversation, generation = this.owners.generation(scope.characterId);
    return { scope, conversationId, own, current: () => this.owners.current(scope.characterId, generation) && this.conversationOf(scope.characterId) === conversationId };
  }
  /** The conversation `characterId` is in now (the desktop companion's, or her seat's on stage); null when she is neither. */
  conversationOf(characterId: string): string | null {
    return this.scope?.characterId === characterId ? this.conversation : this.owners.seat(characterId)?.conversationId ?? null;
  }
  /** The scope a turn of `characterId` belongs to (none: the companion's; throws while switching or when she is not on stage). */
  ownerScope(characterId?: string): MemoryScope { return this.turnSeat(characterId).scope; }
  /** What a turn of `characterId` is accepted under: the companion's currentSpeechScope, or her seat's scope, conversation and generation. */
  speechScopeOf(characterId?: string): string {
    const seat = this.turnSeat(characterId);
    return seat.own ? this.currentSpeechScope()
      : createHash('sha256').update(JSON.stringify([scopeKey(seat.scope), seat.conversationId, 'seat', this.owners.generation(seat.scope.characterId)])).digest('hex');
  }
  /**
   * Who is on the full-screen stage besides the desktop companion (step 1's presence; [] when she is not out). A newcomer gets her own
   * conversation and live mood; one who left has her turns stopped and her conversation sealed. Never stops anyone else's turn.
   */
  stage(ids: readonly string[]): void {
    const scope = this.requestedScope ?? this.scope;
    if (!scope) return;
    const { left } = this.owners.present(ids, scope.characterId, scope.providerScope, id => this.conversations.resume({ characterId: id, providerScope: scope.providerScope }));
    this.stageMoods.set(this.owners.ids());
    if (!left.length) return;
    const halted = this.stopActiveTurns(left.map(seat => seat.characterId));
    for (const seat of left) void this.serialize(async () => { await halted; await this.memory.seal({ characterId: seat.characterId, providerScope: seat.providerScope }); }).catch(() => {});
  }
  /** Who is on stage besides the desktop companion. */
  onStage(): string[] { return this.owners.ids(); }
  /** Her live mood (the active one's, or someone else's on stage); null without one. */
  moodOf(characterId: string): StageMoodView | null { return this.stageMoods.view(characterId); }
  private primaryOf(characterId: string): SpeechMood['primary'] { return (this.mood.liveOf(characterId) ?? this.mood.get()).snapshot.primary; }
  /**
   * Called synchronously whenever the accepted context is invalidated: a new
   * conversation, a deleted chat record, or a different character, provider
   * or persona. Listener errors never block the transition.
   */
  onContextChange(listener: () => void): () => void {
    this.contextListeners.add(listener);
    return () => { this.contextListeners.delete(listener); };
  }
  private contextChanged(): void {
    try { this.relationship.dropPendingNickname(); } catch { /* never blocks a transition */ }
    for (const listener of [...this.contextListeners]) { try { listener(); } catch { /* Never blocks a transition. */ } }
  }
  /** A bounded status message only; never includes archived text or private machine paths. */
  getStorageNotice(): string | undefined { return this.memory.getNotice(); }
  /**
   * C2/C3 (pretrial fixes 2026-11-03): her current conversation for the chat window, so an in-place card update or a
   * switch back to her shows where the two of them were. Throws the usual "正在切换" while a context is committing.
   */
  recentChat(past = false): RecentChat { return recentChatOf(this.memory, this.speechBeats, this.currentScope(), this.conversation, () => this.language(), past); }

  /** Her archive as a voice utterance's window reads it: her replies come back with the cut marker where her words were cut short (2026-11-23). */
  cutMarkedWindow(): { chatWindowSource: ReturnType<SpeechBeatsHost['longChatArchive']> extends infer R ? NonNullable<R> extends { chatWindowSource: infer F } ? F : never : never } | null {
    return this.speechBeats.longChatArchive(this.memory, false);
  }

  /**
   * What `context(...)` with these would do (2026-11-25, only the user cutting in interrupts her): 'same' (nothing), 'character' (another character: a switch),
   * or 'connection' / 'persona' (the same character with another connection or card text: it restarts her chat process, so a save waits until she is done).
   */
  contextChange(characterId: string, provider: ProviderConfig, persona: string): 'same' | 'character' | 'connection' | 'persona' {
    const scope = { characterId, providerScope: memoryProviderScope(provider) };
    const key = JSON.stringify([scopeKey(scope), createHash('sha256').update(persona).digest('hex')]);
    if (key === this.requestedContextKey) return 'same';
    const now = this.requestedScope ?? this.scope;
    if (!now || now.characterId !== characterId) return 'character';
    return now.providerScope !== scope.providerScope ? 'connection' : 'persona';
  }

  context(characterId: string, provider: ProviderConfig, persona: string, moodParameters?: MoodParameters): Promise<void> {
    const template = moodParameters ? validateMoodParameters(moodParameters) : undefined;
    const scope = { characterId, providerScope: memoryProviderScope(provider) };
    const signature = createHash('sha256').update(persona).digest('hex');
    const key = JSON.stringify([scopeKey(scope), signature]);
    if (key === this.requestedContextKey && (this.pendingOperations > 0 || !this.lock.switching)) {
      // The same request again: it waits for what is queued and is done only when that took (a failed one never reads as done;
      // a change queued after it, such as a new conversation, does not make it fail).
      return this.operations.then(() => {
        if (!sameScope(this.scope, scope)) throw new Error('角色切换没有完成，请再试一次。');
        if (template) try { this.mood.applyTemplate(characterId, template); } catch { /* a listener of her mood publish (the template, checked above, is in) */ }
      });
    }
    this.requestedContextKey = key;
    const stops = switchStops(this.requestedScope ?? this.scope, scope); // I-209 step 2: the outgoing one's turns (everyone's on another connection), never another on stage
    this.requestedScope = { ...scope };
    // Invalidate before the first filesystem await, including seal() in progress (change() bumps at once and settles however it ends).
    let publishFailed = false;
    const quietly = (run: () => void) => { try { run(); } catch { publishFailed = true; } };
    return this.change(stops, async stopped => {
      try {
        await stopped;
        const previous = this.scope ? { ...this.scope } : null;
        // C3 (pretrial fixes 2026-11-03): the same character with a new persona (her card updated in place) carries on the
        // conversation they are in; the next turn simply uses the new persona. Another character or connection is a new one.
        const inPlace = !!previous && sameScope(previous, scope);
        if (previous && !inPlace) await this.memory.seal(previous);
        // A listener of her mood publish that throws (one that read the scope while it was switching) is not the switch failing:
        // her mood moved. Only a mood that stayed where it was fails it (switch lock 2026-11-23).
        quietly(() => this.mood.activate(characterId, template));
        if (this.mood.activeCharacterId !== characterId) this.mood.activate(characterId, template);
        void this.relationship.ensure(characterId);
        quietly(() => this.mood.invalidate());
        this.scope = { ...scope };
        // I-209 step 2: her seat on stage (same connection) carries on as the companion's; her turn stays current.
        const seat = inPlace ? null : this.owners.take(characterId, scope.providerScope);
        // C2: only a switch of character on the same connection comes back to a conversation; a first context and another connection start fresh.
        if (seat) { this.enterConversation(scope, seat.conversationId); if (seat.opened) this.relationshipOpened = seat.opened; }
        else if (!inPlace) this.enterConversation(scope, previous && previous.characterId !== characterId && previous.providerScope === scope.providerScope
          ? this.conversations.resume(scope) : undefined);
        this.stage(this.owners.ids()); // the others on stage, under this connection
        this.recalling.clear();
        // I-021 删除一致性: chats kept under this connection before the archive listed connections per character are hers.
        await this.memory.rememberScope(scope).catch(() => {});
      } catch (error) {
        // The switch did not happen: the lock settles on the scope she is still in, and asking for this one again runs it again.
        if (this.requestedContextKey === key) { this.requestedContextKey = ''; this.requestedScope = this.scope ? { ...this.scope } : null; }
        throw error;
      }
    }).then(() => { if (publishFailed) quietly(() => this.mood.invalidate()); }); // the windows get her new view once the switch settled
  }
  /** She is in this conversation from now (none given: a new one); the companion's own moves when it is her scope. */
  private enterConversation(scope: MemoryScope, id?: string): void {
    const entered = this.conversations.enter(scope, id);
    if (sameScope(this.scope, scope)) this.conversation = entered;
  }
  /**
   * The conversation someone was in left the archive. The companion's own ends in the change that deletes it (removeMemory,
   * forgetCurrentMemories). Of anyone else what came from it goes here, at once: the read of the user, and on stage she is in a new
   * conversation (a reply of hers in the deleted one stops).
   */
  private chatRemoved(key: string, talks: readonly string[]): void {
    const scope = this.conversations.removed(key, talks), id = scope?.characterId;
    if (!scope || !id || sameScope(this.scope, scope)) return;
    this.userState.clear(id); this.recalling.delete(scopeKey(scope));
    const seat = this.owners.seat(id);
    if (seat?.providerScope !== scope.providerScope) return;
    this.owners.bump([id]); void this.stopActiveTurns([id]);
    seat.conversationId = this.conversations.enter(scope); seat.opened = '';
  }

  /** `byUser`: 「新对话」 itself: the chat page does not bring that talk back after a restart. */
  newConversation(byUser = false): Promise<void> {
    const scope = this.requestedScope ? { ...this.requestedScope } : this.currentScope();
    // A failed seal does not select another scope; the lock settles all the same (change()), also when the switch it followed failed.
    return this.change([scope.characterId], async stopped => {
      await stopped;
      await this.memory.seal(scope);
      if (byUser) await this.memory.closeTalk(scope).catch(() => {});
      this.enterConversation(scope);
      this.recalling.delete(scopeKey(scope));
    });
  }
  /**
   * One change of the accepted context (switch lock, docs/claude/2026-11-23-switch-lock.md): the generation moves now, before any
   * await, so nothing in flight from before lands after it; her turns stop and the listeners hear of it; then `step` runs in turn.
   * However the step ends (done, thrown, returned early), its bump settles: no change leaves the lock held.
   */
  private change<T>(stops: OwnersStopped, step: (stopped: Promise<void>) => Promise<T>): Promise<T> {
    const generation = this.lock.bump();
    this.owners.bump(stops); // I-209 step 2: only these characters' turns stop (another one on stage keeps talking)
    try { this.mood.cancelChatGesture(); } catch { /* never blocks a transition */ }
    const stopped = this.stopActiveTurns(stops);
    this.contextChanged();
    return this.serialize(() => this.lock.settle(generation, () => step(stopped))).finally(() => { try { this.afterChange?.(); } catch { /* never blocks a transition */ } });
  }

  begin(id: string, text: string, persona: string, emit: (type: StreamEvent['type'], text: string) => void, options: {textMemorial?:boolean; settingProposal?: SettingProposalOption; herFolder?: HerFolderOption | null; herFolderHint?: string | null; speaker?: 'visitor'; characterId?: string; signal?: AbortSignal} = {}): Promise<CompanionTurn> {
    // Capture the accepted request's scope before awaiting. A pending transition
    // rejects new work until its commit instead of borrowing the old scope.
    // I-209 step 2: `characterId` (none: the desktop companion) is whose turn this is, from here to its archive; her mood, memory, journal, familiarity.
    const seat = this.turnSeat(options.characterId), { scope, conversationId, own } = seat;
    const expressionToken = own ? this.mood.get().token : '';
    // A number the archive already has is refused below: it must not drop what the newest reply still waits for.
    const fresh = !this.memory.hasTurn(scope, id);
    if (own && fresh) this.mood.beginChatGesture(id, expressionToken);
    const { visitor, own: forUser } = turnSpeaker(options.speaker); // I-135: someone else's words: never the user's recall, day, answer or familiarity (reply-counted.ts)
    const meant = this.semanticPrefetch ? this.semanticPrefetch(text) : null; // I-111: runs beside the awaits below
    // Drops a pick still waiting, and starts reading this model's words now (the archive awaits below give it time; never awaited).
    if (own && fresh) try { this.chatActions?.cancel(); this.chatActions?.refresh?.(); } catch { /* nothing waiting */ }
    // I-098: heard() drops her earlier line's judge still running. Seam: someone else on stage answers with the tail as its carrier until she
    // has her own judge (step 3).
    const speakOnlyJudge = own ? this.speakOnlyJudge : null, asHeard = lineMark(this.mood, scope.characterId);
    if (fresh) speakOnlyJudge?.emojiTurn(); // I-266
    if (fresh) this.speakOnlyJudge?.heard(scope.characterId, id);
    return this.serialize(async () => {
      let handle: MemoryTurnHandle | undefined;
      const current = seat.current;
      // The reply's one ending (electron/memory/turn-settlement.ts): stopped, or no longer hers here, it does not end complete.
      const settlement = new TurnSettlement(() => current() && !options.signal?.aborted, ending => { if (ending !== 'complete') this.mood.cancelChatGesture(id); });
      const assertCurrent = () => { if (!current()) throw new Error('这轮聊天所属的角色或对话已改变。'); };
      try {
        assertCurrent();
        if ([...this.activeTurns].some(turn => turn.id === id && sameScope(turn.scope, scope))) throw new Error('这轮聊天正在进行，不能重复启动。');
        await this.relationship.prepare(scope, dayOf => this.memory.chatActivity(scope, dayOf)).catch(() => {});
        assertCurrent();
        handle = await this.memory.beginTurn(scope, { id, userText: text, at: Date.now(), conversationId, ...(visitor ? { speaker: 'visitor' as const } : {}) }, settlement);
        assertCurrent();
        // A completed request ID cannot produce fresh UI text absent from its archive.
        if (!this.isOpenTurn(scope, handle.recordId, id)) throw new Error('这轮聊天已经结束，请使用新的消息编号。');
        await meant; // I-111: already done in the usual case; never longer than knobs.pace.prefetchMs, never throws
        const recallRevision = this.memory.recallRevision();
        let recalled = this.memory.retrieve(scope, text, { excludeRecordId: handle.recordId });
        if (!visitor) await this.memory.noteUserRecall(scope, text, {
          eventId: id, at: Date.now(), excludeRecordId: handle.recordId,
          confirmedRecordId: this.recalling.get(scopeKey(scope)),
        });
        assertCurrent();
        // 她也会需要你: this message may soothe her, or end the 低落 a need nobody answered left (释然); both lift the mood, so it comes
        // first and this very reply is written under the lifted mood. The one private line about it (only while she has a need, or just was
        // soothed or relieved), told once.
        const herNeedContext = forUser(() => this.herNeeds.chatTurn(scope.characterId), '');
        const worry = this.mood.worry.turn(scope.characterId, visitor, () => text); // I-313: before the readings: what they find goes before her own word
        const safetyContext = await this.safetyLines(id, text, scope.characterId, visitor); // I-117; before her state line: danger is hers to feel in this very reply (I-313)
        const serious = worriedFor(this.mood, scope.characterId); // then nothing of her own is said, and nothing asked of you
        // I-078 第 2 步: "醒醒" in the user's own words wakes her at once (before her state line, so this reply is written awake but
        // groggy); any other message wakes her a little (the chat event below).
        if (explicitWakeRequest(text)) this.mood.wakeByWords(scope.characterId, id);
        // I-139: the light mood line (no numbers) and no routed why: the care text in the fixed prompt replaces every why variant.
        const relaxed = getPromptSwitches().relaxed === true ? { language: this.language(scope.characterId) } : null;
        const stateContext = relaxed ? this.mood.chatContext({ relaxed: true, language: relaxed.language, characterId: scope.characterId })
          : this.mood.chatContext({ characterId: scope.characterId, ...(!visitor && (getPromptSwitches().situation || getPromptSwitches().route) ? { today: this.todayForSituation(scope) } : {}) });
        const told = withMoodWords(this.mood, stateContext, { ...scope, id, persona, talk: conversationId, visitor, english: relaxed?.language === 'en' });
        // Round 2 (shared/brain/prompt-route.ts): on a boundary turn the routed mode puts the short why before her state.
        const routedWhy = !relaxed && getPromptSwitches().route && boundaryKinds(text).length ? routedWhyBlock() : '';
        // I-089 item 5: only this message's length and time count toward the day's read; her fresher judgment wins.
        if (!visitor) this.dayRead.noteMessage(text.length);
        const userStateContext = forUser(() => this.userState.chatContext(scope.characterId) || this.dayRead.chatContext(), '');
        const careAskedContext = forUser(() => this.careAsked.line(conversationId, text), ''); // I-017: the kinds of care she has already asked in this stretch
        // 她自己的生活: the user is back; this one turn may hear what she was doing (taken once).
        const herLifeContext = this.herLife[visitor ? 'visitorTurn' : 'chatTurn'](scope.characterId);
        // 熟悉度: a plain yes to her nickname question is read first; then the lines a session opens with.
        if (!visitor) await this.relationship.resolveNickname(scope.characterId, conversationId, text).catch(() => null); // a visitor neither answers it nor is asked
        const ownerSeat = own ? null : this.owners.seat(scope.characterId), userHad = (ownerSeat ? ownerSeat.opened : this.relationshipOpened) === conversationId, firstTurn = !visitor && !userHad, ownTag = this.openingTag(conversationId, visitor, userHad);
        if (visitor) this.visitorTurn = id; else if (ownerSeat) ownerSeat.opened = conversationId; else this.relationshipOpened = conversationId;
        const relationshipOpening = withRealerEmotions(this.relationship.opening(scope.characterId, { firstTurn, userTurn: !visitor }), this.realerEmotions(scope.characterId), relaxed);
        const nicknameAsk = !visitor && !serious && !options.settingProposal?.instruction && !options.herFolder?.instruction && !options.herFolderHint
          && this.relationship.nicknameAsk(scope.characterId, { conversationId, userState: this.userState.current(scope.characterId)?.state ?? null });
        assertCurrent();
        // I-021 删除一致性: a note the user deleted (or a memory removed) while this turn waited above is not handed over: recall
        // again. Nothing awaits between here and the persona below. Unchanged otherwise, so ordinary turns recall exactly once.
        const recalledAt = this.memory.recallRevision();
        if (recalledAt !== recallRevision) recalled = this.memory.retrieve(scope, text, { excludeRecordId: handle.recordId });
        const recentLengthContext = visitor ? '' : this.recentLength(scope, conversationId); // I-300: numbers only; read after the last await (c599), so a record deleted meanwhile is not counted
        const heardAt = asHeard(() => this.mood.event({ type: 'chat', id, reason: '收到用户聊天' }, scope.characterId));
        // M1: "跳一个" is only a request that adds to her own want to dance for a while; she decides (shared/actions/dance-request.ts).
        if (scanDanceRequest(text)) this.mood.noteDanceRequest(id, scope.characterId);

        let archival = Promise.resolve(); const gaps = new StreamGapProbe(); // 2026-11-24: where the text stopped arriving (electron/brain/stream-gaps.ts)
        let archiveFailure: unknown;
        let deliveryFailure: unknown;
        let finished = false;
        let finishing: Promise<void> | undefined;
        let body = '';
        let completedSpeechMood: SpeechMood | null = null;
        let completedProfileReply = false;
        let completedSettingProposal: string | null = null, completedWant = false;
        let completedHerFile: string | null = null;
        let completedLookOffer = false;
        let emptied = false;
        const { actions: offeredActions, options: tail } = tailOffers(own, this.chatActions, this.speakOnlyJudge, scope.characterId);
        // T-250: doubled emphasis markers (**晶莹**) are dropped here, so the bubble, the voice, the proofs and the archive see one text.
        const emphasis = new EmphasisStream(delta => {
          if (!delta) return; gaps.shown(delta.length);
          body += delta;
          // Drain text produced before invalidation into its old archive only.
          archival = archival.then(async () => { await this.memory.appendAssistant(scope, id, delta, Date.now()); })
            .catch(error => { archiveFailure ??= error; });
          if (current() && !deliveryFailure) {
            try { emit('delta', delta); } catch (error) { deliveryFailure = error; }
          }
        });
        const spoken = this.language(scope.characterId), protocol = new MoodReplyProtocol(delta => emphasis.push(delta), {
          ...(options.textMemorial && !nicknameAsk ? {textMemorial:{userText:text,persona,mood:stateContext,context:'当前已授权普通聊天中的文字；只可内部准备一次文本纪念邀请，不在本轮正文提问，不保存任何资料。'}} : {}),
          ...(options.settingProposal ? { settingProposal: options.settingProposal } : {}),
          ...(options.herFolder ? { herFolder: options.herFolder } : {}),
          ...(options.herFolderHint ? { folderHint: options.herFolderHint } : {}), // I-056
          ...(nicknameAsk ? { nicknameAsk: true } : {}),
          ...tail, worry: worry.asks(),
          speakers: speakersFromPersona(persona),
          chineseChat: chatLooksChinese(text, persona, spoken),
          englishAsked: asksForEnglish(text, spoken), englishTalk: talkInEnglish(herLastSaid(this.memory, scope)),
          ...(this.replyOpening ? { opening: this.replyOpening } : {}), userText: text,
          moodNow: getPromptSwitches().situation ? '' : this.tailMoodNow(scope.characterId), ...(this.tailGuideBefore ? { guideBefore: true } : {}),
          ...(speakOnlyJudge ? { speakOnly: true } : {}), // I-098: no state tail unless the turn needs it as a carrier
        });
        const speakKind: SpeakOnlyTurnKind | null = this.speakOnlyJudge ? (protocol.tailless ? 'judge' : 'tail') : null;
        let judged: Promise<SpeakOnlyOutcome | null> = Promise.resolve(null);
        const recordId = handle.recordId;
        // The late window (Codex T-222 E04): taken back after this, while the message waits for the process, it is still dropped.
        const withCurrentRecall = recallLateCheck({ recalled, revision: recalledAt, currentRevision: () => this.memory.recallRevision(),
          recallNow: () => this.memory.retrieve(scope, text, { excludeRecordId: recordId }), changed: kept => { recalled = kept; } });
        const turn: CompanionTurn = {
          scope: { ...scope }, recordId, id,
          relationshipOpening: relationshipOpening?.text ?? '', relationshipTag: relationshipOpening ? relationshipOpening.tag + ownTag : '', relationshipMemes: relationshipOpening?.memes ?? true, userFirst: firstTurn,
          persona: buildCompanionPersona({ persona, relationship: relationshipOpening?.text, stateContext: [routedWhy, told, relationshipOpening?.today].filter(Boolean).join('\n\n'), userState: userStateContext, herLife: serious ? '' : herLifeContext, herNeed: serious ? '' : herNeedContext, careAsked: careAskedContext, recentLength: recentLengthContext, safety: safetyContext, memories: recalled, protocolInstruction: protocol.instruction(),
            // I-098 C and D: the human speaking rules; the settings catalog only when asked about.
            // I-139: the one rhythm sentence instead (its honesty lines: the fixed prompt's technical notes).
            ...(speakOnlyJudge ? { replyInstruction: relaxed ? i139Text(RHYTHM_LINE, relaxed.language) : SPEAK_ONLY_REPLY_INSTRUCTION, ...settingsCatalogFor(text, options.settingProposal) } : {}) }),
          withCurrentRecall,
          speakOnly: speakKind, cardLanguage: spoken,
          speakOnlyJudged: () => judged,
          speechMood: () => current() && completedSpeechMood ? { ...completedSpeechMood } : null,
          profileReplyAccepted: () => current() && completedProfileReply,
          textMemorialProposal: () => current() && completedProfileReply ? protocol.textMemorialProposal() : null,
          settingProposal: () => current() ? completedSettingProposal : null,
          wantsSetting: () => current() && completedWant,
          herFileProposal: () => current() ? completedHerFile : null,
          lookOffer: () => current() && completedLookOffer,
          emptyReply: () => emptied,
          // finish() runs the protocol's last flush synchronously, before it first awaits, so `body` is final once `finished` is set.
          shownReply: () => finished && current() && !deliveryFailure ? body : null,
          push: (type, value) => {
            if (finished || !current()) return;
            if (type === 'delta') { gaps.raw(value, body.length); protocol.push(value); }
            else if (!deliveryFailure) { try { emit(type, value); } catch (error) { deliveryFailure = error; } }
          },
          finish: status => {
            if (finishing) return finishing;
            finished = true;
            if (status !== 'complete') this.mood.cancelChatGesture(id);
            finishing = (async () => {
              try {
                const valid = current();
                let appraisal = protocol.finish(status === 'complete' && valid);
                emphasis.flush();
                let judgeLater = false;
                // Everything the reply said was an internal draft: archived as a failed reply, no mood, no gesture.
                emptied = status === 'complete' && valid && protocol.emptiedByFilter();
                const whole = emptied;
                // F4: nothing of the reply is left, so she says one short line of her own (no model call) as this turn's reply.
                let filled = false;
                if (emptied && this.draftFill) {
                  try {
                    // Behind the few characters that were out before the rest proved not to be hers (onlyLabelShown, onlyResidue): on a line of its own.
                    const line = (/\S/u.test(body) ? '\n' : '') + this.draftFill.pick(this.primaryOf(scope.characterId), scope.characterId);
                    if (line.trim()) {
                      body += line; filled = true; emptied = false;
                      appraisal = null; // a tail that came with nothing but draft still moves no mood, as before
                      archival = archival.then(async () => { await this.memory.appendAssistant(scope, id, line, Date.now()); })
                        .catch(error => { archiveFailure ??= error; });
                      if (!deliveryFailure) { try { emit('delta', line); } catch (error) { deliveryFailure = error; } }
                    }
                  } catch { /* she then fails the old way: emptied stays true */ }
                }
                if (emptied) this.mood.cancelChatGesture(id);
                // Developer mode only: how much was cut and of which shapes (never the text), as a count line.
                const drops = protocol.draftDrops();
                try { const cut = draftFilterInput(scope.characterId, drops, whole, filled); if (cut) this.journalNote?.(cut); } catch { /* the journal never changes a reply */ }
                // I-046: the check before the reply is kept (how the opening marker went, protocol words left), names and numbers only.
                try { const check = replyCheckInput(scope.characterId, status === 'complete' && valid ? protocol.replyCheck() : null, whole, filled); if (check) this.journalNote?.(check); } catch { /* the journal never changes a reply */ }
                try { const g = streamGapsInput(scope.characterId, gaps); if (g) this.journalNote?.(g); } catch { /* the journal never changes a reply */ }
                if (drops.length && this.mood.isDeveloperMode()) {
                  console.info('[soft hearts] reply draft filter', JSON.stringify(drops), whole ? (filled ? 'whole reply dropped, filled' : 'whole reply dropped') : '');
                  void appendBounded(this.draftFilterLog, draftFilterLine(drops, whole, Date.now())).catch(() => {});
                }
                await archival;
                // 2026-11-26 sweep: text not all archived is no complete reply (finished once, as an error).
                const closed = await this.memory.finishTurn(scope, id, valid ? (emptied || archiveFailure ? 'error' : status) : 'stopped', Date.now());
                // Nothing below happens unless the archive kept it as complete, just now, and nothing changed during that await.
                const counts = closed && settlement.count() && current();
                if (counts) judgeLater = replyCounted({ mood: this.mood, chatActions: this.chatActions, judge: this.speakOnlyJudge, note: input => this.journalNote?.(input), userState: this.userState,
                  dayRead: this.dayRead, relationship: this.relationship, safety: this.safety, careAsked: this.careAsked, nicknameRoute: this.nicknameRoute,
                  recalled: memory => { if (memory) this.recalling.set(scopeKey(scope), memory); else this.recalling.delete(scopeKey(scope)); } },
                { id, characterId: scope.characterId, conversationId, own, expressionToken, appraisal, protocol, user: text, reply: body, heardAt, persona, delivered: !deliveryFailure, filled, judged: speakKind === 'judge', memories: recalled, visitor, worry, current });
                if (archiveFailure) throw new Error(`聊天文字保存失败：${String(archiveFailure)}`);
                if (deliveryFailure) throw new Error('聊天界面已关闭或无法接收输出，已保留产生的文字。');
                // Ended already by someone else (or gone): a late 'complete' says so instead of passing for done.
                if (!closed && status === 'complete' && settlement.mayComplete()) throw new Error('这轮聊天已经结束。');
                if (counts) {
                  completedSpeechMood = {
                    context: appraisal?.context ?? 'neutral',
                    primary: this.primaryOf(scope.characterId),
                    gesture: appraisal?.gesture ?? 'none',
                  };
                  // I-098: with no tail asked, a complete, current, kept reply stands for an accepted tail (the profile's gate).
                  completedProfileReply = !!appraisal || judgeLater;
                  completedSettingProposal = protocol.settingProposal(); completedWant = protocol.wantsSetting();
                  completedHerFile = protocol.herFileProposal();
                  completedLookOffer = isLookOffer(body);
                  if (judgeLater && speakOnlyJudge) judged = speakOnlyJudgment({ mood: this.mood, judgeNow: () => this.speakOnlyJudge, moodNow: () => this.tailMoodNow(scope.characterId),
                    note: input => this.journalNote?.(input), chatActions: this.chatActions, userState: this.userState, dayRead: this.dayRead, relationship: this.relationship }, speakOnlyJudge, { id, characterId: scope.characterId, conversationId, userText: text,
                    reply: body, persona, actions: offeredActions, expressionToken, visitor, current });
                }
              } finally { this.activeTurns.delete(turn); }
            })();
            return finishing;
          },
        };
        this.activeTurns.add(turn);
        return turn;
      } catch (error) {
        if (fresh && ![...this.activeTurns].some(turn => turn.id === id && sameScope(turn.scope, scope))) this.mood.cancelChatGesture(id);
        // No failed setup may retain a streaming slot after its user original.
        if (handle) { this.safety?.over?.(id); await this.memory.finishTurn(scope, id, current() ? 'error' : 'stopped', Date.now()).catch(() => {}); }
        throw error;
      }
    });
  }

  /** I-300: how long the last few messages were (shared/brain/recent-length.ts); '' with too little chat or unreadable records. Never throws. */
  private recentLength(scope: MemoryScope, conversationId: string, now = Date.now()): string {
    try { const own = this.memory.recentOwnTurns(scope, conversationId, RECENT_LENGTH_TURNS); return recentLengthLine(own.messages, [...own.times, now]) + recentAskingLine(own.messages, this.language(scope.characterId)); } catch { return ''; }
  }

  /** Recall comes from the caller. */
  private voiceLegSources(scope: MemoryScope, conversationId: string, persona: string, visitor: boolean) {
    return { scope, persona, ...(visitor ? {} : { userState: this.userState }), ...(this.replyOpening ? { opening: this.replyOpening } : {}), recallRevision: () => this.memory.recallRevision(),
      language: () => this.language(), herLast: () => herLastSaid(this.memory, scope), recentLength: (at: number) => visitor ? '' : this.recentLength(scope, conversationId, at), ...(this.speakOnlyJudge ? { emoji: this.speakOnlyJudge } : {}),
      ...(getPromptSwitches().relaxed === true ? { relaxed: true } : {}) }; // I-139
  }
  /** I-257: a preview never marks a milestone told. */
  previewVoiceLeg(text: string, persona: string): PreparedVoiceLeg {
    const { scope, conversationId } = this.turnSeat();
    const rel = this.relationship.spoken(conversationId, 'early', null);
    return prepareVoiceLeg({ ...this.voiceLegSources(scope, conversationId, persona, false), worry: this.mood.worry.turn(scope.characterId, false, () => text), mood: { chatContext: options => this.mood.previewChatContext({ ...options, heard: '收到用户语音' }) }, recall: value => this.memory.previewRecall(scope, value) },
      text, undefined, '', rel.milestone(scope.characterId)?.line, rel.address(scope.characterId));
  }

  /** ./keep-sealed.ts */
  keepSealedVoice(said: SealedWords): Promise<void> { const seat = this.turnSeat(); return this.serialize(() => keepSealed(this.memory, seat, said)); }
  /** One accepted event for a voice group; its later legs do not call begin(). */
  beginVoiceGroup(id: string, text: string, persona: string, options: { speaker?: 'visitor'; words?(said: string): void } = {}): Promise<VoiceCompanionGroup> {
    const { visitor } = turnSpeaker(options.speaker); // as in begin()
    const seat = this.turnSeat(), { scope, conversationId } = seat; // I-209 step 2: a voice group is the desktop companion's (a call with the one on stage)
    const expressionToken = this.mood.get().token;
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(id)
      || typeof text !== 'string' || !text.trim() || text.length > 16000 || text.includes('\0'))
      throw Error('连续语音身份或原文不正确。');
    const current = seat.current, fresh = !this.memory.hasTurn(scope, id); // as in begin()
    // One ending per utterance, as for a typed reply (electron/memory/turn-settlement.ts).
    const settlement = new TurnSettlement(current, ending => { if (ending !== 'complete') this.mood.cancelChatGesture(id); });
    if (fresh) { this.speakOnlyJudge?.heard(scope.characterId, id); this.mood.beginChatGesture(id, expressionToken); try { this.chatActions?.cancel(); } catch { /* nothing waiting */ } }
    return this.serialize(async () => {
      let handle: MemoryTurnHandle | undefined;
      const assertCurrent = () => { if (!current()) throw Error('连续语音所属角色或对话已改变。'); };
      try {
        assertCurrent();
        if ([...this.activeTurns].some(turn => turn.id === id && sameScope(turn.scope, scope))) throw Error('连续语音已开始。');
        await this.relationship.prepare(scope, dayOf => this.memory.chatActivity(scope, dayOf)).catch(() => {});
        assertCurrent();
        handle = await this.memory.beginTurn(scope, { id, userText: text, at: Date.now(), conversationId, ...(visitor ? { speaker: 'visitor' as const } : {}) }, settlement);
        assertCurrent();
        if (!this.isOpenTurn(scope, handle.recordId, id)) throw Error('连续语音已经结束。');
        if (!visitor) await this.memory.noteUserRecall(scope, text, { eventId: id, at: Date.now(), excludeRecordId: handle.recordId,
          confirmedRecordId: this.recalling.get(scopeKey(scope)) });
        assertCurrent();
        // 她也会需要你: a spoken sentence soothes her like a typed one (no extra line).
        if (visitor) this.visitorTurn = id; else this.herNeeds.interact(scope.characterId, 'chat', 1);
        // 她自己的生活: speaking to her ends her own thing at once; its line waits for a typed turn.
        this.herLife[visitor ? 'visitorTurn' : 'interact'](scope.characterId);
        let all = text; const worry = this.mood.worry.turn(scope.characterId, visitor, () => all); // I-313, as in begin()
        // What the user said (each leg): the help card (I-117), a name.
        const heard = (said: string) => { all = said; try { this.safety?.read(id, said, visitor, scope.characterId); } catch { /* never blocks her */ } if (!visitor) { this.userAt = this.mood.clock(); this.relationship.askSpoken(id, said); } }; heard(text);
        if (explicitWakeRequest(text)) this.mood.wakeByWords(scope.characterId, id); // I-078 第 2 步: "醒醒" said aloud too
        if (!visitor) this.mood.care.heard(id, conversationId);
        this.mood.event({ type: 'chat', id, reason: '收到用户语音' }, scope.characterId);
        const recordId = handle.recordId;
        const group = new VoiceCompanionGroup({ id, recordId, initialText: text,
          ...this.voiceLegSources(scope, seat.conversationId, persona, visitor), memory: this.memory, mood: this.mood, worry, expressionToken, ...(visitor ? {} : { relationship: this.relationship.spoken(seat.conversationId, id, this.nicknameRoute) }), words: options.words,
          current: () => current() && settlement.standing, // its closing line was not 'complete': nothing the utterance brings is used
          recall: value => this.memory.retrieve(scope, value, { excludeRecordId: recordId }),
          fill: () => this.draftFill?.pick(this.primaryOf(scope.characterId), scope.characterId) ?? null,
          heard, safety: this.safety, visitor, closed: () => { this.activeTurns.delete(group); },
        });
        const end = group.finish.bind(group);
        group.finish = status => { settlement.revoke(); return end(status); }; // a stop while its closing line still waits: not a complete reply
        this.activeTurns.add(group);
        return group;
      } catch (error) {
        if (fresh) this.mood.cancelChatGesture(id);
        if (handle) { this.safety?.over?.(id); await this.memory.finishTurn(scope, id, current() ? 'error' : 'stopped', Date.now()).catch(() => {}); }
        throw error;
      }
    });
  }

  removeMemory(id: string, beforeDelete?: (scope: MemoryScope) => Promise<void>): Promise<boolean> {
    if (typeof id !== 'string' || !id || id.length > 256 || id.includes('\0')) throw new Error('聊天记录编号不正确。');
    const scope = this.currentScope();
    return this.change([scope.characterId], async stopped => {
      await stopped;
      // An owned linked archive must be removed under the same synchronous
      // context invalidation, before deleting the normal record itself.
      await beforeDelete?.(scope);
      const deleted = await this.memory.delete(scope, id);
      // What she concluded about him from a chat the user just deleted goes with it.
      if (deleted) { this.userState.clear(scope.characterId); this.dayRead.clear(); }
      // Never call newConversation() after an await: a provider may have changed.
      await this.memory.seal(scope);
      this.enterConversation(scope);
      this.recalling.clear();
      return deleted;
    });
  }

  /**
   * I-014 回收站: the current character's whole chat memory leaves (into the recycle bin, `forget`), under the same
   * context invalidation as removeMemory: her turns stop first, then a fresh conversation starts so nothing she was told
   * in the forgotten chats rides along. Another character's (away, or on stage beside her) ends by itself: chatRemoved.
   */
  forgetCurrentMemories<T>(forget: () => Promise<T>): Promise<T> {
    const scope = this.currentScope();
    return this.change([scope.characterId], async stopped => {
      await stopped;
      const result = await forget();
      this.userState.clear(scope.characterId); this.dayRead.clear();
      await this.memory.seal(scope);
      this.enterConversation(scope);
      this.recalling.clear();
      return result;
    });
  }

  /**
   * Every writer this service owns, saved now (the quit path and tests await this before the folder may go). When Windows is ending the session
   * (electron/foundation/at-once.ts) a change still under way is not waited for: it may never come back, and her mood would go with it.
   */
  async flush(): Promise<void> {
    if (!lastWrites.ending) await this.operations;
    const stopped = this.stopActiveTurns();
    if (!lastWrites.ending) await stopped;
    this.moodJournal?.flushTouch(); // 体验记录: a run of pats still open becomes its line before quitting.
    // Every store is flushed even when one fails (a corrupt mood file used to stop here, losing 熟悉度 and her life on quit); the first failure
    // is reported after. 熟悉度, her own life and her needs save on their own queues and 1 s timers: a pending save is written now.
    // The one list of stores with a pending write: a new store is added HERE, nothing else on the quit path to remember.
    const stores: Array<() => Promise<unknown>> = [() => this.memory.flush(), () => this.mood.flush(), () => this.relationship.flush(), () => this.herLife.settle(), () => this.herNeeds.settle(), () => this.speechBeats.archive.flush()];
    const failed: unknown[] = [];
    await Promise.all(stores.map(work => work().catch(error => { failed.push(error); })));
    if (failed.length) throw failed[0];
  }
  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    this.pendingOperations++;
    const result = this.operations.then(operation, operation).finally(() => { this.pendingOperations--; });
    this.operations = result.catch(() => {});
    return result;
  }
  private async stopActiveTurns(stops: OwnersStopped = 'all'): Promise<void> {
    // Original callers see storage failures; a later switch must still release UI. I-209 step 2: only the turns of `stops`.
    await Promise.allSettled([...this.activeTurns].filter(turn => stops === 'all' || stops.includes(turn.scope.characterId)).map(turn => turn.finish('stopped')));
  }
  private isOpenTurn(scope: MemoryScope, recordId: string, id: string): boolean {
    let offset = 0;
    while (true) {
      const page = this.memory.read(scope, recordId, { messageOffset: offset, messageLimit: 10, textLimit: 1 });
      if (!page) return false;
      const message = page.messages.find(item => item.turnId === id && item.role === 'assistant');
      if (message) return message.status === 'streaming';
      if (page.nextMessageOffset === undefined) return false;
      offset = page.nextMessageOffset;
    }
  }
}
