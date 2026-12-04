// Every host operation a window can call (DesktopAPI, shared/<part>/desktop-api.ts) has a caller in the window code (src/), or is listed
// here with why it has none (docs/claude/2026-11-27-model-checkup-not-saved.md).
// Why: deleting the old stage (575216516) removed the only caller of saveModelProfile; the host kept answering, nothing failed, and every
// model loaded after that day had no check-up, so she was offered no small action. A host operation that quietly loses its last caller is
// the shape of that bug; this makes it a red test instead. It reads source text on purpose (a name, as a call or a string, anywhere under
// src/): it cannot tell whether the call is wired, only that one exists. The behaviour itself is held by the parts' own tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { desktopApiSlices } from './helpers/desktop-api-source';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** No caller under src/, and why. A name leaves this list the day a caller appears (the test says so), or the operation is removed. */
const NO_CALLER: Readonly<Record<string, string>> = Object.freeze({
  // Left by the old stage's deletion (575216516), on purpose: the window engine has no Gene-only surprise clip (惊喜 / 害羞 are the
  // model-agnostic show) and no colour-block recorder. The host halves still answer; a later clean-up removes them with the preload rows.
  beginSurprisePreview: 'old stage only (I-176 step 3): the window engine has no surprise clip',
  resolveSurprisePreview: 'old stage only (I-176 step 3)',
  stopSurprisePreview: 'old stage only (I-176 step 3)',
  noteColorBlock: 'I-031 colour-block recorder: page half deleted in I-176 step 3 (docs/claude/2026-11-23-i176-delete.md)',
  // Without a caller before 575216516 already (not part of that deletion); kept for the parts that own them to decide.
  getSystemAudioState: 'senses: no window reads it (the state arrives by event)',
  transcribeAudio: 'senses: no window calls it',
  chooseScreenSource: 'senses: no window calls it',
  getScreenSource: 'senses: no window calls it',
  cancelVoiceprintDownload: 'senses: no window calls it',
  listModels: 'brain: no window calls it',
  restoreRecycledMemory: 'safety: no window calls it',
  setRecycleDays: 'safety: no window calls it',
});

function sourceText(): string {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (/\.(ts|mts)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) out.push(fs.readFileSync(file, 'utf8'));
    }
  };
  walk(path.join(ROOT, 'src'));
  return out.join('\n');
}

test('every DesktopAPI operation has a caller in the window code, or a written reason why not', () => {
  const text = sourceText();
  const { slices } = desktopApiSlices(ROOT);
  const names = slices.flatMap(slice => slice.memberNames.map(name => ({ name, file: slice.file })));
  assert.ok(names.length > 300, `read the DesktopAPI slices (${names.length} members)`);
  const called = (name: string) => new RegExp(`[.'"\`]${name}\\b`).test(text);
  const lost = names.filter(({ name }) => !called(name) && !(name in NO_CALLER)).map(({ name, file }) => `${name} (${file})`);
  assert.deepEqual(lost, [], 'a host operation lost its last caller in src/: wire it again (the model check-up\'s save was lost this way), or remove it, or list it with a reason');
  const back = Object.keys(NO_CALLER).filter(name => called(name) || !names.some(entry => entry.name === name));
  assert.deepEqual(back, [], 'listed as without a caller, but it has one now (or it is gone): take it off the list');
});

test('the check finds the lost save: saveModelProfile has a caller again', () => {
  assert.match(sourceText(), /\.saveModelProfile\b/);
  assert.ok(!('saveModelProfile' in NO_CALLER));
});
