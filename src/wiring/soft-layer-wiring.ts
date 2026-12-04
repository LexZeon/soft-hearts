// Renderer wiring, Control window only: 「软软的」 on 她 (docs/claude/2026-12-01-deform-page.md): the soft layer's page and 「碰了才软」, which moved
// here from 还在试用的功能. The page is made in src/settings/soft-layer-page.ts; this file only hands it the ports (the physics broadcast carries the
// settings, `getSoft` / `onSoft` carry what her stage can do, `trySoft` asks her to try). Nothing here runs on import.
import { defaultDeformSettings } from '../../shared/stage/deform-settings';
import { SoftLayerPage } from '../settings/soft-layer-page';
import { SoftTouchGate } from '../settings/soft-touch-gate';
import { $ } from './shell-wiring';

export function mountSoftLayerSettings(notify: (message: string, error?: boolean) => void): void {
  const desktop = window.desktop;
  new SoftLayerPage($('soft-layer-setting'), {
    get: async () => (await desktop.getModelPhysicsSettings()).deform ?? null,
    save: async patch => (await desktop.setModelPhysicsSettings({ deform: patch })).deform ?? defaultDeformSettings(),
    changed: callback => desktop.onModelPhysicsSettings(next => { if (next.deform) callback(next.deform); }),
    report: () => desktop.getSoft(),
    reportChanged: callback => desktop.onSoft(message => { if (message.kind === 'report') callback(message.report); }),
    tryOut: tool => desktop.trySoft(tool),
    lab: { open: () => desktop.openPhysicsLab(), developerMode: async () => (await desktop.getMood()).developerMode === true,
      developerModeChanged: callback => desktop.onMood(view => callback(view.developerMode === true)) },
    error: message => notify(message, true),
  });
  if (desktop.getChannelGates && desktop.setChannelGates)
    new SoftTouchGate($('soft-touch-gate'), { get: () => desktop.getChannelGates!(), set: (id, on) => desktop.setChannelGates!(id, on), error: message => notify(message, true) });
}
