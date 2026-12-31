// I-287 step 0b, third round (open questions 5, 6, 7 of the second DeepSeek review, decided by the main session):
//  5  the language of the card that wrote a result comes from that card (a card read from a file has it in the file), also when no model is asked
//  6  a card label in a result that nobody knows is an error that lists the ones that are known, not a quiet fall-back to the scenario's own card
//  7  an entry's source has to be one of the four the app writes; missing or unknown (a stray space is unknown) stops the read
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { cardByLabel, resolveDayCards } from '../scripts/her-day/lib/cards';
import { buildReport } from '../scripts/her-day/lib/report';
import { readResult } from '../scripts/her-day/lib/result';
import { characterFindings } from '../scripts/her-day/lib/rules';
import { dayFor, resultEntry, scenarioById } from './her-day-judge-review-helpers';

const presets = path.resolve(import.meta.dirname, '..', 'shared', 'cards', 'presets');
const TSX = path.resolve(import.meta.dirname, '..', 'node_modules', 'tsx', 'dist', 'cli.mjs');
const JUDGE = path.resolve(import.meta.dirname, '..', 'scripts', 'her-day', 'judge.ts');
function temp(t: TestContext, prefix: string) {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  return dir;
}
const makeEnglishCard = (t: TestContext) => {
  const file = path.join(temp(t, 'her-day-card3-'), 'card.json');
  copyFileSync(path.join(presets, 'one-english-card.json'), file);
  return file;
};

test('5: an English card from a file writes English; the scenario that names {fromFile} does not make it a Chinese card', async (t) => {
  const files = { 'my-en': makeEnglishCard(t) };
  const base = dayFor('s09-english-day', [resultEntry('e1', 'seen:0', '10:00', 'I hummed in the attic for a while.')], { card: 'my-en' });
  const day = { ...base, scenario: { ...base.scenario, card: { fromFile: 'my-en' } as const } };
  const without = buildReport([day], null).findings.filter(f => f.kind === 'wrong-language');
  assert.equal(without.length, 1, 'with no resolved card the old reading holds: a file card is read as Chinese');
  const resolved = await resolveDayCards([day], files);
  assert.equal(resolved.days[0].cardLanguage, 'en');
  assert.deepEqual(buildReport(resolved.days, null).findings.filter(f => f.kind === 'wrong-language'), []);
  // and the other way round: a Chinese line from the English card is the wrong language, whatever the scenario says
  const chinese = { ...day, result: { ...day.result, entries: [resultEntry('e1', 'seen:0', '10:00', '我在阁楼里哼了一会儿歌。')] } };
  assert.equal(buildReport((await resolveDayCards([chinese], files)).days, null).findings.filter(f => f.kind === 'wrong-language').length, 1);
  assert.deepEqual(characterFindings(day.scenario, [{ id: 'x', text: 'I hummed in the attic for a while.' }], { cardLanguage: 'en' }), []);
});

test('5: the label of the result decides, also for a preset (a Chinese scenario written by the English preset is judged as English)', async () => {
  const day = dayFor('s01-tired-user', [resultEntry('e1', 'seen:0', '10:00', 'I hummed in the attic for a while.')], { card: 'gene-en' });
  const resolved = await resolveDayCards([day]);
  assert.equal(resolved.days[0].cardLanguage, 'en');
  assert.deepEqual(buildReport(resolved.days, null).findings.filter(f => f.kind === 'wrong-language'), []);
  assert.equal(resolved.byLabel['gene-en'].language, 'en');
});

test('6: a card label nobody knows is an error that lists the labels it does know; a file label that was given is known', async (t) => {
  const englishCardFile = () => makeEnglishCard(t);
  for (const label of ['unknown', 'gene-fr', 'Gene-zh', 'constructor', '']) {
    await assert.rejects(cardByLabel(label), error => /我不认识/u.test((error as Error).message) && /gene-zh/u.test((error as Error).message) && /mumi-en/u.test((error as Error).message), JSON.stringify(label));
  }
  await assert.rejects(cardByLabel('nope', { 'my-en': englishCardFile() }), /my-en/u, 'the labels of the --card-file given are listed too');
  assert.equal((await cardByLabel('my-en', { 'my-en': englishCardFile() })).language, 'en');
  await assert.rejects(resolveDayCards([dayFor('s01-tired-user', [], { card: 'typo-card' })]), /typo-card/u, 'resolving a group stops on the first label it cannot find');
});

