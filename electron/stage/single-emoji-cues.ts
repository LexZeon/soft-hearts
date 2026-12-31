import { randomUUID } from 'node:crypto';
import { EMOJI_CATALOG, emojiDensity, getEmoji, type EmojiEntry, type EmojiId, type EmojiManner, type EmojiMiss, type EmojiPreviewResult, type EmojiSettings, type EmojiWay } from '../../shared/stage/single-emoji';
import type { EmojiRow } from '../../shared/stage/emoji-journal';
import { runMs } from '../../shared/foundation/run-clock';

/** `replyId`: the reply it came with (null: a preview); with several characters on stage it goes to whoever said it. `expiresAt`: until it shows, when it is given up; once it shows, when it goes. */
export interface SingleEmojiCue { id: string; catalogId: EmojiId; context: string; expiresAt: number; replyId: string | null }
/** How long one stays, from the moment it is on screen. How long after one before the next comes by itself: the density's (a preview you press never waits). */
export const EMOJI_SHOW_MS = 2_600;
/** How long one may take to come on screen; after that it is given up (it never waits for the next line). */
export const EMOJI_WAIT_MS = 2_600;
/** A character's own picture is waited for this long, then the system glyph is shown: a picture is never why none comes. */
export const EMOJI_IMAGE_MS = 400;
/** The picture within its time, else null. Never rejects. */
export function pictureInTime(picture: () => Promise<string | null>, milliseconds = EMOJI_IMAGE_MS): Promise<string | null> {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(null), milliseconds);
    const done = (png: string | null) => { clearTimeout(timer); resolve(png); };
    try { picture().then(done, () => done(null)); } catch { done(null); }
  });
}
interface Ports {
  context(): string;
  settings(): EmojiSettings;
  available(): boolean;
  /** On its way (it answers later: `answered`), or why not. */
  show(cue: SingleEmojiCue): boolean | EmojiMiss;
  hide(): void;
  onInvalidate?():void;
  /** How far the one on its way has come (why it did not come, if it is given up now). */
  why?(): EmojiMiss;
  /** Where one would show now. */
  where?(): EmojiRow['where'];
  /** One row for every one wanted: it showed, or why not (the experience journal). */
  report?(row: EmojiRow): void;
}
/** One host-selected transient cue, no queue/model/reward or renderer event authority. */
export class SingleEmojiCues {
  private readonly consumed = new Set<string>();
  private current: { cue: SingleEmojiCue; by: EmojiRow['by']; where: EmojiRow['where']; at: number; quietBefore: number; shown: boolean } | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastShownAt = -Infinity;
  /** When each one last came: of those that fit her mood, the one not seen for longest is next (until 2026-11-30 it was always the first). */
  private readonly seenAt = new Map<EmojiId, number>();
  /** A preview waiting to hear whether it is really on screen. */
  private waiting: { cueId: string; done(result: EmojiPreviewResult): void } | null = null;
  private serial = 0;
  private disposed = false;
  constructor(private readonly ports: Ports, private readonly now = runMs) {}
  /** I-265: the ones the mood-book haiku may pick from now: switched on, ticked, and she is on screen. */
  offered(): EmojiEntry[] {
    const settings = this.ports.settings();
    return !this.disposed && settings.enabled && this.ports.available() ? EMOJI_CATALOG.filter(emoji => settings.selected.includes(emoji.id)) : [];
  }
  /** I-266: how she may send them now (the settings page's 「发得多少」 and 「只在玩闹的时候发」). */
  manner(): EmojiManner { const { density, playfulOnly } = this.ports.settings(); return { density, playfulOnly }; }
  /** By her mood's name: only without speak-only (with it, whoever keeps the turn's mood book decides: her own tail or the haiku; electron/brain/speak-only/). The conversation's context comes before a lingering mood. */
  offerReply(eventId: string, mood: { primary: string; context: string }, context: string): boolean {
    const primary = mood.context === 'support' || mood.context === 'concern' ? 'concerned'
      : mood.context === 'offense' ? 'upset' : mood.context === 'disappointment' ? 'sad'
        : mood.context === 'positive' ? 'happy' : mood.primary;
    return this.offerMood(eventId, primary, context);
  }
  offerMood(eventId: string, primary: string, context: string): boolean {
    try {
      const { selected, playfulOnly } = this.ports.settings(), seen = (emoji: EmojiEntry) => this.seenAt.get(emoji.id) ?? -Infinity;
      const entry = playfulOnly ? null : EMOJI_CATALOG.filter(emoji => selected.includes(emoji.id) && emoji.hints.includes(primary)) // I-266: a mood's name does not say that they play
        .reduce<EmojiEntry | null>((best, emoji) => best && seen(best) <= seen(emoji) ? best : emoji, null);
      return entry ? this.offer(eventId, entry.id, context) : this.consumeWithoutShowing(eventId, context);
    } catch { this.clear(); return false; }
  }
  /** The settings page's preview (and a sticker's): your own press, so the quiet time does not hold it back. Answers once it is really on screen, or why it is not. */
  async preview(catalogId: EmojiId, context: string): Promise<EmojiPreviewResult> {
    const refused = this.begin('preview-' + randomUUID(), catalogId, context, true);
    if (refused || !this.current) return refused ?? 'missed';
    const cueId = this.current.cue.id;
    if (this.current.shown) return 'shown';
    return new Promise(resolve => {
      this.waiting = { cueId, done: result => { this.waiting = null; resolve(result); } };
    });
  }
  /** A surface says the cue is on screen (its time starts now), or why it will not be. */
  answered(cueId: string, shown: boolean, how: { way?: EmojiWay; why?: EmojiMiss } = {}): void {
    const one = this.current;
    if (one?.cue.id !== cueId) return;
    if (!shown) { this.clear(how.why ?? 'missed'); return; }
    if (one.shown) return;
    one.shown = true;
    const now = this.now();
    this.lastShownAt = now; this.seenAt.set(one.cue.catalogId, now);
    one.cue.expiresAt = now + EMOJI_SHOW_MS;
    this.endAfter(EMOJI_SHOW_MS);
    this.tell({ emoji: one.cue.catalogId, by: one.by, where: one.where, outcome: 'shown', why: null, way: how.way ?? null, ms: now - one.at });
    if (this.waiting?.cueId === cueId) this.waiting.done('shown');
  }
  /** `explicit`: a preview you pressed. Never called by a model or a tool. */
  offer(eventId: string, catalogId: EmojiId, context: string, explicit = false): boolean { return this.begin(eventId, catalogId, context, explicit) === null; }
  /** She picked one, but its moment was over before it was sent (the reply was stopped, or is no longer the newest): only the journal's row. */
  dropped(catalogId: EmojiId): void { this.tell({ emoji: catalogId, by: 'reply', where: this.whereNow(), outcome: 'missed', why: 'late', way: null, ms: null }); }
  /** Null: on its way. Else why not, and the journal has its row (the same event a second time has none). */
  private begin(eventId: string, catalogId: EmojiId, context: string, explicit: boolean): EmojiMiss | null {
    const by: EmojiRow['by'] = explicit ? 'preview' : 'reply', refuse = (why: EmojiMiss): EmojiMiss => {
      this.tell({ emoji: catalogId, by, where: this.whereNow(), outcome: 'missed', why, way: null, ms: null }); return why;
    };
    const claimed = this.claimEvent(eventId, context);
    if (claimed !== 'ours') return claimed === 'context' ? refuse('context') : 'missed';
    const settings = this.ports.settings(), now = this.now();
    if (!settings.enabled || !settings.selected.includes(catalogId) || !getEmoji(catalogId)) return refuse('off');
    if (!this.ports.available()) return refuse('hidden');
    if (!Number.isFinite(now)) return refuse('missed');
    if (!explicit && now - this.lastShownAt < (emojiDensity(settings.density)?.quietMs ?? Infinity)) return refuse('quiet');
    this.clear('replaced');
    const cue: SingleEmojiCue = { id: 'single-emoji-' + ++this.serial, catalogId, context, expiresAt: now + EMOJI_WAIT_MS,
      replyId: eventId.startsWith('reply-') ? eventId.slice('reply-'.length) : null };
    // Taken before the surface is asked: it may answer at once. Counted as shown meanwhile, so that no second one comes beside it.
    this.current = { cue, by, where: this.whereNow(), at: now, quietBefore: this.lastShownAt, shown: false };
    this.lastShownAt = now; this.seenAt.set(catalogId, now);
    this.endAfter(EMOJI_WAIT_MS);
    let way: boolean | EmojiMiss;
    try { way = this.ports.show(cue); } catch { way = 'window'; } // Cosmetic failure never fails an archived reply.
    if (way === true) return null;
    const why = way === false ? 'missed' : way;
    if (this.current?.cue === cue) this.clear(why);
    return why;
  }
  private endAfter(milliseconds: number): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      let why: EmojiMiss = 'missed';
      try { why = this.ports.why?.() ?? 'missed'; } catch { /* the generic word */ }
      this.clear(why);
    }, milliseconds);
    this.timer.unref?.();
  }
  private claimEvent(eventId: string, context: string): 'ours' | 'context' | 'no' {
    if (this.disposed || typeof eventId !== 'string' || !eventId || eventId.length > 160) return 'no';
    if (!context || context !== this.ports.context()) return 'context';
    const key = context + '\0' + eventId;
    if (this.consumed.has(key)) return 'no';
    this.consumed.add(key);
    if (this.consumed.size > 128) this.consumed.delete(this.consumed.values().next().value!);
    return 'ours';
  }
  private consumeWithoutShowing(eventId: string, context: string): false { this.claimEvent(eventId, context); return false; }
  private whereNow(): EmojiRow['where'] { try { return this.ports.where?.() ?? 'small'; } catch { return 'small'; } }
  private tell(row: EmojiRow): void { try { this.ports.report?.(row); } catch { /* the journal never changes what shows */ } }
  /** `why`: said about one that had not come on screen yet. */
  clear(why: EmojiMiss = 'taken-back'): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    const one = this.current;
    this.timer = undefined; this.current = null;
    if (one && !one.shown) {
      this.lastShownAt = one.quietBefore; // it never came: it holds nothing back
      this.tell({ emoji: one.cue.catalogId, by: one.by, where: one.where, outcome: 'missed', why, way: null, ms: this.now() - one.at });
    }
    this.waiting?.done(why); // a preview taken back before it showed
    try { this.ports.hide(); } catch { /* Retire the cue even if its owned window already died. */ }
  }
  /** Context loss/hide cancels, never pauses for a later replay. */
  invalidate(why: EmojiMiss = 'taken-back'): void { this.clear(why); this.ports.onInvalidate?.(); }
  dispose(): void { this.clear(); this.disposed = true; this.consumed.clear(); }
}
