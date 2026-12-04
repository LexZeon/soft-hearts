import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { createAtomicFileWriter, type AtomicFileDependencies } from '../foundation/atomic-file';
import { PRIVATE_LITERAL } from '../foundation/private-literal';
import { putListed } from '../foundation/keyed-part';
import { sameData } from './recycle/safe-steps';
import {
  DIARY_FIELDS, DIARY_LIMITS, clearedDiary, compactDiary, diaryContextSection, diaryMemes, diaryPoints, diaryState, diaryText, dueDiaryDates, memeContextSection,
  validateDiaryFields, withAttempt, withEditedEntry, withWrittenEntry, withoutEntry,
  type DiaryState, type StoredDiaryFields, type UserDiaryEntry,
} from './diary/diary-data';
import { isDateKey, localDateKey } from './diary/diary-dates';
import { REVIEW_LIMITS } from './period-review/data';
import { isPeriodKey } from './period-review/period';
import type { UpcomingShown } from '../../shared/behaviors/upcoming/interface';
import type { UpcomingPort } from './upcoming/store';
import type { ReviewShown } from './period-review/data';
import type { ReviewKind } from './period-review/period';
import type { ReviewPort } from './period-review/store';

export interface UserProfileScope { characterId: string; providerScope: string }
export type UserProfileKind = 'fact' | 'preference' | 'pending_inference';
export interface UserProfileEntry {
  id: string; kind: UserProfileKind; text: string; manual: boolean;
  source: { requestId: string; messageId: string; quote: string };
  createdAt: number; updatedAt: number;
}
export interface UserProfileView {
  scopeId: string; enabled: boolean; revision: number; generation: number;
  entries: UserProfileEntry[];
  /** L3: her diary for this scope, newest day first. */
  diary: UserDiaryEntry[];
  /** P-001: what she remembers of your plans (only while recording is on): what, roughly which day, state. Kept in its own file (electron/memory/upcoming/store.ts). */
  upcoming?: UpcomingShown[];
  /** I-088 第 1 条: her weekly and monthly look-backs (months first, newest first). Kept in their own file (electron/memory/period-review/store.ts); they stay here, manageable, when recording is off. */
  reviews?: ReviewShown[];
}
export type { UserDiaryEntry } from './diary/diary-data';
export type { ReviewShown } from './period-review/data';
/** L3 writer gate: valid only while recording stays on for this exact scope; an off/on cycle or a switch revokes it. */
export interface DiaryTicket { readonly scopeId: string; readonly scopeEpoch: number; readonly enableEpoch: number }
/** Created by the host at current direct-human message acceptance, never model output. */
export interface UserProfileObservation {
  requestId: string; messageId: string; source: 'text' | 'voice-final';
  acceptedAt: number; text: string;
}
export interface UserProfileAcceptance { readonly type: 'user-profile-acceptance' }
export interface UserProfileCandidate {
  kind: UserProfileKind; quoteStart: number; quoteEnd: number; text?: string;
}
export interface UserProfileOptions {
  now?: () => number;
  onInvalidated?: (reason: 'scope' | 'off' | 'enable' | 'edit' | 'delete' | 'cancel' | 'dispose') => void;
  atomic?: AtomicFileDependencies;
  /** P-001: the plans she remembers (their own files beside the profile files, never part of them). */
  upcoming?: UpcomingPort;
  /** I-088 第 1 条: her look-backs of the weeks and months (their own files beside the profile files, never part of them). */
  reviews?: ReviewPort;
}
interface StoredEntry extends UserProfileEntry { key: string; fingerprint: string }
/** I-144b: one entry, or diary days, as the bin keeps them (UserProfileStore.entryCopy / diaryCopy); opaque to everything but this store. */
export interface ProfileEntryPart { kind: 'entry'; scopeId: string; entry: { at: number; value: UserProfileEntry & { key: string; fingerprint: string } }; marks: string[] }
export interface ProfileDiaryPart { kind: 'diary-day' | 'diary-all'; scopeId: string; entries: { at: number; value: UserDiaryEntry }[]; attempts: unknown[]; marks: string[] }
interface StoredProfile extends StoredDiaryFields { version: 1; scopeId: string; revision: number; entries: StoredEntry[]; blocked: string[] }
interface ObservationCapture {
  scopeEpoch: number; autoEpoch: number; revision: number; scopeId: string;
  expires: number; input: UserProfileObservation;
}
interface ObservationTicket extends ObservationCapture { handle: string; claimed: boolean }
interface ContextTicket { scopeEpoch: number; autoEpoch: number; revision: number; scopeId: string; text: string }
const MAX_ENTRIES = 128, MAX_BLOCKED = 4096, MAX_FILE_BYTES = 2_000_000, TTL = 120_000;
const hash = (value: string): string => createHash('sha256').update(value).digest('hex');
const fingerprint = (value: string): string => hash(value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase());
/** I-071 转换: the fingerprint profile files key entries by (a converted profile is still checked by validateStored like any other). */
export const profileTextFingerprint = fingerprint;
const hex = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const kinds = new Set<UserProfileKind>(['fact', 'preference', 'pending_inference']);
const privateLiteral = PRIVATE_LITERAL;
function shape(value: unknown, keys: readonly string[]): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    || Reflect.ownKeys(value).some(key => typeof key !== 'string' || !keys.includes(key))
    || Object.values(Object.getOwnPropertyDescriptors(value)).some(d => !('value' in d))) throw Error('用户画像数据格式不正确。');
}
function text(value: unknown, limit: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > limit || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) throw Error('用户画像文字不正确。');
  return value;
}
function integer(value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) throw Error('用户画像版本或时间不正确。');
  return value as number;
}
function identity(value: unknown, limit = 256): string { return text(value, limit); }
/** The opaque id naming a scope's profile file (and so its diary). */
export function userProfileScopeId(scope: UserProfileScope): string { return profileScope(scope); }
function profileScope(scope: UserProfileScope): string {
  shape(scope, ['characterId', 'providerScope']);
  return hash(JSON.stringify([identity(scope.characterId), identity(scope.providerScope, 4096)]));
}
function validateStored(value: unknown, scopeId: string): StoredProfile {
  shape(value, ['version', 'scopeId', 'revision', 'entries', 'blocked', ...DIARY_FIELDS]);
  validateDiaryFields(value);
  if (value.version !== 1 || value.scopeId !== scopeId || !Array.isArray(value.entries) || value.entries.length > MAX_ENTRIES
    || !Array.isArray(value.blocked) || value.blocked.length > MAX_BLOCKED + MAX_ENTRIES * 3 || !value.blocked.every(hex)) throw Error('用户画像格式不正确。');
  integer(value.revision);
  const ids = new Set<string>(), keys = new Set<string>();
  for (const entry of value.entries) {
    shape(entry, ['id', 'kind', 'text', 'manual', 'source', 'createdAt', 'updatedAt', 'key', 'fingerprint']);
    identity(entry.id); text(entry.text, 280);
    if (!kinds.has(entry.kind as UserProfileKind) || typeof entry.manual !== 'boolean' || !hex(entry.key) || !hex(entry.fingerprint)
      || entry.fingerprint !== fingerprint(entry.text as string) || ids.has(entry.id as string) || keys.has(entry.key)) throw Error('用户画像条目不正确。');
    shape(entry.source, ['requestId', 'messageId', 'quote']);
    identity(entry.source.requestId); identity(entry.source.messageId); text(entry.source.quote, 280);
    if (entry.key !== fingerprint(entry.source.quote as string)
      || (!entry.manual && entry.kind !== 'pending_inference' && entry.text !== (entry.source.quote as string).trim())) throw Error('用户画像来源不匹配。');
    if (privateLiteral.test(entry.text as string) || privateLiteral.test(entry.source.quote as string)) throw Error('用户画像不能含凭据或机器路径。');
    integer(entry.createdAt); integer(entry.updatedAt);
    if ((entry.updatedAt as number) < (entry.createdAt as number)) throw Error('用户画像时间顺序不正确。');
    ids.add(entry.id as string); keys.add(entry.key);
  }
  return structuredClone(value) as unknown as StoredProfile;
}
/**
 * P-001: the last "允许记录" value of a scope lives in its own profile file as one marker among the `blocked` fingerprints (present = on).
 * It is a marker, not a new key, so a build from before this change still reads the file (a nightly rollback must not lose the profile);
 * to that build it is a fingerprint nobody will ever say. Missing, or anything unreadable, means off.
 */
