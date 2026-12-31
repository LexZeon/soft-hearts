// I-317: random steps over the repeating reminders (stop, skip, change, move, take back, restart, a character deleted and restored); nothing is lost or doubled.
import test from 'node:test';
import assert from 'node:assert/strict';
import { byEarAnswered, byEarHear, byEarTurn, byEarUndo, disposeByEar, wireByEar } from '../electron/wiring/reminder-ear-wiring';
import { characterFilePorts } from '../electron/memory/recycle/character-files';
import { world, when } from './helpers/repeat-world';
import type { EarNote } from '../shared/foundation/reminder-ear-view';

const NAMES = ['吃药', '浇花', '喝水', '遛狗', '交租', '健身', '拖地', '喂鱼', '洗衣', '背词', '晒被', '取件'];
const settle = () => new Promise<void>(resolve => { let n = 0; const turn = (): void => { if (++n > 30) resolve(); else setImmediate(turn); }; turn(); });
function seeded(seed: number) { return () => (seed = (seed * 48271) % 2147483647) / 2147483647; }

test('random walk: ear stops/skips/changes/moves, undo, put-back, restart, character delete/restore', async t => {
  const problems = new Map<string, string>(), counts: Record<string, number> = {};
  for (let seed = 1; seed <= 10; seed++) {
    const rnd = seeded(seed * 104729), pick = <T>(a: readonly T[]) => a[Math.floor(rnd() * a.length)]!;
    const w = await world(t);
    let who = 'gene', answer: (p: string) => string = () => '{"do":[],"ask":null}', notes: EarNote[] = [], n = 0, asked = 0;
    const wire = () => wireByEar({ host: w.host, reminders: w.store, repeats: w.repeats, characterId: () => who, recording: () => true, danger: () => false, claude: () => true, chatBusy: () => false,
      onTurnsRemoved: () => {}, on: () => true, waitMs: 30_000, ask: async p => { asked++; return answer(p); } });
    wire();
    const say = async (text: string) => { const id = `t${seed}-${++n}`; byEarHear(id, text, undefined, null, note => notes.push(note)); await byEarTurn(id); byEarAnswered(id); await settle(); w.repeats.tick(w.now); };
    const op = (name: string, what: string, extra: object) => (p: string) => { const m = p.match(new RegExp(`(R\\d+)：[^\\n]*「${what}」`, 'u')); return JSON.stringify({ do: m ? [{ op: name, id: m[1], ...extra }] : [], ask: null }); };
    const snap = () => JSON.stringify([w.repeats.all().map(r => `${r.characterId} ${r.what} ${r.hour}:${r.minute} ${r.days.join('')}`).sort(), w.store.theUsers().map(i => `${i.characterId} ${i.what} ${when(i.dueAt)}`).sort()]);
    const bin = new Map<string, unknown>(), trail: string[] = [];
    const bad = (kind: string, detail: string) => { if (!problems.has(kind)) problems.set(kind, `seed ${seed} ${detail}\n  ${trail.slice(-8).join('\n  ')}`); };
    const ports = () => characterFilePorts(() => w.dir, () => ({ reminders: w.store.recyclable, reminderRepeats: w.repeats.recyclable }), { ids: () => [], persona: () => null }).reminders;
    let names = [...NAMES];
    for (let step = 0; step < 40; step++) {
      const kind = pick(['add', 'add', 'skip', 'stop', 'time', 'move', 'back', 'undo', 'pstop', 'prestore', 'hours', 'hours', 'restart', 'char', 'del', 'res']);
      const rules = w.repeats.all(), target = rules.length ? pick(rules) : null;
      trail.push(`${kind} ${target?.what ?? ''} as ${who} ${when(w.now)}`);
      const ids = () => w.repeats.all().map(r => r.id).sort().join();
      const before = snap(), idsBefore = ids(), noteCount = notes.length, askedBefore = asked;
      if (kind === 'add' && names.length && rules.length < 6) { const what = names.shift()!; w.repeats.add(who, { days: [0, 1, 2, 3, 4, 5, 6], hour: pick([8, 12, 20]), minute: 0, what, guessed: false, startTomorrow: false }, w.now); }
      else if (kind === 'skip' && target) { answer = op('skip', target.what, { for: 'today' }); await say(`今天不用提醒我${target.what}了`); }
      else if (kind === 'stop' && target) { answer = op('stop', target.what, { for: 'forever' }); await say(`${target.what}的提醒以后都不要了`); }
      else if (kind === 'time' && target) { const h = pick([9, 11, 21]); answer = op('change', target.what, { from: null, days: null, date: null, time: `${String(h).padStart(2, '0')}:30` }); await say(`${target.what}的提醒改到${h}点半`); }
      else if (kind === 'move' && target) { const d = new Date(w.now + 86_400_000), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; answer = op('change', target.what, { from: day, days: null, date: day, time: pick(['10:00', '22:00']) }); await say(`明天的${target.what}挪到十点`); }
      else if (kind === 'back') { answer = () => '{"do":[],"ask":null}'; await say('还是照常吧'); }
      else if (kind === 'undo') { const token = [...notes].reverse().find(x => x.undo)?.undo; if (token) byEarUndo(token); }
      else if (kind === 'pstop' && target) { const b = snap(); w.repeats.stop(target.id, w.now); if (rnd() < 0.6) { w.repeats.restore(target.id, w.now); w.repeats.tick(w.now); counts.pageBack = (counts.pageBack ?? 0) + 1; if (snap() !== b) bad('page stop then restore differs', `\n ${b}\n ${snap()}`); } }
      else if (kind === 'prestore') { for (const x of w.repeats.all()) void x; const gone = trail.filter(l => l.startsWith('pstop ')).at(-1); if (gone) { /* handled below */ } }
      else if (kind === 'hours') w.now += Math.floor(rnd() * 14 * 3_600_000);
      else if (kind === 'restart') { disposeByEar(); await w.restart(); wire(); notes = []; }
      else if (kind === 'char') who = who === 'gene' ? 'one' : 'gene';
      else if (kind === 'del' && !bin.has(who)) { const kept = await ports().capture(who); await ports().remove(who, kept); if (kept) bin.set(who, { kept, snap: before }); w.repeats.tick(w.now);
        if (w.repeats.all().some(r => r.characterId === who) || w.store.theUsers().some(i => i.characterId === who)) bad('delete left something', snap()); }
      else if (kind === 'res' && bin.size) { const [id, v] = [...bin][0]!; await ports().restore(id, (v as { kept: never }).kept); bin.delete(id); w.repeats.tick(w.now);
        const had = JSON.parse((v as { snap: string }).snap)[0].filter((x: string) => x.startsWith(id + ' ')), have = JSON.parse(snap())[0].filter((x: string) => x.startsWith(id + ' '));
        if (had.some((x: string) => !have.includes(x))) bad('restore of a character differs', `${had} / ${have}`); }
      if (['skip', 'stop', 'time', 'move'].includes(kind) && target) {
        counts[kind + (asked > askedBefore ? '' : ' not-asked')] = (counts[kind + (asked > askedBefore ? '' : ' not-asked')] ?? 0) + 1;
        const note = notes.length > noteCount ? notes.at(-1)! : null;
        // taken straight back, everything is as before
        if (note?.undo && rnd() < 0.4) {
          const how = rnd() < 0.5 && kind !== 'add' ? 'undo' : 'back';
          if (how === 'undo') byEarUndo(note.undo); else { answer = () => '{"do":[],"ask":null}'; await say('还是照常吧'); }
          w.repeats.tick(w.now); trail.push(`  taken back by ${how}`); counts['back ' + how] = (counts['back ' + how] ?? 0) + 1;
          if (snap() !== before) bad(`not as before after ${how} of ${kind}`, `\n ${before}\n ${snap()}`);
        }
      }
      if (['add', 'skip', 'time', 'move', 'hours', 'restart', 'char'].includes(kind) && trail.at(-1)?.startsWith('  taken') !== true) {
        const lost = idsBefore.split(',').filter(x => x && !ids().split(',').includes(x));
        if (lost.length) bad('lost rule on ' + kind, lost.join());
      }
      const said = w.speak(); for (const s of said) trail.push(`  SAID ${s} ${when(w.now)}`);
      if (new Set(said).size !== said.length) bad('said twice at once', said.join());
      w.repeats.tick(w.now);
      const all = w.repeats.all(), items = w.store.theUsers();
      for (const r of all) { const mine = items.filter(i => i.again && i.what === r.what && i.characterId === r.characterId); if (mine.length !== 1 || mine[0]!.id !== r.itemId) bad('rule without its one waiting time', `${r.what} ${mine.map(i => when(i.dueAt))} ${r.itemId}`); }
      for (const i of items) {
        if (i.again && !all.some(r => r.itemId === i.id)) bad('orphan occurrence', `${i.what} ${when(i.dueAt)}`);
        if (i.of) { const r = all.find(x => x.id === i.of!.rule); if (!r) bad('moved time of no rule', `${i.what} ${when(i.dueAt)}`);
          else { const next = items.find(x => x.id === r.itemId); if (next && new Date(next.dueAt).getDate() === Number(i.of.day.slice(8))) bad('moved day waits twice', `${i.what} of ${i.of.day} next ${when(next.dueAt)}`); } }
      }
      const moved = items.filter(i => i.of).map(i => `${i.of!.rule} ${i.of!.day}`); if (new Set(moved).size !== moved.length) bad('one day moved twice', moved.join());
    }
    disposeByEar(); await w.flush();
  }
  assert.deepEqual([...problems], []);
  assert.ok(Object.keys(counts).length > 5, 'the walk did something');
});
