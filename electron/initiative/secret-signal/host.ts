/**
 * 只有你们懂的暗号, host side (docs/claude/2026-12-23-secret-signal.md). Default off: every door below answers "nothing" while it is.
 *
 *   her own finished reply carried the mark -> kept, and the grey line under it says so (takeMarkers)
 *   you knocked in the small window -> the knock she knows? -> her answer from her mood and character -> the small window plays it, no model call
 *   it played -> her mood moment, and her next turn knows (chatTurn); it could not (asleep, out of sight, in the middle of something) -> only her next turn knows
 *
 * Her answer has no cooldown: you came to her. Only what it writes to her mood has one (MOOD_MOMENTS 'secret-signal'). A signal is only ever
 * agreed by a mark in her reply to you, and only ever used by your own hand: no text from anywhere can trigger one.
 */
import { randomUUID } from 'node:crypto';
import {
  chooseSignalAnswer, inputOfKnocks, parseSignalMarker, SECRET_SIGNAL_KNOBS, signalKeptLine, signalSentence, signalUsedLine,
  type SecretSignal, type SecretSignalCue, type SecretSignalsRequest, type SecretSignalsView, type SignalAnswered, type SignalNow,
} from '../../../shared/mood';
import { moveTimes } from '../../../shared/foundation/mood-clock';
import type { HeldFile } from '../../foundation/held-file';
import type { SecretSignalStore } from './store';

export interface SecretSignalPorts {
  on(): boolean;
  store: SecretSignalStore;
  characterId(): string | null;
  /** Her at this moment (null: no view of her). */
  now(): SignalNow | null;
  /** She can answer with her body now: awake, on screen, not in the middle of something of yours together. */
  free(): boolean;
  /** 「允许记录」: off, how often and when you knock is not written down. */
  recording?(): boolean;
  /** A forgotten one goes into the recycle bin first: `remove` runs once it is kept there (关掉不等于删掉). */
  recycle?(characterId: string, signalId: string, remove: () => boolean): Promise<boolean>;
  /** To the small window; resolves to whether her body really did it. `said` hears it later when her line came out too. */
  play(cue: SecretSignalCue, said: () => void): Promise<boolean>;
  /** This touch is answered: she does not also think of a line for it. */
  answered(characterId: string): void;
  mood(kind: 'secret-signal' | 'secret-signal-care', characterId: string, key: string): void;
  clock?(): number;
  random?(): number;
  newId?(): string;
}
interface Used { signal: SecretSignal; at: number; answered: SignalAnswered; times: number; first: number }

export class SecretSignalHost {
  /** By character, then by signal: tired at noon and happy at three are both told. */
  private readonly untold = new Map<string, Map<string, Used>>();
  /** What the last turn's lines told and no finished reply has confirmed yet: a turn that fails leaves it to be told again. */
  private telling: { id: string; used: readonly (readonly [string, Used])[] } | null = null;
  constructor(private readonly ports: SecretSignalPorts) {}
  private now(): number { return this.ports.clock?.() ?? Date.now(); }
  /** The computer's clock was set (electron/mood/mood-clock.ts): a knock of a moment ago stays one. The day something was agreed stays. */
  clockMoved(by: number): void { for (const mine of this.untold.values()) for (const used of mine.values()) moveTimes(by, used, 'at', 'first'); }
  /** The one these signals are with now. `owner`: whose turn it is (several on stage); someone else's is not hers, and hears and changes nothing of them. */
  private hers(owner: string | null): string | null {
    const id = this.ports.on() ? this.ports.characterId() : null;
    return owner === null || owner === id ? id : null;
  }

  /** The app is ready: what you agreed is read before you can knock. Off: no file is touched. */
  start(): void { if (this.ports.on()) void this.ports.store.load(); }

  /** The read under way is over (the page waits for it). */
  settled(): Promise<void> { return this.ports.on() ? this.ports.store.load() : Promise.resolve(); }

  /** Her finished reply's marks (already out of her words). One grey line for each knock kept (two agreed at once: two lines), or null. */
  takeMarkers(bodies: readonly string[] | undefined, owner: string | null = null): string | null {
    const id = this.hers(owner);
    if (!id) return null; // someone else's reply: what her own next turn is told still waits
    this.told(id);
    if (!bodies?.length) return null;
    const before = this.ports.store.list(id); // she counts by the list she was shown, whatever this reply changes first
    const lines = new Set<string>();
    let done = 0;
    for (const body of bodies) {
      const marker = done < SECRET_SIGNAL_KNOBS.markersPerReply ? parseSignalMarker(body) : null;
      if (!marker) continue;
      done++;
      if (marker.kind === 'drop') { const one = before[marker.which - 1]; if (one) void this.forget(one.id).catch(() => { /* the bin refused: it stays on her list */ }); }
      else if (this.ports.store.add(id, marker.spec, this.now())) lines.add(signalKeptLine(marker.spec.input));
    }
    return lines.size ? [...lines].join('\n') : null;
  }

