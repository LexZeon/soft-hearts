// I-247 step 1: a folder of her own (shared/initiative/her-own-folder.ts has the words, the views and the pure gate; the record is
// docs/claude/2026-11-27-i247-step1-she-asks-for-folder.md). What this module does, and nothing more:
//  - the moment: from one effective day on, while 「她可以开口向你要一个自己的文件夹」 is on and she never asked, the moments host
//    (electron/initiative/moments/host.ts, kind 'own-folder') may hand her the fact once a day until she has really asked once;
//  - the card: only a line of hers that speaks of a folder makes the card beside her (on the her-folder note channel, to the window that
//    owns her line); only a tap on it from that window answers; the folder's place comes from the system's desktop path (or documents) or
//    the native folder dialog, its name from the character card's display name: never a character of her output;
//  - creating: one new empty folder (mkdir without "recursive": an existing name is never taken over, a number is added); nothing is
//    ever deleted, emptied or overwritten; 收回 only ends her access (the folder and its files stay);
//  - what she does inside it is exactly today's her folder: the host builds the same HerFolderStore over it (host.ts active()).
//  - telling her: the user's answer is handed once as a fact (moment 'own-folder-reply'; unsaid, it rides the next chat turn instead).
// The record lives in `<profile>/her-own-folders.json` (states, the folders' paths, her files' names and sizes): never in a card export.
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile, type AtomicFileWriter } from '../../foundation/atomic-file';
import { MutationQueue } from '../../foundation/mutation-queue';
import type { HeldFile } from '../../foundation/held-file';
import { ofVersion, readKept } from '../../foundation/unreadable-file';
import { asksHerToKeepSomething, isHerFolderActionKind } from '../../../shared/initiative/her-folder';
import {
  HER_OWN_FOLDER_AGAIN_MAX, HER_OWN_FOLDER_REPLY_MS, herOwnFolderAgainLine, herOwnFolderAsked, herOwnFolderAskFact, herOwnFolderAskHold, herOwnFolderName,
  herOwnFolderNumbered, herOwnFolderReplyFact, herOwnFolderReplyNotice, isHerOwnFolderAnswer, isHerOwnFolderState,
  type HerOwnFolderCardView, type HerOwnFolderEvent, type HerOwnFolderLanguage, type HerOwnFolderReply, type HerOwnFolderState,
  type HerOwnFolderView, type HerOwnFolderWhere,
} from '../../../shared/initiative/her-own-folder';
import { earlyOn } from '../../../shared/foundation/early-features';
import { HerFolderStore, emptyManifest, type HerFolderManifest } from './store';

export interface HerOwnFoldersOptions {
  profileDirectory(): string | null;
  characterId(): string | null;
  /** The current character's display name (baseCardName of the active card). */
  characterName(): string;
  language(): HerOwnFolderLanguage;
  /** The system's desktop folder (Electron app.getPath('desktop')); null when it cannot be read. */
  desktop(): string | null;
  /** The documents folder, when the desktop cannot be read. */
  documents(): string | null;
  /** The native folder dialog (where to put the new folder); resolves to the chosen absolute path, or null when cancelled. */
  pickParent(defaultPath: string): Promise<string | null>;
  openPath(folder: string): Promise<unknown>;
  /** The window that owns her lines now (the companion window), or null. */
  owner(): number | null;
  sendCard(owner: number, view: HerOwnFolderCardView): void;
  /** Effective days together (shared/memory/relationship.ts effectiveDays); null while not read. */
  days(characterId: string): number | null;
  /** The user's state she read, or null. */
  userState(characterId: string): string | null;
  /** She is still upset with the user (I-263); omitted or false: not. */
  upset?(characterId: string): boolean;
  /** She is out in full-screen Unbound. */
  unbound(): boolean;
  /** The moments' day key and night reading for a wall time (shared/behaviors/moments). */
  dayKey(now: number): string;
  night(now: number): boolean;
  /** Her own folders changed (created, taken back): the host invalidates every ticket and republishes. */
  changed(): void;
  journal?(event: HerOwnFolderEvent, days?: number): void;
  now?(): number;
  writeAtomic?: AtomicFileWriter;
  platform?: NodeJS.Platform;
}

