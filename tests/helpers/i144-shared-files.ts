// The files that hold one character's part beside everybody else's (docs/claude/2026-12-24-delete-her-files.md): something of each given
// character in every one of them, in the shapes their stores write. Made-up data only. Used by the recycle-bin tests.
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { compileCharacterPersona, type CharacterCard } from '../../shared/cards';

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
// The keys as the app makes them (written out here, so a test on old code does not need the new module).
export const outageKeyOf = (card: CharacterCard) => sha(`soft-hearts-outage-lines/v1\n${compileCharacterPersona(card)}`).slice(0, 32);
export const moodKeyOf = (card: CharacterCard) => sha(`soft-hearts-mood-word-notes/v1\n${compileCharacterPersona(card)}`).slice(0, 32);
export const fillerFolderOf = (id: string) => sha(id).slice(0, 16);

export async function seedSharedFiles(directory: string, cards: readonly CharacterCard[]): Promise<void> {
  const put = async (rel: string, bytes: string | Buffer) => { const file = path.join(directory, ...rel.split('/')); await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, bytes); };
  const by = <T>(key: (card: CharacterCard) => string, value: (card: CharacterCard) => T) => Object.fromEntries(cards.map(card => [key(card), value(card)]));
  const id = (card: CharacterCard) => card.id;
  await put('outage-lines.json', JSON.stringify({ version: 1, cards: by(outageKeyOf, card => ({ at: 1, lines: { note: card.name + '：等一下' } })), attempts: [{ at: 1, key: 'other', ok: true }] }));
  await put('mood-word-notes.json', JSON.stringify({ version: 1, cards: by(moodKeyOf, card => ({ at: 2, notes: { note: card.name + '：这样说话' } })), tries: [] }));
  await put('her-life.json', JSON.stringify({ version: 1, characters: by(id, card => ({ record: { day: card.name }, log: [] })) }));
  await put('her-needs.json', JSON.stringify({ version: 1, characters: by(id, card => ({ counts: card.name })) }));
  await put('reaction-dispositions.json', JSON.stringify({ version: 1, characters: by(id, () => ({ warmth: 60 })) }));
  await put('secret-signals.json', JSON.stringify({ version: 1, characters: by(id, card => [{ id: `sig-${card.id}`, input: 'tap2', act: 'hush', feel: 'tired', means: '有点累', say: card.name + '收到', at: 5, used: 2, lastAt: 9 }]) }));
  await put('left-with-her.json', JSON.stringify({ version: 1, characters: by(id, card => ({ letters: [{ id: `left-${card.id}`, at: 5, text: `${card.id} 的信`, hers: true }], untold: [] })) }));
  await put('said-words.json', JSON.stringify({ version: 1, characters: by(id, card => [{ id: `said-${card.id}`, scope: 'a'.repeat(64), turn: 't1', from: 0, to: 4, of: 6, at: 5, kept: 6 }]) }));
  for (const name of ['language', 'body', 'visual']) await put(`personalize-${name}.json`,
    JSON.stringify({ version: 1, entries: cards.map(card => ({ characterId: card.id, revision: 1, profile: { about: card.name + name } })) }, null, 2));
  for (const card of cards) await put(`voice-call-fillers/${fillerFolderOf(card.id)}/voice1/hm.pcm`, Buffer.from(card.id.repeat(3)));
  await put('her-own-folders.json', JSON.stringify({ v: 1, allowAsk: true, chars: by(id, card => ({ state: 'none', offeredDay: card.name })) }));
  await put('her-folder.json', JSON.stringify({ v: 1, enabled: false, folder: null, real: null, manifest: { files: {}, backups: {}, actions: [] }, mentions: by(id, () => ({ hints: 1, done: false })) }));
  await put('reminders.json', JSON.stringify({ version: 1, items: cards.map(card => ({ id: `rem-${card.id}`, characterId: card.id, dueAt: 4e12, what: card.name + '交报告', guessed: false, createdAt: 5, state: 'due', tries: 0, nextTryAt: 4e12 })) }));
  for (const name of ['unbound-place', 'unbound-default-place']) await put(`${name}.json`, JSON.stringify({ version: 2, places: by(id, card => ({ x: card.name.length, at: 3 })) }, null, 2));
}
