import path from 'node:path';
import { atomicWriteFile, type AtomicFileWriter } from '../foundation/atomic-file';
import {
  EMPTY_FISH_BUDGET, FISH_BUDGET_NOTICE, FISH_UNREADABLE_NOTICE, fishCapMicroUsd, fishCostMicroUsd, fishMonthKey, type FishBudgetView,
} from '../../shared/voice/fish-voice';
import type { TtsConfig, TtsStreamEvent, TtsSynthesisResult } from '../../shared/voice/tts';
import { fishUsageText, keepDamagedUsage, readFishUsage, type FishUsageRecord } from './fish-usage-record';
import { synthesizeFishSpeech, TtsError } from './tts';

// I-070 Drama 3: the monthly spending record, the paid synthesis that respects it, and the two fixed Fish Audio pages the
// settings page may open. The usage file holds numbers only (month, bytes, micro-dollars); never words, never the key.

export const FISH_USAGE_FILE = 'drama3-usage.json';
/** The two pages the settings buttons may open, and nothing else (as electron/brain/chat-availability-host.ts). */
export const FISH_API_KEYS_URL = 'https://fish.audio/app/api-keys/';
export const FISH_BILLING_URL = 'https://fish.audio/app/developers/billing/';
const FIXED_PAGES: ReadonlySet<string> = new Set([FISH_API_KEYS_URL, FISH_BILLING_URL]);

/**
 * One month's record. `bytes` and `spentMicroUsd` hold everything counted, requests still on their way included: that is what is written to
 * disk and what the limit is held against. The `pending` part may still be taken back, so the windows are not told about it yet.
 */
interface UsageState extends FishUsageRecord { pendingBytes: number; pendingMicroUsd: number }
const emptyState = (month: string): UsageState => ({ month, bytes: 0, spentMicroUsd: 0, noticedMonth: null, unknownMonth: null, pendingBytes: 0, pendingMicroUsd: 0 });
type Amount = 'bytes' | 'spentMicroUsd' | 'pendingBytes' | 'pendingMicroUsd';
const sum = (months: readonly UsageState[], key: Amount): number => months.reduce((total, entry) => total + entry[key], 0);
/** Waits between tries while the file cannot be opened or written; the last one repeats. */
const RETRY_MS = [1_000, 3_000, 10_000, 30_000, 60_000];

/** One request's money, counted before it leaves. Exactly one of the two ends it; later calls do nothing. */
export interface FishCharge {
  /** Resolves once the count is on disk (or cannot be written now: it is tried again until it is). */
  readonly written: Promise<void>;
  /** After `written`: a limit is set and the disk does not take the count, so the request must not leave (a restart would forget it). */
  unkept(): boolean;
  /** It was charged, or nobody can say: it stays. */
  settle(): void;
  /** Certainly not charged: it is taken out of the month it was counted in. */
  refund(): void;
}

export interface FishBudgetOptions {
  /** The profile directory, or null before settings are loaded (nothing is then admitted). */
  directory(): string | null;
  now?(): Date;
  /** Every change goes to both windows ('desk:tts-budget'). False for a view with `notice`: nobody could see it (./fish-limit.ts). */
  publish?(view: FishBudgetView): unknown;
  write?: AtomicFileWriter;
  read?(file: string): string;
  /** Copies a damaged file beside itself; throws when it cannot. */
  keepAside?(file: string): void;
  retryMs?: readonly number[];
}

/**
 * One calendar month of Drama 3 spending. A request is admitted while this month's spending is under the user's cap; the
 * request that crosses it is allowed, and so are the later sentences of that same reply (she never stops mid-reply). After
 * that the windows read in her instrument voice until the month changes or the cap is raised, with one notice.
 *
 * The month only moves forward: with the clock set back the record stays and is counted into. The months before it are kept too, and
 * the clock's month is judged with everything counted from it on: a clock thrown forward and brought back loses nothing.
 *
 * While the month's total cannot be known (the file does not open, was damaged, or does not take a write) a set cap admits nothing
 * and no cap changes nothing. A file that could not be read is not written over.
 */