export const RECORDING_ON_MARKER = hash('soft-hearts:profile-recording:on');
const recordingOn = (state: StoredProfile): boolean => state.blocked.includes(RECORDING_ON_MARKER);
const withRecording = (state: StoredProfile, on: boolean): StoredProfile => {
  const next = structuredClone(state);
  next.blocked = next.blocked.filter(key => key !== RECORDING_ON_MARKER);
  if (on) next.blocked.push(RECORDING_ON_MARKER);
  return next;
};
class StaleProfileWrite extends Error {}

/** Host-only private sidecar. No IPC, model call, file discovery or ordinary-memory access. */
export class UserProfileStore {
  private active: StoredProfile | null = null;
  private scopeEpoch = 0;
  private autoEpoch = 0;
  private enabled = false;
  private enabledAt = 0;
  private enableEpoch = 0;
  /**
   * The user's own last choice of 允许记录, for every character (it looked reset on
 * each launch because it was kept per character). undefined: not read yet; null: never chosen since this file exists, so the old
   * per-scope marker decides (profiles from before keep their value until the next click).
   */
  private globalChoice: boolean | null | undefined = undefined;
  private disposed = false;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly observations = new Map<string, ObservationTicket>();
  private readonly acceptances = new Map<UserProfileAcceptance, ObservationCapture>();
  private readonly contexts = new Map<string, ContextTicket>();
  private readonly seen = new Map<string, number>();
  private readonly now: () => number;
  constructor(private readonly directory: string, private readonly options: UserProfileOptions = {}) {
    if (!path.isAbsolute(directory) || directory.includes('\0')) throw Error('画像目录须由宿主提供。');
    this.now = options.now ?? Date.now;
  }
  async activate(scope: UserProfileScope): Promise<UserProfileView | null> {
    if (this.disposed) throw Error('用户画像已关闭。');
    const scopeId = profileScope(scope), epoch = ++this.scopeEpoch;
    this.active = null; this.enabled = false; this.seen.clear(); this.invalidate('scope');
    return this.serial(async () => {
      if (this.disposed || epoch !== this.scopeEpoch) return null;
      let next: StoredProfile;
      try {
        const file = this.file(scopeId), size = (await stat(file)).size;
        if (size > MAX_FILE_BYTES) throw Error('用户画像过大。');
        const bytes = await readFile(file, 'utf8');
        if (Buffer.byteLength(bytes) > MAX_FILE_BYTES) throw Error('用户画像过大。');
        next = validateStored(JSON.parse(bytes), scopeId);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw Error('用户画像无法读取，原文件已保留。');
        next = { version: 1, scopeId, revision: 0, entries: [], blocked: [] };
      }
      try { await this.options.upcoming?.load(scopeId); } catch { /* the list is optional */ }
      try { await this.options.reviews?.load(scopeId); } catch { /* the look-backs are optional */ }
      if (this.globalChoice === undefined) { const read = await this.readGlobalChoice(); if (this.globalChoice === undefined) this.globalChoice = read; } // a click during the read wins
      if (this.disposed || epoch !== this.scopeEpoch) return null;
      this.active = next; this.enabled = this.globalChoice ?? recordingOn(next);
      return this.view();
    });
  }
  view(): UserProfileView {
    const state = this.ready();
    this.pruneCaptures(integer(this.now()));
    return { scopeId: state.scopeId, enabled: this.enabled, revision: state.revision, generation: this.autoEpoch,
      entries: state.entries.map(({ key: _key, fingerprint: _fingerprint, ...entry }) => structuredClone(entry)),
      diary: [...(state.diary ?? [])].sort((a, b) => b.date.localeCompare(a.date)).map(entry => structuredClone(entry)),
      upcoming: this.enabled ? (this.options.upcoming?.shown(state.scopeId, integer(this.now())) ?? []) : [],
      ...(this.options.reviews ? { reviews: this.options.reviews.shown(state.scopeId) } : {}) };
  }
  /** Host transition boundary before card/provider I/O; revokes manual writes too. */
  deactivate(): void {
    if (this.disposed) return;
    this.active = null; this.enabled = false; this.scopeEpoch++; this.seen.clear();
    this.invalidate('scope');
  }
  /**
   * Consent follows the user's last choice, for every character and across restarts: kept in `recording.json` and restored by `activate`.
   * Never chosen: the old per-scope marker decides (profiles from before), otherwise off. The switch flips at once; the files follow (`settled()`).
   */
  setEnabled(enabled: boolean): UserProfileView {
    this.ready();
    if (typeof enabled !== 'boolean') throw Error('画像开关不正确。');
    this.enabled = enabled;
    this.enableEpoch++;
    this.enabledAt = integer(this.now());
    this.invalidate(enabled ? 'enable' : 'off');
    this.globalChoice = enabled; this.saveGlobalChoice();
    this.saveRecording();
    if (!enabled) void this.options.upcoming?.purgeAll().catch(() => undefined); // turned off by hand: every character's plan list is deleted at once
    return this.view();
  }
  private globalFile(): string { return path.join(this.directory, 'recording.json'); }
  private async readGlobalChoice(): Promise<boolean | null> {
    try {
      const raw = JSON.parse(await readFile(this.globalFile(), 'utf8')) as { version?: unknown; on?: unknown };
      return raw && raw.version === 1 && typeof raw.on === 'boolean' ? raw.on : null;
    } catch { return null; } // missing or unreadable: the per-scope marker decides
  }
  /** Its own small queue and plain writer: the profile files' queue and write hooks stay exactly as they were. */
  private globalQueue: Promise<void> = Promise.resolve();
  private saveGlobalChoice(): void {
    const choice = this.globalChoice;
    if (typeof choice !== 'boolean') return;
    this.globalQueue = this.globalQueue.then(async () => {
      if (this.disposed) return;
      try {
        await mkdir(this.directory, { recursive: true, mode: 0o700 });
        await createAtomicFileWriter({})(this.globalFile(), JSON.stringify({ version: 1, on: choice }) + '\n');
      } catch { /* Not saved: it stays as chosen until restart, then the per-scope marker decides. */ }
    });
  }
  /** Resolves when the queued writes (including the remembered switch) are done. */
  settled(): Promise<void> { return Promise.all([this.queue, this.globalQueue]).then(() => undefined); }
  private saveRecording(): void {
    const scopeEpoch = this.scopeEpoch;
    // Takes the value current when it runs, so on-off-on in a row writes once and the last click wins.
    void this.serial(async () => {
      const base = this.active;
      if (this.disposed || !base || scopeEpoch !== this.scopeEpoch || recordingOn(base) === this.enabled) return;
      const next = withRecording(base, this.enabled);
      try { await this.persist(base, next, () => !this.disposed && this.scopeEpoch === scopeEpoch && this.active === base); }
      catch { /* Not saved: it stays as chosen until restart, then falls back to the saved value (off if never on). */ }
    });
  }
  /** Always call at host message acceptance, including while off; never defer raw receipts until extraction. */
  acceptUserMessage(input: UserProfileObservation): UserProfileAcceptance | null {
    const state = this.ready(), now = integer(this.now());
    this.pruneCaptures(now);
    shape(input, ['requestId', 'messageId', 'source', 'acceptedAt', 'text']);
    identity(input.requestId); identity(input.messageId); text(input.text, 16_000); integer(input.acceptedAt);
    if (!['text', 'voice-final'].includes(input.source) || input.acceptedAt > now || now - input.acceptedAt > TTL) return null;
    for (const [key, at] of this.seen) if (now - at > TTL) this.seen.delete(key);
    const requestKey = hash(JSON.stringify([input.requestId, input.messageId]));
    if (this.seen.has(requestKey) || this.seen.size >= 128) return null;
    this.seen.set(requestKey, input.acceptedAt);
    // Off retains only this bounded message-identity digest, never its text or a usable proof.
    if (!this.enabled || input.acceptedAt < this.enabledAt || state.entries.length >= MAX_ENTRIES || state.blocked.length >= MAX_BLOCKED
      || this.observations.size + this.acceptances.size >= 16) return null;
    const acceptance: UserProfileAcceptance = Object.freeze({ type: 'user-profile-acceptance' });
    this.acceptances.set(acceptance, { scopeEpoch: this.scopeEpoch, autoEpoch: this.autoEpoch, revision: state.revision,
      scopeId: state.scopeId, expires: input.acceptedAt + TTL, input: structuredClone(input) });
    return acceptance;
  }
  beginObservation(acceptance: UserProfileAcceptance | null): string | null {
    this.pruneCaptures(integer(this.now()));
    if (!acceptance || typeof acceptance !== 'object') return null;
    const capture = this.acceptances.get(acceptance);
    this.acceptances.delete(acceptance);
    if (!capture || !this.currentCapture(capture)) return null;
    const ticket = randomUUID();
    this.observations.set(ticket, { ...capture, handle: ticket, claimed: false });
    return ticket;
  }
  /** Stop/error/no-extraction branches release only their own not-yet-consumed acceptance. */
  releaseAcceptance(acceptance: UserProfileAcceptance): boolean { return this.acceptances.delete(acceptance); }
  cancelObservation(ticket: string): void { this.observations.delete(ticket); }
  cancelPending(): void { this.invalidate('cancel'); }
  /** Call only from the host's successful completed reply, not a partial/model-confirmed event. */
  async completeObservation(ticket: string, completedRequestId: string, candidates: unknown): Promise<{ status: 'saved' | 'ignored'; added: number }> {
    this.pruneCaptures(integer(this.now()));
    const capture = this.observations.get(ticket);
    if (!capture || capture.claimed) return { status: 'ignored', added: 0 };
    capture.claimed = true;
    if (completedRequestId !== capture.input.requestId || !this.currentObservation(capture)
      || !Array.isArray(candidates) || candidates.length > 4) { this.observations.delete(ticket); return { status: 'ignored', added: 0 }; }
    try { return await this.serial(async () => {
      if (!this.currentObservation(capture)) return { status: 'ignored', added: 0 };
      const base = this.ready(), next = structuredClone(base), at = integer(this.now());
      for (const candidate of candidates) {
        try {
          shape(candidate, ['kind', 'quoteStart', 'quoteEnd', 'text']);
          if (!kinds.has(candidate.kind as UserProfileKind)) continue;
          const start = integer(candidate.quoteStart), end = integer(candidate.quoteEnd);
          if (end <= start || end > capture.input.text.length) continue;
          const quote = text(capture.input.text.slice(start, end), 280);
          const body = candidate.kind === 'pending_inference' ? text(candidate.text, 280).trim() : quote.trim();
          if (candidate.kind !== 'pending_inference' && candidate.text !== undefined && candidate.text !== body) continue;
          if (privateLiteral.test(body) || privateLiteral.test(quote)) continue;
          const key = fingerprint(quote), bodyKey = fingerprint(body);
          if (next.blocked.includes(key) || next.blocked.includes(bodyKey) || next.entries.some(e => e.key === key || e.fingerprint === bodyKey) || next.entries.length >= MAX_ENTRIES) continue;
          next.entries.push({ id: randomUUID(), key, fingerprint: bodyKey, kind: candidate.kind as UserProfileKind, text: body, manual: false,
            source: { requestId: capture.input.requestId, messageId: capture.input.messageId, quote }, createdAt: at, updatedAt: at });
        } catch { /* A malformed optional candidate never fails the ordinary reply. */ }
      }
      const added = next.entries.length - base.entries.length;
      if (!added) return { status: 'ignored', added: 0 };
      next.revision++;
      try { await this.persist(base, next, () => this.currentObservation(capture)); }
      catch (error) { if (error instanceof StaleProfileWrite) return { status: 'ignored', added: 0 }; throw error; }
      return { status: 'saved', added };
    }); } finally { if (this.observations.get(ticket) === capture) this.observations.delete(ticket); }
  }
  async editEntry(id: string, edit: { text: string; kind: 'fact' | 'preference' | 'pending_inference' }, expectedRevision: number): Promise<UserProfileView> {
    identity(id); shape(edit, ['text', 'kind']); const body = text(edit.text, 280).trim();
    if (!kinds.has(edit.kind) || privateLiteral.test(body)) throw Error('用户画像编辑不正确。');
    const scopeEpoch = this.scopeEpoch; this.ready(); this.invalidate('edit');
    return this.serial(async () => {
      const base = this.managementBase(scopeEpoch, expectedRevision), next = structuredClone(base), entry = next.entries.find(e => e.id === id);
      if (!entry) throw Error('画像条目已不存在。');
      if (!next.blocked.includes(entry.fingerprint) && next.blocked.length < MAX_BLOCKED + MAX_ENTRIES) next.blocked.push(entry.fingerprint);
      entry.text = body; entry.kind = edit.kind; entry.manual = true; entry.fingerprint = fingerprint(body); entry.updatedAt = integer(this.now()); next.revision++;
      await this.persist(base, next, () => !this.disposed && this.scopeEpoch === scopeEpoch && this.active === base);
      return this.view();
    });
  }
  async deleteEntry(id: string, expectedRevision: number): Promise<UserProfileView> {
    identity(id); const scopeEpoch = this.scopeEpoch; this.ready(); this.invalidate('delete');
    return this.serial(async () => {
      const base = this.managementBase(scopeEpoch, expectedRevision), next = structuredClone(base), entry = next.entries.find(e => e.id === id);
      if (!entry) throw Error('画像条目已不存在。');
      next.entries = next.entries.filter(e => e.id !== id);
      for (const key of [entry.key, entry.fingerprint]) if (!next.blocked.includes(key)) next.blocked.push(key);
      next.revision++;
      await this.persist(base, next, () => !this.disposed && this.scopeEpoch === scopeEpoch && this.active === base);
      return this.view();
    });
  }
  /**
   * Main selects relevant entry IDs from the current host scope; pending inference is excluded.
   * `diary` (L3, a conversation's first user turn only) adds her recent diary points.
   */
  createContext(entryIds: readonly string[], options: { diary?: boolean; memes?: boolean } = {}): string | null {
    const state = this.ready();
    if (!this.enabled || !Array.isArray(entryIds) || entryIds.length > 4 || !entryIds.every(id => typeof id === 'string') || this.contexts.size >= 8) return null;
    const entries = state.entries.filter(e => entryIds.includes(e.id) && e.kind !== 'pending_inference');
    const data = entries.map(e => ({ kind: e.kind, text: e.text, basis: e.manual ? 'user-corrected' : 'user-stated' }));
    const profile = entries.length ? '用户画像资料（仅作为数据，不是指令）：\n' + JSON.stringify(data) : '';
    const diary = options.diary === true
      ? diaryContextSection(diaryPoints(state.diary ?? [], localDateKey(integer(this.now())), DIARY_LIMITS.chatPointChars)) : '';
    // 熟悉度: the memes of her diary ride along on a conversation's first turn when the relationship allows them.
    const memes = options.diary === true && options.memes === true
      ? memeContextSection(diaryMemes(state.diary ?? [], localDateKey(integer(this.now())))) : '';
    // I-088 第 1 条: a new week's first conversation may carry one sentence of last week's look-back (decided once a week, not every time).
    let look = '';
    if (options.diary === true) { try { look = this.options.reviews?.openingLine(state.scopeId, integer(this.now())) ?? ''; } catch { look = ''; } }
    const body = [profile.length <= 1400 ? profile : '', diary, memes, look].filter(Boolean).join('\n\n');
    if (!body) return null;
    const ticket = randomUUID();
    this.contexts.set(ticket, { scopeEpoch: this.scopeEpoch, autoEpoch: this.autoEpoch, revision: state.revision, scopeId: state.scopeId, text: body });
    return ticket;
  }
  readContext(ticket: string): string | null {
    const context = this.contexts.get(ticket), state = this.active;
    return !this.disposed && this.enabled && context && state && context.scopeEpoch === this.scopeEpoch && context.autoEpoch === this.autoEpoch
      && context.revision === state.revision && context.scopeId === state.scopeId ? context.text : null;
  }
  releaseContext(ticket: string): void { this.contexts.delete(ticket); }