interface Reply extends HerOwnFolderReply { phase: 'waiting' | 'moment' | 'chat'; at: number }
interface Record_ {
  state: HerOwnFolderState;
  offeredDay: string | null;
  folder: string | null;
  real: string | null;
  manifest: HerFolderManifest;
  again: { hints: number; done: boolean };
  reply: Reply | null;
}
/** `allowAsk` null: the user never chose; the early-features register answers then (I-307), and no choice of theirs is stored. */
interface Saved { v: 1; allowAsk: boolean | null; chars: Record<string, Record_> }

const blank = (): Record_ => ({ state: 'none', offeredDay: null, folder: null, real: null, manifest: emptyManifest(), again: { hints: 0, done: false }, reply: null });

/** One character's record as the file holds it, read back: anything malformed is left at its blank. */
function readRecord(value: unknown): Record_ {
  const item = value as Partial<Record_>;
  const state: HerOwnFolderState = isHerOwnFolderState(item.state) ? item.state : 'none';
  const folder = typeof item.folder === 'string' && path.isAbsolute(item.folder) ? item.folder : null, real = typeof item.real === 'string' && path.isAbsolute(item.real) ? item.real : null;
  const manifest = item.manifest && typeof item.manifest === 'object' ? item.manifest : emptyManifest();
  const again = item.again && typeof item.again === 'object' ? item.again : { hints: 0, done: false };
  const reply = item.reply && typeof item.reply === 'object' && (item.reply.answer === 'yes' || item.reply.answer === 'no') ? item.reply : null;
  return {
    state: (state === 'created' || state === 'revoked') && (!folder || !real) ? 'none' : state,
    offeredDay: typeof item.offeredDay === 'string' ? item.offeredDay.slice(0, 10) : null, folder, real,
    manifest: { files: { ...(manifest.files ?? {}) }, backups: { ...(manifest.backups ?? {}) },
      actions: Array.isArray(manifest.actions) ? manifest.actions.filter(action => action && isHerFolderActionKind(action.kind)) : [] },
    again: { hints: Math.max(0, Math.min(HER_OWN_FOLDER_AGAIN_MAX, Number.isInteger(again.hints) ? again.hints : 0)), done: again.done === true },
    // A fact the moment had taken when the app quit was never said: it waits again.
    reply: reply ? { answer: reply.answer, ...(typeof reply.name === 'string' ? { name: reply.name.slice(0, 80) } : {}), ...(reply.where ? { where: reply.where } : {}),
      phase: reply.phase === 'chat' ? 'chat' : 'waiting', at: typeof reply.at === 'number' ? reply.at : 0 } : null,
  };
}

/** Why creating failed (the card's closed `why`). */
export type HerOwnFolderFailure = 'parent' | 'taken' | 'disk';

const same = (a: string, b: string, platform: NodeJS.Platform) => platform === 'linux' ? path.resolve(a) === path.resolve(b) : path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

/**
 * Makes one new empty folder `name` inside `parent` (an absolute folder the system gave or the user picked). Only ever creates: a taken
 * name (a folder or a file) gets " (2)", " (3)"…; nothing that exists is entered, changed or removed. The name must be a plain name
 * (herOwnFolderName); the result is checked to sit directly inside the parent's real path.
 */
