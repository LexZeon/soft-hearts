/**
 * Half typed in her full-screen box when she leaves the full screen, by whatever way (docs/claude/2026-12-30-fullscreen-call.md): the box's
 * page says what it holds as it changes, the host keeps that in memory only (never written, logged or given to her) and, before the box goes,
 * each half line goes to the small window's box by the way a line that was not sent already goes there
 * (shared/voice/voice-conversation.ts `draft`: its own line under what stands there, never over it; named when it was for someone else).
 */
import { randomUUID } from 'node:crypto';
import { readPastedMarks } from '../../shared/foundation/pasted-marks';
import type { VoiceConversationEvent } from '../../shared/voice';
import type { HalfLine } from '../../shared/unbound/typing';

export interface HalfLineCast { getActive(): { id: string }; publicState(): { cards: readonly { id: string; name?: string }[] } }

/** Only a bound on what one press may carry: one per character, and twice what the box takes by hand. */
const MOST = 16, LONGEST = 4_000;

export function parseHalfLines(value: unknown): HalfLine[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MOST).flatMap((raw: unknown) => {
    const { text, who, meant, pasted } = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    if (typeof text !== 'string' || !text.trim()) return [];
    const line = text.slice(0, LONGEST), marks = readPastedMarks(pasted, line.length);
    return [{ text: line, ...(typeof who === 'string' && who ? { who: who.slice(0, 80) } : {}), ...(typeof meant === 'string' && meant ? { meant: meant.slice(0, 80) } : {}), ...(marks ? { pasted: marks } : {}) }];
  });
}

/** Each half line as the small window hears an unsent line. */
export function homeLines(lines: readonly HalfLine[], store: HalfLineCast | null): Extract<VoiceConversationEvent, { type: 'draft' }>[] {
  const main = store?.getActive().id, cards = store?.publicState().cards ?? [];
  return lines.map(({ text, who, meant: said, pasted }) => {
    const meant = said ?? (who && who !== main ? cards.find(card => card.id === who)?.name : undefined);
    return { type: 'draft', groupId: `box-${randomUUID()}`, epoch: 'full-screen-box', owner: 'pet', text, left: true, unsent: true, // no-pet-ok: the companion window's owner id
      ...(meant ? { meant } : {}), ...(pasted ? { pasted } : {}) };
  });
}

/** The way to the small window: the box's half lines as unsent lines. */
export function goingHome(home: ((lines: ReturnType<typeof homeLines>) => void) | undefined, store: () => HalfLineCast | null): ((lines: HalfLine[]) => void) | undefined {
  return home && (lines => home(homeLines(lines, store())));
}

/** What the box's page last said it holds, until it is handed over. */
export class HalfHeld {
  private now: HalfLine[] = [];
  /** A dead page's, and what could not be handed over: the next page's word does not replace these. */
  private kept: HalfLine[] = [];
  /** A line was put into the box and the page has not said it holds it: its other way home stays. */
  private unsaid = false;
  private main: string | undefined;
  hear(lines: HalfLine[]): void { this.now = lines; this.unsaid = false; }
  refilled(): void { this.unsaid = true; }
  lost(): void { this.kept = this.all(); this.now = []; }
  /** A dead page's go by the panel's rule (src/unbound/input-line.ts cast): another in the first place drops all, a deleted one's goes with her. */
  cast(main: string, ids: readonly string[]): void {
    this.kept = this.main !== undefined && this.main !== main ? [] : this.kept.filter(line => !line.who || ids.includes(line.who));
    this.main = main;
  }
  /** A dead page's line that the new page shows again (the same, or with more typed after it) is one line. */
  private all(): HalfLine[] {
    return [...this.kept.filter(old => !this.now.some(line => line.who === old.who && line.meant === old.meant && (line.text + ' ').startsWith(old.text + ' '))), ...this.now];
  }
  /** Handed to `home` first, forgotten after. true: whatever stood in the box went with it. */
  carry(home: ((lines: HalfLine[]) => void) | undefined): boolean {
    const lines = this.all();
    if (!home || !lines.length) return false;
    try { home(lines); } catch { this.kept = lines; this.now = []; return false; }
    this.kept = []; this.now = [];
    return !this.unsaid;
  }
}
