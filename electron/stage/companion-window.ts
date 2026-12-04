// Her small window's creation options. Moved out of electron/main.ts when the macOS panel joined them (I-272, Mac step 1), so the
// entry file did not grow; on Windows the object is exactly the one main.ts built before (tests/mac-port.test.ts pins it).
import type { BrowserWindowConstructorOptions, WebPreferences } from 'electron';
import { floatingWindowOptions } from './mac-window';

export function companionWindowOptions(at: { x: number; y: number }, title: string, webPreferences: WebPreferences,
  platform: NodeJS.Platform = process.platform): BrowserWindowConstructorOptions {
  return {
    width: 400,
    height: 560,
    x: at.x,
    y: at.y,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    resizable: false,
    hasShadow: false,
    skipTaskbar: true,
    // no-pet-ok: the next line names a file
    alwaysOnTop: false, // sync() sets it at the top-of-band level; the creation option is 'floating' (behind the taskbar, electron/stage/pet-topmost.ts)
    show: false,
    title,
    webPreferences,
    ...floatingWindowOptions(platform), // a panel on macOS (every Space, over full-screen apps); nothing elsewhere
  };
}