export async function createHerOwnFolderOnDisk(parent: unknown, name: string, platform: NodeJS.Platform = process.platform,
  make: (folder: string) => Promise<unknown> = folder => mkdir(folder)): Promise<{ ok: true; folder: string; real: string } | { ok: false; why: HerOwnFolderFailure }> {
  if (typeof parent !== 'string' || !path.isAbsolute(parent)) return { ok: false, why: 'parent' };
  if (!name || name !== path.basename(name) || name.includes('/') || name.includes('\\') || name === '.' || name === '..') return { ok: false, why: 'parent' };
  let realParent: string;
  try { realParent = await realpath(parent); if (!(await stat(realParent)).isDirectory()) return { ok: false, why: 'parent' }; } catch { return { ok: false, why: 'parent' }; }
  for (let n = 1; n <= 50; n++) {
    const folder = path.join(parent, herOwnFolderNumbered(name, n));
    if (!same(path.dirname(folder), parent, platform)) return { ok: false, why: 'parent' };
    try { await make(folder); } catch (error) {
      if ((error as { code?: unknown })?.code === 'EEXIST') continue;
      return { ok: false, why: 'disk' };
    }
    try {
      const info = await lstat(folder);
      if (!info.isDirectory() || info.isSymbolicLink()) return { ok: false, why: 'disk' };
      const real = await realpath(folder);
      if (!same(path.dirname(real), realParent, platform)) return { ok: false, why: 'disk' };
      return { ok: true, folder, real };
    } catch { return { ok: false, why: 'disk' }; }
  }
  return { ok: false, why: 'taken' };
}

export class HerOwnFolders {
  private state: Saved = { v: 1, allowAsk: null, chars: {} };
  /** The registry's file is there and could not be opened: nothing is asked for and nothing written over it. */
  private locked = false;
  private readonly stores = new Map<string, HerFolderStore>();
  private readonly queue = new MutationQueue();
  private card: { view: HerOwnFolderCardView; owner: number; characterId: string; parent: string } | null = null;
  private lastTried = new Map<string, number>();
  private askDay: { characterId: string; day: string } | null = null;
  private readonly writeAtomic: AtomicFileWriter;
  private readonly platform: NodeJS.Platform;
  constructor(private readonly options: HerOwnFoldersOptions) {
    this.writeAtomic = options.writeAtomic ?? atomicWriteFile;
    this.platform = options.platform ?? process.platform;
  }

  private file(): string | null { const dir = this.options.profileDirectory(); return dir ? path.join(dir, 'her-own-folders.json') : null; }
  private now(): number { try { const value = (this.options.now ?? Date.now)(); return Number.isFinite(value) ? value : Date.now(); } catch { return Date.now(); } }
  private read<T>(get: () => T, fallback: T): T { try { return get(); } catch { return fallback; } }
  private upset(id: string): boolean { return this.read(() => this.options.upset?.(id) === true, false); }
  private record(id: string): Record_ { return this.state.chars[id] ?? blank(); }
  /** One character's record changes. The manifest object stays the same one (a store writing into it right now keeps its changes). */
  private put(id: string, change: (record: Record_) => Record_): Record_ {
    const before = this.record(id);
    const next = change({ ...before, again: { ...before.again }, reply: before.reply ? { ...before.reply } : null });
    this.state = { ...this.state, chars: { ...this.state.chars, [id]: next } };
    if (next.state !== before.state || next.folder !== before.folder || next.real !== before.real || next.manifest !== before.manifest) this.stores.delete(id);
    return next;
  }
  /** The computer's clock was set: the answer she has not said yet and the pause before she asks again keep their length. */
  clockMoved(by: number): void {
    for (const [id, at] of this.lastTried) this.lastTried.set(id, at + by);
    let moved = false;
    for (const [id, record] of Object.entries(this.state.chars)) if (record.reply?.at) { this.put(id, one => ({ ...one, reply: { ...one.reply!, at: Math.max(0, one.reply!.at + by) } })); moved = true; }
    if (moved) this.persist();
  }
  /** A card still waiting for a tap (a settled one stays on screen but blocks nothing). */
  private cardLive(): boolean { const state = this.card?.view.state; return state === 'open' || state === 'busy' || state === 'failed'; }
  private save(): Promise<void> {
    const file = this.file();
    if (file && this.locked) return Promise.reject(new Error('她自己的文件夹的登记现在打不开，这次没有保存。'));
    return file ? this.writeAtomic(file, JSON.stringify(this.state)) : Promise.resolve();
  }
  private persist(): void { void this.queue.run(() => this.save()).catch(() => {}); }
  private journal(event: HerOwnFolderEvent, id?: string): void {
    const days = id ? this.read(() => this.options.days(id), null) : null;
    try { this.options.journal?.(event, typeof days === 'number' && Number.isFinite(days) ? Math.floor(days) : undefined); } catch { /* the journal never changes her folder */ }
  }

