import { quickLineWithClaude } from '../../initiative';
import { WarmLine, WARM_LINE_DEFAULTS, type WarmLineOptions } from '../../initiative';
import { MOOD_LABELS, type MoodView } from '../../../shared/mood/mood-runtime';
import type { MoodContext, MoodValues } from '../../../shared/foundation/mood';
import type { ChatActionWord } from '../../../shared/brain';
import { DISPOSITIONS, DISPOSITION_IDS, deriveDispositions, type Dispositions } from '../../../shared/behaviors/reactions/dispositions';
import { REACTION_KNOBS } from '../../../shared/behaviors/reactions/knobs';
import type { MoodReactionPort, ReactionAsk, ReactionPerformed, ReactionPerformer } from '../../../shared/behaviors/reactions/interface';
import { readReactionStageReply, type ReactionStageAnswer, type ReactionStageCue } from '../../../shared/behaviors/reactions/stage';
import { secretLineId, type SecretSignalCue } from '../../../shared/behaviors/secret-signal';
import type { ReactionDispositionsView, ReactionSwitchView, ReactionsBroadcast } from '../../../shared/behaviors/reactions/views';
import type { HerLine } from './host-ports';
import { ReactionHost, type ReactionHostOptions, type ReactionJournalInput, type ReactionNowSource, type ReactionQuiet, type ReactionSafetyPort, type ReactionSensePort } from './host';
import { createReactionPerformers } from './performers';
import { WarmQueue } from './warm-queue';
import { dangerQuiet, reactionQuiet } from '../../../shared/behaviors/reactions/quiet';
import { smallCallsKeepWarm, type SpeakOnlyWarmPort } from '../../brain';
import { ReactionStore } from './store';
import { herMoodNow } from '../../../shared/mood/reading';
import { chooseTasteFace, type Taste, type TasteWay } from '../../../shared/behaviors/taste-face';

const FATIGUE_WORDS: Readonly<Record<string, string>> = { 'light-drowsy': '有点困', drowsy: '犯困', 'falling-asleep': '快睡着了' };
const SLEEPY = new Set(['light-drowsy', 'drowsy', 'falling-asleep']);
const SLEEPING = new Set(['asleep', 'micro-awake']);

/** The mood host as the reactions use it (electron/mood/mood.ts MoodHost). */
export interface ReactionMoodPort {
  get(): MoodView;
  isTestMoodActive(): boolean;
  setReactionPort(port: MoodReactionPort | null): void;
  reactionBlush(characterId: string, id: string, strength: number, floor?: number): ReactionPerformed;
  /** I-312: what the answer says of how the user is (electron/mood/wants-host.ts). */
  readonly userLow?: { judged(id: string, raw: unknown): void };
  lift(lift: { id: string; delta: Partial<MoodValues>; reason: string; context?: MoodContext }, characterId?: string): void;
}

