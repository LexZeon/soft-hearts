import { smallCall } from '../../brain';
import { HER_VOICE_FORMAT_JSON } from '../../../shared/brain';
import { herVoiceRelaxed, herVoiceSystem } from '../../../shared/voice';
import { userProfileScopeId, type DiaryTicket, type UserProfileScope, type UserProfileStore } from '../user-profile';
import { saidWhileOn, type RecordedOnly } from '../recording-gaps';
import { DIARY_LIMITS } from './diary-data';
import { createDiaryCalls, type DiaryCallBudget } from './diary-calls';
import type { WriterCharacter } from '../writer-character';
import { localDateKey, localDayRange, recentDiaryDates } from './diary-dates';
import { buildDiaryPrompt, diaryMaterial, parseDiaryResult, type DiaryChatLine } from './diary-prompt';

export type DiaryProfiles = Pick<UserProfileStore, 'diaryTicket' | 'diaryTicketValid' | 'diaryDue' | 'noteDiaryAttempt' | 'saveDiary' | 'recentDiaryPoints'> & RecordedOnly;
export type DiaryCharacter = WriterCharacter;
export type DiaryWriterEvent =
  | { type: 'skip'; date: string }
  | { type: 'call' | 'written' | 'invalid' | 'failed'; date: string };

/**
 * A little more the same call may carry for one day (the diary knows nothing of what it is: 她的一天 uses it for the evening wrap-up, I-287 step 1e).
 * Added at the very END of the prompt, so the bytes before it never change. The diary reads its answer as it always did, after `split`.
 */
export interface DiaryExtra {
  /** Added after the diary prompt (two line breaks between). Empty: nothing is added. */
  text: string;
  /** Takes what the extra needs out of the raw answer and returns what the diary reads. Called at most once, only for an answer that arrived. A throw means: the raw answer as it is. */
  split(output: string): string;
  /** Called once, only after the diary of this day was saved (never for a failed, void, cancelled or refused call). */
  settle(): Promise<unknown> | void;
}
/** How many days the writer remembers as "asked once with the addition, the answer was unusable" (a few characters, the last few days each). */
const EXTRA_SPENT_KEPT = 64;

export interface DiaryWriterOptions {
  /** The user-profile store: its "允许记录" switch is the diary's consent. */
  profiles: DiaryProfiles;
  /** The current chat scope (character + chat-model partition), or null while switching. */
  scope(): UserProfileScope | null;
  /** That scope's ordinary chat originals whose time falls in [start, end). */
  messages(scope: UserProfileScope, start: number, end: number): readonly DiaryChatLine[];
  /** The scope's own character, compiled; null when the active card is another one. */
  character(scope: UserProfileScope): DiaryCharacter | null;
  /** The chat model as saved (store.current.provider.model), or null when chat is not Claude. */
  model(): string | null;
  /** One tool-free model call; resolves to the raw text. */
  generate(request: { prompt: string; model: string }, signal: AbortSignal): Promise<string>;
  /** A day was written (by its local date); publish the profile view. */
  written(date: string): void;
  /** 她自己的生活: one line of what she did on her own that day ('' when nothing). No extra call. */
  herLife?(scope: UserProfileScope, start: number, end: number): string;
  /** G1 猜拳: one line of the games played that day and a habit that may become their joke ('' when none). A day with games and no chat is still written. */
  games?(scope: UserProfileScope, start: number, end: number): string;
  /** I-019 喂食认图: one line of what the user fed her that day and anything fed often enough to be their joke ('' when none). A day with feeds and no chat is still written. */
  feeds?(scope: UserProfileScope, start: number, end: number): string;
  /** An optional addition to the call for this character's day (see DiaryExtra); null or a throw: the call goes as it always did. */
  extra?(scope: UserProfileScope, date: string): DiaryExtra | null;
  now?: () => number;
  /** The day's count of calls (diary-calls.ts). The app gives one kept on disk; without it, this run's memory. */
  calls?: DiaryCallBudget;
  /** How long after a failed or malformed attempt the same day is tried again (default 30 minutes). Calls that keep failing wait twice as long each time, up to 8 times this. */
  retryDelayMs?: number;
  /** Outcome metadata only, never text. */
  report?(event: DiaryWriterEvent): void;
}

const relative = (today: string, date: string): string =>
  ['昨天', '前天', '三天前'][recentDiaryDates(today, DIARY_LIMITS.backfillDays).indexOf(date)] ?? date;

/**
 * L3: writes the last few days' diary while the user profile's recording is on.
 * Driven by the host's existing one-second mood clock and by profile changes —
 * it owns no timer. A pass runs at most once per scope and local day (plus
 * bounded retries): when the local date changes, or the first time recording is
 * turned on that day. Days without chat are skipped without a model call; one
 * call per day written, one at a time. What was said while recording was off is
 * not in it (../recording-gaps.ts): a day with nothing else is a day without chat.
 */