  async load(): Promise<void> {
    const file = this.file();
    if (!file) return;
    const read = await readKept(file, value => ofVersion(value, 'v') as Partial<Saved> | null);
    this.locked = read.held;
    const raw = read.value;
    if (raw) {
      const chars: Record<string, Record_> = {};
      for (const [id, value] of Object.entries(raw.chars && typeof raw.chars === 'object' ? raw.chars : {})) {
        if (!id || id.length > 100 || !value || typeof value !== 'object') continue;
        chars[id] = readRecord(value);
      }
      this.state = { v: 1, allowAsk: typeof raw.allowAsk === 'boolean' ? raw.allowAsk : null, chars };
    } // no file yet, or one that cannot be used (set aside; not openable: left as it is): nothing registered
  }

  /** Deleting a character (foundation/held-file.ts): her record leaves the file and comes back with her. Her folder on the disk is not touched. */
  get recyclable(): HeldFile {
    return {
      hold: run => this.queue.run(run),
      held: (id, value) => {
        const chars = { ...this.state.chars };
        if (value && typeof value === 'object') chars[id] = readRecord(value); else delete chars[id];
        this.state = { ...this.state, chars };
        this.stores.delete(id);
        if (this.card?.characterId === id) this.dropCard();
        this.changed();
      },
    };
  }
  // ------------------------------------------------------------------ what the host reads

  get allowAsk(): boolean { return this.state.allowAsk ?? earlyOn('own-folder'); }

  /** The row on 「早开的新功能」: a choice the user made with this switch follows the row; else the row alone answers. */
  async earlyToggled(on: boolean): Promise<void> {
    if (this.state.allowAsk !== null) await this.setAllow(on);
    else if (!on) this.dropCard();
    this.options.changed();
  }

  /** Her own folder's store (created, not taken back), or null. Exactly today's her folder over a folder that is hers alone. */
  storeFor(characterId: string | null): HerFolderStore | null {
    if (!characterId) return null;
    const record = this.state.chars[characterId];
    if (!record || record.state !== 'created' || !record.folder || !record.real) return null;
    let store = this.stores.get(characterId);
    if (!store) {
      store = new HerFolderStore({ folder: record.folder, real: record.real, manifest: record.manifest, saveManifest: () => this.queue.run(() => this.save()),
        now: this.options.now, writeAtomic: this.writeAtomic, platform: this.platform });
      this.stores.set(characterId, store);
    }
    return store;
  }

  /** Whether it is known which folders are theirs: a register that could not be opened is tried again (as asking for a folder does). */
  known(): Promise<boolean> { return this.queue.run(async () => { if (this.locked) await this.load(); return !this.locked; }); }

  /** Every own folder's real path (created or taken back): the shared folder may not be one of them, so no character can reach another's. */
  ownedReals(): string[] {
    return Object.values(this.state.chars).filter(record => record.real && (record.state === 'created' || record.state === 'revoked')).map(record => record.real!);
  }

  view(characterId: string | null): HerOwnFolderView {
    const record = characterId ? this.record(characterId) : blank();
    return { allowAsk: this.allowAsk, character: characterId ? this.read(() => this.options.characterName(), '') : '', state: record.state,
      folder: record.state === 'created' || record.state === 'revoked' ? record.folder : null };
  }

