// Review of 2026-12-25 "stores" (docs/claude/2026-12-25-small-leftovers-stores.md): a ledger not read yet is not copied into the recycle
// bin as "nothing" and then deleted, and 「身体自己做」 switched in either place is true in both.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { KeepsakeHost, type KeepsakeHostOptions } from '../electron/initiative/her-folder/keepsake';
import { OwnTimeHost, type OwnTimeHostOptions } from '../electron/initiative/own-time/host';
import { bodyActsEarlyBinding } from '../electron/wiring/early-features-stored-wiring';
import { UnboundHost, type UnboundHostPorts } from '../electron/unbound/host';
import { setEarlyOn } from '../shared/foundation/early-features';
import { until } from './helpers/until';

const temps: string[] = [];
after(() => { for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });
const temp = () => { const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-stores-review-')); temps.push(dir); return dir; };
const write = async (file: string, data: string | Uint8Array) => { writeFileSync(file, data); };
/** The store reads its file again in the background. */
const reads = (copy: () => unknown) => until(() => { try { return !!copy(); } catch { return false; } }, 'it reads again');

test('her keepsake ledger that could not be opened at start is not "nothing" to the recycle bin', async () => {
  const file = path.join(temp(), 'her-keepsakes.json'); mkdirSync(file);
  const host = new KeepsakeHost({ file: () => file, characterId: () => 'gene', recordingTexts: () => null, writeAtomic: write,
    folder: { beginKeepsake: () => null } } as unknown as KeepsakeHostOptions);
  await host.load();
  rmSync(file, { recursive: true }); // free again, before anything read it
  writeFileSync(file, JSON.stringify({ v: 1, specials: {}, characters: { gene: { special: 2, occasional: 3 } } }));
  assert.throws(() => host.recycleCopy('gene'), /打不开/u, 'deleting now would leave nothing to find back');
  await reads(() => host.recycleCopy('gene'));
  assert.equal((host.recycleCopy('gene')?.character?.value as { special: number }).special, 2, 'it reads again, and the next try has it all');
});

test('her own time ledger, the same', async () => {
  const file = path.join(temp(), 'her-own-time.json'); mkdirSync(file);
  const host = new OwnTimeHost({ file: () => file, characterId: () => 'gene', writeAtomic: write } as unknown as OwnTimeHostOptions);
  await host.load();
  rmSync(file, { recursive: true });
  writeFileSync(file, JSON.stringify({ v: 1, quota: 'off', characters: { gene: { rows: [], untold: [], nextAt: 5 } } }));
  assert.throws(() => host.recycleCopy('gene'), /打不开/u);
  await reads(() => host.recycleCopy('gene'));
  assert.ok(host.recycleCopy('gene'));
  assert.match(readFileSync(file, 'utf8'), /gene/u);
});

test('「身体自己做」 switched on again in the early section is on, after it was switched off out there', () => {
  setEarlyOn(['body-acts']);
  const host = new UnboundHost({ developerMode: () => true, publish() {}, ipcMain: { on() {}, handle() {}, removeHandler() {}, removeListener() {} } } as unknown as UnboundHostPorts);
  host.apply({ bodyActs: false });
  const binding = bodyActsEarlyBinding(() => host);
  void binding.write!(true);
  assert.equal(host.bodyActs, true);
  void binding.write!(false);
  assert.equal(host.bodyActs, false);
  setEarlyOn([]);
});
