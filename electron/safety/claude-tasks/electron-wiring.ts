// Electron side of R20: shim path, native first-run notice, window plumbing. electron/main.ts
// only passes closures it already has and calls `register(host, ...)` from registerIPC.
import { app, dialog, type BrowserWindow, type MessageBoxOptions } from 'electron';
import path from 'node:path';
import type { AppSettings } from '../../../shared/foundation/settings';
import type { CodexTaskEvent } from '../../../shared/safety/codex-tasks';
import { ClaudeTaskSwitch, registerClaudeTaskIpc, type Registrar } from './ipc';
import type { ShimLaunch } from './process';
import { ClaudeTaskService } from './service';
import { firstRunNotice } from './first-run-notice';
import { t } from '../../../shared/foundation/ui-language';

export interface ClaudeTasksWiring {
  profileDirectory: string;
  settings(): AppSettings;
  controls(): BrowserWindow | null;
  showControls(): void;
  broadcast(channel: string, value: unknown): void;
}

export function taskShimLaunch(): ShimLaunch {
  const shim = app.isPackaged
    ? path.join(process.resourcesPath, 'agent-channel', 'soft-hearts-task-mcp.mjs')
    : path.join(app.getAppPath(), 'scripts', 'soft-hearts-task-mcp.mjs');
  // The app's own Electron runs the shim as plain Node; no separate Node install is needed.
  return { command: process.execPath, args: [shim], env: { ELECTRON_RUN_AS_NODE: '1' } };
}

export class ClaudeTasksHost {
  readonly toggle: ClaudeTaskSwitch;
  readonly service: ClaudeTaskService;
  constructor(private readonly wiring: ClaudeTasksWiring) {
    this.toggle = new ClaudeTaskSwitch(wiring.profileDirectory);
    const live = () => { const win = wiring.controls(); return win && !win.isDestroyed() && !win.webContents.isDestroyed() ? win : null; };
    this.service = new ClaudeTaskService({
      state: () => ({ enabled: this.toggle.enabled, folder: wiring.settings().agent.workingDirectory }),
      model: () => wiring.settings().agent.model,
      shim: taskShimLaunch(),
      emit: (event: CodexTaskEvent) => { live()?.webContents.send('desk:codex-task-event', event); },
      surface: () => { if (!live()) return false; wiring.showControls(); return true; },
    });
    void this.toggle.load().then(enabled => { if (enabled) wiring.broadcast('desk:claude-tasks', { enabled }); });
  }

  list() { return this.service.list(); }
  interrupt(taskId: string) { return this.service.interrupt(taskId); }
  close() { return this.service.close(); }

  register(host: Registrar, openTaskConfirmation: (prompt: unknown) => void): void {
    registerClaudeTaskIpc(host, {
      service: this.service, toggle: this.toggle, openTaskConfirmation,
      broadcast: state => this.wiring.broadcast('desk:claude-tasks', state),
      confirmEnable: async () => {
        const parent = this.wiring.controls();
        const options: MessageBoxOptions = { type: 'warning', ...firstRunNotice(), buttons: [t('取消'), t('开启')], defaultId: 0, cancelId: 0, noLink: true };
        const result = parent && !parent.isDestroyed() ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options);
        return result.response === 1;
      },
    });
  }
}
