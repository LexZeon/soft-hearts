// no-pet-ok-file: names the existing element ids and class names of the small window (pet-toolbar, pet-camera-sharing, ...), which keep their old names
// I-259: the real small window (PetUI + the new wiring) over the fake page of tests/helpers/pet-window-dom.ts, for the interface B tests.
import type { TestContext } from 'node:test';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { installPetWindow } from './pet-window-dom';
import { PetUI, renderPet } from '../../src/stage/PetUI';
import { WINDOW_UI_ALL_OFF, type WindowUiSwitches } from '../../shared/stage';
import type { RuntimeState } from '../../shared/foundation/runtime-state';

registerHooks({ load: (url, context, next) => url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context) });
const { mountWindowControls } = await import('../../src/wiring/window-controls-wiring');

export const ALL_ON: WindowUiSwitches = Object.freeze({ registry: true, bottomBar: true, senseBar: true, moreMenu: true, slimPanels: true, hintAbove: true, narrowFold: true });
export const css = readFileSync(new URL('../../src/stage/window-controls/window-controls.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
export const memory = (initial: Record<string, string> = {}) => { const map = new Map(Object.entries(initial)); return { map, getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => { map.set(key, value); } }; };
export { WINDOW_UI_ALL_OFF };

export const RUNTIME: RuntimeState = { voiceInput: false, screenSharing: false, cameraSharing: false, voiceOwner: null, cameraOwner: null };

export function smallWindow(t: TestContext, switches: WindowUiSwitches = ALL_ON) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const observers: Array<{ run(): void }> = [];
  Object.defineProperty(globalThis, 'MutationObserver', { configurable: true, writable: true, value: class { constructor(readonly run: () => void) { observers.push(this); } observe() {} disconnect() {} } });
  t.after(() => { Reflect.deleteProperty(globalThis, 'MutationObserver'); });
  const calls: string[] = [];
  const dom = installPetWindow(t, { openControls: async () => { calls.push('openControls'); }, updatePetReply: async () => undefined, setPetWindowOperation: async () => undefined });
  renderPet(dom.app as unknown as HTMLElement, switches);
  let cameraPanelOpen = false;
  const handle = (name: string) => ({ isOpen: () => name === 'camera' && cameraPanelOpen, close() { calls.push(`close:${name}`); } });
  const ui = new PetUI({
    edit: enabled => calls.push(`edit:${enabled}`), feature: feature => calls.push(`feature:${feature}`), watchTogether: () => calls.push('watch'), systemAudio: () => calls.push('audio'),
    camera: async patch => { calls.push(`camera:${JSON.stringify(patch)}`); return RUNTIME; },
    popups: { 'screen-sharing-options': handle('screen'), 'mood-companion': handle('mood') }, send: () => calls.push('send'), stop: () => calls.push('stop'), error: message => { throw Error(message); },
  });
  mountWindowControls(ui, switches);
  dom.beforeClose(() => ui.dispose());
  return { ...dom, ui, calls, observers, body: dom.document.body, redraw: () => observers.forEach(observer => observer.run()) };
}

