// I-287 step 1h: the result file the run-day tool writes names the whole world page, so an entry that uses her home or something she likes by id is not read as
// "an id that is not on the page" (the English whole-day run of step 1d showed w1, her home, as unregistered).
import assert from 'node:assert/strict';
import test from 'node:test';
import { worldFindings } from '../scripts/her-day/lib/rules';
import { readResult } from '../scripts/her-day/lib/result';
import { toResult } from '../scripts/her-day/lib/run-day';
import { loadScenarios } from '../scripts/her-day/lib/load';
import { readWorldAnswer } from '../shared/memory/her-day/world';
import englishWorld from '../scripts/her-day/fixtures/world-gene-en.json';
import type { HerDayRecord } from '../shared/memory/her-day/types';

const scenario = loadScenarios().scenarios.find(s => s.id === 's09-english-day')!;
const page = readWorldAnswer(JSON.stringify(englishWorld), scenario.date).page!;
const idOf = (kind: string) => page.items.find(item => item.kind === kind)!.id;

test('the home, the habits and the likes are on the result\'s world, so an entry that uses them is registered', () => {
  const day: HerDayRecord = { date: scenario.date, blocks: [{ kind: 'seen', id: 's0900', from: Date.parse(`${scenario.date}T09:00:00Z`), to: Date.parse(`${scenario.date}T10:00:00Z`), activity: 'humming' }], next: [],
    entries: [{ id: 'e1', block: 's0900', at: Date.parse(`${scenario.date}T09:30:00Z`), text: 'Hummed by the desk corner.', source: 'inner-loop', keep: false, tell: 'private', uses: [idOf('home'), idOf('habit'), idOf('like'), idOf('place')] }] };
  const result = toResult(scenario, [day], page, 'gene-en');
  assert.ok(result.world.places.some(item => item.id === idOf('home')), 'her home is among the places');
  assert.deepEqual(result.world.things?.map(item => item.id).sort(), page.items.filter(item => item.kind === 'habit' || item.kind === 'like').map(item => item.id).sort());
  assert.deepEqual(worldFindings(result, []), [], 'nothing she used is unregistered');
  // The file survives its own reading (the judge reads it from disk).
  const read = readResult(JSON.parse(JSON.stringify(result)));
  assert.equal(read.dropped, 0);
  assert.deepEqual(read.result?.world.things, result.world.things);
});

test('an id that is not on the page is still found', () => {
  const day: HerDayRecord = { date: scenario.date, blocks: [], next: [],
    entries: [{ id: 'e1', block: '', at: Date.parse(`${scenario.date}T09:30:00Z`), text: 'Hummed.', source: 'chat', keep: false, tell: 'private', uses: ['w99'] }] };
  assert.deepEqual(worldFindings(toResult(scenario, [day], page, 'gene-en'), []).map(f => f.kind), ['unregistered-id']);
});