export class FishBudget {
  private state: UsageState | null = null;
  /** The months before `state`'s that hold something. */
  private earlier: UsageState[] = [];
  private loadedFrom: string | null = null;
  /** What the file held has been taken into `state` (or there was none). Until then nothing is written over it. */
  private loaded = false;
  /** The last write did not reach the disk. */
  private failing = false;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private tries = 0;
  private grace: { month: string; replyId: string } | null = null;
  /** "The record cannot be read" has been shown in this run (it cannot be kept on disk). */
  private toldUnknown = false;
  private writing: Promise<void> = Promise.resolve();
  constructor(private readonly options: FishBudgetOptions) {}

  private now(): Date { return this.options.now?.() ?? new Date(); }
  private file(): string | null {
    const directory = this.options.directory();
    return directory ? path.join(directory, FISH_USAGE_FILE) : null;
  }
  /** The record being counted into: this month's, or a later one already on record. */
  private current(): UsageState | null {
    const file = this.file();
    if (!file) return null;
    const month = fishMonthKey(this.now());
    const first = this.loadedFrom !== file;
    if (first) { this.loadedFrom = file; this.state = null; this.earlier = []; this.loaded = false; this.failing = false; }
    if (!this.state || this.state.month < month) this.startMonth(month);
    if (!this.loaded) this.load(file, this.state!, first);
    return this.state;
  }

  /** A later month starts; the one before is kept if it holds anything. */
  private startMonth(month: string): void {
    const before = this.state;
    if (before && (before.bytes > 0 || before.unknownMonth)) this.earlier.push(before);
    this.state = emptyState(month);
  }

  /** The months that count against the clock's month: its own and any later one (only there with the clock set back). */
  private counted(state: UsageState): UsageState[] {
    const month = fishMonthKey(this.now());
    return [state, ...this.earlier.filter(entry => entry.month >= month)];
  }

  /** The record of a month at or before the latest one. */
  private entry(month: string): UsageState {
    if (this.state!.month === month) return this.state!;
    let found = this.earlier.find(entry => entry.month === month);
    if (!found) this.earlier.push(found = emptyState(month));
    return found;
  }

  /** Takes what the file holds into what this run has counted already, in place (the charges on their way hold `state`). */
  private load(file: string, state: UsageState, first: boolean): void {
    const found = readFishUsage(file, this.options.read);
    if (found.kind === 'closed') { this.later(); return; }
    let changed = state.bytes > 0 || this.earlier.length > 0; // counted while it could not be read
    if (found.kind === 'damaged') {
      try { (this.options.keepAside ?? keepDamagedUsage)(file); } catch { this.later(); return; }
      state.unknownMonth = state.month;
      changed = true;
    }
    this.loaded = true;
    if (found.kind === 'record') {
      const { earlier, ...latest } = found.record;
      // A later month on record (the clock is behind): what this run counted goes into it.
      if (latest.month > state.month) state.month = latest.month;
      for (const record of [...earlier, latest]) {
        if (record.month > state.month) this.startMonth(record.month); // only a file edited by hand
        const into = this.entry(record.month);
        into.bytes += record.bytes; into.spentMicroUsd += record.spentMicroUsd;
        into.noticedMonth ??= record.noticedMonth;
        into.unknownMonth ??= record.unknownMonth;
      }
    }
    if (changed) this.persist();
    // The windows were told it could not be read: they are told again now that it can.
    if (!first) this.tell(this.view());
  }

  private tell(view: FishBudgetView): boolean {
    try { return this.options.publish?.(view) !== false; } catch { return false; /* A closed window changes nothing. */ }
  }

  /** The line about the limit, shown once a month where it can be seen; kept until it has been (not counted as told before). */
  private say(state: UsageState): void {
    if (!this.tell({ ...this.view(), notice: true }) || state.noticedMonth === state.month) return;
    state.noticedMonth = state.month;
    this.persist();
  }

  /** What has not been shown yet: a limit already reached, or a set one that cannot be checked (./fish-limit.ts asks now and then). */
  sayOwed(capUsd: unknown): void {
    const state = this.current(), cap = fishCapMicroUsd(capUsd);
    if (!state || !Number.isFinite(cap)) return;
    if (this.view().spentMicroUsd >= cap) { if (state.noticedMonth !== state.month) this.say(state); }
    else if (this.unknown(state) && !this.toldUnknown) this.toldUnknown = this.tell({ ...this.view(), notice: true });
  }