  // ------------------------------------------------------------------ the control page

  setAllow(on: boolean): Promise<void> {
    return this.queue.run(async () => {
      if (this.locked) await this.load();
      if (this.state.allowAsk === on) return;
      this.state = { ...this.state, allowAsk: on };
      if (!on) this.dropCard();
      await this.save();
      this.journal(on ? 'allow-on' : 'allow-off');
    });
  }

  /** 收回: she can no longer go in; the folder and every file in it stay on the disk. */
  revoke(characterId: string | null): Promise<boolean> {
    return this.queue.run(async () => {
      if (!characterId || this.record(characterId).state !== 'created') return false;
      this.put(characterId, record => ({ ...record, state: 'revoked' }));
      await this.save();
      this.journal('revoked', characterId);
      this.changed();
      return true;
    });
  }

  // ------------------------------------------------------------------ the moments (electron/initiative/moments/host.ts ports)

  /** The ask moment's fact, when the local floor allows it now; null otherwise. Recognising it starts the retry spacing. */
  askMoment(characterId: string, now = this.now()): string | null {
    if (this.locked) { void this.queue.run(() => this.load()).catch(() => {}); return null; } // not known whether she has one: she does not ask
    if (this.card && this.card.characterId !== characterId) this.dropCard(); // another character's card is no use any more
    const record = this.record(characterId), today = this.read(() => this.options.dayKey(now), '');
    const hold = herOwnFolderAskHold({ allowAsk: this.allowAsk, state: record.state, days: this.read(() => this.options.days(characterId), null), today,
      offeredDay: record.offeredDay, sinceTried: now - (this.lastTried.get(characterId) ?? -Infinity), night: this.read(() => this.options.night(now), true),
      userState: this.read(() => this.options.userState(characterId), null), upset: this.upset(characterId), unbound: this.read(() => this.options.unbound(), true), cardOpen: this.cardLive() });
    if (hold || !today) return null;
    this.lastTried.set(characterId, now);
    this.askDay = { characterId, day: today };
    return herOwnFolderAskFact(this.read(() => this.options.days(characterId), 1) ?? 1, this.language());
  }

  /** The fact of the user's tap, once: it waits for the moments' gate (typing, a call…). Null when there is none to say. */
  replyMoment(characterId: string): string | null {
    const reply = this.record(characterId).reply;
    if (!reply || reply.phase !== 'waiting') return null;
    this.put(characterId, record => ({ ...record, reply: { ...reply, phase: 'moment' } }));
    this.persist();
    return herOwnFolderReplyFact(reply, this.language());
  }

  /** Still worth saying (checked before each try): the switch and the state for the ask; for the answer, no chat turn took it meanwhile. */
  live(kind: 'own-folder' | 'own-folder-reply', characterId: string): boolean {
    const record = this.record(characterId);
    if (kind === 'own-folder-reply') return record.reply?.phase === 'moment' && this.now() - record.reply.at < HER_OWN_FOLDER_REPLY_MS;
    return this.allowAsk && record.state === 'none' && !this.cardLive() && !this.upset(characterId);
  }

  /**
   * How a moment of this part ended. The ask: handed to her (she spoke, or decided not to) spends today's chance; a line of hers that
   * speaks of a folder is her asking (the card appears beside her). The answer: said once, done; not said, it rides the next chat turn.
   * Upset (I-263) is asked before she is handed the fact, not here (nor in againDone): a question the user has already read needs its card.
   */
  ended(kind: 'own-folder' | 'own-folder-reply', characterId: string, outcome: string, why: string | undefined, said: string | undefined): void {
    const record = this.record(characterId);
    if (kind === 'own-folder-reply') {
      if (!record.reply || record.reply.phase !== 'moment') return;
      this.put(characterId, current => ({ ...current, reply: outcome === 'spoke' ? null : { ...record.reply!, phase: 'chat' } }));
      this.persist();
      return;
    }
    const handed = outcome === 'spoke' || why === 'not-said';
    const day = this.askDay?.characterId === characterId ? this.askDay.day : null;
    if (handed && day) this.put(characterId, current => ({ ...current, offeredDay: day }));
    if (outcome === 'spoke' && herOwnFolderAsked(said) && this.allowAsk && record.state === 'none') {
      this.put(characterId, current => ({ ...current, state: 'asked' }));
      this.journal('asked', characterId);
      this.showCard(characterId);
    }
    if (handed) this.persist();
  }

