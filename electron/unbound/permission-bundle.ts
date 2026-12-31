/**
 * Unbound v1 step 1 (I-136, docs/claude/2026-11-15-unbound-v1-step1-entry.md): the permission bundle. Turning Unbound on means
 * so after one page that lists every sense and what she uses it for, the ones
 * that are off are turned on together; when she goes back to the small window they go back to what they were.
 *
 * The rules, small enough to test:
 *  - Only items that were off are turned on ("attempted"); items already on are never touched, now or on the way back. One that went off by
 *    itself in the last second before she goes back stays off, as it would in the small window: going back never turns a sense on.
 *  - 2026-12-25 (docs/claude/2026-12-25-audit-c642-643-senses-out.md): a microphone that is on only because a call opened it counts as off
 *    before she went out. Hanging up closes it, at home or out here; the way back leaves it to that call while it is still on, and never keeps
 *    it after it. A call begun out here is the other way round: it speaks into the microphone this bundle turned on, which goes off at the way
 *    back, and the call ends with it (as it always was; only a microphone the user had on before going out carries such a call home).
 *  - Nothing turns on unless she is out: asked in the same step as the change (`turnOn`), whoever forgot to say she is back. The way back
 *    waits for no switch and no save still under way, and every second she is found not to be out counts as the way back.
 *  - Each change goes through the user's own switches' host paths (electron/safety/agent-channel/bridge.ts createPerceptionSwitches),
 *    so refusals (a missing component), indicators and the face check's own records behave as when the user clicks.
 *  - The face check is turned on only when its components are already installed: turning it on otherwise starts a download,
 *    and a download is the user's own step in its settings. Not enrolled yet: it is turned on and does nothing until they enrol.
 *  - While she is out an item that went off with nobody asking (a voice turn ending, a stopped reply, her page reloading) is turned on again
 *    (I-159 A), the items that were on before entering included; the face check only while its components are installed.
 *  - 2026-12-21: what the USER turned off out here, from anywhere,
 *    stays off: never turned on again this stay, nor at the next entry, until the user turns it on again (`off`, kept in the profile). Whose
 *    switch it was comes from the switches' own host paths (electron/senses/switch-hand.ts), never from the time it happened.
 *  - Going back turns every untouched attempted item off with the switch's own "off" (which also clears side effects, such as
 *    the rhythm that stays on when 和她一起听 had no words). At once, and an entry still opening turns nothing further on. One exception: the
 *    microphone going off ends her reply to words you spoke (electron/voice/voice-chat-host.ts revoke), so while such a reply is being written
 *    that one item goes last, after it (up to a minute). No other switch going off cuts her (I-221).
 *  - The session is saved before anything is turned on and removed after the way back, so if the app dies while she is out the
 *    next start puts back what outlives a restart (only the face check: camera, microphone, screen and the computer's sound
 *    start off with every run). Quitting while she is out does the same for the face check at once.
 *  - 「发图片」 (camera pictures to Claude, `images`) is an item like the others since 2026-11-20 (it had been missing from the bundle;
 *    docs/claude/2026-11-20-bundle-camera-images.md). Its own switch
 *    starts off with every run, so it is not persistent. A "别看" holds its pictures without turning the switch off, so the bundle
 *    reads it as on and never undoes a "别看".
 *  - What the user switched by hand while she is out (`touched`) keeps what they chose at the way back; the rest goes back as before.
 *    「和她一起看」 turned on by the user keeps both its parts, the screen and the computer's sound, and turning it
 *    off drops that. `kept` hears what stayed on (one journal row).
 *  - 2026-12-25 (docs/claude/2026-12-25-readings-held.md): when the file that says what the user turned off could not be read, that is not known (`unsure`):
 *    none of it is turned on for them, now or while she is out, and the page and the line beside her say so. What they switch themselves is known again. The file
 *    opens later: what it says is taken over (`found`), a session it still had is put back, and the next entry goes by it; this stay keeps to what the page said.
 * Not in the bundle and never touched: paid voice (百炼), Claude task execution, keys, read-aloud.
 */
