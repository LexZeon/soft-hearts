// I-286 step 4 (docs/claude/2026-12-08-i286-lipsync-plan.md, "第 4 步"): the system voice's shadow, wired. Either window that reads aloud
// in the free system voice asks for the vowels of what it is about to say (systemVoiceShadow) and may start the engine ahead of a reply
// (prepareSystemVoiceShadow); the host says the words again silently on this computer and answers with numbers only
// (electron/voice/system-shadow/). Neither handler takes anything but the checked request: no path, no command, no sound in or out.
// No module-level side effects: the one host is made when the voice part registers.
import { app } from 'electron';
import { SystemShadowHost, platformShadowEngine } from '../voice';
import type { PartIpc } from './ipc-wiring';

let shadow: SystemShadowHost | null = null;

export function wireVoiceShadow(): { register(ipc: PartIpc): void } {
  return {
    register(ipc) {
      const host = shadow ??= new SystemShadowHost({ engine: () => platformShadowEngine() });
      app.once('will-quit', () => host.dispose());
      ipc.host('systemVoiceShadow', request => host.read(request), false);
      ipc.host('prepareSystemVoiceShadow', () => { host.prepare(); }, false);
    },
  };
}
