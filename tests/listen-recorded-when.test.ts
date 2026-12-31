// Words belong to the moment they were recorded (docs/claude/2026-12-27-promises.md, second round): a meeting recognized late, or known to be one only
// seconds later, never reaches the disk, a note's request, a summary, her own lines or the recycle bin. No real sound; made-up sentences.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ListenTogetherCore } from '../electron/senses/listen-together/core';
import type { ListenKind, ListenKindView } from '../shared/senses/listen-kind';

const SEC = 1_000, EN = 'the third quarter budget will be cut by a fifth', JA = '来週の会議は中止になりました';
const SHOW = ['师傅，这块表还走吗，我爷爷留下来的', '走是走，就是每天慢三分钟，修不好了', '那三分钟去哪儿了，你告诉我好不好', '你爷爷当年也这么问我，一模一样的话'];

/** The real core with everything that leaves it collected. */
function world(light = false) {
  let clock = 2_000_000_000_000, view: ListenKindView | null = { kind: 'quiet', confidence: 1, since: 0, revision: 0 }, listening = true, id = 0;
  const out: string[] = [], notes: string[] = [], seen = new Set<string>();
  const emit = (text: string) => { if (light) for (const word of text.match(/MEETING-\d+|PLAYED-\d+/g) ?? []) seen.add(word); else out.push(text); };
  const core = new ListenTogetherCore({ kinds: { current: () => { if (!view) throw new Error('unreadable'); return view; } }, characterId: () => 'gene', listening: () => listening, now: () => clock,
    createId: () => `s${++id}`, save: async file => { emit(JSON.stringify(file)); },
    note: async request => { if (light) emit(request.text); else notes.push(request.text); return JSON.stringify({ what: '剧', gist: '修表的故事', mood: '', points: ['表慢'], mention: true, hook: '那块表' }); } });
  const poll = () => { emit(JSON.stringify([core.keptWords(), core.heardLately('gene'), core.rawCopy(), core.recycleCopy('gene')])); };
  return { core, out, notes, now: () => clock, poll,
    kind(kind: ListenKind, ago = 0) { view = { kind, confidence: 0.9, since: clock - ago, revision: (view ?? last).revision + 1 }; last = view; core.tick(); },
    unreadable(value: boolean) { if (value) view = null; else view = last; }, listening(value: boolean) { listening = value; },
    say(text: string, from: number, to = from) { core.accept({ at: clock - from, end: clock - to, text, language: 'zh' }); },
    async tick(seconds: number) { for (let i = 0; i < seconds; i++) { clock += SEC; core.tick(); poll(); } await core.flush(); for (let i = 0; i < 5; i++) await Promise.resolve(); await core.flush(); },
    left: () => [...out, ...notes, ...seen].join('\n') };
  // `last` is only ever read after kind() or unreadable() ran
}
let last: ListenKindView = { kind: 'quiet', confidence: 1, since: 0, revision: 0 };
const talksInto = async (w: ReturnType<typeof world>) => { for (const line of SHOW) { await w.tick(5); w.say(line, 3 * SEC, SEC); } };

test('recorded during a meeting and recognized after the show began again: not in the show', async () => {
  const w = world(); w.kind('show'); await talksInto(w); await w.tick(12);
  w.kind('talk'); await w.tick(20); w.kind('show'); await w.tick(6);
  w.say(EN, 20 * SEC, 15 * SEC); w.say(JA, 14 * SEC, 9 * SEC); // both spoken before the show came back
  await talksInto(w); await w.tick(60); w.kind('quiet'); await w.tick(700);
  assert.ok(w.left().includes(SHOW[0]!), 'the show is kept'); assert.ok(w.notes.length > 0, 'and noted');
  for (const line of [EN, JA]) assert.equal(w.left().includes(line), false, line);
});

test('a meeting is known to be one 8 seconds after it began: what was put into the show meanwhile comes out, and was nowhere yet', async () => {
  for (const kind of ['show', 'music'] as const) {
    const w = world(); w.kind(kind); await talksInto(w); await w.tick(20);
    await w.tick(4); w.say(EN, 3 * SEC, SEC); await w.tick(4); w.say(JA, 3 * SEC, SEC);
    w.kind('talk', 8 * SEC); await w.tick(30); w.kind('quiet'); await w.tick(700);
    assert.ok(w.left().includes(SHOW[0]!), kind);
    for (const line of [EN, JA]) assert.equal(w.left().includes(line), false, `${kind}: ${line}`);
    assert.equal(w.core.snapshot().segments.some(segment => segment.pieces.some(piece => piece.text === EN)), false, 'not in the show in memory either');
  }
});

test('the kind cannot be read: new words are undecided, not "still the show"', async () => {
  const w = world(); w.kind('show'); await talksInto(w); await w.tick(12);
  w.unreadable(true); await w.tick(5); w.say(EN, 3 * SEC, SEC); await w.tick(40);
  assert.equal(w.left().includes(EN), false);
  w.unreadable(false); w.kind('talk', 40 * SEC); await w.tick(60);
  assert.equal(w.left().includes(EN), false);
});

test('listening switched off, or the app closed, before a new kind could be known: the last seconds are not kept', async () => {
  const w = world(); w.kind('show'); await talksInto(w); await w.tick(12);
  await w.tick(4); w.say(EN, 3 * SEC, SEC); await w.tick(2);
  w.listening(false); await w.tick(30); w.listening(true); await w.tick(60);
  assert.ok(w.left().includes(SHOW[0]!)); assert.equal(w.left().includes(EN), false);
});

