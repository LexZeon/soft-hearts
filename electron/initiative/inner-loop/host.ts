import type { FatiguePhase } from '../../../shared/mood';
import type { HerLifeActivity, HerLifeSwitchOffer } from '../../../shared/stage';
import { innerLoopNightKey, type InnerLoopDiagnostic, type InnerLoopView } from '../../../shared/initiative/inner-loop';
import { RestReminderStore } from './rest-reminder-store';
import type { MoodParameters } from '../../../shared/foundation/mood';
import type { ProactiveSpeechLease, ProactiveSpeechOpportunity } from '../../../shared/brain';
import { proactiveTalk, type ProactiveTalk } from '../../../shared/behaviors/inner-rhythm/knobs';
import { VisionPresentationGuard, type VisionPresentationSurface } from '../../senses/vision-presentation-adapter';
import { innerLoopLocalMinute, innerLoopPrompt, innerLoopQuietAt, type InnerLoopContextSources } from './context';
import { InnerLoopDiagnostics } from './diagnostics';
import { InnerLoop, type InnerLoopClaim, type InnerLoopDependencies, type InnerLoopMessage } from './inner-loop';
import type { InnerLoopDaySource } from './her-day';
import type { CardLanguage } from '../../../shared/foundation/character-card';
import { decideWithClaude } from './model';
import { takeReach } from './reach';
import { ReminderAnyway, type PlainReminderPort } from './reminder-anyway';
import { waitLine } from '../moments/wait-line';
import { OpeningHost, type OpeningBudget, type OpeningHostOptions } from '../../brain';
import type { OpeningChoiceHost } from '../../../shared/brain';
import { userActivitySentence, userIsBusy } from '../../../shared/behaviors/user-activity/effects';
import { backSentence } from '../../../shared/behaviors/user-activity/presence';
import type { UserActivityView } from '../../../shared/senses';
import { interconnectTurnLine } from '../../brain';