  // ------------------------------------------------------------------ the chat turn

  /** The answer's fact for this chat turn, once: it was not said by a moment (or the user wrote first). '' when there is none. */
  turnNotice(characterId: string | null): string {
    if (!characterId) return '';
    const reply = this.record(characterId).reply;
    if (!reply || reply.phase === 'moment') return '';
    this.put(characterId, record => ({ ...record, reply: null }));
    this.persist();
    return herOwnFolderReplyNotice(reply, this.language());
  }

  /** I-056 once more: after 「不用」 or a card never answered, a message about writing or keeping something may carry the one optional line. */
  againHint(characterId: string | null, userText: unknown): string | null {
    if (!characterId || !this.allowAsk || this.cardLive() || this.upset(characterId) || !asksHerToKeepSomething(userText)) return null;
    const record = this.record(characterId);
    if ((record.state !== 'declined' && record.state !== 'asked') || record.again.done || record.again.hints >= HER_OWN_FOLDER_AGAIN_MAX) return null;
    this.put(characterId, current => ({ ...current, again: { hints: current.again.hints + 1, done: false } }));
    this.persist();
    return herOwnFolderAgainLine(record.state === 'asked', this.language());
  }

  /** Her reply on such a turn spoke of the folder: the card again (to the window that owns the reply), and no more lines. */
  againDone(characterId: string, reply: unknown, owner: number | null | undefined): boolean {
    if (!herOwnFolderAsked(reply) || !this.allowAsk || (this.read(() => this.options.characterId(), null)) !== characterId) return false;
    const record = this.record(characterId);
    if ((record.state !== 'declined' && record.state !== 'asked') || record.again.done) return false;
    this.put(characterId, current => ({ ...current, state: 'asked', again: { hints: current.again.hints, done: true } }));
    this.persist();
    this.journal('asked', characterId);
    this.showCard(characterId, owner ?? undefined);
    return true;
  }

  // ------------------------------------------------------------------ the card

  private language(): HerOwnFolderLanguage { return this.read(() => this.options.language(), 'zh-CN') === 'en' ? 'en' : 'zh-CN'; }

  private showCard(characterId: string, owner = this.read(() => this.options.owner(), null) ?? undefined): void {
    if (owner === undefined) return;
    const parent = this.read(() => this.options.desktop(), null) ?? this.read(() => this.options.documents(), null);
    if (!parent || !path.isAbsolute(parent)) return;
    this.dropCard();
    const name = this.read(() => this.options.characterName(), '');
    const view: HerOwnFolderCardView = { kind: 'her-own-folder-card', version: 1, cardId: randomUUID(), name: name || herOwnFolderName('', this.language()),
      path: path.join(parent, herOwnFolderName(name, this.language())), state: 'open' };
    this.card = { view, owner, characterId, parent };
    this.send();
  }
  private send(): void {
    const card = this.card;
    if (card) { try { this.options.sendCard(card.owner, structuredClone(card.view)); } catch { /* the window may be gone */ } }
  }
  private update(change: Partial<HerOwnFolderCardView>): void { if (this.card) { this.card.view = { ...this.card.view, ...change }; this.send(); } }
  private dropCard(): void {
    const card = this.card;
    this.card = null;
    if (card) { try { this.options.sendCard(card.owner, { ...card.view, state: 'gone' }); } catch { /* gone */ } }
  }

