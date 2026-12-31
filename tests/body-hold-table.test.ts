// I-279 her body's table (shared/behaviors/body-hold/table.ts), one test per cell against a grid written out here by hand from the decisions
// (docs/claude/2026-12-05-body-hold-plan.md, the user's answers of 2026-12-05): a cell that changes has to change here too, on purpose.
// Then: several rows at once (the strongest wins), the ledger (begin / end / yield once / probes), its journal row and the window's rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BODY_COLUMN_KEYS, BODY_HOLDS, BODY_ROW_WHY, BODY_START_TABLE, BodyHoldLedger, bodyCell, bodyStart, bodyStartRowFrom, bodyStartWords, windowBodyRows, windowBodyStart,
  type BodyColumn, type BodyHoldRow, type BodySource, type BodyStart, type BodyStartRow, type BodyVerdict,
} from '../shared/actions';
import { speechBeatAvailabilityLine, speechBeatSituationOf, unavailableBeatWords } from '../shared/behaviors/speech-beats/availability';
import { closeNowOfBody } from '../electron/unbound/beat-situation';
import { buildJournalEntry, describeJournalEntry } from '../shared/memory/journal';
import { ENGLISH_JOURNAL_UI_COPY } from '../shared/foundation/ui-copy.journal.en';

// Columns, in this order:  walk.reply walk.own peek.user peek.own close.user close.reply close.own hands.user hands.own game.user give.own
const COLUMNS = ['walk.reply', 'walk.own', 'peek.user', 'peek.own', 'close.user', 'close.reply', 'close.own', 'hands.user', 'hands.own', 'game.user', 'give.own'] as const;
const V: Record<string, BodyVerdict> = { S: 'start', W: 'wait', Y: 'yield', R: 'refuse' };
const GRID: Record<BodyHoldRow, string> = {
  //            wr wo pu po cu cr co hu ho gu go
  sleep:        'R  R  R  R  R  R  R  R  R  R  R',
  pull:         'R  R  S  R  S  R  R  R  R  R  R',
  touch:        'S  S  S  S  S  S  S  R  R  S  S',
  'walk-own':   'Y  W  Y  Y  Y  Y  Y  W  R  Y  Y',
  'walk-reply': 'Y  W  Y  W  Y  Y  W  W  R  Y  R',
  peek:         'R  W  R  R  R  R  R  R  R  Y  R',
  close:        'R  W  R  R  R  R  R  R  R  Y  R',
  'hands-own':  'Y  W  Y  R  Y  Y  R  R  R  Y  R',
  hands:        'R  W  Y  R  Y  Y  R  R  R  Y  R',
  game:         'R  W  R  R  R  R  R  R  R  R  R',
  give:         'R  W  R  R  R  R  R  R  R  Y  R',
};
const expected = (row: BodyHoldRow, column: BodyColumn): BodyVerdict => V[GRID[row].split(/\s+/)[COLUMNS.indexOf(column as typeof COLUMNS[number])]];

test('the grid here covers exactly the table\'s rows and columns', () => {
  assert.deepEqual([...COLUMNS], [...BODY_COLUMN_KEYS]);
  assert.deepEqual(Object.keys(GRID), [...BODY_HOLDS]);
  for (const row of BODY_HOLDS) assert.equal(GRID[row].split(/\s+/).length, COLUMNS.length, row);
});

for (const row of BODY_HOLDS) {
  for (const column of COLUMNS) {
    const [start, source] = column.split('.') as [BodyStart, BodySource];
    test(`cell ${row} × ${column}: ${expected(row, column)}`, () => {
      assert.equal(BODY_START_TABLE[row][column], expected(row, column));
      const answer = bodyStart([row], start, source);
      assert.equal(answer.verdict, expected(row, column));
      assert.equal(answer.why, answer.verdict === 'start' ? null : BODY_ROW_WHY[row]);
      assert.deepEqual(answer.yielding, answer.verdict === 'yield' ? [row] : []);
    });
  }
}