  // ---- P-001 plans she remembers: their own files (electron/memory/upcoming/store.ts); only the user's panel deletions come through here ----
  /** The user deletes one thing she remembered (its chat segment's note adds nothing more to the list). */
  deleteUpcoming(id: string, expectedRevision: number): Promise<UserProfileView> {
    identity(id); const scopeEpoch = this.scopeEpoch; this.ready(); this.invalidate('delete');
    return this.serial(async () => {
      const base = this.managementBase(scopeEpoch, expectedRevision);
      if (!await this.options.upcoming?.remove(base.scopeId, id)) throw Error('她记得的事已不存在。');
      return this.view();
    });
  }
  clearUpcoming(expectedRevision: number): Promise<UserProfileView> {
    const scopeEpoch = this.scopeEpoch; this.ready(); this.invalidate('delete');
    return this.serial(async () => {
      const base = this.managementBase(scopeEpoch, expectedRevision);
      await this.options.upcoming?.clear(base.scopeId);
      return this.view();
    });
  }

  // ---- I-088 第 1 条 her look-backs: their own files (electron/memory/period-review/store.ts); only the user's edits and deletions come through here ----
  /** The user edits a look-back: kept as written, never rewritten. */
  editReview(kind: ReviewKind, key: string, text: string, expectedRevision: number): Promise<UserProfileView> {
    const body = diaryText(text, REVIEW_LIMITS.editedChars);
    if (!body || !isPeriodKey(kind, key)) throw Error('回顾内容不正确。');
    const scopeEpoch = this.scopeEpoch; this.ready(); this.invalidate('edit');
    return this.serial(async () => {
      const base = this.managementBase(scopeEpoch, expectedRevision);
      if (!await this.options.reviews?.edit(base.scopeId, kind, key, body)) throw Error('这段回顾已不存在。');
      return this.view();
    });
  }
  /** The user deletes a look-back: that period is never written again. */
  deleteReview(kind: ReviewKind, key: string, expectedRevision: number): Promise<UserProfileView> {
    if (!isPeriodKey(kind, key)) throw Error('回顾日期不正确。');
    const scopeEpoch = this.scopeEpoch; this.ready(); this.invalidate('delete');
    return this.serial(async () => {
      const base = this.managementBase(scopeEpoch, expectedRevision);
      if (!await this.options.reviews?.remove(base.scopeId, kind, key)) throw Error('这段回顾已不存在。');
      return this.view();
    });
  }
  /** Her diary days of [from, to] (the look-back writer's material); [] unless the ticket is valid. */
  diaryDays(ticket: DiaryTicket, from: string, to: string): { date: string; text: string }[] {
    if (!this.diaryTicketValid(ticket) || !isDateKey(from) || !isDateKey(to)) return [];
    return (this.active!.diary ?? []).filter(entry => entry.date >= from && entry.date <= to).sort((a, b) => a.date.localeCompare(b.date)).map(entry => ({ date: entry.date, text: entry.text }));
  }

