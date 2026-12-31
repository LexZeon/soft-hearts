// "十分钟后提醒我喝水" said out loud (a call, push-to-talk): read by the very same judge as typed words (reminder-chat.ts), piece by piece as the words
// are taken. What is only true of speech is here (docs/claude/2026-12-25-behind-callremind.md):
//  - One utterance grows while she answers it: each piece counts once, and a half ("十分钟后" / "提醒我喝水") is read with its other half.
//  - Words come twice: heard twice, or given back to the user when a turn broke off and sent again. The same words do the same thing once.
//  - A turn may break off after its words were acted on (hung up, interrupted): what was done stays, and she reads it with the user's next words.
//  - Words taken for someone else's note and cancel nothing.
// Memory only, the last few; the words go nowhere from here.
import { spokenWords } from '../../../shared/foundation/spoken-words';
import { parseAlarmCancel } from '../../../shared/behaviors/alarms/prompt';
import { withoutNaming } from '../../../shared/behaviors/moments/call-me';
import type { MomentKnobs } from '../../../shared/behaviors/moments/knobs';
import { parseReminderRequest } from '../../../shared/behaviors/moments/reminder-parse';
import { CORRECTION_ONLY, afterCorrection, corrected, joinsSpoken, plainSpoken, selfCorrected, spokenAsks, spokenKey, takesBack } from '../../../shared/behaviors/moments/spoken';
import type { HerAlarms } from './alarms';
import { dueWords, pickCancelTarget } from './cancel-target';
import { callNotTakenLine, onceOnly, safeWords, type ReminderChat } from './reminder-chat';
import type { ReminderStore, StoredReminder } from './reminder-store';

export interface SpokenReminderPorts {
  reminders(): ReminderStore | undefined;
  characterId(): string | null;
  now(): number;
  readonly knobs: MomentKnobs;
  /** A call is on: nothing is said about a reminder until it is over (the moments' gate). */
  call(): boolean;
  chat(): Pick<ReminderChat, 'turn' | 'notedLine'>;
  alarms?(): Pick<HerAlarms, 'spokenCancel'> | undefined;
  /** One was just cancelled by the user's words. */
  cancelled(characterId: string, id: string): void;
}

/** `text`: the line as it was read; `said`: as it was said (the same unless it corrected itself). */
interface Piece { said?: string; text: string; line: string; told: boolean; readonly at: number; readonly noted: readonly string[]; readonly cancelled: readonly StoredReminder[]; readonly hers: boolean }
interface Utterance { readonly id: string; readonly characterId: string; said: string; at: number; visitor: boolean; pieces: Piece[]; carried: Piece[] }

const KEEP = 24;
export const CALL_WAITS_LINE = '（应用提示：到点时如果通话还开着，应用不会在通话里提醒，要等通话结束才会把这件事告诉那时在桌面上的那一位。）';
export const NO_ALARM_FITS_LINE = '（应用提示：应用读着，用户这句话像是要取消闹钟。应用没有找到对得上的，所以一条都没有取消。）';
export const EARLIER_LINE = '（应用提示：用户前面在语音里还说过话，那一轮没有答完，应用当时照着做了，做了什么写在下面。）';

export class SpokenReminders {
  private kept: Utterance[] = [];
  private running = false;
  /** Those the user's spoken words made. */
  private readonly ids = new Set<string>();

  constructor(private readonly ports: SpokenReminderPorts) {}

  /** The user's words of utterance `id` were taken (her archive has them); `said` is all of it so far, a line for each piece. */
  take(id: string, said: string, visitor = false): void {
    try {
      const characterId = this.ports.characterId(), now = this.ports.now();
      if (!characterId || typeof said !== 'string' || !said.trim()) return;
      let own = this.kept.find(entry => entry.id === id);
      if (!own) {
        own = { id, characterId, said: '', at: now, visitor, pieces: [], carried: [] };
        this.kept = [...this.kept.slice(1 - KEEP), own];
      }
      if (visitor) own.visitor = true;
      if (own.said && !said.startsWith(own.said + '\n')) return;
      const fresh = own.said ? said.slice(own.said.length + 1) : said;
      own.said = said; own.at = now;
      if (own.visitor || own.characterId !== characterId) return;
      for (const part of fresh.split('\n')) if (part.trim()) this.hear(own, part.trim(), now);
    } catch { /* her turn goes on; what was not noted is not said to be */ }
  }

