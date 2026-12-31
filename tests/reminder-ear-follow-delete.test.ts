// I-317: deleting the first of two asked turns takes its words with it (independent check).
import test from 'node:test';
import assert from 'node:assert/strict';
import { byEarAnswered, byEarHear, byEarTurn, disposeByEar, wireByEar } from '../electron/wiring/reminder-ear-wiring';
import { world } from './helpers/repeat-world';
const settle = () => new Promise<void>(resolve => { let n = 0; const turn = (): void => { if (++n > 30) resolve(); else setImmediate(turn); }; turn(); });

test('F13 asked twice, then the first turn is deleted: its words are not sent again', async t => {
  const w = await world(t);
  const sent: string[] = []; let removed: (ids: ReadonlySet<string>) => void = () => {};
  wireByEar({ host: w.host, reminders: w.store, repeats: w.repeats, characterId: () => 'gene', recording: () => true, danger: () => false, claude: () => true, chatBusy: () => false,
    onTurnsRemoved: l => { removed = l; }, on: () => true, waitMs: 30_000, ask: async p => { sent.push(p); return JSON.stringify({ do: [], ask: '没说几点' }); } });
  t.after(() => disposeByEar());
  const say = async (id: string, text: string) => { byEarHear(id, text, undefined, null, () => {}); await byEarTurn(id); byEarAnswered(id); await settle(); };
  await say('a', '明天提醒我交离婚材料'); await say('b', '早上');
  removed(new Set(['a']));
  await say('c', '八点');
  assert.doesNotMatch(sent.slice(2).join('\n'), /离婚材料/u);
});