import { joinOff, withLeftover } from './entry-known';
import { type BundleItem, BUNDLE_ITEMS, PERSISTENT_ITEMS, keptOnWhileOut, REOPEN_TRIES, BUNDLE_SIGNATURE, type BundleFacts, type FaceReadiness, type BundleSession, type BundleOutcome } from './bundle-list';
export * from './bundle-list';

export interface BundlePorts {
  /** What is on now; throws when it cannot be read (then nothing is decided from it). */
  read(): BundleFacts;
  face(): FaceReadiness;
  /** This item's switch, on or off, as the app's own step (never the user's hand). `guard` throws when it must not happen any more; checked right before the change. */
  set(item: BundleItem, on: boolean, guard: () => void): Promise<void>;
  /** null removes the saved session. */
  save(session: BundleSession | null): Promise<void>;
  /** What the user turned off out here, kept until they turn it on again. */
  saveOff?(items: BundleItem[], unsure: BundleItem[]): Promise<void>;
  /** The profile file could not be opened so far: read again (`found` is told what it had). */
  open?(): Promise<unknown>;
  /** She is out, or on her way (absent: while a session is open): only then is the user's off remembered. */
  out?(): boolean;
  /** A reply to words you spoke is being written: the microphone going off would end it. */
  voiceReplyRunning?(): boolean;
  /** The microphone is on only because a call opened it: hanging up closes it (electron/voice/voice-call/controller.ts). */
  callOpenedMicrophone?(): boolean;
  wait?(ms: number): Promise<void>;
  every(ms: number, run: () => void): () => void;
  log?(line: string): void;
  /** What stayed on at the way back because the user turned it on by hand while she was out. */
  kept?(items: BundleItem[]): void;
}
/** One switch as the bundle needs it (electron/senses/switch-hand.ts SwitchNote). */
export interface BundleSwitchNote { item: BundleItem; asked: boolean; on: boolean; by: string; watch?: true; refused?: string }

/** 「和她一起看」 is these two items on together. */
const WATCH_ITEMS: readonly BundleItem[] = Object.freeze(['screen', 'listen']);

export const BUNDLE_WATCH_MS = 1_000;
export const BUNDLE_REPLY_WAIT_MS = 60_000;

export class PermissionBundle {
  private session: BundleSession | null = null;
  /** A session left by a run that ended while she was out; put back once (recover), before any new apply. */
  private stale: BundleSession | null;
  private stopWatch: (() => void) | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly tries = new Map<BundleItem, number>();
  private readonly reopening = new Set<BundleItem>();
  /** What the user turned off while she was out: not turned on by the app, now or at the next entry, until they turn it on. */
  private readonly off: Set<BundleItem>;
  /** Items switched by the user's hand since she went out, at home after it too (they keep what was chosen), and 「和她一起看」 turned on by it (both its items do). */
  private readonly direct = new Set<BundleItem>();
  private watchKept = false;
  /** This stay the computer's sound itself was switched (its music use really came on, or the user switched it off): then it is not only there for 一起看's words. */
  private soundItself = false;
  /** Went off with the user's click on something else (一起看): not opened again this stay, and not remembered as switched off. */
  private readonly rested = new Set<BundleItem>();
  /** Entries and ways back asked for so far, and this stay's own number: a newer one ends the opening. */
  private backs = 0;
  private stayBacks = 0;
  /** Ends what an entry still opening waits for (`orBack`). */
  private stopWaiting: () => void = () => {};
  /** The screen going off after 「和她一起看」 that had brought it. */
  private dropping: Promise<void> = Promise.resolve();

  /** Not known whether the user had turned these off (the file could not be read). */
  private unsure: Set<BundleItem>;
  /** The same as the page of this entry told it: kept to for this stay, whatever the file says by then. */
  private told: Set<BundleItem> | null = null;

