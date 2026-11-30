// I-071 v2 第二步 Claude 助手: Electron glue. Created from agent-channel/electron-wiring.ts with the channel host, so
// electron/main.ts does not change. Every IPC method is control-window only (main.ts host()).
import { app, type BrowserWindow } from 'electron';
import path from 'node:path';
import type { AssistantEvent } from '../../../shared/safety/assistant';
import type { AgentChannelHost } from '../agent-channel/host';
import type { ShimLaunch } from './process';
import { AssistantService } from './service';
import { AssistantStore } from './store';
import { answeredWithout } from '../edition-lacks';

export interface AssistantWiring {
  host: AgentChannelHost;
  profileDirectory: string;
  controls(): BrowserWindow | null;
  register(method: string, operation: (...args: any[]) => unknown, controlOnly?: boolean): void;
  uiLanguage?(): 'en' | 'zh-CN';
  /** I-071 v2 第三步: the conversion job, so a convert call shows its progress line. */
  conversion?: { view(): import('../../../shared/cards').ConversionJobView | null };
  /** I-144b: called once with the service; returns what 「清空」 runs instead (through the recycle bin), or null for the plain clear. */
  clearThroughBin?(service: AssistantService): (() => Promise<unknown>) | null;
}

export function assistantShimLaunch(): ShimLaunch {
  const shim = app.isPackaged
    ? path.join(process.resourcesPath, 'agent-channel', 'soft-hearts-assistant-mcp.mjs')
    : path.join(app.getAppPath(), 'scripts', 'soft-hearts-assistant-mcp.mjs');
  // The app's own Electron runs the shim as plain Node; no separate Node install is needed.
  return { command: process.execPath, args: [shim], env: { ELECTRON_RUN_AS_NODE: '1' } };
}

/** Where read_handbook's manuals are (docs/ and handbook/ inside): the repository in a source checkout, resources/assistant-docs/ when packaged. */
export function handbookDocsRoot(): string {
  return app.isPackaged ? path.join(process.resourcesPath, 'assistant-docs') : app.getAppPath();
}

/**
 * I-246 step 3: `lacking` (this edition has no assistant): the same handlers are registered, each answering with the sentence
 * (electron/safety/edition-lacks.ts answeredWithout), no service is made and null comes back.
 */
export function createAssistant(given: AssistantWiring, lacking: string | null = null): AssistantService | null {
  const wiring: AssistantWiring = lacking === null ? given : { ...given, register: answeredWithout(given.register, lacking) };
  const send = (event: AssistantEvent) => {
    const controls = wiring.controls();
    if (controls && !controls.isDestroyed() && !controls.webContents.isDestroyed()) controls.webContents.send('desk:assistant', event);
  };
  // Never null where a handler below can run: on an edition without the assistant none of them does.
  const service = (lacking !== null ? null : new AssistantService({
    registry: surface => wiring.host.surfaceRegistry(surface),
    store: new AssistantStore(wiring.profileDirectory),
    shim: assistantShimLaunch(),
    emit: send,
    undo: id => wiring.host.undo(id),
    uiLanguage: () => wiring.uiLanguage?.() ?? 'zh-CN',
    ...(wiring.conversion ? { conversion: wiring.conversion } : {}),
  })) as AssistantService;
  wiring.register('assistantGet', () => service.view());
  wiring.register('assistantSend', (text: unknown, choiceId?: unknown) => service.send(text, choiceId));
  wiring.register('assistantCancel', () => service.cancel());
  const clearThroughBin = lacking !== null ? null : wiring.clearThroughBin?.(service) ?? null;
  wiring.register('assistantClear', async () => { if (!clearThroughBin) return service.clear(); await clearThroughBin(); return service.view(); });
  wiring.register('assistantSetPrefs', (prefs: unknown) => service.setPrefs(prefs));
  wiring.register('assistantAnswer', (id: unknown, allow: unknown) => { service.answer(id, allow); });
  wiring.register('assistantUndo', (id: unknown) => service.undo(id));
  if (lacking !== null) return null;
  app.once('before-quit', () => { void service.dispose(); });
  return service;
}
