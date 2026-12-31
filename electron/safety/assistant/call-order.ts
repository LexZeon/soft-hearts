/**
 * Which stdout announcement belongs to which host call (DeepSeek c597 item 1).
 *
 * The host hears of a tool call over the assistant's own channel; the model's words, and its announcement of the call (the stream's
 * `tool_use` block), come over the process's stdout. Either may be read first. A host call is shown (its line, buttons, intro) only once its
 * OWN announcement was read, so the text the model wrote in front of it is already in place.
 *
 * "Its own" is identity, not a count shared by every call: a call the host never receives (a name the shim does not serve, an input Claude
 * Code refused before calling) is announced too, and a shared count let that announcement release the next real call before its text.
 * - The tool_use id when the call carries one (Claude Code puts it in the MCP call's `_meta`; the shim passes it on): released by the
 *   announcement with that id, and only if that announcement names the same tool. A live probe of Claude Code 2.1.316 found the `_meta` id
 *   equal to the stream's `tool_use` id (`toolu_…`), also for two calls of one message (docs/claude/2026-12-15-deepseek-c597-fixes.md).
 * - Otherwise the tool's name and the order among calls of that name: the earliest unclaimed announcement of that name is the call's own.
 *   An announcement for a tool the shim does not serve can never release anything (no host call has its name).
 * - A fallback so a call never hangs on an id that is never announced (a later Claude Code could word the ids differently): after
 *   `fallbackMs` without its id, a call with an id is paired by name and order instead, with an announcement of its name that no call holds
 *   and whose id no waiting call is looking for. Getting this wrong costs order on screen, never a check: the registry still decides.
 * One announcement, one call (DeepSeek c598 item 1). The host cannot know whether an announced id belongs to a call that has not reached it yet,
 * so a pairing by order is provisional and an id is final:
 * - A call whose own id is announced takes that announcement even when a pairing by order borrowed it (its text is in place: it is shown at
 *   once, never left to the end of the turn). The borrower is already shown; it now owes one: the next free announcement of its name is its,
 *   so it does not release another call early, and the count stays one to one.
 * - A second call with an id an earlier host call of this turn already carried is refused (`mismatch`), however the first got its
 *   announcement (by id, or by the fallback while its id was never read: DeepSeek c599 item 5): two calls never run on one tool_use id.
 *   The turn remembers every id it saw, no cap (c600): the object lives for one turn (one Claude Code process; service.ts makes a new one per turn),
 *   so its memory ends with the turn, and forgetting an id would let a repeat through. A new id with its own announcement is never refused for being late.
 * The end of the turn (stop, process end, any failure) releases every waiter as `ended`; nothing runs after that.
 */

/** How long a call with an id waits for that id before it is paired by name and order. Stdout normally lags by milliseconds. */
export const CALL_FALLBACK_MS = 2_000;

/** A tool_use id as the shim may pass it on: plain id characters only, bounded. Anything else is treated as absent. */
export function toolUseIdOf(value: unknown): string | undefined {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value) ? value : undefined;
}

/** A bare tool name the stream reader can announce (the same shape the shim serves): only such a call can have an announcement. */
export function announceableTool(tool: unknown): tool is string {
  return typeof tool === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(tool);
}

export interface ToolAnnouncement { tool: string; id?: string }
export type AnnouncementWait = 'own' | 'ended' | 'mismatch';

interface Announced { tool: string; id?: string; holder: Call | null }
interface Call {
  tool: string; id?: string; byOrder: boolean; timer?: ReturnType<typeof setTimeout>; resolve(result: AnnouncementWait): void;
  /** The announcement this released call stands on (null: paired by order and owing one); how it got it. */
  entry: Announced | null; via?: 'id' | 'order';
}

export class CallAnnouncements {
  /** Every announcement, in the order read. */
  private readonly announced: Announced[] = [];
  private readonly byId = new Map<string, Announced>();
  /** Waiting host calls, in the order they arrived. */
  private readonly waiters: Call[] = [];
  /** Released calls paired by name and order, in the order released: their pairing gives way to an announcement's own call. */
  private readonly byOrder: Call[] = [];
  /** The tool_use ids host calls of this turn carried (all of them, no cap: c600): a repeat is refused (c599 item 5). */
  private readonly usedIds = new Set<string>();
  private ended = false;
  /** How many calls with an id were paired by the fallback (diagnostics and tests). */
  fellBack = 0;

