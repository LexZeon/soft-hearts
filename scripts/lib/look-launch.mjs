// How a look script (scripts/dev/*-look.mjs) starts the app: the built source by default, or with --exe a packaged program, so the look is
// at the very bytes that get installed (12-01: the standalone emoji worked from source and never came on screen in the packaged build).
//   node scripts/dev/deform-sway-look.mjs --exe ".local/desktop-updates/<stamp>/source/release/win-arm64-unpacked/soft hearts next.exe"
// Give it a candidate's program, never an installed one. Importing this module starts nothing.
import path from 'node:path';

/** An installed build (release/stable|development/<version id>/): the one the user opens. A look never starts it. */
const INSTALLED = /[\\/]release[\\/](?:stable|development)[\\/][0-9a-f]{64}[\\/]/i;

/** The options for Playwright's electron.launch. `profile` is the script's own throw-away folder. */
export function lookLaunch({ exe, root, env, profile }) {
  if (!exe) return { args: ['.'], cwd: root, env };
  if (typeof profile !== 'string' || !profile) throw new Error('lookLaunch needs the throw-away profile for a packaged program');
  const program = path.resolve(exe);
  if (INSTALLED.test(program)) throw new Error('lookLaunch takes a candidate\'s program, never an installed build');
  // A packaged program takes its profile from --user-data-dir alone (MMD_DESK_USER_DATA is read by source runs only, electron/profile.ts):
  // without the switch it would open the stable profile, the user's own.
  return { executablePath: program, args: [`--user-data-dir=${profile}`, '--lang=zh-CN'], cwd: path.dirname(program), env };
}

/**
 * --model-file: load one other model instead of a bundled one, as the page's own 「导入模型」 does: this app's file picker answers once with
 * the file, and the page's own button asks it (scripts/model-physics-smoke.mjs does the same). Read only; the throw-away profile keeps the
 * path and nothing else. False when the model was not the page's within the time. A report calls such a model "file" and never which file.
 *
 * Asked up to three times, each given a third of the time: right after a start the page may not have its button wired yet, or is still
 * putting its first model on, and a press then is lost (12-04: on a packaged program two looks of three ended "not loaded" after one press).
 */
export async function importModelFile(app, controls, modelFile, timeoutMs = 60_000) {
  const file = path.resolve(modelFile), pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const until = async (ask, ms) => { for (const end = Date.now() + ms; ;) { if (await ask().catch(() => false)) return true; if (Date.now() >= end) return false; await pause(300); } };
  const wired = () => controls.evaluate(() => typeof document.getElementById('import-model')?.onclick === 'function');
  const loaded = () => controls.evaluate(async expected => (await window.desktop.getSettings()).model?.path === expected, file);
  for (let attempt = 0; attempt < 3; attempt++) {
    if (!await until(wired, timeoutMs / 3)) continue;
    await app.evaluate(({ dialog }, selected) => {
      const real = dialog.lookReal ??= dialog.showOpenDialog; // a press that was lost leaves the last answer waiting: kept as one, never stacked
      dialog.showOpenDialog = async () => { dialog.showOpenDialog = real; return { canceled: false, filePaths: [selected] }; };
    }, file);
    await controls.evaluate(() => document.getElementById('import-model').click());
    if (await until(loaded, timeoutMs / 3)) return true;
  }
  await app.evaluate(({ dialog }) => { if (dialog.lookReal) dialog.showOpenDialog = dialog.lookReal; }); // no answer is left waiting for the user's own press
  return false;
}

/** Call right after the launch, before anything else: throws unless the started app sits on the throw-away profile. */
export async function assertOnProfile(app, profile) {
  const at = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'));
  if (path.resolve(at).toLowerCase() !== path.resolve(profile).toLowerCase()) throw new Error('the program is not on the throw-away profile; stopping before anything is touched');
}
