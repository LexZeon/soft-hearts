#!/usr/bin/env node
/**
 * Real-Chromium checks of her output chain (2026-12-14, docs/claude/2026-12-14-call-volume.md): Electron's own Web Audio, an isolated
 * temp profile (never %APPDATA%), no window shown, no network, no paid voice. The numbers in the record came from these.
 *   node scripts/dev/audio-probe/run.mjs duck-fuzz-offline | duck-fuzz-realtime | limiter-sweep | compressor-makeup
 * Each scenario file is the body of an async function; it sees `OB` (src/voice/output-bus.ts bundled) and returns JSON.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '../../..');
const scenario = process.argv[2];
if (!scenario) { console.error('which scenario? duck-fuzz-offline | duck-fuzz-realtime | limiter-sweep | compressor-makeup'); process.exit(2); }
const temp = mkdtempSync(path.join(os.tmpdir(), 'sh-audio-probe-'));
const bundle = path.join(temp, 'output-bus.js');
const built = spawnSync(process.execPath, [path.join(root, 'node_modules/esbuild/bin/esbuild'), path.join(root, 'src/voice/output-bus.ts'), '--bundle', '--format=iife', '--global-name=OB', `--outfile=${bundle}`, '--log-level=error'], { stdio: 'inherit' });
if (built.status !== 0) process.exit(built.status ?? 1);
const out = path.join(temp, 'result.json');
// stdio 'ignore': Chromium's helper processes can outlive the main one and would hold a pipe open; the result comes back in a file.
const result = spawnSync(process.execPath, [path.join(root, 'node_modules/electron/cli.js'), path.join(here, 'main.cjs'), bundle, path.join(here, `${scenario}.js`), out], { stdio: 'ignore', timeout: 300_000 });
try { console.log(readFileSync(out, 'utf8')); } catch { console.error('no result (exit ' + result.status + ')'); process.exit(1); }
