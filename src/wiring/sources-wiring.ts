// Renderer wiring, I-190 (docs/claude/2026-11-22-i190-source-pickers.md): the sense source menus in this window. Both app windows keep the
// device lists current (the names plugged in now, for the Unbound input box) and follow a choice made anywhere: an open microphone moves to
// the chosen one, 「发图片」's camera stream reopens from the chosen camera. The companion toolbar gets the menus. Never a switch.
// Called from wireRuntimeState (senses-wiring.ts); nothing here runs on import (tests/renderer-golden.test.mjs).
import { setCameraChooser } from '../senses';
import { createSourceChoices, lostWindowToast, type SourceChoices } from '../../shared/senses';
import { uiText } from '../foundation/ui-language';
import { isPet, notify } from './shell-wiring'; // no-pet-ok: shell-wiring's existing export name for "this is the companion window"
import { ambientAudioController, mediaInput } from './voice-chat-wiring';
import { petUI as companionUI } from './pet-window-wiring'; // no-pet-ok: the existing wiring file and binding names

export let sourceChoices: SourceChoices | null = null;

export function wireSources(): void {
  if (sourceChoices || typeof window.desktop?.screenSourceMenu !== 'function') return;
  const choices = sourceChoices = createSourceChoices(window.desktop);
  setCameraChooser(() => choices.devices.cameraDeviceId());
  let camera: Promise<string | null> = choices.devices.cameraDeviceId();
  choices.devices.observeMicrophone(() => ambientAudioController?.activeMicrophone);
  choices.devices.followMicrophone(failed => ambientAudioController?.reselectMicrophone(failed), line => notify(line));
  choices.devices.onChange(() => {
    const before = camera;
    camera = choices.devices.cameraDeviceId();
    void Promise.all([before, camera]).then(([was, now]) => { if (was !== now) mediaInput?.switchCamera(); }, () => {}); // only a stream that is open or opening reopens
  });
  if (isPet) { // no-pet-ok: shell-wiring's flag; I-252: the shared window is gone and the share was turned off: one plain line beside her (the picker's note says it too)
    let seen = '';
    window.desktop.onScreenSource?.(view => { const line = lostWindowToast(view, seen); seen = view.note ?? ''; if (line) notify(uiText(line)); });
  }
  companionUI?.setSources(choices);
  void choices.devices.read(); // the names plugged in now, written down for the windows that cannot read them
}
