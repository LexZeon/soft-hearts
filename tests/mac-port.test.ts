// I-272 (Mac step 1, docs/claude/2026-12-03-mac-plan.md): the small darwin branches. Each test pins both sides: on Windows the result
// is exactly what it was before the port, on macOS the new branch. Pure functions only; no window, tray or profile is created.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
// @ts-expect-error plain .mjs script without types
import { appDataDirectory } from '../scripts/lib/desktop-profiles.mjs';
import { withProgramFolders } from '../electron/brain/agent-program/discover';
import { floatingWindowOptions, joinEverySpace } from '../electron/stage/mac-window';
import { companionWindowOptions } from '../electron/stage/companion-window';
import { TRAY_MAC_PIXELS, TRAY_SIZE, trayBitmap, trayImageSpec, trayTemplateBitmap } from '../electron/senses/pose/tray';
import { cardWindowOptions, inputWindowOptions, unboundWindowOptions } from '../electron/unbound/window-options';
import { globalAccelerator, setShortcutPlatform, shortcutKeys, t } from '../shared/foundation/ui-language';
import { TYPING_SHORTCUT } from '../electron/unbound/typing';

test('profiles: Windows keeps %APPDATA% (and still refuses without it); macOS and Linux fall back to Electron\'s own appData folder', () => {
  assert.equal(appDataDirectory({ APPDATA: 'C:\\Users\\u\\AppData\\Roaming' }, 'win32'), 'C:\\Users\\u\\AppData\\Roaming');
  assert.throws(() => appDataDirectory({ HOME: '/Users/u' }, 'win32'), /APPDATA is unavailable/);
  assert.throws(() => appDataDirectory({}, 'win32'), /APPDATA is unavailable/);
  // An explicit APPDATA still wins everywhere (the tests and smokes set one).
  assert.equal(appDataDirectory({ APPDATA: '/tmp/x', HOME: '/Users/u' }, 'darwin'), '/tmp/x');
  // POSIX joins, whatever system the test runs on (on Windows path.join gave backslashes and this failed there).
  assert.equal(appDataDirectory({ HOME: '/Users/u' }, 'darwin'), path.posix.join('/Users/u', 'Library', 'Application Support'));
  assert.equal(appDataDirectory({ HOME: '/home/u' }, 'linux'), path.posix.join('/home/u', '.config'));
  assert.equal(appDataDirectory({ HOME: '/home/u', XDG_CONFIG_HOME: '/home/u/cfg' }, 'linux'), '/home/u/cfg');
  assert.throws(() => appDataDirectory({ HOME: 'relative' }, 'darwin'), /APPDATA is unavailable/);
});

test('windows of hers: a panel on macOS (every Space, over full-screen apps), nothing added elsewhere', () => {
  assert.deepEqual(floatingWindowOptions('win32'), {});
  assert.deepEqual(floatingWindowOptions('linux'), {});
  assert.deepEqual(floatingWindowOptions('darwin'), { type: 'panel' });
  // Her small window: on Windows exactly the object electron/main.ts built before the port (moved to electron/stage/companion-window.ts).
  const prefs = { preload: 'p.cjs' };
  assert.deepEqual(companionWindowOptions({ x: 10, y: 20 }, '桌宠', prefs, 'win32'), {
    width: 400, height: 560, x: 10, y: 20, transparent: true, backgroundColor: '#00000000', frame: false, resizable: false, hasShadow: false,
    skipTaskbar: true, alwaysOnTop: false, show: false, title: '桌宠', webPreferences: prefs,
  });
  assert.equal(companionWindowOptions({ x: 10, y: 20 }, 't', prefs, 'darwin').type, 'panel');
  const bounds = { x: 0, y: 0, width: 300, height: 200 };
  for (const make of [unboundWindowOptions, inputWindowOptions, cardWindowOptions]) {
    assert.equal(make(bounds, 'p.cjs', 'win32').type, undefined, `${make.name}: Windows unchanged`);
    assert.equal('type' in make(bounds, 'p.cjs', 'win32'), false);
    assert.equal(make(bounds, 'p.cjs', 'darwin').type, 'panel', `${make.name}: a panel on macOS`);
  }
  const calls: unknown[] = [];
  const win = { isDestroyed: () => false, setVisibleOnAllWorkspaces: (...args: unknown[]) => { calls.push(args); } };
  assert.equal(joinEverySpace(win, 'win32'), false);
  assert.equal(joinEverySpace(win, 'linux'), false);
  assert.deepEqual(calls, [], 'no Space call off macOS');
  assert.equal(joinEverySpace(win, 'darwin'), true);
  // skipTransformProcessType: the Dock icon and the app menu (copy and paste in the control window) stay.
  assert.deepEqual(calls, [[true, { visibleOnFullScreen: true, skipTransformProcessType: true }]]);
  assert.equal(joinEverySpace({ ...win, isDestroyed: () => true }, 'darwin'), false);
});

