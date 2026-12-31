/** T-719: renderer-local. Only the status of the latest request to a given output belongs there.
 * Changing character or reloading even the same model ends the lifetime of every outstanding reply. */
export const previewFeedback = {
  generation: 0,
  change() {
    this.generation++;
    for (const reset of listeners) reset();
  },
  watch(reset: () => void) {
    listeners.add(reset);
    return () => listeners.delete(reset);
  },
};
const listeners = new Set<() => void>();

export class PreviewReplies {
  private sequence = 0;
  invalidate(): void { this.sequence++; }
  issue(): () => boolean {
    const generation = previewFeedback.generation, sequence = ++this.sequence;
    return () => generation === previewFeedback.generation && sequence === this.sequence;
  }
}