  constructor(private readonly ports: BundlePorts, saved: BundleSession | null = null, off: readonly BundleItem[] = [], unsure: readonly BundleItem[] = []) {
    this.stale = saved; this.off = new Set(off); this.unsure = new Set(unsure);
  }

  /** Turned on and not yet put back. */
  get active(): boolean { return !!this.session; }
  get current(): BundleSession | null { return this.session ? structuredClone(this.session) : null; }
  /** What the user turned off out here (in the page's order). */
  get turnedOff(): BundleItem[] { return BUNDLE_ITEMS.filter(item => this.off.has(item)); }

  /** Not known whether the user had turned these off (in the page's order). */
  get notKnown(): BundleItem[] { return BUNDLE_ITEMS.filter(item => this.unsure.has(item)); }
  /** An entry is asked for: the file is read again when it could not be; what is still not known then stays off in this stay. Resolves to it. */
  async decide(): Promise<BundleItem[]> {
    if (this.unsure.size) await this.ports.open?.();
    this.told = this.unsure.size ? new Set(this.unsure) : null;
    return this.notKnown;
  }
  /** Whether `decide` has something to do: something is not known, or an entry that was called off left its answer. */
  get undecided(): boolean { return this.unsure.size > 0 || this.told !== null; }
  /** The file that could not be opened at the start opened: what it had, before anything of this run is written over it. */
  found(record: { session: BundleSession | null; off?: readonly BundleItem[]; unsure?: readonly BundleItem[] }): void {
    const chosen = BUNDLE_ITEMS.filter(item => !this.unsure.has(item));
    const { off, unsure } = joinOff({ off: record.off ?? [], unsure: record.unsure ?? [] }, { off: this.turnedOff, unsure: this.notKnown });
    this.off.clear(); for (const item of off) this.off.add(item);
    this.unsure = new Set(unsure);
    this.keepOff();
    if (!record.session) return;
    const left = { ...record.session, touched: [...new Set([...record.session.touched, ...chosen])] }; // what the user switched in this run stays as they chose
    this.stale = this.stale ? withLeftover(this.stale, left) : left;
    void this.recover().catch(() => undefined);
  }
  /** What to write for this session: what a run that died still has to have put back stays in it. */
  toWrite(session: BundleSession | null): BundleSession | null { return withLeftover(session, this.stale); }

  /** She is out: turn on what is off. Resolves with what happened. Serialized with restore. */
  apply(): Promise<BundleOutcome> {
    const asked = ++this.backs; // going out anew ends the stay before it, also one whose way back nobody told
    return this.enqueue(() => { this.stayBacks = asked; return this.applyNow(); });
  }
  /** She is back ('exit') or the app quits ('quit'): put back the untouched items. */
  restore(how: 'exit' | 'quit'): Promise<void> { this.backs++; this.stopWaiting(); return this.enqueue(() => this.restoreNow(how)); }
  /** She is on her way back (or the app is quitting): nothing is turned on any more. */
  private get goingBack(): boolean { return this.backs !== this.stayBacks; }
  /** At start: a session left by a run that died while she was out. */
  recover(): Promise<void> { return this.enqueue(() => this.recoverNow()); }

