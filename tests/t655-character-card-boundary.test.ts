import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parseCharacterCardText } from '../electron/cards/character-cards';
import { readCharacterCardFile } from '../electron/cards/character-card-update';
import { CHARACTER_CARD_FORMAT, defaultCharacterMoodTemplate } from '../shared/cards/character-cards';
import { defaultCharacterResponseRule } from '../shared/cards/character-response';
import { exportCharacterWithResponse } from '../shared/cards/character-response-portable';

const envelope = (version: unknown, card: unknown) =>
  JSON.stringify({ format: CHARACTER_CARD_FORMAT, version, card });

test('selected JSON file is measured in bytes, including at the limit', async t => {
  const { readCharacterCardJson } = await import('../electron/cards/character-card-json');
  const directory = await mkdtemp(path.join(tmpdir(), 't655-card-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'role.json');
  const text = JSON.stringify({ name: '阿岚 🌱' });
  const size = Buffer.byteLength(text);
  assert.ok(size > text.length);
  await writeFile(file, text, 'utf8');
  await assert.rejects(readCharacterCardJson(file, size - 1), /超过/);
  for (const limit of [size, size + 1]) {
    const imported = await readCharacterCardJson(file, limit);
    assert.equal(imported, text);
    assert.equal(readCharacterCardFile(imported).draft.name, '阿岚 🌱');
  }
  assert.equal(await readFile(file, 'utf8'), text);
});

test('plain JSON types and extra data are rejected by the portable file reader', () => {
  for (const value of [
    '[]', 'null', envelope('1', { name: '阿岚' }), envelope(1, []),
    envelope(1, { name: 12 }), envelope(1, { name: '阿岚', color: 'blue' }),
    envelope(2, { name: '阿岚', mood: [] }),
    envelope(2, { name: '阿岚', mood: defaultCharacterMoodTemplate(), slowWarmUp: 'true' }),
    envelope(3, { name: '阿岚', mood: defaultCharacterMoodTemplate(), responseProfile: { version: 1, rules: {} } }),
  ]) assert.throws(() => readCharacterCardFile(value), value);
});

test('card name at 79/80/81 UTF-16 units preserves the text boundary', () => {
  for (const units of [79, 80, 81]) {
    const name = '岚'.repeat(units - 2) + '🌱';
    const read = () => readCharacterCardFile(envelope(1, { name }));
    if (units <= 80) assert.equal(read().draft.name, name);
    else assert.throws(read, /80/);
  }
});

test('portable v3 validates ordinary numeric scales and does not enable local consent', () => {
  const card = { name: '阿岚', mood: defaultCharacterMoodTemplate(), realerEmotions: true };
  const base = envelope(2, card);
  const rule = defaultCharacterResponseRule({ mood: 'content' });
  for (const scale of [0, 2]) {
    rule.intensityScale.gaze = scale;
    const profile = { version: 1, rules: [rule] };
    const text = exportCharacterWithResponse(base, profile);
    assert.deepEqual(Object.keys(JSON.parse(text)), ['format', 'version', 'card']);
    const reimported = readCharacterCardFile(text);
    assert.equal(reimported.format, 'soft-hearts-v3');
    assert.deepEqual(reimported.response, profile);
    assert.equal(reimported.draft.realerEmotions, undefined);
  }
  for (const scale of [2.01, '2']) {
    const rules = [{ ...rule, intensityScale: { ...rule.intensityScale, gaze: scale } }];
    assert.throws(() => readCharacterCardFile(envelope(3, { ...card, responseProfile: { version: 1, rules } })), /scale out of range/);
  }
});

test('Tavern basic text maps aliases and leaves display metadata out', () => {
  const text = JSON.stringify({
    spec: 'chara_card_v2', spec_version: '2.0',
    data: { name: '阿岚', first_mes: '早上好', tags: ['晨间'], extensions: {} },
  });
  const result = parseCharacterCardText(text);
  assert.equal(result.format, 'tavern-v2');
  assert.equal(result.draft.greeting, '早上好');
  assert.equal(Object.hasOwn(result.draft, 'tags'), false);
});
