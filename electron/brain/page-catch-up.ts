// The words a window missed while its page was gone (docs/claude/2026-12-21-page-comes-back.md). A typed reply goes on in the host when the page that
// asked for it dies, and is archived whole; a sentence said in a call goes back to the user as a draft. Both were sent to a page that
// was not there. This keeps the one turn going on (memory only, dropped once it ended and nobody missed it) and hands a new page
// what it needs to carry on: the start, the words so far, and the end if it came.
import type { ChatStarted, StreamEvent } from '../../shared/brain';
import type { VoiceConversationEvent } from '../../shared/voice';

export type CatchUpWindow = 'pet' | 'controls'; // no-pet-ok: the existing window kind values
export type VoiceDraft = Extract<VoiceConversationEvent, { type: 'draft' }>;
export interface MissedWords { started: ChatStarted | null; stream: StreamEvent[]; drafts: VoiceDraft[] }

const NOTHING = (): MissedWords => ({ started: null, stream: [], drafts: [] });

export class PageCatchUp {
  private turn: { started: ChatStarted; text: string; end: StreamEvent | null } | null = null;
  private readonly missing = new Set<CatchUpWindow>();
  private drafts: VoiceDraft[] = [];
  /** Half typed lines on their way home from her full screen (electron/unbound/draft-home.ts): kept until the small window says it has each. */
  private unreceived: VoiceDraft[] = [];
  /** `gone`: this window's page is not there right now (its process ended and no new page has asked yet). */
  constructor(private readonly gone: (window: CatchUpWindow) => boolean) {}

  started(started: ChatStarted): void {
    this.turn = { started, text: '', end: null };
    for (const window of ['pet', 'controls'] as const) if (this.gone(window)) this.missing.add(window); // no-pet-ok: the existing window kind values
  }

  stream(event: StreamEvent): void {
    const turn = this.turn;
    if (!turn || event.kind !== 'chat' || event.id !== turn.started.id) return;
    if (event.type === 'delta') turn.text += event.text;
    else if (event.type === 'done' || event.type === 'error') { turn.end = event; this.settle(); }
  }

  /** What the user said, given back because its reply did not get through: kept while its window has no page to put it in. */
  voice(event: VoiceConversationEvent): void {
    if (event.type !== 'draft' || !event.text.trim() || !this.gone(event.owner)) return;
    this.drafts = [...this.drafts.filter(draft => draft.owner !== event.owner || draft.groupId !== event.groupId), event].slice(-4);
  }

  keep(draft: VoiceDraft): void { this.unreceived.push(draft); }
  received(groupId: string): void { this.unreceived = this.unreceived.filter(draft => draft.groupId !== groupId); }

  /** This window's page went away: a turn going on now is missed by it. */
  lost(window: CatchUpWindow): void { if (this.turn && !this.turn.end) this.missing.add(window); }

  /** The window's new page has read her history: what it does not know yet (once). */
  take(window: CatchUpWindow): MissedWords {
    const missed = NOTHING();
    missed.drafts = [...this.drafts, ...this.unreceived].filter(draft => draft.owner === window);
    this.drafts = this.drafts.filter(draft => draft.owner !== window);
    const turn = this.missing.delete(window) ? this.turn : null;
    // The control window lists the whole conversation, so a turn that ended meanwhile is already in what it read; the small window shows her last words in her bubble.
    if (turn && !(turn.end && window === 'controls')) {
      missed.started = turn.started;
      if (turn.text) missed.stream.push({ id: turn.started.id, kind: 'chat', type: 'delta', text: turn.text });
      if (turn.end) missed.stream.push(turn.end);
    }
    this.settle();
    return missed;
  }

  private settle(): void { if (this.turn?.end && this.missing.size === 0) this.turn = null; }
}
