// The throw-away user folder of a test app (docs/claude/2026-12-25-behind-testhome.md). A test app already had its own profile, but
// everything else still pointed at the user's: the downloaded components under %LOCALAPPDATA% (read, and old versions cleaned up),
// ~/.claude, %APPDATA%, the desktop and documents folders. Every harness that starts the app builds its environment through here; the app's
// entry calls useTestHome. Importing this module does nothing.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const TEST_HOME_VARIABLE = 'SOFT_HEARTS_TEST_HOME';
/** The file that says "a harness made this folder": without it the app moves nothing. */
export const TEST_HOME_MARKER = 'soft-hearts-test-home';
/**
 * Electron's folder names and where each sits in the throw-away folder. On Windows the system gives Desktop, Documents and Pictures from
 * its own records, whatever the variables say (and `home` too), so the app sets these itself. All exist before the start: Electron throws
 * for some that do not.
 */
const APP_FOLDERS = Object.freeze({ home: [], appData: ['AppData', 'Roaming'], desktop: ['Desktop'], documents: ['Documents'],
  downloads: ['Downloads'], music: ['Music'], pictures: ['Pictures'], videos: ['Videos'] });
const EXTRA_FOLDERS = [['AppData', 'Local'], ['AppData', 'Roaming', 'Microsoft', 'Windows', 'Recent']];
/** Variables that name a folder of the user's own. Removed in every spelling before the new ones are set. */
const SIGN_IN = ['USERPROFILE', 'APPDATA', 'HOMEDRIVE', 'HOMEPATH', 'HOME', 'ONEDRIVE', 'ONEDRIVECONSUMER', 'ONEDRIVECOMMERCIAL',
  'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME'];

export function makeTestHome(home) {
  if (!path.isAbsolute(home)) throw new Error('The throw-away user folder must be an absolute path.');
  for (const parts of [...Object.values(APP_FOLDERS), ...EXTRA_FOLDERS]) mkdirSync(path.join(home, ...parts), { recursive: true });
  writeFileSync(path.join(home, TEST_HOME_MARKER), '');
  return home;
}

/**
 * `env` with the user's folders replaced by `home`.
 *
 * Two things may stay the user's, each only for a run that talks to their real agent:
 *   keepSignIn    Claude Code signs in from ~/.claude and is installed under the user's folder, so a real run cannot work without
 *                 USERPROFILE, APPDATA and HOME. %LOCALAPPDATA% is still the run's own: the app's components live there, and Claude
 *                 Code is found on PATH.
 *   keepPrograms  another edition's real chat (chat-acceptance --real-edition): its agent's program is installed under %LOCALAPPDATA%.
 * The harness cannot make either read-only; what such a run writes there is what the agent itself writes.
 *
 * macOS keeps HOME: moving it moves the keychain the app's safeStorage uses, which asks the user on screen.
 */
export function testHomeEnvironment(env, home, { keepSignIn = false, keepPrograms = false, localAppData = null, platform = process.platform } = {}) {
  const out = { ...env };
  const drop = names => { for (const key of Object.keys(out)) if (names.includes(key.toUpperCase())) delete out[key]; };
  const local = localAppData ?? path.join(home, 'AppData', 'Local');
  if (!keepPrograms) { drop(['LOCALAPPDATA']); out.LOCALAPPDATA = local; }
  out[TEST_HOME_VARIABLE] = home;
  if (keepSignIn) return out;
  drop(platform === 'darwin' ? SIGN_IN.filter(name => name !== 'HOME') : SIGN_IN);
  out.USERPROFILE = home;
  out.APPDATA = path.join(home, 'AppData', 'Roaming');
  if (platform !== 'darwin') out.HOME = home;
  if (platform === 'win32') { out.HOMEDRIVE = home.slice(0, 2); out.HOMEPATH = home.slice(2); }
  return out;
}

/** Makes the folder and returns the environment for it. */
export function withTestHome(env, home, options) { return testHomeEnvironment(env, makeTestHome(home), options); }

/** The app's side, called by its entry before anything reads a folder. False (nothing moved) for every ordinary start. */
export function useTestHome(app, env = process.env) {
  const home = env[TEST_HOME_VARIABLE];
  if (!home || !path.isAbsolute(home) || !existsSync(path.join(home, TEST_HOME_MARKER))) return false;
  for (const [name, parts] of Object.entries(APP_FOLDERS)) app.setPath(name, path.join(home, ...parts));
  return true;
}
