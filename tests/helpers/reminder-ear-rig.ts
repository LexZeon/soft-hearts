import { byEarAnswered, byEarDeaf, byEarHear, byEarTurn, disposeByEar, wireByEar } from '../../electron/wiring/reminder-ear-wiring';
import { orUnheard } from '../../electron/initiative/moments/by-ear/words';
import { world } from './repeat-world';
import type { EarNote } from '../../shared/foundation/reminder-ear-view';

/** What the model answers. A stop says "for good" and a skip "today" unless the op says otherwise. */
export const json = (...ops: unknown[]) => JSON.stringify({ do: ops.map(op => { const one = op as { op: string }; return one.op === 'stop' ? { for: 'forever', ...one } : one.op === 'skip' ? { for: 'today', ...one } : one; }), ask: null });
export async function rig(t: import('node:test').TestContext) {
  const w = await world(t);
  const s = { on: true, recording: true, danger: false, claude: true, character: 'gene', alarms: false, asked: [] as string[], answers: [] as (string | (() => Promise<string>))[], notes: [] as EarNote[], waitMs: 30_000, n: 0 };
  wireByEar({ host: w.host, reminders: w.store, repeats: w.repeats, characterId: () => s.character, recording: () => s.recording, danger: () => s.danger, claude: () => s.claude, chatBusy: () => false,
    onTurnsRemoved: () => {}, on: () => s.on, herAlarms: () => s.alarms, get waitMs() { return s.waitMs; },
    ask: async p => { s.asked.push(p); const a = s.answers.shift() ?? json(); return typeof a === 'string' ? a : a(); } });
  t.after(() => disposeByEar());
  /** One typed turn as the app does it: the ear first, else the computer's own reading (initiative-moments-wiring momentsChatTurn). */
  const say = async (text: string, answer?: string, pasted?: Parameters<typeof byEarHear>[2]) => {
    if (answer) s.answers.push(answer);
    const id = `t${++s.n}`; byEarHear(id, text, pasted, null, note => s.notes.push(note));
    const ear = await byEarTurn(id), line = orUnheard(ear?.line ?? w.host.chatTurn(text), '', ear?.unheard) || byEarDeaf(text); byEarAnswered(id); w.repeats.tick(w.now);
    return line;
  };
  return Object.assign(w, { s, say });
}