/** What electron/main.ts supplies: closures read only when needed. */
export interface ReactionsWiring {
  directory(): string | null;
  /** The last thing the character in front said (herLastLineFor); for one question about danger only (more-ask.ts). */
  herLine?(): HerLine | null;
  /** I-205: the recent-chat block for the judge's prompt (proactiveChatFor(..., 'judge')); `except`: without this turn. */
  recentChat?(except?: string): string;
  /** The switch's default when the user never chose: on, except the stable channel. */
  defaultEnabled: boolean;
  mood(): ReactionMoodPort | null;
  /** The active card's personality and description (her own text, not the user's). */
  persona(): string;
  /** She is in the companion window, shown: only then her reactions are asked for (the danger in a message always is: shared/behaviors/reactions/quiet.ts). */
  petVisible(): boolean;
  available(): boolean;
  /** Her small actions (electron/brain/chat-actions-host.ts ChatActionHost). */
  actions(): { offered(): ChatActionWord[]; perform(word: ChatActionWord): Promise<{ played: boolean; status: string }> } | null;
  /** desk:reaction to the companion window (false when it is not on screen). */
  stage(cue: ReactionStageCue): boolean;
  /**
   * The companion window's webContents id. When given, the stage's answer to each cue (desk:reactionResult, companion window only) is awaited, so the
   * record says what the stage did; without it a sent cue counts as done (tests).
   */
  petSender?(): number | null;
  /** Tests only: how long to wait for that answer (default REACTION_STAGE_ANSWER_MS). */
  stageAnswerMs?: number;
  journal?(entry: ReactionJournalInput): void;
  /**
   * I-136: every decided reaction, the same closed entry as the journal's (the touch brain keeps what she showed for a pat, a pinch,
   * a snack or a click, to tell her next turn), and the user message it was decided for (null: none). Never changes a reaction.
   */
  played?(entry: ReactionJournalInput, message: string | null): void;
  /** Both views changed: the control window hears it (desk:reactions). */
  broadcast?(view: ReactionsBroadcast): void;
  /** Her reply is running (a chat task in flight): the warm haiku is never started or rebuilt then. */
  chatBusy?(): boolean;
  /**
   * I-098 她只管说话 is on (electron/brain/speak-only/rules.ts): each message also takes a second, short step on the warm haiku (the mood
   * book, electron/brain/speak-only/route.ts), so the warm process retires after twice the calls (the same number of messages as before;
   * its character limit still keeps the context short).
   */
  speakOnly?: boolean;
  /** I-040 看一眼、听一下: the senses question on the same haiku call (electron/senses/sense-router/host.ts SenseRouterHost.port). */
  senses?: ReactionSensePort;
  /** I-117: the closed danger field on the same haiku call (electron/safety/wiring.ts reactionPort). */
  safety?: ReactionSafetyPort;
  /** Tests only. */
  ask?: ReactionAsk;
  /** Tests only: the warm haiku (default: a WarmLine; none when `ask` is given and this is not). */
  warm?: ReactionWarmPort | null;
  /** Tests only: seams for the default WarmLine (it is then built even when `ask` is given). */
  warmLine?: Partial<WarmLineOptions>;
  performers?: Readonly<Record<string, ReactionPerformer>>;
  host?: Partial<Pick<ReactionHostOptions, 'clock' | 'timers' | 'knobs' | 'localDate' | 'random' | 'table' | 'id'>>;
}
/** The warm haiku as the reactions use it (electron/initiative/inner-loop/warm-line.ts WarmLine). */
export interface ReactionWarmPort {
  readonly ready: boolean;
  readonly alive: boolean;
  /** A call runs on it now (absent: the wiring's own count of calls in flight decides). */
  readonly calling?: boolean;
  /** A call about this character may go to it (absent: about any). */
  takes?(whose: string | null | undefined): boolean;
  want(delayMs?: number, reset?: boolean): void;
  ask(prompt: string, signal: AbortSignal, whose?: string | null): Promise<string>;
  /** The user deleted something it may have heard. */
  forget?(): void;
  /** Another character is in front. */
  frontChanged?(): void;
  stop(): void;
  dispose(): void;
}
/** After the app starts, the warm haiku is started this much later at the earliest (and only while her reply is not running). */
export const REACTION_WARM_STARTUP_MS = 15_000;
/** How long the host waits for the companion window to say what it did with a cue (the stage answers in the same frame; this only covers a lost message). */
export const REACTION_STAGE_ANSWER_MS = 2_000;
type Register = (method: string, operation: (sender: number, ...args: any[]) => unknown, controlOnly?: boolean) => void;

/**
 * Whether the reactions build their own warm haiku (WarmLine). Tests that hand in `ask` get none unless they also give WarmLine seams.
 * I-246 step 4: and only when the block on the small-call socket keeps a warm process (brain small-call/index.ts smallCallsKeepWarm);
 * otherwise every reaction call is a one-off through smallCall.
 */
export function reactionsWantWarmLine(wiring: Pick<ReactionsWiring, 'ask' | 'warmLine'>, keepsWarm: boolean = smallCallsKeepWarm()): boolean {
  if (wiring.warmLine) return true;
  return !wiring.ask && keepsWarm;
}

/**
 * I-037 新的反应方式 for the app: the store, the performers, the host, and five fixed IPC operations (reactionResult is the companion window's answer to a cue; getReactions, setReactions,
 * getReactionDispositions, setReactionDispositions; the channel desk:reactions). Brain interface (docs/claude/brain-interface.md):
 * its one call is electron/initiative/inner-loop/model.ts quickLineWithClaude (haiku, no tools, its own system prompt).
 */