  /** What she is told with utterance `id`: what the app did with it, and with words before it whose turn broke off. '' when nothing. */
  line(id: string): string {
    const own = this.kept.find(entry => entry.id === id);
    if (!own) return '';
    if (own.visitor) return callNotTakenLine(own.said, this.ports.now());
    own.carried = this.untold(own.characterId, own);
    const lines = own.pieces.filter(piece => !piece.told && this.stands(piece)).map(piece => piece.line).filter(Boolean);
    return [...lines, ...earlier(own.carried)].join('\n');
  }

  /** A typed turn: what was done by spoken words whose turn broke off, told now. */
  owed(): string {
    const characterId = this.ports.characterId(), pieces = characterId ? this.untold(characterId) : [];
    for (const piece of pieces) piece.told = true;
    return earlier(pieces).join('\n');
  }

  private untold(characterId: string, but?: Utterance): Piece[] {
    return this.kept.filter(entry => entry !== but && entry.characterId === characterId && !entry.visitor)
      .flatMap(entry => entry.pieces).filter(piece => !piece.told && this.did(piece) && this.stands(piece));
  }

  /** Something was noted or cancelled by utterance `id`, whoever is at the computer now. */
  acted(id: string): boolean { return this.kept.some(entry => entry.id === id && entry.pieces.some(piece => this.did(piece))); }

  /** Her reply to utterance `id` was finished: she has been told. */
  told(id: string): void {
    const own = this.kept.find(entry => entry.id === id);
    for (const piece of own ? [...own.pieces, ...own.carried] : []) piece.told = true;
  }

  /** A typed turn: `read` it, unless it is the words of a broken-off spoken turn sent again; then tell what speech still owes. `theirs`: not the desktop one's turn. */
  typed(text: unknown, theirs: boolean, read: () => string): string {
    const line = (theirs ? null : this.again(text)) ?? read();
    return theirs ? line : [line, this.owed()].filter(Boolean).join('\n');
  }

  /** Typed: the words of a spoken turn that broke off, sent again. What was done with them then, or null (they are new). */
  again(text: unknown): string | null {
    if (typeof text !== 'string') return null;
    const words = spokenKey(text), characterId = this.ports.characterId(), since = this.ports.now() - this.window();
    if (!words) return null;
    for (const entry of [...this.kept].reverse()) {
      if (entry.visitor || entry.characterId !== characterId) continue;
      const whole = spokenKey(entry.said) === words;
      const same = entry.pieces.filter(piece => !piece.told && piece.at >= since && this.did(piece) && (whole || isSame(piece, words)));
      if (!same.length) continue;
      for (const piece of same) piece.told = true;
      return same.filter(piece => this.stands(piece)).map(piece => piece.line).join('\n');
    }
    return null;
  }

  /** The one these words asked for a moment ago, out loud then or now: it is not noted a second time. */
  twin(characterId: string, request: { readonly dueAt: number; readonly what: string }, now: number): StoredReminder | null {
    const what = spokenWords(request.what);
    return this.ports.reminders()?.theUsers().find(item => (this.running || this.ids.has(item.id)) && now - item.createdAt <= this.window()
      && (spokenWords(item.what) === what || (!what && item.what === '到点了')) && Math.abs(item.dueAt - request.dueAt) <= now - item.createdAt + 60_000) ?? null;
  }

  /** The computer's clock was moved: a few minutes stay a few minutes. */
  clockMoved(by: number): void {
    for (const entry of this.kept) { entry.at += by; entry.pieces = entry.pieces.map(piece => ({ ...piece, at: piece.at + by })); entry.carried = []; }
  }