  /** The card's open view (tests, the developer view). */
  cardView(): HerOwnFolderCardView | null { return this.card ? structuredClone(this.card.view) : null; }

  /**
   * A tap on the card. Only from the window it was sent to, only for the card on screen, only while the switch is on and the same
   * character is active. The request names an answer from a closed set; the path is never taken from it.
   */
  answer(sender: number, request: { noteId?: unknown; answer?: unknown }): Promise<boolean> {
    const card = this.card;
    if (!card || request.noteId !== card.view.cardId || !isHerOwnFolderAnswer(request.answer)) return Promise.resolve(false);
    if (sender !== card.owner) throw new Error('请求来源未授权。');
    const answer = request.answer;
    return this.queue.run(async () => {
      if (this.card !== card) return false;
      const characterId = card.characterId;
      if (!this.allowAsk || this.read(() => this.options.characterId(), null) !== characterId) { this.dropCard(); return false; }
      if (answer === 'open') {
        const record = this.record(characterId);
        if (card.view.state !== 'created' || record.state !== 'created' || !record.folder) return false;
        await this.options.openPath(record.folder);
        return true;
      }
      if (card.view.state !== 'open' && card.view.state !== 'failed') return false;
      if (answer === 'place') {
        const picked = await this.options.pickParent(card.parent).catch(() => null);
        if (this.card !== card || !picked || !path.isAbsolute(picked)) return false;
        try { if (!(await stat(picked)).isDirectory()) return false; } catch { return false; }
        card.parent = picked;
        this.update({ path: path.join(picked, herOwnFolderName(card.view.name, this.language())), state: 'open', why: undefined });
        return true;
      }
      if (answer === 'no') {
        this.put(characterId, record => ({ ...record, state: 'declined', reply: { answer: 'no', phase: 'waiting', at: this.now() } }));
        await this.save();
        this.journal('no', characterId);
        this.update({ state: 'declined' });
        this.card = null;
        return true;
      }
      this.journal('yes', characterId);
      this.update({ state: 'busy' });
      const name = herOwnFolderName(card.view.name, this.language());
      const made = await createHerOwnFolderOnDisk(card.parent, name, this.platform);
      if (!made.ok) { this.journal('failed', characterId); this.update({ state: 'failed', why: made.why }); return false; }
      let real: string;
      try { real = await HerFolderStore.resolveFolder(made.folder); } catch { this.journal('failed', characterId); this.update({ state: 'failed', why: 'disk' }); return false; }
      const madeName = path.basename(made.folder);
      this.put(characterId, record => ({ ...record, state: 'created', folder: made.folder, real, manifest: emptyManifest(),
        reply: { answer: 'yes', name: madeName, where: this.where(card.parent), phase: 'waiting', at: this.now() } }));
      await this.save();
      this.journal('created', characterId);
      this.update({ state: 'created', path: made.folder });
      this.changed();
      return true;
    });
  }

  private where(parent: string): HerOwnFolderWhere {
    const desktop = this.read(() => this.options.desktop(), null), documents = this.read(() => this.options.documents(), null);
    if (desktop && same(parent, desktop, this.platform)) return { kind: 'desktop' };
    if (documents && same(parent, documents, this.platform)) return { kind: 'documents' };
    return { kind: 'folder', name: path.basename(parent) || parent };
  }

  private changed(): void { try { this.options.changed(); } catch { /* the host republishes on its next change */ } }

  /** Waits for queued writes (tests, quitting). */
  idle(): Promise<void> { return this.queue.idle(); }

  /** Developer view and tests: one character's state. */
  stateOf(characterId: string): { state: HerOwnFolderState; offeredDay: string | null; again: { hints: number; done: boolean }; reply: Reply['phase'] | null; folder: string | null } {
    const record = this.record(characterId);
    return { state: record.state, offeredDay: record.offeredDay, again: { ...record.again }, reply: record.reply?.phase ?? null, folder: record.folder };
  }
}