/** Everything electron/main.ts supplies; each reader is called only at the moment it is needed. */
export interface InnerLoopHostOptions {
  gate: { tryAcquire(opportunity: ProactiveSpeechOpportunity, source: 'inner'): ProactiveSpeechLease | null };
  /** App setting `innerLoop` (default on). */
  setting(): boolean;
  /** MoodView.expressions ("暂停自动表现" off). */
  expressions(): boolean;
  /** The existing moodTimer canExpress gate. */
  canExpress(): boolean;
  /** Visible, no typing (userInputUntil), no drag, no chat, idle mood phase; without the speech-busy part. */
  current(): boolean;
  /** 2026-12-21: her answer to a touch asks the touch's own room (electron/wiring/touch-room-wiring.ts): the touch itself is no reason to be quiet. `done`: how it ended. */
  touch?: { free(): boolean; goesOn(): boolean; done(claimId: string, delivered: boolean): void; byHand(claimId: string): boolean };
  /** I-174 item 3: what keeps a line already offered (she is here, no message of yours under way); absent: current(). */
  holds?(): boolean;
  characterId(): string;
  gateScope(): string;
  parameters(): MoodParameters;
  fatiguePhase(): FatiguePhase | null | undefined;
  context: Omit<InnerLoopContextSources, 'now' | 'parameters'>;
  realize(claim: Readonly<InnerLoopClaim>, kind: 'look' | 'motion', eventId: string): void;
  releaseSpeech(claim: Readonly<InnerLoopClaim>): void;
  /** Same renderer channel and bubble as a visual initiative. */
  offer(message: InnerLoopMessage, soft?: boolean): boolean | void;
  cancelOffer(id: string): void;
  surface(): VisionPresentationSurface | null;
  /** Speech scope + vision generation: user input or a context change invalidates a shown line. */
  presentationIdentity(): string;
  archive(message: InnerLoopMessage, owner?: string, noAnswer?: boolean): Promise<void>;
  developerMode(): boolean;
  diagnosticsFile(): string | null;
  diagnosticsChanged(): void;
  /** 体验记录 (electron/memory/journal/sources.ts innerLoopInput): each decision in every mode; categories only, never the line she said. */
  journal?(entry: InnerLoopDiagnostic, characterId: string): void;
  /** A line of her own was delivered: the mood judge hears it (a paid call later). Not told while 「让她自己决定做什么」 is off: the reminder said then costs nothing. */
  herLine?(characterId: string): void;
  /** Called when an opportunity ends, to release request-scoped leases (user profile context). */
  settled?(): void;
  decide?: InnerLoopDependencies['decide'];
  /** I-309 B2: she chose to raise her hand (context.reach offered it). */
  raise?(): void;
  /**
   * Claude availability (electron/brain/chat-availability.ts): told after each model call. Our own timeout or a
   * cancellation is not reported (the signal was aborted on our side).
   */
  report?: { success(): void; failure(error: unknown): void };
  /** <profile>/inner-loop-state.json: the night of the last rest reminder. Omitted: no night reminder. */
  restReminderFile?: () => string | null;
  /** 她自己的生活 (electron/stage/her-life/host.ts): "换件事做" on motion opportunities. Omitted: no such option. */
  herLife?: {
    offer(characterId: string): HerLifeSwitchOffer | null;
    switch(characterId: string, activity: HerLifeActivity): boolean;
  };
  /** G1 猜拳 (electron/initiative/rps/host.ts): "邀请玩猜拳" on speech opportunities. Omitted: no such option. */
  play?: {
    eligible(characterId: string, quiet: boolean): boolean;
    invited(characterId: string): void;
  };
  /**
   * I-020 #10, look don't take (HerNeedsHost.hasSpeechChance): she has a small need she could speak about now. The opening choice
   * weighs it; only the inner loop's prompt (context.need) spends it. Omitted: never counted.
   */
  needReady?(characterId: string): boolean;
  /** I-006 第 1 步: whether the user is absorbed right now (electron/senses/user-activity.ts view). Leans the opening choice toward 这次不说 and adds one line to 【此刻】. Omitted: as before. */
  userActivity?: () => UserActivityView | null;
  /** I-020 #10: replaces the opening choice's picker (tests: a seeded random, or the fixed-order fake). */
  openingChoice?: OpeningChoiceHost;
  /**
   * I-050 她的文件夹 (electron/initiative/her-folder/keepsake.ts), optional: the opening choice gets a "给你留点东西" candidate. `peek` looks without
   * taking ('write' = she would leave a new keepsake, 'tell' = she holds one and would say a light line, null = neither now);
   * `write` starts the quiet writing for this cue (true = started); `line` is the written line for focus 'keepsake'; `counts` is
   * one counts-only line for the developer view. Omitted: no such candidate, exactly as before.
   */
  keepsake?: {
    peek(characterId: string): 'write' | 'tell' | null;
    write(characterId: string, cue: { readonly id: string; readonly at: number }): boolean;
    line(claim: Readonly<InnerLoopClaim>): string | null;
    counts?(characterId: string): string;
  };
  /**
   * I-086 她也照顾你 (electron/initiative/give/host.ts), optional: the opening choice gets a "递给你点东西" candidate. `peek` looks without taking (null:
   * nothing to hand over now; else the reasons from her hormones and mood values); `promptLine` is what she is about to hand over, for her
   * prompt (focus 'give'); `delivered` starts the stage once her line was shown. Omitted: no such candidate, exactly as before.
   */
  give?: {
    peek(characterId: string): { readonly leans: readonly { readonly text: string; readonly factor: number }[] } | null;
    promptLine(characterId: string): string;
    delivered(characterId: string, claimId: string, text: string): void;
    /** I-309 B20: whether she leaves a picture is asked in the same call ('' : not now); `answered` takes that field out of her answer before the usual reading. */
    picture: { ask(characterId: string, language: CardLanguage): string; answered(characterId: string, raw: string): string };
  };
  /**
   * I-188 她认出的时刻 (electron/initiative/moments/host.ts): the moment a cue carries (focus 'moment'), its line for her prompt, and how the
   * opportunity ended. Omitted: the focus is refused, exactly as before.
   */
  moment?: { current(characterId: string): { kind?: string; quietOk: boolean; night?: string; lastTry?: boolean } | null; promptLine(characterId: string): string; done(claimId: string, delivered: boolean, said?: string, cut?: boolean): void; silent?(claimId: string): void;
    /** I-304: whether the line being thought of for this cue is still wanted. Omitted: always. */
    goesOn?(claimId: string): boolean;
    /** What a line already offered is about is still there (cancelled, switched off: it is taken back). Omitted: always. */
    stands?(claimId: string, shown?: () => boolean): boolean;
    /** I-304: the facts of a wait for the user's answer that ended without one; '' for every other moment (then the loop's own prompt and small model). */
    waited?(characterId: string): string };
  /** 2026-12-25: the user's own reminder is said in plain words of this computer's when Claude cannot be asked (reminder-anyway.ts). Omitted: it waits, as before. */
  plainReminder?: PlainReminderPort;
  /** I-304: her line then, asked of the model she talks with (electron/brain/stage-chat/model.ts waitLineWithClaude). */
  askWaitLine?(prompt: string, signal: AbortSignal): Promise<string>;
  /** I-010 互动余额: the opening choice's soft cap (electron/brain/opening-host.ts OpeningBudget). Omitted: exactly as before. */
  budget?: OpeningBudget;
  /** I-066 你现在方便吗 (electron/brain/opening-host.ts OpeningHostOptions.presence). Omitted: exactly as before. */
  presence?: Omit<NonNullable<OpeningHostOptions['presence']>, 'characterId' | 'personality'>;
  /** 松绑 (electron/initiative/impulse/host.ts): each opening-choice candidate's factor from her urge. Omitted: exactly as before. */
  leans?: OpeningHostOptions['leans'];
  /** I-309 (see OpeningHostOptions.askHeld). */
  askHeld?: OpeningHostOptions['askHeld'];
  /** See OpeningHostOptions.visitor. */
  visitor?: OpeningHostOptions['visitor'];
  /** I-066 体验记录: why a speech cue did not reach the inner loop, and what became of a held intent (closed categories only). */
  speechCueJournal?: OpeningHostOptions['journal'];
  /** I-287 她的一天: what the one call may carry in addition (facts, the field to write it in) and what is done with the answer. Omitted: nothing is added. */
  herDay?: InnerLoopDaySource;
  clock?: () => number;
  /** I-013 L1: the random source of the call rhythm (tests: seeded). Default Math.random. */
  random?: () => number;
  /** 设置「她主动找你说话」 (AppSettings.proactiveTalk). Omitted or unknown: 适中, exactly as before. */
  talk?: () => ProactiveTalk | undefined;
  /** I-137: 三方互通 is on; 【此刻】 gets the one fact line (electron/brain/interconnect-line.ts). Omitted: no line, exactly as before. */
  interconnected?: () => boolean;
}

