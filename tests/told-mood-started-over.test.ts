// A character whose saved mood cannot be read begins again, and the control window's mood page says so (docs/claude/2026-12-25-leftovers-told.md).
// Made-up values only. Reads as text (test-affected selects it): 'src/wiring/mood-wiring.ts', 'src/settings/layout.ts'.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { MoodHost } from '../electron/mood/mood';
import { ENGLISH_UI_COPY } from '../shared/foundation/ui-copy.en';
import { sectionsOf } from '../src/settings/panel-registry';

const SENTENCE = '她原来存着的心情读不出来，这次心情从头开始了。';

test('only the one whose mood began again is marked, and her numbers coming back fine are not', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'sh-told-mood-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const first = new MoodHost(directory, () => {});
  await first.load();
  first.activate('gene'); first.activate('mumi'); first.activate('one');
  await first.flush();
  const file = path.join(directory, 'mood-state.json'), saved = JSON.parse(await readFile(file, 'utf8'));
  for (const row of saved.profiles) {
    if (row.characterId === 'gene') row.state.values.D = 'broken';
    if (row.characterId === 'one') row.parameters.baseline.D = 'broken'; // her card's numbers: mended one by one, her mood goes on
  }
  await writeFile(file, JSON.stringify(saved));
  const next = new MoodHost(directory, () => {});
  await next.load();
  next.activate('gene'); assert.equal(next.get().startedOver, true);
  assert.equal(next.get().storageError, undefined, 'not an error of saving: nothing pops up');
  next.activate('mumi'); assert.equal(next.get().startedOver, undefined);
  next.activate('one'); assert.equal(next.get().startedOver, undefined);
  await next.flush();
});

test('a start with nothing unreadable says nothing', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'sh-told-mood-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const host = new MoodHost(directory, () => {});
  await host.load(); host.activate('gene');
  assert.equal(host.get().startedOver, undefined);
  await host.flush();
});

test('the line is on the mood page of the control window, hidden until the view says so, with English', () => {
  const layout = readFileSync('src/settings/layout.ts', 'utf8'), wiring = readFileSync('src/wiring/mood-wiring.ts', 'utf8');
  assert.ok(layout.includes(`id="mood-started-over" hidden>\${uiText("${SENTENCE}")}`));
  assert.ok(wiring.includes("getElementById('mood-started-over')?.toggleAttribute('hidden', !view.startedOver)"));
  assert.ok(sectionsOf('her').find(one => one.id === 'her-mood')!.show.includes('mood-started-over'), 'the one-section view shows it there');
  assert.ok((ENGLISH_UI_COPY as Record<string, string>)[SENTENCE]);
});