  constructor(private readonly fallbackMs = CALL_FALLBACK_MS) {}

  announce(call: ToolAnnouncement): void {
    if (this.ended || !announceableTool(call.tool)) return;
    const id = toolUseIdOf(call.id);
    if (id && this.byId.has(id)) return;
    const entry: Announced = { tool: call.tool, ...(id ? { id } : {}), holder: null };
    this.announced.push(entry);
    if (id) this.byId.set(id, entry);
    this.settle();
  }

  /** Resolves `own` once this call's own announcement was read, `mismatch` when its id was announced for another tool (or is already another call's), `ended` when the turn ended first. */
  wait(tool: string, useId?: string): Promise<AnnouncementWait> {
    const id = toolUseIdOf(useId);
    return new Promise(resolve => {
      if (id && !this.ended) {
        if (this.usedIds.has(id)) { resolve('mismatch'); return; } // a repeat id: refused
        this.usedIds.add(id);
      }
      const waiter: Call = { tool, ...(id ? { id } : {}), byOrder: !id, resolve, entry: null };
      this.waiters.push(waiter);
      if (id && !this.ended) {
        waiter.timer = setTimeout(() => { waiter.byOrder = true; this.settle(); }, this.fallbackMs);
        waiter.timer.unref?.();
      }
      this.settle();
    });
  }

  /** The turn is over (stopped, process gone, failed): every waiter is let go as `ended`, and later waits end at once. */
  end(): void {
    this.ended = true;
    this.settle();
  }

  /** How many announcements stand under a call, and how many released calls owe one (diagnostics and tests: never more held than read). */
  get pairing(): { held: number; owing: number } {
    return { held: this.announced.filter(entry => entry.holder).length, owing: this.byOrder.filter(call => !call.entry).length };
  }

  /**
   * Until nothing changes (DeepSeek c599 item 6): a waiter let go (even refused as `mismatch`) stops seeking its id, which can free an
   * announcement for a waiter already passed over in this pass. Each pass that changes something lets at least one waiter go, so it ends.
   */
  private settle(): void {
    for (let moved = true; moved;) {
      moved = false;
      this.repay();
      for (const waiter of [...this.waiters]) {
        const result = this.ended ? 'ended' : this.match(waiter);
        if (!result) continue;
        if (waiter.timer) clearTimeout(waiter.timer);
        this.waiters.splice(this.waiters.indexOf(waiter), 1);
        waiter.resolve(result);
        this.repay();
        moved = true;
      }
    }
  }

  private match(waiter: Call): AnnouncementWait | null {
    if (waiter.id) {
      const own = this.byId.get(waiter.id);
      if (own) {
        if (own.tool !== waiter.tool) return 'mismatch';
        this.hold(waiter, own, 'id'); // read: the text in front of it is in place; a pairing by order that borrowed it now owes one
        return 'own';
      }
    }
    if (!waiter.byOrder) return null;
    const next = this.free(waiter.tool);
    if (!next) return null;
    this.hold(waiter, next, 'order');
    this.byOrder.push(waiter);
    if (waiter.id) this.fellBack++;
    return 'own';
  }

  /** The earliest announcement of this name that no call holds and whose id no waiting call is looking for. */
  private free(tool: string): Announced | undefined {
    const sought = new Set(this.waiters.flatMap(other => other.id ? [other.id] : []));
    return this.announced.find(entry => !entry.holder && entry.tool === tool && !(entry.id && sought.has(entry.id)));
  }

  /** `call` stands on `entry` now; a call that stood on it by order owes one (its own may still be read, or the next of its name). */
  private hold(call: Call, entry: Announced, via: 'id' | 'order'): void {
    const before = entry.holder;
    if (before && before !== call) before.entry = null;
    entry.holder = call; call.entry = entry; call.via = via;
  }

  /** Released calls paired by order that owe one take the next free announcement of their name, before any waiting call does (they came first). */
  private repay(): void {
    for (const call of this.byOrder) if (!call.entry) { const next = this.free(call.tool); if (next) this.hold(call, next, 'order'); }
  }
}
