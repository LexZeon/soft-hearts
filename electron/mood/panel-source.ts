/**
 * The developer panel's lines in the mood view (MoodHost.view): each read from a source another part sets (the router's lines, 心情调整员,
 * 停停说说, 互动余额). A source never breaks the view: one that throws gives nothing, and one that reads the view back while it is being read
 * gets nothing instead of recursing (2026-11-04: main.ts asked `mood.get().developerMode`, get() builds the view, the view asked the source
 * again, and with developer mode on every view build spun the main thread for seconds and froze both windows).
 * Moved out of electron/mood/mood.ts (round 3E) unchanged in what it gives. Pure.
 */
export class PanelSource<V> {
  private reading = false;
  constructor(private source: () => V | null | undefined) {}

  set(source: () => V | null | undefined): void { this.source = source; }

  /** The line now, or null (none, the source threw, or it is being read already). */
  read(): V | null {
    if (this.reading) return null;
    this.reading = true;
    try { return this.source() ?? null; } catch { return null; } finally { this.reading = false; }
  }
}

/** `{ [key]: value }` when there is a line, `{}` when there is none (the view carries no empty key). */
export function panelLine<K extends string, V>(key: K, value: V | null): Partial<Record<K, V>> {
  return value ? { [key]: value } as Partial<Record<K, V>> : {};
}
