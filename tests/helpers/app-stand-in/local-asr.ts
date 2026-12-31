// For a scenario that makes a call: this computer "has" the local speech recognizer (nothing is read or run: utilityProcess is inert).
// Without it the call does not start. Before 2026-12-25 the stand-in found the recognizer installed in
// the app's real component folder under %LOCALAPPDATA%; its app data is now the run's own folder (environment.ts).
import { PoseComponentStore } from '../../../electron/senses/pose/component-store';

const store = PoseComponentStore.prototype as unknown as { checkInstalled(this: { component: string }): Promise<boolean> };
store.checkInstalled = async function () { return this.component === 'asr'; };
