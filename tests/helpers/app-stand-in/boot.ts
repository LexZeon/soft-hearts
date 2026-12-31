// Boots electron/main.ts under node with the Electron and Claude stand-ins (docs/claude/2026-11-17-isolation-step7.md). Run as a child
// process (main.ts keeps module state): `node <tsx cli> tests/helpers/app-stand-in/boot.ts`, with SOFT_HEARTS_STAND_IN_ROOT a fresh temporary
// folder (the profile lives there). It prints one JSON line starting with STAND-IN-REPORT when the script it was given has run.
import module, { createRequire } from 'node:module';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { standInEnvironment } from './environment';

const here = path.dirname(fileURLToPath(import.meta.url));

// Before anything of the app loads: no program of this computer starts, and none can be found (no-programs.cjs, environment.ts).
const root = process.env.SOFT_HEARTS_STAND_IN_ROOT || path.join(os.tmpdir(), 'soft-hearts-stand-in');
mkdirSync(root, { recursive: true });
const clean = standInEnvironment(process.env, root);
for (const key of Object.keys(process.env)) delete process.env[key];
Object.assign(process.env, clean);
const refused = path.join(root, `programs-refused-${process.pid}.jsonl`);
rmSync(refused, { force: true }); // a test that imports this file keeps its root between runs, and process ids come round again
createRequire(import.meta.url)('./no-programs.cjs')({ log: refused });
/** The programs something tried to start under the stand-ins, each with who asked. */
export function refusedPrograms(): { program: string; args: string[]; by: string }[] {
  try { return readFileSync(refused, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)); } catch { return []; }
}
// An attempt fails the run that made it, whatever the app did with the "not found" it got.
process.on('exit', () => {
  const rows = refusedPrograms();
  if (!rows.length) return;
  process.stderr.write(`STAND-IN-PROGRAMS a real program was started under the app stand-in: ${JSON.stringify(rows)}\n`);
  process.exitCode = 97;
});
const electronStandIn = pathToFileURL(path.join(here, 'electron.ts')).href;
const claudeStandIn = pathToFileURL(path.join(here, 'claude.ts')).href;
const launchStandIn = pathToFileURL(path.join(here, 'chat-launch.ts')).href;
const helpersStandIn = pathToFileURL(path.join(here, 'helpers-spawn.ts')).href;
const foregroundStandIn = pathToFileURL(path.join(here, 'foreground.ts')).href;
const blocksStandIn = pathToFileURL(path.join(here, 'edition-blocks.ts')).href;
(module as unknown as { registerHooks(hooks: { resolve(specifier: string, context: { parentURL?: string }, next: (s: string, c: unknown) => { url: string }): { url: string; shortCircuit?: boolean } }): void })
  .registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'electron') return { url: electronStandIn, shortCircuit: true };
      if (specifier === 'original-fs') return { url: 'node:fs', shortCircuit: true };
      const resolved = next(specifier, context);
      if (/\/electron\/brain\/claude\.ts$/.test(resolved.url) && context.parentURL !== claudeStandIn) return { url: claudeStandIn, shortCircuit: true };
      if (/\/electron\/brain\/chat-slot\/launch\.ts$/.test(resolved.url) && context.parentURL !== launchStandIn) return { url: launchStandIn, shortCircuit: true };
      if (/\/electron\/unbound\/off-main-spawn\.ts$/.test(resolved.url) && context.parentURL !== helpersStandIn) return { url: helpersStandIn, shortCircuit: true };
      if (/\/electron\/senses\/foreground-app\.ts$/.test(resolved.url) && context.parentURL !== foregroundStandIn) return { url: foregroundStandIn, shortCircuit: true };
      // I-246 shared tests: an edition's own blocks are stood in too (edition-blocks.ts here: empty on the Claude edition).
      if (/\/electron\/brain\/edition-blocks\.ts$/.test(resolved.url)) return { url: blocksStandIn, shortCircuit: true };
      return resolved;
    },
  });
// electron/main.ts runs as CommonJS in the app (its bundle); here it is a module: __dirname is where its bundle would be.
(globalThis as Record<string, unknown>).__dirname = path.join(here, '..', '..', '..', 'dist-electron');