  // ---------------------------------------------------------------- inside

  private hear(own: Utterance, raw: string, now: number): void {
    let part = plainSpoken(raw);
    if (!part) return; // a hesitation breaks no sentence in two
    const prev = own.pieces.at(-1);
    if (prev && CORRECTION_ONLY.test(prev.text)) { own.pieces.pop(); part = `${prev.text.replace(/[。.！!，,]+$/u, '')}，${part}`; }
    if (this.takes(own, part, now)) return;
    if (this.putsRight(own, part, now)) return;
    const { asks, back } = spokenAsks(selfCorrected(part, now), now);
    asks.forEach((ask, index) => this.ask(own, ask, now, index === 0));
    const made = own.pieces.at(-1);
    if (asks.length === 1 && asks[0] === part) return;
    if (made) made.said = part;
    if (back && made?.noted.length) this.takes(own, back, now); // only what this very line noted
  }

  private takes(own: Utterance, text: string, now: number): boolean {
    const back = takesBack(text);
    if (!back) return false;
    const piece = this.takeBack(own, text, back, now);
    if (piece) own.pieces.push(piece);
    // Nothing said aloud to take back (the reminder was typed, or long ago): a take-back that says so is read as typed words are.
    else if (!own.pieces.length && !this.lastMade(now) && parseReminderRequest(text, now)?.kind === 'cancel') return false;
    return true;
  }

  private ask(own: Utterance, part: string, now: number, mayJoin: boolean): void {
    const last = mayJoin ? own.pieces.at(-1) : undefined;
    if (last) {
      const both = `${last.text}\n${part}`, join = joinsSpoken(last.text, part, now, this.ports.knobs.reminder.whatChars);
      if (join === 'what' && last.noted.length === 1) {
        const item = this.ports.reminders()?.reword(own.characterId, last.noted[0]!, parsedWhat(both, now), now);
        if (item) { own.pieces[own.pieces.length - 1] = { ...last, text: both, told: false, line: this.withCall(this.ports.chat().notedLine(item, now)) }; return; }
      }
      if (join === 'whole' || this.namesAnother(last, part, both, now)) {
        for (const item of last.cancelled) this.ports.reminders()?.restore(own.characterId, item.id, now);
        own.pieces[own.pieces.length - 1] = this.act(own.characterId, both, now);
        return;
      }
    }
    own.pieces.push(this.act(own.characterId, part, now));
  }

  /** "不对，二十分钟后" said by itself: the one noted a moment ago is noted anew as meant. */
  private putsRight(own: Utterance, part: string, now: number): boolean {
    const after = afterCorrection(part), reminders = this.ports.reminders(), made = after ? this.lastMade(now) : null;
    if (!after || !reminders || !made?.item || this.done(own.characterId, part, now)) return false;
    const fixed = corrected(made.piece.text, after, now), read = fixed ? parseReminderRequest(fixed, now) : null;
    if (!fixed || read?.kind !== 'set') {
      // "不是，是喝水": not read as a change. She is told it stands, or she may well answer that it is changed.
      if (parseReminderRequest(part, now) || !/^(?:是|改|换)|[点时]|分钟|明天|后天/u.test(after)) return false;
      own.pieces.push({ text: part, told: false, at: now, noted: [], cancelled: [], hers: false, line: `（应用提示：刚才按用户的话记下的提醒还是 ${dueWords(made.item.dueAt, now)}「${safeWords(made.item.what)}」，应用没有按用户这句话改它。）` });
      return true;
    }
    // Another time and another thing, after she answered: that is a new one, the old one stays.
    const other = made.piece.told && spokenKey(read.what) !== spokenKey(made.item.what) && Math.abs(read.dueAt - made.item.dueAt) > 60_000 && !!read.what;
    if (other || !reminders.cancel(own.characterId, made.item.id, now)) return false;
    this.ports.cancelled(own.characterId, made.item.id);
    const piece = this.act(own.characterId, fixed, now);
    if (!piece.noted.length) reminders.restore(own.characterId, made.item.id, now);
    else piece.line = `（应用提示：应用把用户这句话读作改刚才那条提醒，原来 ${dueWords(made.item.dueAt, now)}「${safeWords(made.item.what)}」那条已经取消。）\n${piece.line}`;
    made.piece.told = true;
    own.pieces.push({ ...piece, said: part, cancelled: piece.noted.length ? [{ ...made.item }] : [] });
    return true;
  }