export function createReactions(wiring: ReactionsWiring) {
  const safe = <T>(read: () => T, fallback: T): T => { try { return read(); } catch { return fallback; } };
  const store = new ReactionStore({ directory: () => wiring.directory(), defaultEnabled: wiring.defaultEnabled });
  const dispositionsOf = (view: MoodView): { values: Dispositions; stored: boolean; derived: Dispositions } => {
    const derived = deriveDispositions(view.parameters), stored = store.dispositions(view.characterId);
    return { values: stored ?? derived, stored: !!stored, derived };
  };
  const now = (): ReactionNowSource | null => {
    const mood = wiring.mood();
    if (!mood) return null;
    const view = mood.get();
    if (!view?.characterId) return null;
    const phase = view.fatigue?.phase ?? '';
    return { characterId: view.characterId, dispositions: dispositionsOf(view).values, mood: view.snapshot.primary, moodWords: MOOD_LABELS[view.snapshot.primary] ?? '',
      fatigue: FATIGUE_WORDS[phase] ?? '', sleepy: SLEEPY.has(phase), values: { ...view.snapshot.values }, baseline: { ...view.parameters.baseline }, evidence: view.parameters.evidence.level, persona: safe(() => wiring.persona(), ''),
      // I-136: the body path reads the mood values and her sleep pressure directly.
      boredom: view.snapshot.boredom, longing: view.snapshot.longing, A: typeof view.fatigue?.A === 'number' ? view.fatigue.A : null };
  };
  const inFront = (): string | null => safe(() => wiring.mood()?.get()?.characterId || null, null);
  const waiting = new Map<string, (answer: ReactionStageAnswer) => void>();
  /** The companion window's answer about `id`, within `ms`. */
  const answerTo = (id: string, ms: number): Promise<ReactionStageAnswer> => new Promise(resolve => {
    const timer = setTimeout(() => { waiting.delete(id); resolve('no-answer'); }, ms);
    timer.unref?.();
    waiting.set(id, answer => { clearTimeout(timer); waiting.delete(id); resolve(answer); });
  });
  const stage = (cue: ReactionStageCue): boolean | Promise<ReactionStageAnswer> => {
    const sent = wiring.stage(cue);
    if (!sent || !wiring.petSender) return sent;
    return answerTo(cue.id, wiring.stageAnswerMs ?? REACTION_STAGE_ANSWER_MS);
  };
  const performers = wiring.performers ?? createReactionPerformers({ mood: () => wiring.mood(), actions: () => wiring.actions(), stage });
  const oneShot: ReactionAsk = wiring.ask ?? (async (prompt, systemPrompt, signal) => (await quickLineWithClaude(prompt, systemPrompt, signal)).text);
  // The warm haiku (I-037, docs/claude/2026-11-07-reactions-warm-haiku.md): only while the switch is on and nothing keeps haiku quiet;
  // started and rebuilt only when her reply is not running. Its call is used whenever it is alive; otherwise a one-off call.
  const warm: ReactionWarmPort | null = wiring.warm !== undefined ? wiring.warm : !reactionsWantWarmLine(wiring) ? null : new WarmLine({
    systemPrompt: () => host.systemPrompt, allowed: () => host.on && (quiet() === null || (talked && !!wiring.safety && quiet(dangerQuiet) === null)), busy: () => safe(() => wiring.chatBusy?.() === true, false),
    whose: inFront,
    log: line => { try { console.info('[soft hearts] reactions haiku', line); } catch { /* Best effort. */ } },
    ...(wiring.speakOnly ? { maxTurns: WARM_LINE_DEFAULTS.maxTurns * 2 } : {}),
    ...wiring.warmLine,
  });
  const quiet = (why = reactionQuiet): ReactionQuiet | null => {
    const mood = wiring.mood();
    if (!mood) return 'unavailable';
    const view = mood.get();
    return why({ asleep: SLEEPING.has(view.fatigue?.phase ?? ''), expressions: !!view.expressions, testMood: safe(() => mood.isTestMoodActive(), false),
      shown: safe(() => wiring.petVisible(), false), available: safe(() => wiring.available(), false) });
  };
  /** The warm process is started while she is away (asleep, out, hidden) only once there is a message to ask about. */
  let talked = false;
  // One call at a time on the warm process, the newest message's first (warm-queue.ts): the reactions, an earlier message's danger, the mood book's step (I-098).
  const queue = warm ? new WarmQueue(warm) : null;
  const host: ReactionHost = new ReactionHost({
    ask: async (prompt, systemPrompt, signal, place) => {
      if (!(queue && warm?.alive && systemPrompt === host.systemPrompt)) return oneShot(prompt, systemPrompt, signal);
      return queue.ask(prompt, signal, () => oneShot(prompt, systemPrompt, signal), inFront(), place); // the host asks about the one in front only
    },
    askAlone: oneShot, herLine: () => wiring.herLine?.() ?? null,
    warm: () => warm?.ready === true,
    store, now, performers, quiet: () => quiet(), dangerQuiet: () => quiet(dangerQuiet),
    lift: (lift, characterId) => { wiring.mood()?.lift(lift, characterId); },
    heard: (id, raw) => { wiring.mood()?.userLow?.judged(id, raw); }, // I-312
    journal: (entry, message) => {
      try { wiring.journal?.(entry); } catch { /* the journal never changes a reaction */ }
      try { wiring.played?.(entry, message); } catch { /* I-136: what she showed is only remembered, never acted on here */ }
    },
    ...(wiring.recentChat ? { recentChat: wiring.recentChat } : {}), // I-205
    ...(wiring.senses ? { senses: wiring.senses } : {}),
    ...(wiring.safety ? { safety: wiring.safety } : {}), // I-117
    ...wiring.host,
  });

  /** MoodHost holds the port only while the switch is on (off: it behaves exactly as before). */
  const attach = () => { const mood = wiring.mood(); if (mood) safe(() => mood.setReactionPort(host.on ? { ...host.port, front: () => { safe(() => warm?.frontChanged?.(), undefined); } } : null), undefined); };
  const switchView = (): ReactionSwitchView => ({ enabled: store.enabled, chosen: store.chosen, defaultEnabled: wiring.defaultEnabled, today: host.todayCalls(),
    cap: host.capToday(), base: REACTION_KNOBS.callsPerDay, perChat: REACTION_KNOBS.callsPerChat, max: REACTION_KNOBS.callsPerDayMax });
  const items = DISPOSITION_IDS.map(id => ({ id, label: DISPOSITIONS[id].label, hint: DISPOSITIONS[id].hint }));
  const dispositionsView = (): ReactionDispositionsView => {
    const view = safe(() => wiring.mood()?.get() ?? null, null);
    if (!view?.characterId) return { characterId: null, values: null, stored: false, derived: null, items };
    const d = dispositionsOf(view);
    return { characterId: view.characterId, values: d.values, stored: d.stored, derived: d.derived, items };
  };
  const broadcast = () => { try { wiring.broadcast?.({ switch: switchView(), dispositions: dispositionsView() }); } catch { /* A closed window misses one update. */ } };
  const setEnabled = (value: unknown): ReactionSwitchView => {
    if (typeof value !== 'boolean') throw new Error('新的反应方式开关不正确。');
    store.setEnabled(value);
    host.switched();
    if (host.on) warm?.want(undefined, true); else warm?.stop();
    attach();
    broadcast();
    return switchView();
  };
  /**
   * The current character's six: some or all (0–100 integers), or null for "back to what the card gives". Returns the view, and
   * `before` (what was stored; null: nothing) so the agent channel can offer to undo it.
   */
  const setDispositions = (value: unknown): ReactionDispositionsView & { before: Dispositions | null } => {
    const view = wiring.mood()?.get();
    if (!view?.characterId) throw new Error('还没有角色。');
    let before: Dispositions | null;
    if (value === null) { before = store.dispositions(view.characterId); store.restore(view.characterId, null); }
    else before = store.setDispositions(view.characterId, value, dispositionsOf(view).values).before;
    broadcast();
    return { ...dispositionsView(), before };
  };
  const register = (scopedHost: Register) => {
    scopedHost('getReactions', () => switchView(), false);
    // The companion window's answer to a cue it was sent (what its stage did with it): the companion window only, exactly { id, result }.
    scopedHost('reactionResult', (sender, value) => {
      const reply = readReactionStageReply(value);
      if (!reply || sender !== wiring.petSender?.()) return false;
      const done = waiting.get(reply.id);
      if (!done) return false;
      done(reply.result);
      return true;
    }, false);
    // The switch and the sliders: the control window only (隐私与设置, 角色页); the agent channel calls the same operations.
    scopedHost('setReactions', (_sender, value) => setEnabled(value), true);
    scopedHost('getReactionDispositions', () => dispositionsView(), false);
    scopedHost('setReactionDispositions', (_sender, value, characterId) => {
      const here = safe(() => wiring.mood()?.get().characterId ?? null, null);
      if (here && characterId !== here) throw new Error('已经换了角色，刚才调的反应倾向没有保存。'); // the sliders were another one's
      return setDispositions(value);
    }, true);
  };
  /**
   * I-098 on: the warm haiku for the mood book's second step (electron/brain/speak-only/route.ts); null when it has no warm process at all.
   * idle(): this message's reaction call is over and nothing runs on the process.
   */
  const speakOnlyWarm = (): SpeakOnlyWarmPort | null => warm && queue ? {
    alive: whose => host.on && warm.alive === true && warm.takes?.(whose) !== false,
    calling: () => queue.calling,
    idle: async () => { await host.callSettled(); await queue.idle(); },
    ask: (prompt, signal, whose) => queue.ask(prompt, signal, () => Promise.reject(new Error('没有待命的进程。')), whose ?? null),
  } : null;
  // 尝出味道的脸 (shared/behaviors/taste-face/): picked here from her character, played by the companion window's stage. Not a haiku
  // reaction, so the 新的反应方式 switch does not gate it.
  const tasted = new Map<Taste, TasteWay>();
  let tastedBy = ''; // whose they are: a new character chooses freely
  const taste = (characterId: string, sessionId: string, kind: Taste): void => {
    if (characterId !== tastedBy) { tasted.clear(); tastedBy = characterId; }
    try {
      const current = now(), view = wiring.mood()?.get();
      if (!current || !view || current.characterId !== characterId || !view.expressions || SLEEPING.has(view.fatigue?.phase ?? '')) return;
      const cue = chooseTasteFace(`taste-${sessionId}`.slice(0, 160), kind, { dispositions: current.dispositions, intensity: view.snapshot.intensity.expression, sleepy: current.sleepy, mood: herMoodNow(view) },
        tasted.get(kind) ?? null, wiring.host?.random);
      if (!cue) return;
      if (stage(cue) !== false) tasted.set(kind, cue.way); // one that was never sent was not shown
    } catch { /* A face never changes a feed. */ }
  };
  return {
    taste, host, store, warm, performers, speakOnlyWarm, register, switchView, dispositionsView, setEnabled, setDispositions, attach, broadcast,
    load: async () => { await store.load(); attach(); if (host.on) warm?.want(REACTION_WARM_STARTUP_MS); },
    /** The user's message (typed or spoken), the same text Opus gets. Never awaited; nothing runs while the switch is off. */
    /** I-117: a message is at the door, before it waits for anything (brain-chat-wiring.ts). */
    came: (id: unknown) => { try { if (typeof id === 'string' && id) { host.came(id); wiring.safety?.came?.(id); } } catch { /* Never into her chat. */ } },
    userTurn: (id: string, text: unknown) => { try { talked = true; host.userTurn(id, text); if (host.on) warm?.want(); } catch { /* Never into her chat. */ } },
    /** Every visible delta of her reply to `id` (only the first one matters: haiku starts after her first character). */
    firstChar: (id: string) => { try { host.firstChar(id); } catch { /* Never into her chat. */ } },
    /** 暗号: her answer to your signal, played by the companion window's stage: true when it says it did; `said` when her line really came out, seconds later. */
    playSecret: async (cue: SecretSignalCue, said: () => void = () => {}): Promise<boolean> => {
      if ((await stage(cue)) !== 'played') return false;
      void answerTo(secretLineId(cue.id), cue.lineAt * 1000 + REACTION_STAGE_ANSWER_MS).then(answer => { if (answer === 'played') said(); });
      return true;
    },
    /** The user deleted some of a chat, or what she read: the process that heard the messages goes, whoever's they were (on stage it hears more than one's). */
    forgetHeard: () => { safe(() => warm?.forget?.(), undefined); },
    /** True while it gives each message's mood (the 心情调整员 then leaves messages alone). */
    on: () => host.on,
    /** I-136: a character's reaction dispositions (stored, or derived from the card), for the touch brain's own local choices. */
    dispositionsFor: (view: MoodView): Dispositions => safe(() => dispositionsOf(view).values, deriveDispositions(view.parameters)),
    dispose: () => { safe(() => wiring.mood()?.setReactionPort(null), undefined); host.dispose(); safe(() => warm?.dispose(), undefined); return store.flush(); },
  };
}
