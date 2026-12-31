/** 只有你们懂的暗号 (docs/claude/2026-12-23-secret-signal.md): the companion window's report that you knocked on her, and whose word counts. */
export interface KnockWindow { webContents: { id: number }; isVisible(): boolean; isMinimized(): boolean }

/** 暗号: how often you knocked on her (src/mood/tap-watch.ts), exactly `{ knocks }`; null: not that report. */
export function companionKnocks(value: unknown): number | null {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).join() !== 'knocks') return null;
  const { knocks } = value as { knocks: unknown };
  return typeof knocks === 'number' && Number.isInteger(knocks) && knocks >= 2 && knocks <= 9 ? knocks : null;
}
/** The window's knocks go to her signals: only the shown companion window's own report. null: not a knocks report. */
export function acceptKnocks(sender: number, companion: KnockWindow | null | undefined, value: unknown, take: (knocks: number) => boolean | Promise<boolean>): boolean | Promise<boolean> | null {
  const knocks = companionKnocks(value);
  if (knocks === null) return null;
  return !!companion && sender === companion.webContents.id && companion.isVisible() && !companion.isMinimized() ? take(knocks) : false;
}
