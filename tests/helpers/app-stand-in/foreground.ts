// The foreground-window reader under the stand-ins (boot.ts maps electron/senses/foreground-app.ts here): the real one starts PowerShell
// when screen sharing comes on and reads which window of this computer is in front, which no stand-in run may do (no-programs.cjs). This
// one never says anything; a scenario that wants a reading gives it to the glance itself.
import type { ForegroundProbe } from '../../../electron/senses/foreground-app';
export * from '../../../electron/senses/foreground-app';

export class WindowsForegroundProbe implements ForegroundProbe {
  start(): void {}
  stop(): void {}
}
