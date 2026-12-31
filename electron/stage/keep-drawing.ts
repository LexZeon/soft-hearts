/**
 * Her windows go on being drawn under a see-through window (2026-12-23, docs/claude/2026-12-23-late-showing.md).
 *
 * Chromium on Windows stops drawing a window it takes for covered. It counts any window above that is not marked see-through for it, and a
 * see-through window of an Electron program (another program's overlay, a second copy of this app, a window of our own) looks solid to it: she
 * and her bubble stand still in plain sight, with the words already in the bubble, for as long as that window is up and one to two seconds
 * more. Measured: a bare window under one stopped each time, 6 of 6; with its throttling off, never.
 *
 * So while she is meant to stay on top, a shown window of hers is not throttled. With "保持置顶" off Chromium decides as before: ordinary
 * windows do cover her then, and the tray's press needs her page to say so (page-hidden, docs/claude/2026-12-22-tray-when-covered.md).
 * Hidden, minimized, locked or asleep: throttled, nobody can see her. Ports only, no Electron import.
 */
export interface DrawnWindow {
  isDestroyed(): boolean; isVisible(): boolean; isMinimized(): boolean;
  on(event: 'show' | 'hide' | 'minimize' | 'restore' | 'always-on-top-changed' | 'closed', listener: () => void): unknown;
  webContents: { setBackgroundThrottling(allowed: boolean): void; on(event: 'did-finish-load', listener: () => void): unknown };
}
export interface DrawFacts { onTop: boolean; visible: boolean; minimized: boolean; locked: boolean; asleep: boolean }

/** Whether a window of hers is drawn whatever Chromium thinks lies above it. */
export function drawnRegardless(facts: DrawFacts): boolean {
  return facts.onTop && facts.visible && !facts.minimized && !facts.locked && !facts.asleep;
}

export interface KeepDrawingPorts {
  /** Lock and sleep, for this alone: nothing is told, kept or written. */
  power?: { on(event: 'lock-screen' | 'unlock-screen' | 'suspend' | 'resume', listener: () => void): unknown };
  platform?: string;
}
export interface KeepDrawing {
  /** A window of hers, once, when it is made; `onTop` is read at every change. */
  add(win: DrawnWindow, onTop: () => boolean): void;
  /** The settings changed. */
  refresh(): void;
}

export function createKeepDrawing(ports: KeepDrawingPorts): KeepDrawing {
  if ((ports.platform ?? process.platform) !== 'win32') return { add() {}, refresh() {} };
  const applies = new Set<() => void>();
  let locked = false, asleep = false;
  const refresh = () => { for (const apply of applies) apply(); };
  ports.power?.on('lock-screen', () => { locked = true; refresh(); });
  ports.power?.on('unlock-screen', () => { locked = false; refresh(); });
  ports.power?.on('suspend', () => { asleep = true; refresh(); });
  ports.power?.on('resume', () => { asleep = false; refresh(); });
  return {
    add(win, onTop) {
      let drawn = false; // a new window is made throttled
      const apply = () => {
        if (win.isDestroyed()) return;
        const next = drawnRegardless({ onTop: onTop(), visible: win.isVisible(), minimized: win.isMinimized(), locked, asleep });
        if (next === drawn) return;
        win.webContents.setBackgroundThrottling(!next); drawn = next;
      };
      applies.add(apply);
      for (const name of ['show', 'hide', 'minimize', 'restore'] as const) win.on(name, apply);
      win.on('always-on-top-changed', refresh); // "保持置顶" said to her (settings-wiring.ts commitCompanionTopmost) changes her window without a settings sync
      win.on('closed', () => { applies.delete(apply); });
      win.webContents.on('did-finish-load', () => { drawn = false; apply(); }); // a page that came back in a new process starts throttled
      apply();
    },
    refresh,
  };
}
