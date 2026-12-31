// Unbound's own helpers under the stand-ins (boot.ts maps electron/unbound/off-main-spawn.ts here): the full-screen watch and the screen
// size are PowerShell, which no stand-in run may start (no-programs.cjs). Each ends at once as one that could not start, which is what
// both already answer for ("cannot tell").
import type { HelperSpawn } from '../../../electron/unbound/off-main-spawn';
export * from '../../../electron/unbound/off-main-spawn';

export const spawnOffMain: HelperSpawn = () => ({ onData() {}, onExit(listener) { queueMicrotask(() => listener(null)); }, kill() {}, ended: true });