  /** You knocked this many times on her in the small window. True: it was one of yours. */
  async knocks(count: unknown): Promise<boolean> {
    const input = this.ports.on() ? inputOfKnocks(count) : null, id = input && this.ports.characterId();
    if (id) await this.ports.store.load();
    const signal = id ? this.ports.store.list(id).find(one => one.input === input) : undefined;
    if (!id || !signal) return false;
    const at = this.now(), her = this.ports.free() ? this.ports.now() : null;
    this.ports.answered(id); // before anything waits: her own thought about the touch is due in a second
    if (this.recording()) this.ports.store.used(id, signal.id, at);
    const entry = this.note(id, signal, at);
    if (!her) return true;
    const answer = chooseSignalAnswer(signal.act, her, this.ports.random); // I-309 B4: the size follows her mood only; how often is told to her
    let played = false;
    try { played = await this.ports.play({ id: `secret-${(this.ports.newId ?? randomUUID)()}`, kind: 'secret', steps: answer.steps, line: signal.say, lineAt: answer.lineAt }, () => { entry.answered = 'said'; }); } catch { played = false; }
    if (!played || !this.ports.store.list(id).some(one => one.id === signal.id)) return true;
    if (entry.answered === 'no') entry.answered = 'shown';
    this.ports.mood(signal.feel === 'tired' || signal.feel === 'low' ? 'secret-signal-care' : 'secret-signal', id, `secret:${at}`);
    return true;
  }
  /** Cannot be read (a card being switched): not written down, and your knock is still answered. */
  private recording(): boolean { try { return this.ports.recording?.() !== false; } catch { return false; } }
  private note(id: string, signal: SecretSignal, at: number): Used {
    const mine = this.untold.get(id) ?? new Map<string, Used>(), before = mine.get(signal.id), entry: Used = { signal, at, answered: 'no', times: (before?.times ?? 0) + 1, first: before?.first ?? at };
    mine.delete(signal.id); this.untold.set(id, mine.set(signal.id, entry)); // the last one used is told last
    return entry;
  }

  /** Her chat turn's lines: that you used one (once), and how to write one down with the ones you have. '' while off. */
  chatTurn(owner: string | null = null): string {
    const id = this.hers(owner);
    if (!id) return '';
    const { store } = this.ports;
    if (!store.known) void store.load();
    if (store.broken) return ''; // nothing she promised now would be kept
    const lines: string[] = [], now = this.now(), untold = [...this.untold.get(id) ?? []];
    this.telling = { id, used: untold };
    for (const [, used] of untold) lines.push(signalUsedLine(used.signal, used.at, now, used.answered, used.times, used.first)); // I-309 B4: until told once
    // Not read yet (the switch was turned on a moment ago): she knows how, and nothing false about what you two have.
    lines.push(signalSentence(store.known ? store.list(id) : null));
    return lines.join('\n');
  }

  /** A turn that was not yours: her reply to it confirms nothing your last turn was told. */
  notTold(): void { this.telling = null; }

  /** Her reply to you finished: what its turn was told is told. A knock since then is another one, and waits. */
  private told(id: string): void {
    const telling = this.telling;
    if (!telling || telling.id !== id) return; // someone else's reply: hers still waits for her own
    this.telling = null;
    const mine = this.untold.get(id);
    for (const [signalId, used] of telling.used) if (mine?.get(signalId) === used) mine.delete(signalId);
  }

  /** The page: what the character here now has with you. */
  view(): SecretSignalsView {
    const id = this.ports.on() ? this.ports.characterId() : null;
    return { on: this.ports.on(), items: id ? this.ports.store.list(id).map(({ id: key, input, means, say, at, used }) => ({ id: key, input, means, say, at, used })) : [] };
  }
  /** The page's call: the list, or forgetting one. A page that is no longer the shown character's changes nothing (assertShown throws). */
  async pageCall(request: SecretSignalsRequest, page: { assertShown(page: unknown): void; settled(): Promise<void> | undefined }): Promise<SecretSignalsView> {
    if (request.forget === undefined) { await this.settled(); await page.settled(); return this.view(); }
    if (typeof request.forget !== 'string' || !request.forget) throw new Error('Invalid request.');
    page.assertShown(request.page);
    await this.forget(request.forget);
    return this.view();
  }
  /** Out of the list, and of what her next turn would have told of it, into the recycle bin. Also with the switch off: what you delete is deleted. */
  async forget(signalId: string): Promise<boolean> {
    const id = this.ports.characterId();
    if (!id) return false;
    const remove = () => { if (!this.ports.store.remove(id, signalId)) return false; this.untold.get(id)?.delete(signalId); return true; };
    return this.ports.recycle ? this.ports.recycle(id, signalId, remove) : remove();
  }
  /** Deleting her (also with the switch off: the file may be from before): her row, and what her next turn would have told of it. */
  get recyclable(): HeldFile {
    const held = this.ports.store.recyclable;
    return { hold: held.hold, held: (id, value) => { this.untold.delete(id); held.held(id, value); } };
  }
}
