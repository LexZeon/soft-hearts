/**
 * C-520 (Codex T-736/T-738/T-741/T-746): what is still loading for the window (her body action, a face shape, a chat gesture) belongs to one
 * lifecycle. The window hiding, a new model, another character or conversation ends all of it at once, in one place, not one patch per load.
 * A load takes `epoch` when it starts and counts as stale once the number moved (next to its model, face and scope checks).
 * Only a cancelled or new reply (`cancelMouth`) voids a mouth shape alone: the eyelids and the body go on.
 * `onEnd` holds one answer per request still loading: hiding, or leaving the context it came in (round 3E, DeepSeek c613 §7: character,
 * mood token or conversation), tells each caller once why; a new model drops them as before (the reply times out, which the host handles).
 */
/** Why the loads ended with an answer: the window hid, or she left the context they came in. */
export type LoadEnd = 'hidden' | 'left';

export class LoadLifecycle {
  epoch = 0;
  mouthGeneration = 0;
  private readonly answers = new Set<(why: LoadEnd) => void>();

  /** `tell` is what the caller hears if the loads end with an answer while this request still loads. Returns how to take it back (call it when the request ends). */
  onEnd(tell: (why: LoadEnd) => void): () => void {
    this.answers.add(tell);
    return () => { this.answers.delete(tell); };
  }

  cancelMouth(): void { this.mouthGeneration++; }

  /** `why`: each waiting caller hears once why (the caller decides whether its request still needs an answer); null: they are just dropped. */
  end(why: LoadEnd | null): void {
    const tells = [...this.answers];
    this.answers.clear();
    if (why) for (const tell of tells) tell(why);
    this.epoch++; this.mouthGeneration++;
  }
}
