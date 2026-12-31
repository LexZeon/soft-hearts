// A full-screen host with stand-ins for the windows (tests/unbound-called-off.test.ts, tests/unbound-stage-out-audit.test.ts).
import { UnboundHost, type UnboundHostPorts, type UnboundIpcEvent, type UnboundWindowLike } from '../../electron/unbound/host';
import { unboundSource } from '../../electron/unbound/source';
import { DEFAULT_SETTINGS } from '../../shared/foundation/defaults';
import type { DisplayFacts, Rect } from '../../shared/unbound/world';

export const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve)); };
const DISPLAY: DisplayFacts = { bounds: { x: 0, y: 0, width: 1536, height: 960 }, workArea: { x: 0, y: 0, width: 1536, height: 912 }, scaleFactor: 2.5, internal: true };

export class RigWindow implements UnboundWindowLike {
  readonly frame = {};
  destroyed = false; visible = false;
  private gone: (() => void)[] = [];
  readonly webContents = { id: 77, mainFrame: this.frame, send: () => {}, isDestroyed: () => this.destroyed };
  isDestroyed() { return this.destroyed; } isVisible() { return this.visible && !this.destroyed; }
  showInactive() { this.visible = true; } hide() { this.visible = false; }
  destroy() { if (this.destroyed) return; this.destroyed = true; this.visible = false; for (const callback of this.gone.splice(0)) callback(); }
  setIgnoreMouseEvents() {} setBounds() {} onGone(callback: () => void) { this.gone.push(callback); }
  event(): UnboundIpcEvent { return { sender: { id: this.webContents.id, mainFrame: this.frame }, senderFrame: this.frame }; }
}

export function hostRig(over: Partial<UnboundHostPorts> = {}) {
  const handlers = new Map<string, (event: UnboundIpcEvent, ...args: unknown[]) => unknown>();
  const windows: RigWindow[] = [];
  const bounds: Rect = { x: 1100, y: 330, width: 400, height: 560 };
  const settings = { ...DEFAULT_SETTINGS, model: { path: 'C:\\m\\her.pmx', url: 'mmd-asset://t/her.pmx', name: 'her.pmx' } };
  let visible = true;
  const companion = { isDestroyed: () => false, isVisible: () => visible, isMinimized: () => false, getBounds: () => ({ ...bounds }), setBounds: () => {}, hide: () => { visible = false; }, showInactive: () => { visible = true; } };
  const host = new UnboundHost({
    ipcMain: { handle: (channel: string, listener: (event: UnboundIpcEvent, ...args: unknown[]) => unknown) => { handlers.set(channel, listener); }, removeHandler: (channel: string) => { handlers.delete(channel); } },
    // no-pet-ok: the host ports' existing names for the companion window
    pet: () => companion, petWanted: () => true, developerMode: () => true, source: () => unboundSource(settings, null), reviewed: async () => false,
    display: () => DISPLAY, measure: async () => null,
    openWindow: () => { const window = new RigWindow(); windows.push(window); return { window, loaded: Promise.resolve() }; },
    fullscreen: { start() {}, stop() {} }, restored: () => {}, publish: () => {},
    readyFirstMs: 60_000, readyTimeoutMs: 60_000, readyCapMs: 60_000, // past the limit the window is gone before it says ready: with 8 s seen once, on a full machine (T-2030)
    ...over,
  } as Partial<UnboundHostPorts> as UnboundHostPorts);
  return { host, windows, handlers };
}
