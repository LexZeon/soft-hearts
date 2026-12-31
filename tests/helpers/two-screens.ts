// The two real screens of the 2026-12-21 report (Electron's own numbers): the notebook at 250 %, and a portrait one at 300 % to its left whose top is
// higher (negative origin), narrower than she is wide at a close size. The host's real mode, place and floor code over fakes (electron/unbound/host.ts).
import { UnboundHost, type UnboundIpcEvent, type UnboundWindowLike } from '../../electron/unbound/host';
import { unboundSource } from '../../electron/unbound/source';
import { UNBOUND_EVENTS, UNBOUND_REQUESTS, type UnboundScene } from '../../shared/unbound/scene';
import { DEFAULT_SETTINGS } from '../../shared/foundation/defaults';
import type { DisplayFacts, Rect } from '../../shared/unbound/world';

export const NOTEBOOK: DisplayFacts = { id: 303146206, bounds: { x: 0, y: 0, width: 1536, height: 960 }, workArea: { x: 0, y: 0, width: 1536, height: 912 }, scaleFactor: 2.5, internal: true };
export const PORTRAIT: DisplayFacts = { id: 3130930698, bounds: { x: -720, y: -239, width: 720, height: 1281 }, workArea: { x: -720, y: -239, width: 720, height: 1233 }, scaleFactor: 3, internal: false };

export class ScreenWindow implements UnboundWindowLike {
  readonly frame = {}; visible = false; destroyed = false; at: Rect;
  /** Windows refuses to move it. */
  stuck = false;
  scenes: UnboundScene[] = [];
  onScene: ((scene: UnboundScene) => void) | null = null;
  private gone: (() => void)[] = [];
  constructor(bounds: Rect) { this.at = { ...bounds }; }
  readonly webContents = { id: 77, mainFrame: this.frame, isDestroyed: () => this.destroyed,
    send: (channel: string, value: unknown) => { if (channel === UNBOUND_EVENTS.scene) { const scene = structuredClone(value) as UnboundScene; this.scenes.push(scene); this.onScene?.(scene); } } };
  isDestroyed() { return this.destroyed; } isVisible() { return this.visible && !this.destroyed; }
  showInactive() { this.visible = true; } hide() { this.visible = false; }
  destroy() { if (this.destroyed) return; this.destroyed = true; for (const callback of this.gone.splice(0)) callback(); }
  setIgnoreMouseEvents() {} setBounds(bounds: Rect) { if (!this.stuck) this.at = { ...bounds }; }
  boundsNow() { return this.destroyed ? null : { ...this.at }; }
  onGone(callback: () => void) { this.gone.push(callback); }
  event(): UnboundIpcEvent { return { sender: { id: 77, mainFrame: this.frame }, senderFrame: this.frame }; }
}
export const flush = async () => { for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve)); };

export function twoScreens(options: { displays?: DisplayFacts[]; heightM?: number; halfWidthM?: number } = {}) {
  let displays = options.displays ?? [NOTEBOOK, PORTRAIT];
  const settings = { ...DEFAULT_SETTINGS, model: { path: 'C:\\m\\her.pmx', url: 'mmd-asset://t/her.pmx', name: 'her.pmx' } };
  const handlers = new Map<string, (event: UnboundIpcEvent, ...args: unknown[]) => unknown>();
  const windows: ScreenWindow[] = [];
  const small = { visible: true, bounds: { x: 1100, y: 300, width: 400, height: 560 }, isDestroyed: () => false, isVisible() { return this.visible; }, isMinimized: () => false,
    getBounds() { return { ...this.bounds }; }, setBounds(b: Rect) { this.bounds = { ...b }; }, hide() { this.visible = false; }, showInactive() { this.visible = true; } };
  const displayAt = (r: Rect) => displays.find(d => r.x + r.width / 2 >= d.bounds.x && r.x + r.width / 2 < d.bounds.x + d.bounds.width) ?? displays[0]!;
  const host = new UnboundHost({
    ipcMain: { handle: (channel, listener) => { handlers.set(channel, listener); }, removeHandler: channel => { handlers.delete(channel); } },
    // no-pet-ok: UnboundHostPorts names (her small window)
    pet: () => small as never, petWanted: () => true, developerMode: () => false, source: () => unboundSource(settings, null), reviewed: async () => false,
    display: id => displays.find(d => d.id === id) ?? displays[0]!, displays: () => displays, companionDisplayId: () => displayAt(small.bounds).id,
    measure: async () => null, openWindow: bounds => { const win = new ScreenWindow(bounds); windows.push(win); return { window: win, loaded: Promise.resolve() }; },
    restored: () => {}, publish: () => {},
  });
  const call = async (channel: string, win: ScreenWindow, ...args: unknown[]) => handlers.get(channel)!(win.event(), ...args);
  const scene = (win: ScreenWindow) => handlers.get(UNBOUND_REQUESTS.getScene)!(win.event()) as UnboundScene;
  const enter = async () => {
    host.enter(); await flush();
    const win = windows.at(-1)!;
    await call(UNBOUND_REQUESTS.ready, win, { ok: true, modelHeightM: options.heightM ?? 1.6, halfWidthM: options.halfWidthM ?? 0.3 }); await flush();
    return win;
  };
  return { host, small, windows, enter, call, scene, setDisplays: (next: DisplayFacts[]) => { displays = next; } };
}