  /** Try the file again after a while, whether or not anything else is said. */
  private later(): void {
    if (this.retry) return;
    const waits = this.options.retryMs ?? RETRY_MS;
    this.retry = setTimeout(() => { this.retry = null; void this.saveUnsaved(); }, waits[Math.min(this.tries++, waits.length - 1)]);
    this.retry.unref?.();
  }

  /** Reads again what could not be read and writes what could not be written (the retry timer, and quitting). */
  async saveUnsaved(): Promise<void> {
    this.current();
    await this.flush(); // a write still on its way may be the one that fails
    if (this.failing) { void this.persist(); await this.flush(); }
  }

  /** No more tries (tests). */
  dispose(): void {
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
  }

  /** This month's total cannot be known or kept, so a set cap cannot be checked. */
  private unknown(state: UsageState): boolean {
    return !this.loaded || this.failing || this.counted(state).some(entry => entry.unknownMonth === entry.month);
  }
  unreadable(): boolean { const state = this.current(); return !!state && this.unknown(state); }

  view(): FishBudgetView {
    const state = this.current();
    // The clock's month, even while the record is a later one (the clock was set back): the windows judge the cap by it.
    if (!state) return EMPTY_FISH_BUDGET(this.now());
    const months = this.counted(state);
    return { month: fishMonthKey(this.now()), bytes: sum(months, 'bytes') - sum(months, 'pendingBytes'),
      spentMicroUsd: sum(months, 'spentMicroUsd') - sum(months, 'pendingMicroUsd'), ...(this.unknown(state) ? { unreadable: true } : {}) };
  }

  /** The limit is reached by money that will not come back (a refusal can say "used up"). */
  usedUp(capUsd: unknown): boolean { return this.view().spentMicroUsd >= fishCapMicroUsd(capUsd); }

  /** May a Drama 3 request go out now under this cap (US dollars)? */
  admit(capUsd: unknown, replyId?: string): boolean {
    const state = this.current();
    if (!state) return false;
    if (this.unknown(state) && Number.isFinite(fishCapMicroUsd(capUsd))) return false;
    if (sum(this.counted(state), 'spentMicroUsd') < fishCapMicroUsd(capUsd)) return true;
    return this.finishes(state, replyId);
  }
  /** The limit was filled in the middle of this reply: it is read to its end, and paid. */
  private finishes(state: UsageState, replyId: string | undefined): boolean { return !!replyId && this.grace?.month === state.month && this.grace.replyId === replyId; }
  /** The month as it is while this reply is being read (none: nothing is): `finishing` where `admit` still lets it through at the limit. */
  viewWhile(replyId: string | undefined): FishBudgetView {
    const state = this.current(), view = this.view();
    return state && this.finishes(state, replyId) ? { ...view, finishing: true } : view;
  }

  /**
   * A request of `bytes` UTF-8 bytes is about to leave: count it at today's price, at once, so that the next request is judged with it
   * (several on their way cannot pass the limit together). Null before settings are loaded (`admit` refuses then).
   */
  charge(bytes: number, capUsd: unknown, replyId?: string): FishCharge | null {
    const state = this.current();
    if (!state || !Number.isFinite(bytes) || bytes <= 0) return null;
    // With the clock behind the record, the price is not the one of that earlier date: at least that of the record's month.
    const at = state.month > fishMonthKey(this.now()) ? new Date(`${state.month}-02T00:00:00Z`) : this.now();
    const cap = fishCapMicroUsd(capUsd), size = Math.ceil(bytes), cost = fishCostMicroUsd(size, at);
    const spent = sum(this.counted(state), 'spentMicroUsd');
    if (spent < cap && spent + cost >= cap) this.grace = replyId ? { month: state.month, replyId } : null;
    state.bytes += size; state.spentMicroUsd += cost;
    state.pendingBytes += size; state.pendingMicroUsd += cost;
    const written = this.persist();
    let open = true;
    const end = (kept: boolean): void => {
      if (!open) return;
      open = false;
      const months = this.counted(state);
      const before = sum(months, 'spentMicroUsd') - sum(months, 'pendingMicroUsd');
      state.pendingBytes -= size; state.pendingMicroUsd -= cost;
      if (!kept) {
        state.bytes -= size; state.spentMicroUsd -= cost;
        if (this.grace?.month === state.month && sum(this.counted(state), 'spentMicroUsd') < cap) this.grace = null;
        this.persist();
        return;
      }
      if (before < cap && before + cost >= cap && this.current() === state && state.noticedMonth !== state.month) this.say(state);
      else this.tell(this.view());
    };
    return { written, unkept: () => this.failing && Number.isFinite(cap), settle: () => end(true), refund: () => end(false) };
  }

