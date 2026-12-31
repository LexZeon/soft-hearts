// 看's settings steps (split from electron/wiring/senses-look-wiring.ts on 2026-12-21, that file was at its size limit): the sync step, the save
// step and the saved step electron/main.ts's step lists name (the wiring golden expands their bodies in place), and what they call, which
// wireLook gives once. No module-level side effects.
import type { AppSettings } from '../../shared/contracts';
import type { SettingsStore } from '../settings';
import { saveResetsVision } from '../senses/vision-context';
import { waitsForHer } from './quiet-wiring';
import { setVisionStatus, setVisionSupported } from './senses-look-wiring';

// The sync step and the save steps below call these (set by wireLook, which runs while electron/main.ts is evaluated, long before
// any sync or save).
let clearVisionContext!: (keepReply?: boolean) => void;
let refreshVisionContext!: () => string;
let publishVisionState!: () => void;
export function keepForSteps(clear: () => void, refresh: () => string, publish: () => void): void {
  clearVisionContext = clear; refreshVisionContext = refresh; publishVisionState = publish;
}
/** Sync step (感知): what she sees follows the settings. */
export function syncVisionContext(): void {
  refreshVisionContext();
}
/** Save step (感知): a new connection or persona starts what she sees over (I-222: not a model). */
export function saveVisionReset(next: AppSettings, _baseline: unknown, store: SettingsStore): void {
  if (saveResetsVision(store.current, next)) {
    clearVisionContext(waitsForHer('connection')); // 2026-11-25: after her reply
    setVisionSupported(false);
    setVisionStatus('');
  }
}
/** Saved step (感知): the windows learn what she can see now. */
export function savedVisionState(): void {
  publishVisionState();
}