  /** The last thing spoken words did a moment ago, when it was noting one that still waits. */
  private lastMade(now: number): { entry: Utterance; piece: Piece; item: StoredReminder } | { entry: Utterance; piece: Piece; item: null } | null {
    // Whoever it was said to: the reminders are the user's, and after a switch "取消吧" still means the one just noted.
    const found = this.kept.filter(entry => !entry.visitor).flatMap(entry => entry.pieces.map(piece => ({ entry, piece })))
      .filter(({ piece }) => now - piece.at <= this.window() && this.did(piece)).at(-1);
    if (!found) return null;
    const item = this.ports.reminders()?.theUsers().find(entry => found.piece.noted.includes(entry.id)) ?? null;
    return { ...found, item };
  }

  /** What typed words would do, done once. */
  private act(characterId: string, text: string, now: number): Piece {
    const none: Piece = { text, line: '', told: false, at: now, noted: [], cancelled: [], hers: false };
    if (this.done(characterId, text, now) || this.repeatsCancel(characterId, text, now)) return none;
    const reminders = this.ports.reminders(), before = reminders?.theUsers().map(item => ({ ...item })) ?? [];
    let line = '', hers = '';
    this.running = true;
    try { line = this.ports.chat().turn(text, false, null); hers = this.ports.alarms?.()?.spokenCancel(text) ?? ''; } finally { this.running = false; }
    const after = reminders?.theUsers() ?? [], had = new Set(before.map(item => item.id)), has = new Set(after.map(item => item.id));
    const noted = after.filter(item => !had.has(item.id)).map(item => item.id);
    for (const id of noted) this.ids.add(id);
    if (!line && !hers && parseAlarmCancel(text)) line = NO_ALARM_FITS_LINE;
    return { ...none, line: [noted.length ? this.withCall(line) : line, hers].filter(Boolean).join('\n'), noted, cancelled: before.filter(item => !has.has(item.id)), hers: !!hers };
  }

  /** "不用提醒了" then "取消提醒", both before she answered, naming nothing: one cancel said twice. */
  private repeatsCancel(characterId: string, text: string, now: number): boolean {
    const read = parseReminderRequest(text, now);
    if (read?.kind !== 'cancel' || read.also) return false;
    if (!this.kept.some(entry => entry.characterId === characterId && !entry.visitor && entry.pieces.some(piece => !piece.told && !piece.noted.length && piece.cancelled.length > 0 && now - piece.at <= this.window()))) return false;
    const target = pickCancelTarget(this.ports.reminders()?.theUsers() ?? [], withoutNaming(text), null, null, now, 0);
    return target.kind === 'cancel' && target.why === 'newest';
  }

  /** The same words, a moment ago, and she has not answered them yet. Said to another character meanwhile, what they noted there goes: they are said to this one now. */
  private done(characterId: string, text: string, now: number): boolean {
    const words = spokenKey(text);
    for (const entry of this.kept) {
      if (entry.visitor) continue;
      for (const piece of entry.pieces) {
        if (piece.told || now - piece.at > this.window() || !this.did(piece) || !isSame(piece, words)) continue;
        if (entry.characterId === characterId) return true;
        for (const id of piece.noted) this.ports.reminders()?.cancel(entry.characterId, id, now);
        piece.told = true;
      }
    }
    return false;
  }

