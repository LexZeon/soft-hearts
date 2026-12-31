// The 「软软的」 page in a real browser (tests/soft-layer-page.test.ts): the page and the moved 「碰了才软」 switch, with fake ports that keep a log. No Electron, no host.
import '../../src/foundation/theme.css';
import '../../src/settings/style.css';
import { SoftLayerPage } from '../../src/settings/soft-layer-page';
import { SoftTouchGate } from '../../src/settings/soft-touch-gate';
import { setUiLanguage } from '../../src/foundation/ui-language';
import { channelGatesView } from '../../shared/foundation/channel-defaults';
import { defaultDeformSettings, normalizeDeformSettings, type DeformSettings } from '../../shared/stage/deform-settings';
import { DEFORM_TOOLS } from '../../shared/stage/deform-tuning';
import type { DeformPatch, SoftReport, SoftTryResult } from '../../shared/stage/deform-page';

export const usableReport = (over: Partial<SoftReport> = {}): SoftReport => ({ model: true, looked: true, supported: true, where: 'window', scene: 1,
  status: DEFORM_TOOLS.map(tool => ({ tool, usable: true, reason: null, ms: 0 })), ...over });

interface Options { settings?: DeformSettings; report?: SoftReport; developer?: boolean; tryResult?: SoftTryResult; failSave?: boolean }

function mount(options: Options = {}) {
  const log: { saved: DeformPatch[]; tried: string[]; asked: number; labOpened: number; errors: string[] } = { saved: [], tried: [], asked: 0, labOpened: 0, errors: [] };
  const state = { settings: options.settings ?? defaultDeformSettings(), report: options.report ?? usableReport(), developer: options.developer === true, tryResult: options.tryResult ?? 'shown' as SoftTryResult, failSave: options.failSave === true };
  const changed: ((settings: DeformSettings) => void)[] = [], reported: ((report: SoftReport) => void)[] = [], developers: ((on: boolean) => void)[] = [], ticks: (() => void)[] = [];
  const root = document.createElement('div'); root.id = 'soft-layer-setting'; root.className = 'settings-section';
  const touch = document.createElement('div'); touch.id = 'soft-touch-gate'; touch.className = 'settings-section';
  const shell = document.createElement('div'); shell.className = 'scroll-panel'; shell.style.maxWidth = '520px';
  shell.append(root, touch);
  document.body.replaceChildren(shell);
  let pendingTry: ((failed: boolean) => void) | null = null;
  let held = false;
  const samples: number[] = []; // the grab amount the stage would read at each 试一下
  let paused = false, finish: ((fail: boolean) => void) | undefined;
  const page = new SoftLayerPage(root, {
    get: async () => structuredClone(state.settings),
    save: async patch => { log.saved.push(structuredClone(patch)); if (state.failSave || (paused && await new Promise<boolean>(done => { finish = done; }))) throw new Error('disk full'); state.settings = normalizeDeformSettings(patch, state.settings); return structuredClone(state.settings); },
    changed: callback => { changed.push(callback); return () => {}; },
    report: async () => { log.asked++; return structuredClone(state.report); },
    reportChanged: callback => { reported.push(callback); return () => {}; },
    tryOut: async tool => {
      samples.push(state.settings.tools.grab.amount); log.tried.push(tool);
      if (held) await new Promise<void>((resolve, reject) => {
        pendingTry = failed => failed ? reject(new Error('trial unavailable')) : resolve();
      });
      return state.tryResult;
    },
    lab: { open: async () => { log.labOpened++; }, developerMode: async () => state.developer, developerModeChanged: callback => { developers.push(callback); return () => {}; } },
    error: message => { log.errors.push(message); },
  }, { every: run => { ticks.push(run); return () => {}; } });
  const gate = { view: channelGatesView(null, 'stable'), calls: [] as [string, boolean][] };
  new SoftTouchGate(touch, { get: async () => gate.view, set: async (id, on) => { gate.calls.push([id, on]); gate.view = channelGatesView({ [id]: on }, 'stable'); return gate.view; }, error: message => { log.errors.push(message); } });
  return {
    log, state, gate, page, usableReport, normalize: normalizeDeformSettings,
    samples,
    pauseSaves: () => { paused = true; },
    finishSave: (fail: boolean) => { const done = finish; finish = undefined; if (!done) throw new Error('no pending save'); done(fail); },
    holdTrial: () => { held = true; },
    finishTrial: (failed: boolean) => {
      if (!pendingTry) throw new Error('no trial in progress');
      held = false; pendingTry(failed); pendingTry = null;
    },
    pushSettings: (settings: DeformSettings) => { state.settings = settings; for (const callback of changed) callback(structuredClone(settings)); },
    pushReport: (report: SoftReport) => { state.report = report; for (const callback of reported) callback(structuredClone(report)); },
    pushDeveloper: (on: boolean) => { state.developer = on; for (const callback of developers) callback(on); },
    tick: () => { for (const run of ticks) run(); },
  };
}

type Harness = ReturnType<typeof mount>;
declare global { interface Window { softHarness: { mount: typeof mount; current: Harness | null; setUiLanguage: typeof setUiLanguage; usableReport: typeof usableReport; defaults: typeof defaultDeformSettings; normalize: typeof normalizeDeformSettings; tools: readonly string[] } } }
window.softHarness = { mount: options => { const made = mount(options); window.softHarness.current = made; return made; }, current: null, setUiLanguage, usableReport, defaults: defaultDeformSettings, normalize: normalizeDeformSettings, tools: DEFORM_TOOLS };
