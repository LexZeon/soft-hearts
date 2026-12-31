// One flush step that writes several stores (docs/claude/2026-12-25-audit-c646-648-quit.md): each is started in the order given and waited for
// by itself, so one that throws or never comes back does not keep the ones after it unwritten, and each failure is said as it happens.
// No Electron import: the cleanup files of the parts use it (electron/wiring/<part>-cleanup-wiring.ts).

export async function apart(parts: readonly (() => unknown)[],
  report: (error: unknown) => void = error => console.error('Private companion state could not be flushed:', error)): Promise<void> {
  await Promise.all(parts.map(async part => { try { await part(); } catch (error) { report(error); } }));
}
