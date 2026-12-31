// Evenings with everything shuffled together (docs/claude/2026-12-27-promises.md, third round, items 1 and 2): what plays is known late, sometimes very late;
// meanwhile notes and summaries are written, also a second summary from a first one, the user clears, deletes a note or her whole memory, and takes things
// back out of the bin. Once a sentence is known to be a meeting it is nowhere: not in a file, not in the bin, not in a note or a summary, not in what she
// says of her own, and no later request carries it. The shows are remembered all the same. Real stores in throw-away folders; made-up words; no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ListenTogether } from '../electron/senses/listen-together/host';
import { WatchTogether } from '../electron/senses/watch-notes/wiring';
import { WatchSession } from '../electron/senses/watch-notes/session';
import { MemoryRecycleBin } from '../electron/memory/memory-recycle-bin';
import { createRecycleHost, recycleRegistry, type RecycleStores } from '../electron/memory/recycle-wiring';
import { recycleCharacter, restoreCharacterEntry, type CharacterRecyclePorts } from '../electron/memory/recycle/character';
import { takeListenRaw } from '../electron/memory/recycle/items-wiring';
import { WATCH_TIMELINE_KNOBS } from '../shared/behaviors/watch-timeline/knobs';
import type { ListenKind, ListenKindView } from '../shared/senses/listen-kind';
import { wordsOnDisk } from './helpers/words-on-disk';

const SEC = 1_000, EVENINGS = 30, SECONDS = 640;
/** A small seeded generator, so a failing evening can be played again. */
function random(seed: number): () => number { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** The sentences a text came from, the newest first (as many as a note holds). */
const told = (text: string): string => [...new Set(text.match(/(?:MEETING|PLAYED)-\d+-/gu) ?? [])].sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1])).slice(0, 8).join(' ');

const KNOBS = { ...WATCH_TIMELINE_KNOBS, timeline: { ...WATCH_TIMELINE_KNOBS.timeline, compactAfterSeconds: 25, compactMinEntries: 3 },
  haiku: { ...WATCH_TIMELINE_KNOBS.haiku, framesPerHour: 3_600, summaryGapMinutes: 0 }, session: { ...WATCH_TIMELINE_KNOBS.session, compactCheckSeconds: 5 } };

