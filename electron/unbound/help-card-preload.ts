// I-117: the help card window's preload (built to dist-electron/unbound-help-card-preload.cjs). Exposes only the whitelist in
// help-card-preload-api.ts as window.helpCard; the page runs sandboxed, with context isolation and no Node.
import { contextBridge, ipcRenderer } from 'electron';
import { createHelpCardApi } from './help-card-preload-api';

contextBridge.exposeInMainWorld('helpCard', createHelpCardApi(ipcRenderer));
