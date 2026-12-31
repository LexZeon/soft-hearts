/**
 * The host opens no other capture of a source before it was told that the last one is closed (electron/senses/audio-capture-host.ts), and
 * only the window that closed it can say so. A message that failed is therefore said again; without that the microphone, or the computer's
 * sound, stays shut until the app is started anew (docs/claude/2026-12-24-review-c634-636-mic.md, 17). `say`: the message; it is not said again
 * once it was answered, whatever the answer. Rejects when the last try failed too.
 */
export const TOLD_AGAIN_WAITS_MS: readonly number[] = [1_000, 4_000];

export async function tellClosed(say: () => Promise<boolean>): Promise<boolean> {
  for (const wait of TOLD_AGAIN_WAITS_MS) {
    try { return await say(); } catch { await new Promise(resolve => setTimeout(resolve, wait)); }
  }
  return say();
}