test('a song\'s last words are decided a few seconds after it ends: its note waits for them, and is written without them when they never are', async () => {
  for (const after of ['quiet', 'unsure'] as const) {
    const w = world(); w.kind('music'); await talksInto(w); await w.tick(70); w.say('最后一句歌词', 2 * SEC, SEC);
    w.kind(after); await w.tick(4); if (after === 'unsure') w.say('说不准的一句', 2 * SEC, SEC); await w.tick(3);
    assert.equal(w.notes.length, after === 'quiet' ? 1 : 0, after); // after a quiet nothing can be taken back any more
    await w.tick(after === 'quiet' ? 12 : 110);
    assert.equal(w.notes.length, 1, after); assert.ok(w.notes[0]!.includes('最后一句歌词'), after);
    assert.equal(w.left().includes('说不准的一句'), false);
  }
});

test('undecided for a moment, then talk: what was said in that moment is talk too, though the show was still open for it', async () => {
  const w = world(); w.kind('show'); await talksInto(w); await w.tick(12);
  w.kind('unsure'); await w.tick(6); w.say(EN, 3 * SEC, SEC); await w.tick(3); w.kind('talk'); await w.tick(60);
  assert.ok(w.left().includes(SHOW[0]!)); assert.equal(w.left().includes(EN), false);
});

test('the kind taken back over a whole viewing: its raw text and its note go', async () => {
  const w = world(); w.kind('show'); const from = w.now(); await talksInto(w); await w.tick(650); // the ten-minute note
  assert.equal(w.core.snapshot().notes.length, 1);
  w.kind('talk', w.now() - from); await w.tick(3);
  assert.deepEqual([w.core.snapshot().notes, w.core.snapshot().segments], [[], []]); assert.equal(w.out.at(-2)!.includes(SHOW[0]!), false);
});

/** A small seeded generator, so a failing run can be played again. */
function random(seed: number): () => number { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

test('400 evenings with the times shuffled: whatever the order, no sentence of a meeting leaves', async () => {
  let shows = 0, spoken = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const roll = random(seed), pick = <T>(items: readonly T[]) => items[Math.floor(roll() * items.length)]!, between = (a: number, b: number) => Math.floor(a + roll() * (b - a));
    const w = world(true), start = w.now();
    // What really plays, and when the producer knows it: 3 to 8 s late, dated back to the true start (sometimes a little before it), sometimes by way of "unsure".
    const phases: { kind: ListenKind; from: number; to: number; known: number; unsure: boolean }[] = [];
    for (let at = 5, before: ListenKind = 'quiet'; at < 260;) {
      const kind = pick((['show', 'talk', 'show', 'talk', 'music', 'quiet'] as const).filter(k => k !== before)), long = between(14, 70);
      phases.push({ kind, from: at, to: at + long, known: at + between(3, 9), unsure: roll() < 0.3 }); at += long; before = kind;
    }
    const lines: { text: string; from: number; to: number; comes: number }[] = [];
    for (const phase of phases) for (let at = phase.from; at < phase.to - 3;) {
      const long = between(1, Math.min(6, phase.to - at)), text = `${phase.kind === 'talk' ? 'MEETING' : 'PLAYED'}-${lines.length}-一句编出来的话`;
      if (phase.kind !== 'quiet') lines.push({ text, from: at, to: at + long, comes: at + long + (roll() < 0.3 ? between(5, 40) : between(0, 4)) }); at += long + between(0, 4);
    }
    let blind = 0, off = 0, offFrom = -1;
    const gaps: [number, number][] = [];
    for (let second = 1; second < 320; second++) {
      for (const phase of phases) {
        if (phase.unsure && second === phase.from + 2) w.kind('unsure', SEC);
        if (second === phase.known) w.kind(phase.kind, (second - phase.from + (roll() < 0.3 ? 1 : 0)) * SEC);
      }
      if (roll() < 0.01) blind = between(5, 40); w.unreadable(blind-- > 0);
      if (!off && roll() < 0.004) { off = between(3, 60); offFrom = second; } else if (off && --off === 0) gaps.push([offFrom, second]);
      w.listening(!off);
      if (roll() < 0.003) w.core.clearRaw();
      await w.tick(1);
      const now = (w.now() - start) / SEC;
      for (const line of lines) if (line.comes === now && !off && !gaps.some(([a, b]) => line.from < b && line.to > a)) { w.say(line.text, (now - line.from) * SEC, (now - line.to) * SEC); spoken++; w.poll(); }
    }
    w.unreadable(false); w.listening(true); await w.tick(30); await w.core.flush();
    const left = w.left();
    assert.equal(/MEETING-\d+/.exec(left)?.[0], undefined, `seed ${seed}`);
    if (left.includes('PLAYED-')) shows++;
  }
  assert.ok(shows > 300, `the shows are still kept (${shows} of 400)`); assert.ok(spoken > 10_000, String(spoken));
});

test('a song still open may yet be taken back: its words are not in her own line, nor in the recycle bin\'s copy; once it has ended they are', async () => {
  const w = world(); w.kind('music'); await talksInto(w); w.say(EN, 3 * SEC, SEC); await w.tick(40);
  assert.equal(w.left().includes(EN), false, 'kept words, her line, both copies for the bin, the file');
  assert.ok(w.core.recentHeard()?.includes(EN), 'the user\'s own question still finds it');
  w.kind('quiet'); await w.tick(20);
  for (const text of [w.core.rawCopy(), w.core.recycleCopy('gene'), w.core.keptWords(), w.core.heardLately('gene', 300 * SEC)]) assert.ok(JSON.stringify(text).includes(EN));
});