test('the four decisions of 2026-12-05 read straight off the table', () => {
  assert.equal(bodyCell('hands-own', 'walk', 'reply'), 'yield', '1: her own reach out, her reply says come near: the hand goes back, she walks');
  assert.equal(bodyCell('walk-reply', 'hands', 'user'), 'wait', '2: walking, your mouse rests: she reaches once she stands');
  assert.equal(bodyCell('walk-own', 'hands', 'user'), 'wait');
  assert.equal(bodyCell('walk-reply', 'hands', 'own'), 'refuse', '3: walking, her own wish to reach: not this time');
  assert.equal(bodyCell('walk-own', 'hands', 'own'), 'refuse');
  assert.equal(bodyCell('hands', 'walk', 'own'), 'wait', '4: holding hands, her own walk: after the hands');
  assert.equal(bodyCell('hands-own', 'walk', 'own'), 'wait');
  // and what stayed as it was: a kiss / hug yields hands, a game and an offer do not, a pull or sleep stops everything new
  assert.equal(bodyCell('hands', 'close', 'reply'), 'yield'); assert.equal(bodyCell('game', 'close', 'reply'), 'refuse'); assert.equal(bodyCell('give', 'close', 'reply'), 'refuse');
  for (const column of COLUMNS) { const [s, src] = column.split('.') as [BodyStart, BodySource]; assert.equal(bodyCell('sleep', s, src), 'refuse'); }
  assert.equal(bodyCell('walk-own', 'game', 'reply'), 'refuse', 'a column that does not exist never starts');
});

test('several rows: refuse beats wait beats yield beats start; the reason is the first row in table order; only yielding rows are asked to give way', () => {
  assert.deepEqual(bodyStart([], 'walk', 'reply'), { verdict: 'start', why: null, yielding: [] });
  assert.deepEqual(bodyStart(['hands-own', 'touch'], 'walk', 'reply'), { verdict: 'yield', why: 'hands', yielding: ['hands-own'] });
  assert.equal(bodyStart(['hands-own', 'game'], 'walk', 'reply').verdict, 'refuse');
  assert.equal(bodyStart(['hands-own', 'game'], 'walk', 'reply').why, 'game');
  assert.deepEqual(bodyStart(['walk-reply', 'hands-own'], 'walk', 'own'), { verdict: 'wait', why: 'walking', yielding: [] });
  assert.deepEqual(bodyStart(['walk-own', 'hands-own'], 'close', 'reply'), { verdict: 'yield', why: 'walking', yielding: ['walk-own', 'hands-own'] });
});

test('ledger: begin / end; a probe read where it lives; claim asks a yielding holder once; one on its way back still holds the table but not `holds`', () => {
  const rows: BodyStartRow[] = [], body = new BodyHoldLedger({ journal: row => rows.push(row) });
  let asleep = false, yielded = 0, changes = 0;
  body.probe('sleep', () => asleep);
  body.onChange(() => { changes++; });
  body.begin({ id: 'h', kind: 'hands', source: 'own', yield: () => { yielded++; } });
  assert.deepEqual(body.rows(), ['hands-own']); assert.equal(changes, 1);
  assert.equal(body.claim('walk', 'reply').verdict, 'yield'); assert.equal(yielded, 1);
  assert.equal(body.claim('walk', 'reply').verdict, 'yield'); assert.equal(yielded, 1, 'never asked twice');
  assert.deepEqual(body.rows(), ['hands-own'], 'still on its way back: the walk waits for it');
  assert.equal(body.holds('hands'), false, 'but nothing reads it as "on" any more (you are no longer playing with her)');
  body.took('h'); assert.deepEqual(body.rows(), ['hands']);
  body.end('h'); assert.deepEqual(body.rows(), []); assert.equal(body.claim('walk', 'reply').verdict, 'start');
  asleep = true;
  assert.equal(body.claim('hands', 'own', true).verdict, 'refuse');
  assert.deepEqual(rows, [{ type: 'body-start', start: 'hands', source: 'own', verdict: 'refuse', why: 'asleep' }], 'one row, closed words; claim without `note` writes none');
  assert.equal(body.claim('hands', 'own').verdict, 'refuse'); assert.equal(rows.length, 1);
});