export class DiaryWriter {
  private running: { ticket: DiaryTicket; controller: AbortController } | null = null;
  private passKey = '';
  private retryAt = Number.POSITIVE_INFINITY;
  private disposed = false;
  /**
   * The days (scope and date) whose answer came back unusable while it carried the addition (DiaryExtra). Nobody can tell whether the addition was the reason, so
   * the diary comes first: the next attempts for that day go without it. Kept for this run only.
   */
  private readonly extraSpent = new Set<string>();
  private readonly now: () => number;
  private readonly calls: DiaryCallBudget;
  /** Calls in a row that failed (no answer at all), and when each day (scope and date) last had one: that day is asked for after the others. */
  private failedCalls = 0;
  private readonly failedDays = new Map<string, number>();
  private failures = 0;
  constructor(private readonly options: DiaryWriterOptions) { this.now = options.now ?? Date.now; this.calls = options.calls ?? createDiaryCalls(); }

  /** Cheap; safe to call every second and on every profile change. */
  tick(): void {
    if (this.disposed) return;
    const running = this.running;
    if (running) {
      // Recording turned off, switched scope or disposed: the late answer is never written.
      if (!this.options.profiles.diaryTicketValid(running.ticket)) running.controller.abort();
      return;
    }
    const ticket = this.options.profiles.diaryTicket();
    if (!ticket) return;
    const now = this.now(), today = localDateKey(now), key = `${ticket.scopeId}|${today}`;
    if (key === this.passKey && now < this.retryAt) return; // The steady state: nothing more per second.
    let scope: UserProfileScope | null = null;
    try { scope = this.options.scope(); if (scope && userProfileScopeId(scope) !== ticket.scopeId) scope = null; } catch { scope = null; }
    if (!scope) return; // Switching: try again on a later tick.
    this.passKey = key; this.retryAt = Number.POSITIVE_INFINITY;
    const due = this.options.profiles.diaryDue(ticket, recentDiaryDates(today, DIARY_LIMITS.backfillDays));
    if (!due.length) return;
    const run = { ticket, controller: new AbortController() };
    this.running = run;
    void this.pass(run, scope, today, due)
      .catch(() => { this.retryAt = this.now() + this.retryDelay; })
      .finally(() => { if (this.running === run) this.running = null; });
  }

  /**
   * Developer test command ("测试：写日记", electron/safety/test-commands/): run the pass now instead of waiting for the next
   * local day. Nothing is bypassed: the user profile's "允许记录" is still the consent ('recording-off' without it), only
   * days that still need an entry are written (at most the usual attempts per day), and a day without chat makes no call.
   */
  writeNow(): 'started' | 'recording-off' | 'nothing-due' | 'busy' | 'unavailable' {
    if (this.disposed) return 'unavailable';
    if (this.running) return 'busy';
    const ticket = this.options.profiles.diaryTicket();
    if (!ticket) return 'recording-off';
    let scope: UserProfileScope | null = null;
    try { scope = this.options.scope(); if (scope && userProfileScopeId(scope) !== ticket.scopeId) scope = null; } catch { scope = null; }
    if (!scope || this.options.model() === null || !this.options.character(scope)) return 'unavailable';
    if (!this.options.profiles.diaryDue(ticket, recentDiaryDates(localDateKey(this.now()), DIARY_LIMITS.backfillDays)).length) return 'nothing-due';
    this.passKey = ''; this.retryAt = Number.POSITIVE_INFINITY;
    this.tick();
    return this.running ? 'started' : 'nothing-due';
  }

  /** For the inner loop and other host callers: '' while recording is off or for another scope. */
  recentDiaryPoints(scope: UserProfileScope, now: number, maxChars: number): string {
    return this.options.profiles.recentDiaryPoints(scope, now, maxChars);
  }

  get busy(): boolean { return !!this.running; }

  dispose(): void { this.disposed = true; this.running?.controller.abort(); this.running = null; }

  private get retryDelay(): number { return this.options.retryDelayMs ?? 30 * 60_000; }
  private report(event: DiaryWriterEvent): void { try { this.options.report?.(event); } catch { /* Diagnostics never affect writing. */ } }
  private spendExtra(key: string): void {
    this.extraSpent.add(key);
    while (this.extraSpent.size > EXTRA_SPENT_KEPT) this.extraSpent.delete(this.extraSpent.values().next().value as string);
  }