  /** Spending that is certain already. */
  record(bytes: number, capUsd: unknown, replyId?: string): void { this.charge(bytes, capUsd, replyId)?.settle(); }

  /** Resolves when no write is on its way or queued, also one asked for while waiting (a refund as the app quits). */
  async flush(): Promise<void> {
    let waited: Promise<void>;
    do { waited = this.writing; await waited; } while (waited !== this.writing);
  }

  private persist(): Promise<void> {
    const file = this.file();
    if (!file || !this.loaded || !this.state) return this.writing;
    const data = fishUsageText({ ...this.state, earlier: this.earlier });
    this.writing = this.writing.then(() => (this.options.write ?? atomicWriteFile)(file, data))
      .then(() => { this.tries = 0; this.writeEnded(false); }, () => { this.later(); this.writeEnded(true); });
    return this.writing;
  }

  /** The windows are told when the disk stops or starts taking the count: a set limit depends on it. */
  private writeEnded(failed: boolean): void {
    if (this.failing === failed) return;
    this.failing = failed;
    this.tell(this.view());
  }
}

/** The SpeechRuntime synthesizer shape (electron/voice/speech-runtime.ts), with the reply and mood it reads for. */
export interface FishSynthesisContext { replyId?: string; mood?: unknown }
export type FishSynthesizer = (
  config: TtsConfig, text: string, signal: AbortSignal, emit: (event: TtsStreamEvent) => void | Promise<void>, context?: FishSynthesisContext,
) => Promise<TtsSynthesisResult>;

/** Said when only requests still on their way fill the rest of the limit: they may yet be taken back, so it does not claim "used up". */
export const FISH_BUDGET_WAITING = '快到本月上限了，前一句还没算清，这句先不读。';

/** Drama 3 under the monthly limit: refused (plainly, as a quota) once the limit is filled, counted before each request leaves. */
export function budgetedFishSynthesizer(budget: FishBudget, synthesize: typeof synthesizeFishSpeech = synthesizeFishSpeech): FishSynthesizer {
  return (config, text, signal, emit, context) => {
    const cap = config.fishMonthlyCapUsd;
    // admit, then synthesize's charge: both before anything waits, so no other request comes in between.
    if (!budget.admit(cap, context?.replyId))
      return Promise.reject(new TtsError(budget.usedUp(cap) ? `${FISH_BUDGET_NOTICE}。` : budget.unreadable() ? `${FISH_UNREADABLE_NOTICE}。` : FISH_BUDGET_WAITING, 'quota'));
    return synthesize(config, text, signal, emit, {
      mood: context?.mood,
      charge: bytes => budget.charge(bytes, cap, context?.replyId),
    });
  };
}

/** Opens one of the two fixed Fish Audio pages; any other address is refused. */
export async function openFishPage(target: string, openExternal: (url: string) => Promise<void> | void): Promise<void> {
  if (!FIXED_PAGES.has(target)) throw new Error('不能打开这个地址。');
  await openExternal(target);
}

/** IPC names, and nothing else. None takes an argument: no window can choose what is opened. */
export const FISH_VOICE_METHODS = ['getTtsBudget', 'openFishApiKeys', 'openFishBilling'] as const;

/**
 * `register` is main.ts's `host(method, operation, controlOnly)`. Both windows read the month's spending (each one decides
 * its own voice); only the control window opens the two pages.
 */
export function registerFishVoiceIpc(
  register: (method: string, operation: (...args: unknown[]) => unknown, controlOnly?: boolean) => void,
  budget: FishBudget,
  openExternal: (url: string) => Promise<void> | void,
): void {
  const fixed = (method: (typeof FISH_VOICE_METHODS)[number], operation: () => unknown, controlOnly: boolean) =>
    register(method, (...args: unknown[]) => {
      if (args.length) throw new Error('这个操作不接受参数。');
      return operation();
    }, controlOnly);
  fixed('getTtsBudget', () => budget.view(), false);
  fixed('openFishApiKeys', () => openFishPage(FISH_API_KEYS_URL, openExternal), true);
  fixed('openFishBilling', () => openFishPage(FISH_BILLING_URL, openExternal), true);
}