  /**
   * Every switch that went through the switches' host paths, in the same tick. Only the user's hand counts here: an off is remembered
   * (while she is out), an on that really opened clears it. Anything else going off (the app, a page, a device) leaves both alone.
   * What 「和她一起看」 brings along (by 'watch') keeps its mark: the user opened 一起看, not the screen they had turned off, so when 一起看 is
   * turned off the screen goes off with it, wherever that click came from.
   */
  switched(note: BundleSwitchNote): void {
    const brought = note.by === 'watch' && note.asked;
    // A refused on (the rhythm alone stays) and the app taking back what a failed click opened are not the music use being there.
    if (note.item === 'listen' && !note.watch && (note.asked ? !note.refused : note.by === 'user')) this.soundItself = true;
    if (note.by !== 'user' && note.by !== 'watch') return;
    const { item } = note, watch = note.watch === true;
    if (brought) {
      if (!note.on || note.refused) return; // 一起看 did not get it
      this.tries.delete(item); this.rested.delete(item);
      if (this.session) this.watchKept = true;
    } else if (note.asked && note.on) {
      this.tries.delete(item); this.rested.delete(item);
      const news = this.unsure.delete(item);
      this.told?.delete(item);
      if (this.off.delete(item) || news) this.keepOff();
      if (watch) this.watchKept = true; else this.direct.add(item);
    } else if (!note.asked) {
      if (watch) this.dropBrought();
      if (watch) this.watchKept = false; // 「和她一起看」 switched off: its parts are not kept for its sake any more
      if (!note.on) { // still on: only the words of 一起看 went, the sound itself stays as it was
        if (item === 'screen') this.watchKept = false;
        // 2026-12-22: the sound that was on only for 一起看's words ends with 一起看. The user did not switch 「电脑的声音」 off, so no mark
        // is kept (the next entry turns it on); and they did just click, so it is not opened again this stay.
        if (item === 'listen' && watch && !this.soundItself) this.rested.add(item);
        else {
          if (this.session) this.direct.add(item);
          if (this.isOut() && !this.off.has(item)) { this.off.add(item); this.unsure.delete(item); this.keepOff(); }
        }
      }
    } else return; // asked for and refused: nothing changed
    this.keepTouched();
  }
  /** 「和她一起看」 was turned off and the screen is on only because of it: off too, as the app's own step (the mark is still there). */
  private dropBrought(): void {
    if (!this.off.has('screen') || this.read()?.screen !== true) return;
    this.dropping = this.ports.set('screen', false, () => {})
      .catch(error => { this.ports.log?.(`unbound bundle: the screen 一起看 had opened did not go off (${error instanceof Error ? error.message : 'unknown'})`); });
  }
  /** Done with what the last switch brought about. */
  settled(): Promise<void> { return this.dropping; }
  private isOut(): boolean { try { return this.ports.out ? this.ports.out() : !!this.session; } catch { return !!this.session; } }
  private keepOff(): void { void this.ports.saveOff?.(this.turnedOff, this.notKnown).catch(() => this.ports.log?.('unbound bundle: what you turned off could not be saved')); }
  private touchedNow(): BundleItem[] { return BUNDLE_ITEMS.filter(item => this.direct.has(item) || (this.watchKept && WATCH_ITEMS.includes(item))); }
  private keepTouched(): void {
    if (!this.session) return;
    const touched = this.touchedNow();
    if (touched.join() === this.session.touched.join()) return;
    this.session.touched = touched;
    void this.ports.save(structuredClone(this.session)).catch(() => undefined);
  }

  /**
   * Turns one item on as the app's own step, unless the user turned it off meanwhile or she is not out any more: checked right before the
   * change and right after it. The app's switches change in the same step as the first check (tests/senses-way-back.test.ts); only their saving takes a while.
   */
  private async turnOn(item: BundleItem): Promise<void> {
    let putBack = false; // off before she went out: what was on then stays on, however late its save ends
    await this.ports.set(item, true, () => {
      if (!this.session || this.off.has(item)) throw new Error('turned off by the user');
      if (this.goingBack || !this.isOut()) throw new Error('she is on the way back');
      putBack = this.session.attempted.includes(item);
    });
    const late = this.off.has(item) || (!this.session && putBack && !this.direct.has(item) && !(item === 'microphone' && this.callOpenedMicrophone()));
    if (late && this.read()?.[item]) await this.ports.set(item, false, () => {});
  }
  /** Until this is done or she is asked back, whichever is first: the way back never waits for a slow switch or a slow disk. */
  private orBack(work: Promise<unknown>): Promise<void> {
    return new Promise(resolve => {
      this.stopWaiting = resolve;
      work.then(() => resolve(), () => resolve());
      if (this.goingBack) resolve();
    });
  }