test('the journal row: built from closed words only, described in plain words', () => {
  const row = bodyStartRowFrom({ type: 'body-start', start: 'hands', source: 'own', verdict: 'refuse', why: 'walking' });
  assert.ok(row);
  assert.equal(bodyStartRowFrom({ type: 'body-start', start: 'hands', source: 'own', verdict: 'start', why: 'walking' }), null, 'a start that simply started is no row');
  assert.equal(bodyStartRowFrom({ type: 'body-start', start: 'fly', source: 'own', verdict: 'refuse', why: 'walking' }), null);
  assert.deepEqual(bodyStartRowFrom({ type: 'body-start', start: 'hands', source: 'own', verdict: 'refuse', why: 'walking', text: 'x' }),
    { start: 'hands', source: 'own', verdict: 'refuse', why: 'walking' }, 'nothing else rides along');
  const entry = buildJournalEntry({ type: 'body-start', characterId: 'gene', start: 'hands', source: 'own', verdict: 'refuse', why: 'walking' }, 1_000);
  assert.ok(entry, 'the journal takes it');
  const zh = (s: string, ...v: unknown[]) => v.reduce<string>((t, x, i) => t.replace(`{${i}}`, String(x)), s);
  const words = describeJournalEntry(entry!, zh);
  assert.match(words, /一个动作这次没有开始：伸手（她自己想的），这次不做：她在走/);
  const en = (s: string, ...v: unknown[]) => zh(ENGLISH_JOURNAL_UI_COPY[s] ?? s, ...v);
  assert.ok(describeJournalEntry(entry!, en).endsWith('Something of hers did not start this time: reaching for your hand (her own wish), not this time: she was walking'));
  assert.equal(bodyStartWords(row!, 'R', zh), 'R：伸手（她自己想的），这次不做：她在走');
});

test('her turn\'s word line in full-screen: a kiss / hug asks the table: her hand reach out no longer drops hug; a game does (with why)', () => {
  const base = { surface: 'full' as const, shown: true, view: null, inCall: false, card: null };
  const handOut = speechBeatSituationOf({ ...base, armsHeld: true, closeNow: closeNowOfBody(bodyStart(['hands-own'], 'close', 'reply')), closeByBody: true });
  assert.deepEqual(unavailableBeatWords(handOut), ['hand-cheek', 'v'], 'hug stays: her hand goes back first');
  const game = speechBeatSituationOf({ ...base, armsHeld: true, closeNow: closeNowOfBody(bodyStart(['game'], 'close', 'reply')), closeByBody: true });
  assert.deepEqual(unavailableBeatWords(game), ['hand-cheek', 'v', 'kiss', 'hug']);
  assert.match(speechBeatAvailabilityLine(game), /你们在玩，或你手里正拿着东西/);
  const window = speechBeatSituationOf({ ...base, surface: 'window', armsHeld: true, closeByBody: true });
  assert.ok(unavailableBeatWords(window).includes('hug'), 'the small window keeps its rule (no walk-up there)');
  assert.equal(closeNowOfBody(bodyStart(['pull'], 'close', 'reply')), 'pulled'); assert.equal(closeNowOfBody(bodyStart(['peek'], 'close', 'reply')), 'busy');
  assert.equal(closeNowOfBody(bodyStart(['walk-own'], 'close', 'reply')), null);
});

test('the small window asks the same table with what its page holds', () => {
  assert.deepEqual(windowBodyRows({ hand: true, game: true, pulled: true }), ['pull', 'hands', 'game']);
  assert.equal(windowBodyStart({ game: true }, 'hands', 'own').verdict, 'refuse');
  assert.equal(windowBodyStart({ give: true }, 'hands', 'own').verdict, 'refuse');
  assert.equal(windowBodyStart({}, 'hands', 'own').verdict, 'start');
  assert.equal(windowBodyStart({ hand: true }, 'close', 'reply').verdict, 'yield', 'an in-place kiss / hug: her hand goes back');
});