  /** "不用提醒我" / "喝水了": the first half alone took the newest; the two together name another. Also "八点那个" / "不用提醒了". */
  private namesAnother(last: Piece, part: string, both: string, now: number): boolean {
    const a = parseReminderRequest(last.text, now), b = parseReminderRequest(part, now);
    if (!((a?.kind === 'cancel' && !a.also && !b && last.cancelled.length === 1) || (!a && b?.kind === 'cancel' && !b.also && !this.did(last)))) return false;
    const list = [...(this.ports.reminders()?.theUsers() ?? []), ...last.cancelled];
    const target = pickCancelTarget(list, withoutNaming(both), null, null, now, 0);
    return target.kind === 'cancel' && target.why !== 'newest' && target.item.id !== last.cancelled[0]?.id;
  }

  /** "算了，不用了" right behind it: the one just noted goes. After she has answered, only words that plainly say so do; the others leave it, and she is told that. */
  private takeBack(own: Utterance, text: string, how: 'sure' | 'maybe', now: number): Piece | null {
    const reminders = this.ports.reminders(), before = own.pieces.at(-1), made = this.lastMade(now);
    if (!reminders) return null;
    const none: Piece = { text, line: '', told: false, at: now, noted: [], cancelled: [], hers: false };
    // "交报告那个" … "取消掉": the words just before name one.
    const pointed = before && !this.did(before) && /(?:那个|那条|这个|这条|提醒)[的吧啊。，]*$/u.test(before.text)
      ? pickCancelTarget(reminders.theUsers(), withoutNaming(`${before.text}，取消提醒`), null, null, now, 0) : null;
    let item = pointed?.kind === 'cancel' && pointed.why !== 'newest' ? pointed.item : null;
    if (!item) {
      // What was asked just before was not noted, or the last thing done was a cancel: these words are about that, nothing else goes.
      if (!made?.item || (before && !this.did(before) && parseReminderRequest(before.text, now))) return null;
      item = made.item;
      if (how === 'maybe' && (made.piece !== before || made.piece.told)) return { ...none, line: `（应用提示：刚才按用户的话记下的提醒还记着：${dueWords(item.dueAt, now)}「${safeWords(item.what)}」。应用没有把用户这句话读作取消它。）` };
    }
    const which = `${dueWords(item.dueAt, now)}「${safeWords(item.what)}」`;
    if (!reminders.cancel(own.characterId, item.id, now)) return null;
    this.ports.cancelled(own.characterId, item.id);
    const rest = reminders.theUsers().map(entry => `${dueWords(entry.dueAt, now)}「${safeWords(entry.what)}」`).join('、');
    return { ...none, cancelled: [{ ...item }], line: onceOnly(!!item.again, `（应用提示：应用把用户这句话读作收回刚才那条提醒，已经取消了${which}。${rest ? `还在等着的提醒：${rest}，应用没有动它们。` : '现在没有别的等着的提醒了。'}）`) };
  }

  private withCall(line: string): string { return this.ports.call() ? `${line}\n${CALL_WAITS_LINE}` : line; }
  private did(piece: Piece): boolean { return piece.noted.length > 0 || piece.cancelled.length > 0 || piece.hers; }
  /** Still so: what it noted was not taken away again meanwhile. */
  private stands(piece: Piece): boolean { return !piece.noted.length || piece.cancelled.length > 0 || piece.noted.some(id => this.ports.reminders()?.stateOf(id) === 'due'); }
  private window(): number { return this.ports.knobs.reminder.sameWordsMinutes * 60_000; }
}

function isSame(piece: Piece, words: string): boolean { return spokenKey(piece.text) === words || (!!piece.said && spokenKey(piece.said) === words); }
function earlier(pieces: readonly Piece[]): string[] { return pieces.length ? [EARLIER_LINE, ...pieces.map(piece => piece.line)] : []; }
function parsedWhat(text: string, now: number): string { const read = parseReminderRequest(text, now); return read?.kind === 'set' ? read.what : ''; }