  /** One reading (every second while she is out): an item that went off with nobody turning it off is turned on again (I-159 A). */
  observe(): void {
    if (!this.session) return;
    if (!this.isOut()) { void this.restore('exit'); return; } // nobody said she is back (a step before the telling failed)
    const facts = this.read();
    if (!facts) return;
    let face: FaceReadiness;
    try { face = this.ports.face(); } catch { face = { supported: false, installed: false, enrolled: 0 }; }
    for (const item of BUNDLE_ITEMS) {
      if (facts[item]) { this.tries.delete(item); continue; }
      if (this.off.has(item) || this.rested.has(item) || !keptOnWhileOut(item, face) || this.reopening.has(item) || (this.tries.get(item) ?? 0) >= REOPEN_TRIES) continue;
      this.tries.set(item, (this.tries.get(item) ?? 0) + 1);
      this.reopening.add(item);
      void this.reopen(item);
    }
  }

  private async reopen(item: BundleItem): Promise<void> {
    try {
      if (!this.session) return; // she went back while this waited: nothing is turned on any more
      await this.turnOn(item);
      this.ports.log?.(`unbound bundle: ${item} was off while she is out, turned on again`);
    } catch (error) { this.ports.log?.(`unbound bundle: ${item} did not turn on again (${error instanceof Error ? error.message : 'unknown'})`); }
    finally { this.reopening.delete(item); }
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private read(): BundleFacts | null {
    try { return this.ports.read(); } catch { return null; }
  }

  private async applyNow(): Promise<BundleOutcome> {
    if (this.stale) await this.recoverNow();
    const outcome: BundleOutcome = { alreadyOn: [], opened: [], notOpened: [], skipped: [], keptOff: [] };
    if (this.session) await this.restoreNow('exit'); // the last stay, whose way back nobody told
    const before = this.read();
    if (!before) { this.ports.log?.('unbound bundle: could not read the switches; nothing turned on'); return outcome; }
    let face: FaceReadiness;
    try { face = this.ports.face(); } catch { face = { supported: false, installed: false, enrolled: 0 }; }
    const notKnown = this.told ?? new Set(this.unsure);
    this.told = null;
    const attempted: BundleItem[] = [], opening: BundleItem[] = [];
    for (const item of BUNDLE_ITEMS) {
      if (before[item]) {
        outcome.alreadyOn.push(item);
        if (item === 'microphone' && this.callOpenedMicrophone()) attempted.push(item); // the call's, not the user's
      }
      else if (this.off.has(item)) { if (item !== 'face' || face.supported) outcome.keptOff.push(item); }
      else if (notKnown.has(item)) { if (item !== 'face' || face.supported) (outcome.unsure ??= []).push(item); }
      else if (item === 'face' && !face.installed) { if (face.supported) outcome.skipped.push(item); }
      else { attempted.push(item); opening.push(item); }
    }
    const session: BundleSession = { signature: BUNDLE_SIGNATURE, attempted, baseline: {}, touched: [] };
    this.session = session; this.direct.clear(); this.watchKept = false; this.soundItself = false; this.rested.clear();
    for (const item of notKnown) this.rested.add(item); // nor opened later in this stay, unless the user does
    // Saved before anything turns on: a crash in between still puts things back.
    await this.orBack(this.ports.save(structuredClone(session)));
    for (const item of opening) {
      if (this.off.has(item)) continue; // turned off by the user while the earlier ones opened
      await this.orBack(this.turnOn(item).catch(error => { this.ports.log?.(`unbound bundle: ${item} did not turn on (${error instanceof Error ? error.message : 'unknown'})`); }));
    }
    const after = this.read();
    for (const item of attempted) {
      const on = after?.[item] === true;
      session.baseline[item] = on;
      if (opening.includes(item)) (on ? outcome.opened : this.off.has(item) ? outcome.keptOff : outcome.notOpened).push(item);
    }
    this.stopWatch?.();
    this.stopWatch = this.ports.every(BUNDLE_WATCH_MS, () => this.observe());
    await this.orBack(this.ports.save(structuredClone(session)));
    // Back before it finished: there is nothing to tell about this entry.
    return this.goingBack ? { alreadyOn: [], opened: [], notOpened: [], skipped: [], keptOff: [] } : outcome;
  }

  private async restoreNow(how: 'exit' | 'quit'): Promise<void> {
    const session = this.session;
    this.stopWatch?.(); this.stopWatch = null;
    if (!session) return;
    this.session = null; // from here nothing is turned on again
    this.tries.clear();
    // What the user switched by hand keeps what they chose; said to be kept only while it still reads on.
    const now = how === 'exit' && session.touched.length ? this.read() : null;
    const stay = session.touched.filter(item => now?.[item] === true && session.attempted.includes(item));
    let back = session.attempted.filter(item => !session.touched.includes(item) && (how === 'exit' || PERSISTENT_ITEMS.includes(item)));
    if (this.callOpenedMicrophone()) back = back.filter(item => item !== 'microphone'); // the call goes on, and hanging up closes it
    // The microphone goes last while she is answering what you said: the others never wait for it.
    const speaking = back.includes('microphone') && this.voiceReplyRunning();
    if (speaking) back = [...back.filter(item => item !== 'microphone'), 'microphone'];
    if (stay.length) { try { this.ports.kept?.([...stay]); } catch { /* a journal row only */ } }
    let failed = false;
    const offs: Promise<void>[] = []; // all asked for at once: a slow one never keeps the next sense on
    for (const item of back) {
      if (speaking && item === 'microphone') for (let waited = 0; waited < BUNDLE_REPLY_WAIT_MS && this.voiceReplyRunning(); waited += 250) await this.wait(250);
      offs.push(this.ports.set(item, false, () => { if (this.direct.has(item)) throw new Error('the user has turned it on themselves'); }).catch(error => {
        if (!this.direct.has(item)) failed = true;
        this.ports.log?.(`unbound bundle: ${item} did not go back (${error instanceof Error ? error.message : 'unknown'})`);
      }));
    }
    await Promise.all(offs);
    // Quitting: camera, microphone, screen and sound end with the run anyway; the session stays saved so the next start checks
    // that the face check really went back (its own save may not finish while the app quits).
    if (how === 'quit') { await this.ports.save({ ...session, attempted: session.attempted.filter(item => PERSISTENT_ITEMS.includes(item)) }).catch(() => undefined); return; }
    if (failed) { this.stale = withLeftover({ ...session, attempted: back }, this.stale); }
    await this.ports.save(failed ? structuredClone(this.stale) : null).catch(() => undefined);
  }

  private async recoverNow(): Promise<void> {
    const session = this.stale; // kept until it is put back: what is written meanwhile still has it (toWrite)
    if (!session) return;
    const facts = this.read();
    let failed = false;
    for (const item of session.attempted) {
      if (!PERSISTENT_ITEMS.includes(item) || session.touched.includes(item) || !facts?.[item]) continue;
      try { await this.ports.set(item, false, () => {}); }
      catch { failed = true; }
    }
    if (failed || !facts) return; // tried again at the next chance; the file stays
    if (this.stale === session) this.stale = null;
    await this.ports.save(this.session ? structuredClone(this.session) : null).catch(() => undefined);
  }

  private callOpenedMicrophone(): boolean {
    try { return this.ports.callOpenedMicrophone?.() === true; } catch { return false; }
  }
  private voiceReplyRunning(): boolean {
    try { return this.ports.voiceReplyRunning?.() === true; } catch { return false; }
  }
  private wait(ms: number): Promise<void> { return this.ports.wait ? this.ports.wait(ms) : new Promise(resolve => setTimeout(resolve, ms)); }
}