  private async pass(run: { ticket: DiaryTicket; controller: AbortController }, scope: UserProfileScope, today: string, dates: readonly string[]): Promise<void> {
    const { profiles } = this.options, signal = run.controller.signal;
    let retry = false, wait = this.retryDelay;
    // A day whose calls fail goes to the back: an error only its own material gets must not keep the older days waiting until they are too old.
    const lastFailed = (date: string) => this.failedDays.get(`${run.ticket.scopeId}|${date}`) ?? 0;
    for (const date of [...dates].sort((a, b) => lastFailed(a) - lastFailed(b))) {
      if (signal.aborted || this.disposed || !profiles.diaryTicketValid(run.ticket)) break;
      const { start, end } = localDayRange(date);
      // Filtered from the beginning of the chat, then cut to the day: her reply is known by what it answers, however long before that was said.
      const material = diaryMaterial(saidWhileOn(profiles, this.options.messages(scope, 0, end)).filter(line => line.createdAt >= start), DIARY_LIMITS.materialChars);
      let games = '';
      try { games = this.options.games?.(scope, start, end) ?? ''; } catch { games = ''; }
      let feeds = '';
      try { feeds = this.options.feeds?.(scope, start, end) ?? ''; } catch { feeds = ''; }
      if (!material && !games && !feeds) { this.report({ type: 'skip', date }); continue; }
      const character = this.options.character(scope), model = this.options.model();
      if (!character || model === null) { retry = true; break; }
      // Counted before the call, so a crash or quit in the middle of it has used it.
      if (!await this.calls.take(localDateKey(this.now()))) { retry = true; break; }
      if (signal.aborted || !profiles.diaryTicketValid(run.ticket)) break;
      this.report({ type: 'call', date });
      let output: string | null, herLife = '';
      // What she did on her own, too, is only of the time the switch was on (a day it was off in between: each part of it).
      try { herLife = (profiles.recordedRanges?.(start, end) ?? [{ start, end }]).map(part => this.options.herLife?.(scope, part.start, part.end) ?? '').filter(Boolean).join('\n'); } catch { herLife = ''; }
      let extra: DiaryExtra | null = null;
      const extraKey = `${run.ticket.scopeId}|${date}`;
      if (!this.extraSpent.has(extraKey)) { try { extra = this.options.extra?.(scope, date) ?? null; } catch { extra = null; } }
      const added = extra && typeof extra.text === 'string' && extra.text.trim() ? `\n\n${extra.text.trim()}` : '';
      if (extra && !added) extra = null;
      try { output = await this.options.generate({ prompt: buildDiaryPrompt({ ...character, date, relative: relative(today, date), material, herLife, games, feeds, ...(herVoiceRelaxed() ? { relaxed: true } : {}) }) + added, model }, signal); }
      catch (error) {
        if (signal.aborted) break;
        // Refused, or answered with nothing (shared/brain/chat-incident.ts): the model was asked, so it goes on below as an unusable answer.
        if ((error as { incident?: unknown } | null)?.incident) output = null;
        else {
          // Login, quota or timeout: the next day would likely fail the same way; try again later. No answer arrived, so none of this day's tries is used.
          this.failedDays.set(extraKey, ++this.failures);
          this.report({ type: 'failed', date }); retry = true; wait = this.retryDelay * Math.min(8, 2 ** this.failedCalls++); break;
        }
      }
      if (signal.aborted) break;
      this.failedCalls = 0; this.failedDays.delete(extraKey);
      await profiles.noteDiaryAttempt(run.ticket, date); // An answer arrived, usable or not: one of this day's three tries.
      let reading = output ?? '';
      if (extra && output !== null) { try { const split = extra.split(output); if (typeof split === 'string') reading = split; } catch { reading = output; } }
      const result = parseDiaryResult(reading, character.english);
      if (!result) {
        if (extra) this.spendExtra(extraKey); // A day has three attempts: the addition does not get to use up a second one.
        this.report({ type: 'invalid', date }); retry = true; continue;
      }
      if (await profiles.saveDiary(run.ticket, date, result.entry, result.meme ?? undefined, character.english)) {
        this.report({ type: 'written', date }); this.options.written(date);
        if (extra) { try { void Promise.resolve(extra.settle()).catch(() => undefined); } catch { /* The extra never changes the diary. */ } }
      }
    }
    if (signal.aborted) this.passKey = ''; // Recording came back on later the same day: try the remaining days then.
    else if (retry) this.retryAt = this.now() + wait;
  }
}

/** The app's adapter: the user's own Claude Code, one headless tool-free process (streamClaude as is). */
export async function generateDiaryWithClaude(request: { prompt: string; model: string }, signal: AbortSignal,
  run: typeof smallCall = smallCall): Promise<string> {
  let output = '';
  await run({ kind: 'chat', model: request.model, workingDirectory: '', writable: false, prompt: request.prompt,
    ...(herVoiceRelaxed() ? { systemPrompt: herVoiceSystem(HER_VOICE_FORMAT_JSON) } : {}) }, signal, // I-139: her own opening (diary and period review share this adapter)
    (type, text) => { if (type === 'delta') output += text; });
  return output;
}
