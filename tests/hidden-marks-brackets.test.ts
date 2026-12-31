// Her hidden marks as she really writes them now and then: doubled brackets, full-width parentheses, the wrong closer, stars round them. Whatever the
// form, the mark is kept once and not one character of it, or of what stood round it, is shown, read aloud or archived; ordinary text stays as written.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SpeechBeatFilter, filterSpeechBeats } from '../shared/behaviors/speech-beats/choose';
import { KEPT_IN_MIND, markOnlyLine } from '../shared/behaviors/speech-beats/grey-line';
import { SpeechBeatsView } from '../src/brain/speech-beats-view';
import { parseReminderRequest } from '../shared/behaviors/moments/reminder-parse';

const byChar = (reply: string) => { const filter = new SpeechBeatFilter(); let shown = ''; for (const char of reply) shown += filter.push(char).text; shown += filter.end().text; return { shown, kept: filter.summary().alarms }; };
const FORMS = ['⟪#⟫', '⟦#⟧', '《#》', '【#】', '〖#〗', '[#]', '[[#]]', '【【#】】', '⟦⟦#⟧⟧', '⟪⟪#⟫⟫', '（#）', '（（#））', '(#)', '［#］', '「#」', '『#』', '〔#〕', '{#}', '｛#｝', '⟪#⟧', '⟪#》', '《#⟫', '**⟪#⟫**', '**[[#]]**', '`⟪#⟫`', '*（#）*', '__⟦#⟧__'];

test('any bracket she puts a mark in: out of her words whole, kept once; alone in a reply it leaves nothing', () => {
  for (const form of FORMS) for (const mark of ['quiet|end', 'signal|drop=3']) {
    const written = form.replace('#', mark);
    for (const [reply, left] of [[written, ''], [`好，${written}我在。`, '好，我在。'], [`${written}${written}`, '']] as const) {
      const whole = filterSpeechBeats(reply), piece = byChar(reply);
      assert.equal(whole.text, left, reply); assert.equal(piece.shown, left, `${reply}, one character at a time`);
      assert.deepEqual([...new Set(whole.alarms)], [mark], reply); assert.deepEqual(piece.kept, whole.alarms);
    }
  }
});

test('the wrong closer ends the mark, not the reply; one inside what she will say does not', () => {
  assert.deepEqual([filterSpeechBeats('好。⟪quiet|on⟧ 那我就在这儿。').text, filterSpeechBeats('好。⟪quiet|on⟧ 那我就在这儿。').alarms], ['好。 那我就在这儿。', ['quiet|on']]);
  assert.deepEqual(filterSpeechBeats('⟪alarm|in=20m|note=看⟦shy⟧《小王子》⟫好').alarms, ['alarm|in=20m|note=看⟦shy⟧《小王子》']);
});

test('what is no mark stays exactly as she wrote it, in any pieces', () => {
  for (const reply of ['（笑）好 (quite) 2*3*4=24 snake_case ```js``` **粗** `码`', '*笑* （note）「signal」 {a} **', '（qui', '「', '** （安静）**', '好**', '[[不是]] （（真的）） *_*', '**⟪quiet|on⟫好**'])
    { const left = reply.startsWith('**⟪') ? '**好**' : reply; assert.equal(filterSpeechBeats(reply).text, left); assert.equal(byChar(reply).shown, left); }
});

test('a reply of only a mark has one grey line: what she kept, in the place of the plain one', () => {
  const notes: string[] = [], view = new SpeechBeatsView({ now: () => 0, setTimer: () => 0, clearTimer: () => {}, pacing: () => 'shown', note: (_id, line) => { notes.push(line); } });
  const send = (id: string, speechBeats: object) => view.receive({ id, kind: 'chat', type: 'beats', text: '', speechBeats } as never);
  send('a', { final: { performanceOnly: true, line: markOnlyLine(['signal|when=tap3']), history: null } });
  assert.equal(view.performed('a'), KEPT_IN_MIND);
  send('a', { note: '（你们约好了一个暗号：敲三下）' });
  assert.equal(view.performed('a'), '（你们约好了一个暗号：敲三下）'); assert.deepEqual(notes, []);
  send('b', { final: { performanceOnly: false, line: '', history: '好' } }); send('b', { note: '（她记了件事）' });
  assert.deepEqual(notes, ['（她记了件事）'], 'under a reply with words it is a line of its own, as before');
});

test('"in two minutes" is your own reminder, whatever her own alarms would take', () => {
  const now = new Date(2026, 11, 24, 15, 0).getTime(), read = parseReminderRequest('过两分钟叫我一声', now);
  assert.ok(read?.kind === 'set' && read.dueAt === now + 120_000);
});