async function evening(seed: number, tally: Record<string, number>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-listen-random-')), roll = random(seed), between = (a: number, b: number) => Math.floor(a + roll() * (b - a)), pick = <T>(items: readonly T[]) => items[Math.floor(roll() * items.length)]!;
  const start = 2_000_000_000_000; let clock = start, view: ListenKindView = { kind: 'quiet', confidence: 1, since: 0, revision: 0 }, picture = 0;
  const known = new Set<string>(), count = (what: string) => { tally[what] = (tally[what] ?? 0) + 1; };
  const lines: { word: string; from: number; to: number; comes: number; talk: number }[] = [];
  /** What is wrong with a text that leaves now: a meeting known by now. */
  const clean = (text: string, where: string) => { for (const word of text.match(/MEETING-\d+-/gu) ?? []) if (known.has(word)) assert.fail(`evening ${seed}, second ${(clock - start) / SEC}: ${word} ${where}`); };
  const bin = new MemoryRecycleBin(directory, () => clock); await bin.load();
  const conditions = () => ({ watch: true, screen: true }), waiting: { at: number; go: () => void }[] = [];
  const watch: WatchTogether = new WatchTogether({ directory, now: () => clock, characterId: () => 'gene', conditions, capture: async () => null, prepare: () => null, knobs: KNOBS, readListenNote: id => listen.core.readNote(id) });
  // The same session with the small model's answers made here: a summary tells every sentence it was given, and sometimes takes its time.
  const session = new WatchSession({ now: () => clock, characterId: () => 'gene', conditions, capture: async () => `data:${++picture}`, prepare: () => ({ thumb: new Uint8Array(576).fill((picture * 90) % 256), picture: 'data:image/jpeg;base64,AA' }),
    describe: async () => JSON.stringify({ description: `第 ${picture} 幅画面，街上的人来来往往`, keywords: [] }),
    summarize: (prompt, _system, signal) => { clean(prompt, 'was sent for a summary'); count('summary'); if (/MEETING/u.test(prompt)) count('of a meeting'); if (/概要 (?:PLAYED-\d+- )*MEETING/u.test(prompt)) count('from a summary of a meeting');
      const answer = JSON.stringify({ summary: `车站的概要 ${told(prompt)}`, keywords: [{ term: '车站', kind: 'person', weight: 0.9, aliases: [] }] });
      // One made from an earlier summary of a meeting often ends just after that is known: the worst moment for it.
      const talk = lines.find(line => line.word === /概要 (?:PLAYED-\d+- )*(MEETING-\d+-)/u.exec(prompt)?.[1])?.talk, late = talk && roll() < 0.7 ? start + (talk + 2) * SEC : 0;
      if (late > clock && late - clock < 60 * SEC) return new Promise((resolve, reject) => { waiting.push({ at: late, go: () => resolve(answer) }); signal.addEventListener('abort', () => reject(new Error('stopped'))); });
      return roll() < 0.6 ? new Promise((resolve, reject) => { waiting.push({ at: clock + between(3, 40) * SEC, go: () => resolve(answer) }); signal.addEventListener('abort', () => reject(new Error('stopped'))); }) : Promise.resolve(answer); },
    notes: watch.notes, screenshots: watch.screenshots, knobs: KNOBS, kept: (character, note) => watch.texts.added(character, note), keptWords: () => listen.core.keptWords() });
  (watch as unknown as { session: WatchSession }).session = session;
  const listen: ListenTogether = new ListenTogether({ directory, now: () => clock, kinds: { current: () => view }, characterId: () => 'gene', listening: () => true, nowPlaying: false, ports: watch.listenPorts(),
    quick: async prompt => { clean(prompt, 'was sent for a note'); count('note'); return JSON.stringify({ what: '剧', gist: `怀表的笔记 ${told(prompt)}`.slice(0, 118), mood: '', points: ['一点'], mention: true, hook: '', keywords: [{ term: '怀表', kind: 'person', weight: 0.9, aliases: [] }] }); } });
  await listen.load();
  const stores = { bin, listen, watch, keywords: watch.keywords, profileDirectory: directory } as unknown as RecycleStores;
  const host = createRecycleHost({ bin, stores: () => stores, currentScope: () => ({ characterId: 'gene', providerScope: 'claude' }), characterName: () => '小桃', providerScopes: () => ['claude'], cardExists: () => true,
    restoreMemoryPart: () => Promise.reject(new Error('not in this test')), change: (_kind, _id, change) => change() });
  const all = recycleRegistry(stores), rows = ['listen-together', 'watch-notes', 'memory-keywords', 'recycle-bin'] as const;
  const ports = { bin, registry: Object.fromEntries(rows.map(id => [id, all[id]])), providerScopes: () => ['claude'], removeCard: async () => {}, cardExists: () => true } as unknown as CharacterRecyclePorts;
  const settle = async () => {
    for (const one of waiting.splice(0)) if (one.at <= clock) one.go(); else waiting.push(one);
    // Every picture and every quick answer is done; a summary that takes its time waits for the clock.
    do await new Promise(resolve => setImmediate(resolve)); while (session.planning.running && !waiting.length);
    await listen.core.settled();
  };
  const look = async () => { await settle(); await listen.core.flush(); await watch.notes.list('gene');
    // The bin cleans its entries by itself, in its own time: it is not asked here.
    for (let tries = 0; ; tries++) { try { clean(await wordsOnDisk(directory), 'is on the disk'); return; } catch (error) { if (tries >= 40) throw error; await new Promise(resolve => setTimeout(resolve, 10)); } }
  };
  const act = async () => {
    const what = roll(), entries = bin.summaries(), notes = listen.view().notes;
    if (what < 0.3) { await host.recycled(() => takeListenRaw(stores, 'gene'), () => listen.clearRawSaved()); count('cleared'); }
    else if (what < 0.55 && notes.length) { await host.deleteListenNote(pick(notes as { id: string }[]).id); count('note deleted'); }
    else if (what < 0.62) { assert.deepEqual((await recycleCharacter('gene', '小桃', true, ports)).failed, []); count('she deleted'); }
    else if (entries.length) { const one = pick(entries); if (one.part === 'character') assert.deepEqual((await restoreCharacterEntry(one.id, ports)).failed, []); else await host.restore(one.id); count('restored'); }
  };
  try {
    // What really plays, and when the producer knows it: mostly 3 to 8 s late, sometimes much later, dated back to the true start; sometimes "unsure" before.
    const phases: { kind: ListenKind; from: number; to: number; known: number; unsure: boolean }[] = [];
    for (let at = 3, before: ListenKind = 'quiet'; at < SECONDS - 60;) {
      const kind = pick((['show', 'show', 'show', 'talk', 'talk', 'talk', 'music', 'quiet'] as const).filter(k => k !== before)), long = kind === 'talk' ? between(30, 200) : between(14, 110);
      phases.push({ kind, from: at, to: at + long, known: at + (roll() < (kind === 'talk' ? 0.75 : 0.2) ? between(Math.floor(long * 0.6), long) : between(3, 9)), unsure: roll() < 0.15 }); at += long; before = kind;
    }
    for (const phase of phases) for (let at = phase.from; at < phase.to - 3;) {
      const long = between(1, Math.min(6, phase.to - at));
      if (phase.kind !== 'quiet') { const word = `${phase.kind === 'talk' ? 'MEETING' : 'PLAYED'}-${lines.length}-`; lines.push({ word, from: at, to: at + long, comes: at + long + between(0, roll() < 0.2 ? 12 : 3), talk: phase.kind === 'talk' ? phase.known : Infinity }); }
      at += long + between(0, 5);
    }
    for (let second = 1; second < SECONDS; second++) {
      clock += SEC; let news = false;
      for (const phase of phases) {
        if (phase.unsure && second === phase.from + 2) view = { kind: 'unsure', confidence: 0.9, since: clock - SEC, revision: view.revision + 1 };
        if (second === phase.known) { view = { kind: phase.kind, confidence: 0.9, since: clock - (second - phase.from) * SEC, revision: view.revision + 1 }; news = true; }
      }
      listen.core.tick();
      if (news) for (const line of lines) if (line.talk <= second) known.add(line.word);
      for (const line of lines) if (line.comes === second) { listen.core.accept({ at: clock - (second - line.from) * SEC, end: clock - (second - line.to) * SEC, text: `${line.word}一句编出来的话`, language: 'zh' }); count('spoken'); }
      if (second % 5 === 0) await session.tick();
      if (second % 5 === 0 || news) await settle();
      if (roll() < 0.012) { await act(); await settle(); }
      clean(JSON.stringify([listen.core.keptWords(), listen.core.heardLately('gene'), listen.core.rawCopy()]), 'is among what is kept');
      // Her turn: what she recalls of her notes. (The user's own question about what was just said may bring talk, that is another matter.)
      if (second % 5 === 0) { const says = watch.listenPorts().recall!('那块怀表和车站呢', 'gene')?.text ?? ''; clean(says, 'is in her turn'); if (says) count('recalled'); }
      if (news || second % 25 === 0) await look();
    }
    for (const one of waiting) one.at = 0;
    await look(); clean(JSON.stringify(await watch.notes.list('gene')), 'is in her watch notes');
    for (const one of bin.summaries()) if (one.part !== 'character') await host.restore(one.id).catch(() => undefined);
    await look();
    if ((await wordsOnDisk(directory)).includes('PLAYED-')) count('show remembered');
  } finally { for (const one of waiting) one.go(); session.dispose(); await listen.dispose(); await watch.dispose(); await bin.purge(); await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); }
}

test(`${EVENINGS} evenings with everything shuffled: once a sentence is known to be a meeting it is nowhere, and the shows are remembered`, async t => {
  const tally: Record<string, number> = {};
  let seed = 0; // most of an evening waits for the disk: a few run beside each other
  await Promise.all(Array.from({ length: 6 }, async () => { while (seed < EVENINGS) await evening(++seed, tally); }));
  t.diagnostic(JSON.stringify(tally));
  assert.ok(tally['show remembered']! > EVENINGS * 0.8, `the shows are still kept: ${tally['show remembered']}`);
  for (const what of ['summary', 'from a summary of a meeting', 'note', 'cleared', 'note deleted', 'she deleted', 'restored', 'recalled']) assert.ok((tally[what] ?? 0) >= 3, `${what}: ${tally[what] ?? 0}`);
});