export interface InnerLoopHost {
  loop: InnerLoop;
  /** I-020 #10: who takes a mood cue (electron/main.ts's mood publish calls opening.claim). */
  opening: OpeningHost;
  presentation: VisionPresentationGuard;
  reminders: RestReminderStore | null;
  /** I-188: her moments (electron/initiative/moments/host.ts), set by their wiring; the 1-second clock ticks them beside the opening choice. */
  moments?: { tick(): void; clockMoved(by: number): void } | null;
  /** The computer's clock was moved (electron/mood/mood-clock.ts): the loop, the opening choice and her moments, each told once, here only. */
  clockMoved(by: number): void;
  view(): InnerLoopView;
  /** The line of this cue was worded by this computer (reminder-anyway.ts): no voice that bills is asked for it. */
  unbilled(id: string): boolean;
}

export function createInnerLoopHost(options: InnerLoopHostOptions): InnerLoopHost {
  const clock = options.clock ?? Date.now;
  const diagnostics = new InnerLoopDiagnostics({ enabled: options.developerMode, file: options.diagnosticsFile, changed: options.diagnosticsChanged });
  // 「让她自己决定做什么」 off lets through one thing only: a reminder the user set (reminder-anyway.ts).
  const on = (claimId?: string) => options.expressions() && (options.setting() || (!!claimId && anyway.users(claimId)));
  const live = (claimId?: string) => on(claimId) && options.current();
  const holds = (claimId?: string) => on(claimId) && (options.holds ? options.holds() : options.current());
  const presentation = new VisionPresentationGuard({ surface: options.surface, identity: options.presentationIdentity, eligible: holds }); // I-174: a line out is kept through a touch
  // I-066: 【此刻】 also says when the user just came back from a long absence (only the minutes; '' otherwise).
  const back = () => { try { return options.presence ? backSentence(options.presence.view()) : ''; } catch { return ''; } };
  /** I-309 B20: whose picture the prompt just built asks about (the loop builds a prompt and asks with it in one go, one at a time). */
  let pictureOf: string | null = null;
  const sources = (): InnerLoopContextSources => ({ ...options.context, now: clock, parameters: options.parameters,
    ...(options.give ? { give: (characterId: string) => options.give!.promptLine(characterId) } : {}),
    ...(options.give ? { givePicture: (characterId: string, language: CardLanguage) => {
      const text = options.give!.picture.ask(characterId, language);
      pictureOf = text ? characterId : null;
      return text;
    } } : {}),
    ...(options.moment ? { moment: (characterId: string) => options.moment!.promptLine(characterId) } : {}),
    // I-137: the 三方互通 fact rides on the same 【此刻】 line (a fact, not something to bring up).
    ...(options.userActivity || options.presence || options.interconnected ? { userActivity: () => [options.userActivity ? userActivitySentence(options.userActivity()) : '', back(),
      options.interconnected ? interconnectTurnLine(options.interconnected) : ''].filter(Boolean).join('') } : {}) });
  const reported = async <T>(ask: () => Promise<T>, signal: AbortSignal): Promise<T> => {
    try {
      const result = await ask();
      try { options.report?.success(); } catch { /* Availability bookkeeping never changes a decision. */ }
      return result;
    } catch (error) {
      if (!signal.aborted) { try { options.report?.failure(error); } catch { /* Same. */ } }
      throw error;
    }
  };
  const anyway = new ReminderAnyway(options.plainReminder, characterId => options.moment?.current(characterId)?.kind === 'reminder', undefined, () => !options.setting(), characterId => options.moment?.current(characterId)?.lastTry === true);
  const ownLine = (claim: Readonly<InnerLoopClaim>) => {
    const words = anyway.own(claim.characterId, claim.id);
    if (words) { options.context.visitor?.(); return async () => words; } // who it is made for is noted, as below
    if (!options.setting()) return async () => null; // switched off: she is never asked (only a reminder gets this far, and it waits)
    const waited = options.moment?.waited?.(claim.characterId), ask = options.askWaitLine;
    if (waited && ask) options.context.visitor?.(); // its own prompt, the user's: note who it is made for, so it is not shown to someone else
    return waited && ask ? waitLine(sources(), innerLoopLocalMinute(options.context, clock()), waited, (prompt, signal) => reported(() => ask(prompt, signal), signal)) : null;
  };
  // The camera's lines in the newest prompt, and whether the camera that read them is still on (the loop builds one prompt per opportunity).
  let eyes: { claim: string; stills: (() => boolean)[] } | null = null;
  const seeing = (claim: string): InnerLoopContextSources => {
    const given = sources(), still = options.context.cameraStill, stills: (() => boolean)[] = [];
    eyes = { claim, stills };
    if (still) for (const key of ['pose', 'look'] as const) {
      const read = given[key];
      if (read) given[key] = () => { const line = read(); if (line) stills.push(still[key]()); return line; };
    }
    return given;
  };
  const stillSeen = (claimId: string | undefined) => !claimId || eyes?.claim !== claimId || eyes.stills.every(still => still());
  const reminders = options.restReminderFile ? new RestReminderStore(options.restReminderFile) : null;
  const loop = new InnerLoop({
    gate: options.gate, clock, asOf: options.context.asOf, reminds: claimId => anyway.users(claimId),
    // Read the reminder night early so the first night chance after launch is not lost to loading.
    enabled: (focus, claimId) => { void reminders?.load(); if (focus === 'moment' && claimId) anyway.users(claimId, options.characterId()); return on(claimId); },
    canStart: focus => focus === 'touch' && options.touch ? options.touch.free()
      : (focus === 'moment' && anyway.mayStart(options.characterId()) || options.setting() && options.canExpress()) && options.current(),
    current: (focus, claimId) => stillSeen(claimId) && (focus === 'touch' && options.touch ? options.setting() && options.expressions() && options.touch.goesOn()
      : live(claimId) && (focus !== 'moment' || !claimId || options.moment?.goesOn?.(claimId) !== false)),
    holds: (focus, claimId, message) => stillSeen(claimId) && holds(claimId) && (focus !== 'moment' || !claimId
      || options.moment?.stands?.(claimId, message ? () => presentation.onScreen(message) : undefined) !== false),
    ...(options.touch ? { touch: { done: (claimId: string, delivered: boolean) => options.touch!.done(claimId, delivered), byHand: (claimId: string) => options.touch!.byHand(claimId) } } : {}),
    scope: () => { const characterId = options.characterId(), gateScope = options.gateScope(); return characterId && gateScope ? { characterId, gateScope } : null; },
    parameters: options.parameters,
    quiet: () => innerLoopQuietAt(options.fatiguePhase(), innerLoopLocalMinute(options.context, clock())),
    prompt: (claim, allowSpeech, quiet, herLife, play, focus, herDay) => { pictureOf = null; anyway.prepare(focus === 'moment' ? claim.characterId : null, claim.id); return innerLoopPrompt(seeing(claim.id), claim, allowSpeech, quiet, herLife, play, focus, herDay); },
    ...(options.herDay ? { herDay: options.herDay } : {}),
    play: options.play ? {
      eligible: (claim, quiet) => options.play!.eligible(claim.characterId, quiet.quiet),
      invited: claim => options.play!.invited(claim.characterId),
    } : undefined,
    herLife: options.herLife ? {
      offer: claim => options.herLife!.offer(claim.characterId),
      switch: (claim, activity) => { options.herLife!.switch(claim.characterId, activity); },
    } : undefined,
    decide: async (prompt, signal) => {
      const asked = pictureOf; pictureOf = null;
      const result = await anyway.answer(within => reported(() => (options.decide ?? decideWithClaude)(prompt, within), within), signal);
      if (signal.aborted || typeof result?.text !== 'string') return result;
      const text = asked === null ? result.text : options.give!.picture.answered(asked, result.text);
      return { ...result, text: takeReach(text, options.raise, signal) }; // I-309 B2
    },
    ...(options.keepsake ? { keepsake: { line: (claim: Readonly<InnerLoopClaim>) => options.keepsake!.line(claim) } } : {}),
    ...(options.give ? { give: { delivered: (claim: Readonly<InnerLoopClaim>, text: string) => options.give!.delivered(claim.characterId, claim.id, text) } } : {}),
    ...(options.moment ? { moment: { current: (characterId: string) => options.moment!.current(characterId), done: (claimId: string, delivered: boolean, said?: string, cut?: boolean) => options.moment!.done(claimId, delivered, said, cut), own: ownLine, silent: (claimId: string) => options.moment!.silent?.(claimId) } } : {}),
    realize: options.realize, releaseSpeech: options.releaseSpeech,
    // 2026-12-26: a line worded here goes out marked, to the window and to her voice (electron/voice/billed-voice.ts keepUnbilled).
    offer: (message, soft) => options.offer(anyway.wordedHere(message.id) ? { ...message, unbilled: true } as InnerLoopMessage : message, soft), cancelOffer: options.cancelOffer,
    present: (message, signal) => presentation.present(message, signal),
    presentationCurrent: message => presentation.current(message),
    archive: options.archive,
    record: (entry, characterId) => {
      diagnostics.record(entry);
      try { options.journal?.(entry, characterId); } catch { /* Keeping a record never changes a decision. */ }
      try { if (entry.decision === 'speak' && entry.result === 'delivered' && options.setting()) options.herLine?.(characterId); } catch { /* Same. */ }
    },
    restReminder: reminders ? {
      lastInteractionAt: () => options.context.lastInteractionAt(),
      nightKey: now => innerLoopNightKey(now, innerLoopLocalMinute(options.context, now)),
      used: night => reminders.used(night),
      remember: night => reminders.remember(night),
    } : undefined,
    settled: () => options.settled?.(),
    // I-013 L1: varied spacing, stretched at night and while the user is away (existing signals only: the last interaction and the activity view).
    rhythm: {
      random: options.random ?? Math.random,
      awayMinutes: () => { const at = options.context.lastInteractionAt(); return typeof at === 'number' && Number.isFinite(at) ? Math.max(0, (clock() - at) / 60_000) : null; },
      userAway: () => options.userActivity?.()?.state === 'away',
      ...(options.talk ? { talk: () => proactiveTalk(options.talk!()) } : {}),
    },
  });
  // I-020 #10: what she says at a speech opportunity is hers to pick (electron/brain/opening-host.ts).
  const opening = new OpeningHost({ loop, chooser: options.openingChoice, clock, asOf: options.context.asOf, ...(options.budget ? { budget: options.budget } : {}),
    innerOn: () => options.setting() && options.expressions(),
    play: options.play ? (characterId, quiet) => options.play!.eligible(characterId, quiet) : undefined,
    need: options.needReady ? characterId => options.needReady!(characterId) : undefined,
    busy: options.userActivity ? () => userIsBusy(options.userActivity!()) : undefined,
    keepsake: options.keepsake,
    ...(options.give ? { give: { peek: (characterId: string) => options.give!.peek(characterId) } } : {}),
    ...(options.presence ? { presence: { ...options.presence, characterId: options.characterId, personality: () => options.parameters().weights } } : {}),
    ...(options.speechCueJournal ? { journal: options.speechCueJournal } : {}),
    ...(options.leans ? { leans: options.leans } : {}),
    ...(options.askHeld ? { askHeld: options.askHeld } : {}),
    ...(options.visitor ? { visitor: options.visitor } : {}),
    releaseSpeech: (cue, characterId) => options.releaseSpeech({ id: cue.id, kind: 'speech', at: cue.at, characterId }),
    developerMode: options.developerMode, changed: options.diagnosticsChanged });
  const host: InnerLoopHost = { loop, opening, presentation, reminders, unbilled: id => anyway.wordedHere(id), clockMoved: by => { loop.clockMoved(by); opening.clockMoved(by); host.moments?.clockMoved(by); }, view: () => {
    let enabled = true, developerMode = false, characterId = '';
    try { enabled = options.setting(); } catch { enabled = true; }
    try { developerMode = options.developerMode(); } catch { developerMode = false; }
    try { characterId = options.characterId(); } catch { characterId = ''; }
    // The opening "why" lines: developer mode only, memory only (never the 体验记录, never a file).
    return { enabled, developerMode, recent: developerMode ? diagnostics.recent() : [], opening: developerMode && characterId ? [...opening.recent(characterId)] : [] };
  } };
  return host;
}