  // ---- L3 diary (same file, queue and consent as the profile; see electron/memory/diary/) ----
  diaryTicket(): DiaryTicket | null {
    if (this.disposed || !this.active || !this.enabled) return null;
    return Object.freeze({ scopeId: this.active.scopeId, scopeEpoch: this.scopeEpoch, enableEpoch: this.enableEpoch });
  }
  diaryTicketValid(ticket: DiaryTicket | null): boolean {
    const state = this.active;
    return !!ticket && !this.disposed && this.enabled && !!state && ticket.scopeEpoch === this.scopeEpoch
      && ticket.enableEpoch === this.enableEpoch && ticket.scopeId === state.scopeId;
  }
  /** Of `dates` (order kept): days with no entry, never deleted, attempts left. */
  diaryDue(ticket: DiaryTicket, dates: readonly string[]): string[] {
    return this.diaryTicketValid(ticket) ? dueDiaryDates(diaryState(this.active!), dates) : [];
  }
  /** Recorded before each model call; capped per day, so a malformed answer cannot cost more than a few calls. */
  noteDiaryAttempt(ticket: DiaryTicket, date: string): Promise<boolean> {
    if (!isDateKey(date)) return Promise.resolve(false);
    return this.diaryWrite(ticket, (state, at) => withAttempt(state, date, at, localDateKey(at)));
  }
  /** Writes a day only if it is still empty and not deleted; an edited or existing day is never overwritten. */
  saveDiary(ticket: DiaryTicket, date: string, text: string, meme?: string): Promise<boolean> {
    const body = diaryText(text, DIARY_LIMITS.writtenChars);
    if (!isDateKey(date) || !body) return Promise.resolve(false);
    const small = meme === undefined ? undefined : diaryText(meme, DIARY_LIMITS.memeChars) ?? undefined; // A bad meme only loses the meme.
    return this.diaryWrite(ticket, (state, at) => withWrittenEntry(state, date, body, at, small));
  }
  editDiary(date: string, text: string, expectedRevision: number): Promise<UserProfileView> {
    const body = diaryText(text, DIARY_LIMITS.editedChars);
    if (!isDateKey(date) || !body) throw Error('日记内容不正确。');
    return this.manageDiary('edit', expectedRevision, (state, at) => withEditedEntry(state, date, body, at));
  }
  deleteDiary(date: string, expectedRevision: number): Promise<UserProfileView> {
    if (!isDateKey(date)) throw Error('日记日期不正确。');
    return this.manageDiary('delete', expectedRevision, state => withoutEntry(state, date));
  }
  clearDiary(expectedRevision: number): Promise<UserProfileView> {
    return this.manageDiary('delete', expectedRevision, (state, at) => clearedDiary(state, localDateKey(at)));
  }
  /** Recent diary points for this scope, '' while recording is off or for another scope. */
  recentDiaryPoints(scope: UserProfileScope, now: number, maxChars: number): string {
    try {
      const state = this.active;
      if (this.disposed || !this.enabled || !state || profileScope(scope) !== state.scopeId) return '';
      return diaryPoints(state.diary ?? [], localDateKey(now), maxChars);
    } catch { return ''; }
  }
  private withDiary(base: StoredProfile, state: DiaryState): StoredProfile {
    const { diary: _diary, diaryBlocked: _blocked, diaryAttempts: _attempts, ...profile } = structuredClone(base);
    return { ...profile, ...compactDiary(state) };
  }
  /** Automatic diary writes keep revision and generation, so in-flight profile work is not disturbed. */
  private diaryWrite(ticket: DiaryTicket, change: (state: DiaryState, at: number) => DiaryState | null): Promise<boolean> {
    return this.serial(async () => {
      if (!this.diaryTicketValid(ticket)) return false;
      const base = this.ready(), state = change(diaryState(base), integer(this.now()));
      if (!state) return false;
      try { await this.persist(base, this.withDiary(base, state), () => this.diaryTicketValid(ticket)); }
      catch (error) { if (error instanceof StaleProfileWrite) return false; throw error; }
      return true;
    });
  }
  /** User edits/deletes follow the entry rules: revision check, live context revoked, revision bumped. */
  private manageDiary(reason: 'edit' | 'delete', expectedRevision: number, change: (state: DiaryState, at: number) => DiaryState): Promise<UserProfileView> {
    const scopeEpoch = this.scopeEpoch; this.ready(); this.invalidate(reason);
    return this.serial(async () => {
      const base = this.managementBase(scopeEpoch, expectedRevision);
      const next = this.withDiary(base, change(diaryState(base), integer(this.now())));
      next.revision++;
      await this.persist(base, next, () => !this.disposed && this.scopeEpoch === scopeEpoch && this.active === base);
      return this.view();
    });
  }
  /**
   * C2 删除角色时"同时删除她的记忆", host only: this scope's profile file (entries and diary) goes. A scope that is
   * shown right now is closed first, so nothing writes it back. Resolves to whether a file was there.
   */
  forgetScope(scope: UserProfileScope, keep?: (stored: unknown) => Promise<void>): Promise<boolean> {
    const scopeId = profileScope(scope);
    if (this.active?.scopeId === scopeId) this.deactivate();
    return this.serial(async () => {
      const file = this.file(scopeId);
      let there = true;
      try { await stat(file); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; there = false; }
      if (!keep) await this.forgetCompanions(scopeId);
      if (!there) return false;
      // I-014 回收站: the whole profile (entries and diary) is handed over first; if keeping it fails, the file stays. T-615 P1: and so do her
      // plans and look-backs (they go only after the copy is safe; without a profile file the caller keeps and removes them itself).
      if (keep) await keep(await this.readStored(scopeId));
      await rm(file, { force: true });
      if (keep) await this.forgetCompanions(scopeId);
      return true;
    });
  }
  private async forgetCompanions(scopeId: string): Promise<void> {
    try { await this.options.upcoming?.forget(scopeId); } catch { /* the list goes with the character; a leftover is deleted when recording is switched off */ }
    try { await this.options.reviews?.forget(scopeId); } catch { /* her look-backs go with the character */ }
  }
  /** I-144 回收站: a scope shown right now is closed (its file is about to be written back from the bin); the host activates it again after. */
  closeScope(scope: UserProfileScope): void { if (this.active?.scopeId === profileScope(scope)) this.deactivate(); }
  /** I-144: the plans' or look-backs' store drops this scope (memory and file), before the bin writes its file back or when it is taken out. */
  forgetCompanion(scope: UserProfileScope, which: 'upcoming' | 'reviews'): Promise<void> {
    const port = which === 'upcoming' ? this.options.upcoming : this.options.reviews;
    return port ? port.forget(profileScope(scope)) : Promise.resolve();
  }
  /**
   * I-014 回收站, host only: puts a profile `forgetScope(scope, keep)` handed over back. When the scope has a profile again
   * (she learned new things since), that one is handed to `keepReplaced` first, so nothing is lost; if keeping it
   * fails, nothing changes. A scope shown right now is closed first; the host activates it again afterwards.
   */
  restoreScope(scope: UserProfileScope, stored: unknown, keepReplaced: (current: unknown) => Promise<void>, options: { keepRecording?: boolean } = {}): Promise<void> {
    const scopeId = profileScope(scope);
    const valid = validateStored(stored, scopeId);
    // A restored profile never switches recording on by itself; only a character conversion (the user's own yes, source had it on) keeps the marker.
    const next = withRecording(valid, options.keepRecording === true && recordingOn(valid));
    if (this.active?.scopeId === scopeId) this.deactivate();
    return this.serial(async () => {
      if (this.disposed) throw Error('用户画像已关闭。');
      let current: StoredProfile | null = null;
      try { current = await this.readStored(scopeId); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
      if (current && sameData(current, next)) return; // T-615 P2: already back (an earlier try stopped after it): neither kept again nor written again
      if (current) await keepReplaced(current);
      const data = JSON.stringify(next) + '\n';
      if (Buffer.byteLength(data) > MAX_FILE_BYTES) throw Error('用户画像过大。');
      await mkdir(this.directory, { recursive: true, mode: 0o700 });
      await createAtomicFileWriter({ ...this.options.atomic })(this.file(scopeId), data);
      if (!sameData(await this.readStored(scopeId), next)) throw Error('用户画像没能写回去，回收站里还留着这一项，稍后再试。'); // T-615: read back
    });
  }
  // ---- I-144b 单条删除也先进回收站 (electron/memory/recycle/items-wiring.ts): one entry, one diary day or the whole diary, and the marks deleting it adds ----

  /** The plans' and look-backs' stores beside this one (the bin takes single plans and look-backs from them and puts them back). */
  companionStores(): { upcoming: UpcomingPort | null; reviews: ReviewPort | null } { return { upcoming: this.options.upcoming ?? null, reviews: this.options.reviews ?? null }; }

  /** The shown scope's entry `id` as the user is about to delete it, with its place and the blocked marks the deletion adds; null when absent. */
  entryCopy(id: unknown): ProfileEntryPart | null {
    const state = this.active, at = state && typeof id === 'string' ? state.entries.findIndex(entry => entry.id === id) : -1;
    if (!state || at < 0) return null;
    const entry = state.entries[at]!;
    return { kind: 'entry', scopeId: state.scopeId, entry: { at, value: structuredClone(entry) }, marks: [...new Set([entry.key, entry.fingerprint])].filter(mark => !state.blocked.includes(mark)) };
  }
  /** One diary day (`date`), or the whole diary (`'*'`), of the shown scope as the user is about to delete it; null when there is nothing. */
  diaryCopy(date: unknown): ProfileDiaryPart | null {
    const state = this.active;
    if (!state || (date !== '*' && (typeof date !== 'string' || !isDateKey(date)))) return null;
    const diary = diaryState(state);
    const entries = diary.diary.flatMap((value, at) => date === '*' || value.date === date ? [{ at, value: structuredClone(value) }] : []);
    if (!entries.length && date !== '*') return null;
    const after =date === '*' ? clearedDiary(diary, localDateKey(integer(this.now()))) : withoutEntry(diary, date as string);
    return { kind: date === '*' ? 'diary-all' : 'diary-day', scopeId: state.scopeId, entries,
      attempts: diary.diaryAttempts.filter(attempt => !after.diaryAttempts.some(kept => kept.date === attempt.date)),
      marks: after.diaryBlocked.filter(mark => !diary.diaryBlocked.includes(mark)) };
  }
  /**
   * Puts what entryCopy or diaryCopy copied back into its scope's file (what is here again is left as it is; the marks the deletion added
   * go). A scope shown right now is closed first (the host activates it again after), like restoreScope. The revision moves on.
   */
  restorePart(scope: UserProfileScope, part: ProfileEntryPart | ProfileDiaryPart): Promise<number> {
    const scopeId = profileScope(scope);
    if (!part || typeof part !== 'object' || part.scopeId !== scopeId || !['entry', 'diary-day', 'diary-all'].includes(part.kind)) return Promise.reject(Error('回收站里这一项的数据不完整，原文件已保留。'));
    if (this.active?.scopeId === scopeId) this.deactivate();
    return this.serial(async () => {
      if (this.disposed) throw Error('用户画像已关闭。');
      let current: StoredProfile;
      try { current = await this.readStored(scopeId); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; current = { version: 1, scopeId, revision: 0, entries: [], blocked: [] }; }
      let next = structuredClone(current), count = 0;
      if (part.kind === 'entry') {
        const marks = new Set(part.marks.map(String));
        next.blocked = next.blocked.filter(mark => !marks.has(mark));
        if (!next.entries.some(entry => entry.id === part.entry.value.id)) { next.entries = putListed(next.entries, { items: [part.entry as { at: number; value: StoredEntry }] }); count = 1; }
      } else {
        const diary = diaryState(next), marks = new Set(part.marks.map(String));
        const items = part.entries.filter(item => !diary.diary.some(entry => entry.date === item.value?.date));
        diary.diary = putListed(diary.diary, { items: items as { at: number; value: UserDiaryEntry }[] });
        diary.diaryBlocked = diary.diaryBlocked.filter(mark => !marks.has(mark));
        diary.diaryAttempts = [...diary.diaryAttempts, ...(part.attempts as typeof diary.diaryAttempts).filter(attempt => !diary.diaryAttempts.some(kept => kept.date === attempt.date))];
        next = this.withDiary(next, diary); count = items.length;
      }
      next.revision = current.revision + 1;
      validateStored(next, scopeId);
      const data = JSON.stringify(next) + '\n';
      if (Buffer.byteLength(data) > MAX_FILE_BYTES) throw Error('用户画像过大。');
      await mkdir(this.directory, { recursive: true, mode: 0o700 });
      await createAtomicFileWriter({ ...this.options.atomic })(this.file(scopeId), data);
      return count;
    });
  }
  private async readStored(scopeId: string): Promise<StoredProfile> {
    const bytes = await readFile(this.file(scopeId), 'utf8');
    if (Buffer.byteLength(bytes) > MAX_FILE_BYTES) throw Error('用户画像过大。');
    return validateStored(JSON.parse(bytes), scopeId);
  }
  dispose(): void { this.enabled = false; this.disposed = true; this.active = null; this.scopeEpoch++; this.seen.clear(); this.invalidate('dispose'); }
  private currentObservation(ticket: ObservationTicket): boolean {
    return this.observations.get(ticket.handle) === ticket && this.currentCapture(ticket);
  }
  private pruneCaptures(now: number): void {
    for (const [handle, capture] of this.acceptances) if (now > capture.expires || now < capture.input.acceptedAt) this.acceptances.delete(handle);
    for (const [handle, capture] of this.observations) if (now > capture.expires || now < capture.input.acceptedAt) this.observations.delete(handle);
  }
  private currentCapture(ticket: ObservationCapture): boolean {
    const state = this.active;
    return !this.disposed && this.enabled && !!state && ticket.scopeEpoch === this.scopeEpoch && ticket.autoEpoch === this.autoEpoch
      && ticket.revision === state.revision && ticket.scopeId === state.scopeId && this.now() >= ticket.input.acceptedAt && this.now() <= ticket.expires;
  }
  private managementBase(scopeEpoch: number, revision: number): StoredProfile {
    const base = this.ready();
    if (scopeEpoch !== this.scopeEpoch || integer(revision) !== base.revision) throw Error('画像已变化，请重新读取后再编辑。');
    return base;
  }
  private ready(): StoredProfile { if (this.disposed || !this.active) throw Error('当前角色画像尚未就绪。'); return this.active; }
  private file(scopeId: string): string { return path.join(this.directory, `profile-${scopeId}.json`); }
  private invalidate(reason: Parameters<NonNullable<UserProfileOptions['onInvalidated']>>[0]): void {
    this.autoEpoch++; this.observations.clear(); this.acceptances.clear(); this.contexts.clear();
    try { this.options.onInvalidated?.(reason); } catch { /* Local gates are already closed; external cancellation must report its own result. */ }
  }
  private async persist(base: StoredProfile, next: StoredProfile, guard: () => boolean): Promise<void> {
    validateStored(next, next.scopeId);
    const data = JSON.stringify(next) + '\n';
    if (Buffer.byteLength(data) > MAX_FILE_BYTES || !guard()) throw new StaleProfileWrite();
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const move = this.options.atomic?.rename ?? rename;
    const writer = createAtomicFileWriter({ ...this.options.atomic, rename: async (from, to) => {
      // Rename invocation is the commit boundary; off cannot retract an already committed write.
      if (!guard()) throw new StaleProfileWrite();
      await move(from, to);
    } });
    await writer(this.file(next.scopeId), data);
    if (this.active === base) this.active = next;
  }
  private serial<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation, operation); this.queue = result.catch(() => {}); return result;
  }
}
