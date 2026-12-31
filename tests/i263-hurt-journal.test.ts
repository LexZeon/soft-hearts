// I-263: the grievance value H in the experience record. Numbers and the kind only, never the cause (it can hold the user's matters).
// Every line here is made up. The timeline's column is in tests/i179-mood-timeline-script.test.mjs (the public export leaves scripts/experience out).
import assert from 'node:assert/strict';
import test from 'node:test';
import { moodJournalEvent } from '../electron/mood/journal-change';
import { moodNowFromView } from '../electron/memory/journal/mood-snapshots';
import { MoodJournal } from '../electron/memory/journal/sources';
import { DEFAULT_MOOD_PARAMETERS as P, KEEP_SPEECH_INTERVAL, createMoodState, type MoodState } from '../shared/foundation/mood';
import { setHurtFeelings } from '../shared/foundation/mood-hurt';
import { buildJournalEntry, readJournalLine, type JournalInput } from '../shared/memory/journal';
import type { MoodView } from '../shared/mood/mood-runtime';

const AT = Date.UTC(2026, 11, 22, 8, 0, 0);
const CAUSE = '蓝色长颈鹿爽约';
const hurt = (depth: number, kind: 'cross' | 'sad' = 'sad') => ({ depth, kind, at: 0, since: 0, cause: CAUSE, coaxed: 0 });
const state = (extra: Partial<MoodState> = {}): MoodState => ({ ...createMoodState(0), updatedAt: 0, ...extra });
const change = (before: MoodState, after: MoodState) => moodJournalEvent('gene', after, P, KEEP_SPEECH_INTERVAL, before, { type: 'food' }, undefined);
const line = (extra: Record<string, unknown>) => buildJournalEntry({ type: 'mood-event', characterId: 'gene', source: 'food',
  before: state().values, after: state().values, labelBefore: 'calm', labelAfter: 'calm', ...extra }, AT)!;
const on = (t: { after(fn: () => void): void }) => { setHurtFeelings(true); t.after(() => setHurtFeelings(false)); };

test('a mood change carries H before and after and its kind, never the cause', t => {
  on(t);
  const built = change(state({ hurt: hurt(60) }), state({ hurt: hurt(44) }));
  assert.deepEqual(built.aux!.H, { before: 60, after: 44, kind: 'sad' });
  assert.ok(!JSON.stringify(built).includes(CAUSE), 'the cause is not in the event');
  assert.deepEqual(change(state(), state({ hurt: hurt(50, 'cross') })).aux!.H, { before: 0, after: 50, kind: 'cross' });
  assert.deepEqual(change(state({ hurt: hurt(20) }), state()).aux!.H, { before: 20, after: 0, kind: 'sad' });
  const entry = line({ aux: { ...built.aux, H: { ...built.aux!.H, cause: CAUSE } } });
  assert.deepEqual((entry as { aux: { H: unknown } }).aux.H, { before: 60, after: 44, kind: 'sad' });
  assert.ok(!JSON.stringify(entry).includes(CAUSE));
  assert.deepEqual(readJournalLine(JSON.stringify(entry)), entry);
  const bad = line({ aux: { B: { before: 1, after: 1 }, H: { before: 1, after: 2, kind: CAUSE } } });
  assert.deepEqual((bad as { aux: unknown }).aux, { B: { before: 1, after: 1 } });
});

test('with the switch off, or with no hurt, the record is what it was', t => {
  const off = change(state({ hurt: hurt(60) }), state({ hurt: hurt(44) }));
  assert.deepEqual(Object.keys(off.aux!), ['B', 'M']);
  on(t);
  assert.deepEqual(Object.keys(change(state(), state()).aux!), ['B', 'M']);
});

const view = (held: boolean) => ({ characterId: 'gene', snapshot: { primary: 'calm', values: state().values, boredom: 0, longing: 0,
  ...(held ? { hurt: { kind: 'cross', depth: 47.26, minutes: 3, coaxed: 1, cause: CAUSE, felt: state().values } } : {}) } }) as unknown as MoodView;

test('the snapshot carries H and its kind from the published view, without the cause', () => {
  const now = moodNowFromView(view(true));
  assert.equal(now.H, 47.26); assert.equal(now.hurt, 'cross');
  assert.ok(!JSON.stringify(now).includes(CAUSE));
  assert.deepEqual(Object.keys(moodNowFromView(view(false))), ['values', 'label', 'B', 'M']);
  const entry = buildJournalEntry({ type: 'mood-snapshot', characterId: 'gene', when: 'tick', ...now }, AT)! as unknown as { H: number; hurt: string };
  assert.deepEqual([entry.H, entry.hurt], [47.3, 'cross']);
  assert.deepEqual(readJournalLine(JSON.stringify(entry)), entry);
});

test('a run of pats keeps H from its first before to its last after', () => {
  const inputs: JournalInput[] = [];
  let now = 0;
  const journal = new MoodJournal({ accepting: () => true, record: input => { inputs.push(input); } }, () => now);
  const pat = (aux: object) => journal.event({ characterId: 'gene', type: 'rua', reason: '你摸了摸头', before: state().values, after: state().values, labelBefore: 'calm', labelAfter: 'calm', aux });
  pat({ H: { before: 30, after: 9, kind: 'sad' } }); now += 1000; pat({});
  journal.flushTouch();
  assert.deepEqual((inputs.at(-1) as { aux?: { H?: unknown } }).aux?.H, { before: 30, after: 0, kind: 'sad' });
});