test('5 and 6, through the tool itself (no model asked, so nothing is called): judge.ts finds the card behind the result and judges in its language; a label it cannot find stops it', (t) => {
  const dir = temp(t, 'her-day-judge-run-');
  const scenario = JSON.parse(readFileSync(path.resolve(import.meta.dirname, '..', 'scripts', 'her-day', 'scenarios', 's09-english-day.json'), 'utf8'));
  mkdirSync(path.join(dir, 'scenarios'));
  writeFileSync(path.join(dir, 'scenarios', 's09-english-day.json'), JSON.stringify({ ...scenario, card: { fromFile: 'my-en' } }));
  const resultFile = (card: string) => {
    const file = path.join(dir, `result-${card}.json`);
    writeFileSync(file, JSON.stringify({ format: 'her-day-result', version: 1, scenario: 's09-english-day', card, entries: [{ id: 'e1', blockKey: 'seen:0', at: '10:00', text: 'I hummed in the attic for a while.', source: 'inner-loop' }], chat: [] }));
    return file;
  };
  const run = (...args: string[]) => spawnSync(process.execPath, [TSX, JUDGE, '--scenarios', path.join(dir, 'scenarios'), '--json', ...args], { encoding: 'utf8' });
  const ok = run('--result', resultFile('my-en'), '--card-file', `my-en=${makeEnglishCard(t)}`);
  assert.ok(ok.status === 0 || ok.status === 1, `1 only means a row did not pass (the sentence has nothing specific to the day); 2 is a stop: ${ok.stderr}`);
  const findings = (JSON.parse(ok.stdout) as { findings: { kind: string }[] }).findings;
  assert.deepEqual(findings.filter(f => f.kind === 'wrong-language'), [], 'the English card wrote English');
  const lost = run('--result', resultFile('my-en'));
  assert.equal(lost.status, 2, 'a card from a file that was not handed over cannot be found');
  assert.match(lost.stderr, /my-en/u);
  const typo = run('--result', resultFile('gene-xx'));
  assert.equal(typo.status, 2);
  assert.match(typo.stderr, /我不认识/u);
});

const base = { format: 'her-day-result', version: 1, scenario: 's01-tired-user', card: 'gene-zh', chat: [] };
const row = (extra: Record<string, unknown>) => ({ id: 'e1', blockKey: 'seen:0', at: '10:00', text: '哼歌', ...extra });

test('7: the four sources the app writes are read; missing, unknown or with a stray space the read stops and names the entry', () => {
  for (const source of ['inner-loop', 'return', 'chat', 'evening']) assert.equal(readResult({ ...base, entries: [row({ source })] }).result?.entries[0].source, source);
  for (const source of [undefined, 'inner-loop ', ' return', 'Chat', 'diary', '', 3, null]) {
    const out = readResult({ ...base, entries: [row({ id: 'e7', ...(source === undefined ? {} : { source }) })] });
    assert.equal(out.result, null, JSON.stringify(source));
    assert.match(out.error ?? '', /e7/u);
    assert.match(out.error ?? '', /inner-loop/u, 'the four are listed');
  }
  const mixed = readResult({ ...base, entries: [row({ source: 'inner-loop' }), row({ id: 'e2', source: 'x' }), row({ id: 'e3' })] });
  assert.match(mixed.error ?? '', /e2.*e3/u, 'every entry that has no usable source is named');
  // a row that is not usable for another reason is dropped as before and does not need to be asked about its source
  const dropped = readResult({ ...base, entries: [row({ id: '', source: 'nope' }), row({ source: 'return' })] });
  assert.equal(dropped.result?.entries.length, 1);
  assert.equal(dropped.droppedBy.entries, 1);
});

test('3: the second day\'s half past midnight is "24:30"; "00:30" is day 0 (the judge does not guess)', () => {
  const s22 = scenarioById('s22-past-midnight');
  const lines = (at: string) => buildReport([dayFor('s22-past-midnight', [], { chat: [{ at, text: '嗯。' }] })], null).findings.filter(f => f.kind === 'unseen-on-seen');
  assert.deepEqual(lines('24:30'), [], 'she is on the screen past midnight');
  assert.equal(lines('00:30').length, 1, 'day 0 at half past midnight: she is not there yet (the scenario starts the evening before)');
  assert.ok(s22.spanDays >= 2);
});
