// I-288 batch 3, the English words the batch took from Codex's T-684 and T-693 (checked again on this tree): what an English note tells the user to
// type must really match an entry; a count of one reads singular; the call's first-use fee notice and the journal's totals read as English.
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTestEntries } from '../electron/safety/test-commands/entries';
import { matchTestEntry } from '../electron/safety/test-commands/match';
import { CALL_FILLER_PAID_TEMPLATE, callFillerPaidNotice } from '../shared/voice/voice-call';
import { parseTestCommand } from '../shared/safety/test-command';
import { setUiLanguage, t } from '../shared/foundation/ui-language';
import { fakeTestDeps } from './helpers/test-command-fixtures';

const HAN = /[㐀-鿿]/u;
const english = <T>(run: () => T): T => { setUiLanguage('en'); try { return run(); } finally { setUiLanguage('zh-CN'); } };

test('English: the other two instruments an instrument-voice note suggests can be typed back and reach exactly those entries', async () => {
  setUiLanguage('en');
  try {
    const built = buildTestEntries(fakeTestDeps().deps);
    for (const id of ['INSTRUMENT.square', 'INSTRUMENT.ocarina', 'INSTRUMENT.hum']) {
      const entry = built.entries.find(item => item.id === id)!;
      const note = await entry.run({ note: () => {} });
      assert.ok(!HAN.test(note), note);
      const typed = [...note.matchAll(/“instrument voice ([a-z]+)”/gu)].map(match => `instrument voice ${match[1]}`);
      assert.equal(typed.length, 2, note);
      const reached = typed.map(phrase => {
        const command = parseTestCommand(`测试：${phrase}`); // the prefix the app asks for stays as it is; the note says to keep it
        assert.ok(command, phrase);
        const match = matchTestEntry(built.entries, command.body);
        assert.equal(match.kind, 'entry', phrase);
        return match.kind === 'entry' ? match.entry.id : '';
      });
      assert.deepEqual(reached.sort(), ['INSTRUMENT.hum', 'INSTRUMENT.ocarina', 'INSTRUMENT.square'].filter(other => other !== id), id);
    }
    // The square wave is also reached by its plain name, as the Chinese one is.
    for (const phrase of ['instrument voice', 'instrument voice square']) {
      const match = matchTestEntry(built.entries, phrase);
      assert.ok(match.kind === 'entry' && match.entry.id === 'INSTRUMENT.square', phrase);
    }
  } finally { setUiLanguage('zh-CN'); }
});

test('English: the call\'s first-use fee notice (before a paid voice makes her short sounds) is English for both services and says the count', () => {
  english(() => {
    for (const [provider, name] of [['fish', 'Drama 3 (Fish Audio)'], ['bailian', 'Bailian']] as const) {
      const filled = t(CALL_FILLER_PAID_TEMPLATE).replace('{0}', name).replace('{1}', '8');
      assert.ok(!HAN.test(filled), filled);
      assert.match(filled, new RegExp(`current ${name.replace(/[()]/g, '\\$&')} voice`, 'u'));
      assert.match(filled, /about 8 very short read-aloud call\(s\)/u);
    }
  });
  // Chinese is what it was, in the same words as before.
  assert.match(callFillerPaidNotice('bailian', 8), /约 8 次很短的朗读调用（会产生少量费用）/);
  assert.match(callFillerPaidNotice('fish', 3), /Drama 3（Fish Audio）现在的声音/);
});

test('English: the journal line of her day counts "world items" the same way for zero, one and two', () => {
  english(() => {
    for (const count of [0, 1, 2]) {
      const line = t('{0}（留下 {1} 条，没留 {2} 条，她的世界 {3} 项）').replace('{0}', 'Evening').replace('{1}', '4').replace('{2}', '2').replace('{3}', String(count));
      assert.ok(!HAN.test(line), line);
      assert.match(line, new RegExp(`world items: ${count}\\)`, 'u'));
      assert.ok(!/ 1 items/u.test(line));
    }
  });
});