test('tray: Windows draws the same 24-pixel icon; macOS gets an 18-point template (black and clear only) with the camera eye', () => {
  const windows = trayImageSpec(false, 'win32');
  assert.deepEqual({ ...windows, pixels: undefined }, { pixels: undefined, width: TRAY_SIZE, height: TRAY_SIZE, scaleFactor: 1, template: false });
  assert.deepEqual(windows.pixels, trayBitmap(false));
  assert.deepEqual(trayImageSpec(true, 'win32').pixels, trayBitmap(true));
  const mac = trayImageSpec(false, 'darwin');
  assert.deepEqual({ ...mac, pixels: undefined }, { pixels: undefined, width: TRAY_MAC_PIXELS, height: TRAY_MAC_PIXELS, scaleFactor: 2, template: true });
  assert.equal(mac.pixels.length, TRAY_MAC_PIXELS * TRAY_MAC_PIXELS * 4);
  let inked = 0, clearCorner = true;
  for (let i = 0; i < mac.pixels.length; i += 4) {
    assert.deepEqual([mac.pixels[i], mac.pixels[i + 1], mac.pixels[i + 2]], [0, 0, 0], 'a template is black; only alpha draws');
    if (mac.pixels[i + 3] > 128) inked++;
  }
  for (const i of [0, (TRAY_MAC_PIXELS - 1) * 4]) if (mac.pixels[i + 3] !== 0) clearCorner = false;
  assert.ok(clearCorner, 'the light tile behind the heart is transparent');
  assert.ok(inked > 60 && inked < TRAY_MAC_PIXELS * TRAY_MAC_PIXELS / 2, `the heart, eyes and smile show (${inked} inked pixels)`);
  const eye = trayTemplateBitmap(true), scale = TRAY_MAC_PIXELS / TRAY_SIZE, at = (x: number, y: number) => eye[(Math.floor(y * scale) * TRAY_MAC_PIXELS + Math.floor(x * scale)) * 4 + 3];
  assert.equal(at(18, 18), 255, 'the pupil is solid');
  assert.equal(at(18 + 3.4, 18), 0, 'a clear ring between pupil and rim');
});

test('plug board: a Dock or Finder start on macOS gets the program\'s folder and the usual ones at the end of PATH; Windows untouched', () => {
  const short = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: '/Users/u' };
  const mac = withProgramFolders(short, '/opt/homebrew/bin/dsh', { platform: 'darwin' });
  assert.equal(mac.PATH, '/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/Users/u/.local/bin:/usr/local/bin', 'node next to dsh is found; the order the user had stays first');
  assert.equal(short.PATH, '/usr/bin:/bin:/usr/sbin:/sbin', 'the given environment is not changed');
  const nvm = withProgramFolders(short, '/Users/u/.nvm/versions/node/v24/bin/dsh', { platform: 'darwin' });
  assert.ok(nvm.PATH!.split(':').includes('/Users/u/.nvm/versions/node/v24/bin'), 'an nvm install finds its own node');
  const full = { PATH: '/opt/homebrew/bin:/Users/u/.local/bin:/usr/local/bin:/usr/bin:/bin', HOME: '/Users/u' };
  assert.equal(withProgramFolders(full, '/opt/homebrew/bin/dsh', { platform: 'darwin' }), full, 'a terminal start already has them: unchanged');
  assert.ok(!withProgramFolders(short, '/usr/local/bin/x', { platform: 'linux' }).PATH!.includes('/opt/homebrew'), 'Homebrew\'s folder only on macOS');
  const windows = { Path: 'C:\\Windows\\system32', USERPROFILE: 'C:\\Users\\u' };
  assert.equal(withProgramFolders(windows, 'C:\\Users\\u\\AppData\\Roaming\\npm\\dsh.cmd', { platform: 'win32' }), windows, 'Windows: the same object, untouched');
});

test('shortcuts: Windows registers and says Ctrl+Alt as before; macOS registers Control+Option and says ⌃⌥ (never ⌘⌥: Finder and Safari use those)', () => {
  // What is registered. CommandOrControl+Alt on Windows is the string the app always used.
  for (const key of ['P', 'U', 'T']) {
    assert.equal(globalAccelerator(key, 'win32'), `CommandOrControl+Alt+${key}`);
    assert.equal(globalAccelerator(key, 'linux'), `CommandOrControl+Alt+${key}`);
    assert.equal(globalAccelerator(key, 'darwin'), `Control+Alt+${key}`, 'Control+Option: Command+Option+P/T/U belong to Finder and Safari');
  }
  assert.equal(TYPING_SHORTCUT, globalAccelerator('T'), 'the typing shortcut follows the same rule');
  // What the copy says: the same keys as registered.
  assert.equal(shortcutKeys('托盘 · Ctrl+Alt+P 显示/隐藏', false), '托盘 · Ctrl+Alt+P 显示/隐藏');
  assert.equal(shortcutKeys('托盘 · Ctrl+Alt+P 显示/隐藏', true), '托盘 · ⌃⌥P 显示/隐藏');
  assert.equal(shortcutKeys('Press Ctrl+Alt+U, or Ctrl+Alt+T', true), 'Press ⌃⌥U, or ⌃⌥T');
  assert.equal(shortcutKeys('Ctrl+Enter', true), 'Ctrl+Enter', 'only the registered Ctrl+Alt+ shortcuts change');
  try {
    assert.equal(t('托盘 · Ctrl+Alt+P 显示/隐藏'), '托盘 · Ctrl+Alt+P 显示/隐藏', 'never set: unchanged');
    setShortcutPlatform('win32');
    assert.equal(t('托盘 · Ctrl+Alt+P 显示/隐藏'), '托盘 · Ctrl+Alt+P 显示/隐藏');
    setShortcutPlatform('darwin');
    assert.equal(t('托盘 · Ctrl+Alt+P 显示/隐藏'), '托盘 · ⌃⌥P 显示/隐藏');
    assert.equal(t('{x} Ctrl+Alt+P', { x: 'Ctrl+Alt+Q' }), 'Ctrl+Alt+Q ⌃⌥P', 'filled-in values are never rewritten');
  } finally { setShortcutPlatform('win32'); }
});
