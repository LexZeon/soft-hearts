// I-144 删角色先进回收站. Deleting a character makes one bin
// entry: her card with its model binding, reaction settings and picture, and, when "同时删除她的记忆" was ticked, every row of the data map
// the bin keeps (electron/foundation/data-map.ts recycle: 'take'), her own earlier bin entries included. Everything is captured first, the
// entry is written, and only then is anything removed: a capture that fails, or an entry that cannot be written, deletes nothing.
// What is saved to one of those rows meanwhile (she is still closing the conversation, a note is being written) goes into the entry before the row goes, in
// one step of its store (one-step.ts takeKept; C-517, 2026-12-11).
// Finding her back puts every row back as it was, under the same id; she does not become the current character.
// No Electron import: tests drive it with real stores.
import type { MemoryScope } from '../../../shared/memory/memory';
import { DATA_MAP, dataStore, recycleIds, type RecycleId } from '../../foundation/data-map';
import type { MemoryRecycleBin, RecycleSummaryView } from '../memory-recycle-bin';
import type { RecyclePort, RecycleRegistry } from './ports';
import { HEARD_ROWS } from './listen-taken';
import { putKept, sameHeld, takeKept, type KeptCopy } from './one-step';
import { NotOpened, sameData } from './safe-steps';

/** The rows that go with the card whether or not the box is ticked (data map characterForget 'with-card'). */
export const CARD_ROWS: readonly RecycleId[] = DATA_MAP.filter(row => row.characterForget === 'with-card' && row.recycle === 'take').map(row => row.id as RecycleId);
/** Removed by the host's own card removal (the card and its reaction settings go together, electron/cards/character-response.ts). */
const REMOVED_WITH_CARD: readonly RecycleId[] = ['character-cards', 'character-response'];
/** Rebuilt from the others when they come back, so they go back last; and the bin's own earlier entries last of all. */
const RESTORED_LAST: readonly RecycleId[] = ['memory-keywords', 'memory-vectors', 'recycle-bin'];

/**
 * Restore order: the card first (the rest may check she exists), then the index of her connections, then the table's order, then what is
 * worked out from the rest. Removal runs the other way round (the card first: it is the one step that may refuse, the last card).
 */
export function restoreOrder(ids: readonly RecycleId[] = recycleIds()): RecycleId[] {
  const first: RecycleId[] = [...CARD_ROWS, 'memory-scopes'];
  return [...first.filter(id => ids.includes(id)), ...ids.filter(id => !first.includes(id) && !RESTORED_LAST.includes(id)), ...RESTORED_LAST.filter(id => ids.includes(id))];
}
export function removeOrder(ids: readonly RecycleId[] = recycleIds()): RecycleId[] { return [...restoreOrder(ids)].reverse().sort((a, b) => Number(CARD_ROWS.includes(b)) - Number(CARD_ROWS.includes(a))); }

/** One row's capture: per character, or per connection scope. */
export type CapturedRow = { per: 'character'; value: unknown } | { per: 'scope'; values: Record<string, unknown> };
/**
 * What an entry is marked with. ddc3ef8c7 and earlier wrote 'character', skip the rows they do not know and then delete the entry, so after
 * a step back they would put part of her back and throw the rest away. They refuse this mark and keep the entry (2026-12-25).
 */
const WHOLE = 'character-whole';
export interface CharacterEntryData {
  /** 'character': written by ddc3ef8c7 or earlier. */
  kind: typeof WHOLE | 'character';
  characterId: string;
  /** The box was ticked: her memories are in here too. */
  memories: boolean;
  rows: Partial<Record<RecycleId, CapturedRow>>;
}

export interface CharacterRecyclePorts {
  bin: MemoryRecycleBin;
  registry: RecycleRegistry;
  /** Every connection she may have memories under (characterProviderScopes). */
  providerScopes(characterId: string): string[];
  /** The host removes the card (and its reaction settings); it may refuse (the last card). */
  removeCard(characterId: string): Promise<void>;
  /** Whether a card with this id exists now. */
  cardExists(characterId: string): boolean;
}

export interface CharacterRecycleOutcome { entry: RecycleSummaryView; failed: RecycleId[] }
export interface CharacterRestoreOutcome { restored: RecycleSummaryView; failed: RecycleId[]; replaced: RecycleSummaryView | null }

const label = (id: RecycleId) => dataStore(id).label;

/** T-307 (2026-11-26): the data map's names for the rows that did not come back, once each, in the order given; the windows word them in their own language. */
export const recycleRowLabels = (ids: readonly string[]): string[] => [...new Set(ids.map(id => DATA_MAP.find(row => row.id === id)?.label ?? '').filter(Boolean))];

async function captureRows(characterId: string, ids: readonly RecycleId[], ports: Pick<CharacterRecyclePorts, 'registry' | 'providerScopes'>, strict: boolean, notOpened?: RecycleId[], finding = false):
  Promise<Partial<Record<RecycleId, CapturedRow>>> {
  const rows: Partial<Record<RecycleId, CapturedRow>> = {};
  const scopes = ports.providerScopes(characterId);
  for (const id of ids) {
    const port = ports.registry[id];
    if (!port) continue;
    try {
      if (port.per === 'character') {
        const value = await port.capture(characterId);
        if (value !== null && value !== undefined) rows[id] = { per: 'character', value };
      } else {
        const values: Record<string, unknown> = {};
        for (const providerScope of scopes) {
          const value = await port.capture({ characterId, providerScope });
          if (value !== null && value !== undefined) values[providerScope] = value;
        }
        if (Object.keys(values).length) rows[id] = { per: 'scope', values };
      }
    } catch (error) {
      if (notOpened && error instanceof NotOpened) notOpened.push(id);
      else if (strict) throw new Error(finding ? `「${label(id)}」的文件现在读写不了（可能被别的程序占着），这次没有放回去。回收站里还留着这一项，过一会儿再试。`
        : `「${label(id)}」没能收进回收站，所以什么都没删。文件可能被别的程序占着，过一会儿再试。`, { cause: error });
    }
  }
  return rows;
}

/** A row's port for either kind of target (its own `per` says which one it takes). */
type AnyPort = Parameters<typeof takeKept<MemoryScope | string>>[0];

async function eachTarget(port: RecyclePort, characterId: string, row: CapturedRow, run: (port: AnyPort, target: MemoryScope | string, captured: unknown) => Promise<boolean>): Promise<boolean> {
  let all = true;
  if (port.per === 'character' && row.per === 'character') return run(port as AnyPort, characterId, row.value);
  if (port.per === 'scope' && row.per === 'scope') {
    for (const [providerScope, value] of Object.entries(row.values)) if (!await run(port as AnyPort, { characterId, providerScope }, value)) all = false;
    return all;
  }
  throw new Error('回收站里这一项的数据不完整，原文件已保留。');
}

type RowTarget = MemoryScope | string;
const heldIn = (row: CapturedRow | undefined, target: RowTarget): unknown =>
  row?.per === 'character' ? row.value : row?.per === 'scope' && typeof target !== 'string' ? row.values[target.providerScope] ?? null : null;
const heldWith = (row: CapturedRow | undefined, target: RowTarget, value: unknown): CapturedRow =>
  typeof target === 'string' ? { per: 'character', value } : { per: 'scope', values: { ...(row?.per === 'scope' ? row.values : {}), [target.providerScope]: value } };

/**
 * The one entry a deletion (or a finding back, for what it replaces) keeps her rows in. When something newer turns up in a row before it goes, the whole is
 * put in again with that in it, and only then is the earlier entry taken out: at every moment the bin has what is about to go.
 */
class KeptRows {
  entry: RecycleSummaryView | null = null;
  /** What went by itself since (her own deletion of it): nothing is expected there, and the entry keeps the copy it has. */
  private readonly gone = new Set<string>();
  constructor(public rows: CharacterEntryData['rows'], private readonly write: (rows: CharacterEntryData['rows']) => Promise<RecycleSummaryView>, private readonly discard: (id: string) => Promise<void>) {}
  async keep(rows = this.rows): Promise<RecycleSummaryView> {
    const before = this.entry;
    this.entry = await this.write(rows);
    this.rows = rows; // only once it is in the bin
    if (before) await this.discard(before.id).catch(() => { /* one copy too many is safe */ });
    return this.entry;
  }
  of(id: RecycleId, target: RowTarget): KeptCopy {
    const key = `${id}|${typeof target === 'string' ? '' : target.providerScope}`;
    return { copy: () => this.gone.has(key) ? null : heldIn(this.rows[id], target), keepAgain: async now => {
      if (now === null || now === undefined) { this.gone.add(key); return; }
      await this.keep({ ...this.rows, [id]: heldWith(this.rows[id], target, now) });
      this.gone.delete(key);
    } };
  }
}

/**
 * Deletes a character through the bin. `forgetMemories`: the box "同时删除她的记忆" (her memories go into the same entry; unticked they stay
 * where they are). Throws, deleting nothing, when a part cannot be captured, the entry cannot be written, or the card cannot be removed.
 * `failed`: parts that were captured but could not be removed afterwards (they stay where they were, and their copy is in the entry).
 */
export async function recycleCharacter(characterId: string, characterName: string, forgetMemories: boolean, ports: CharacterRecyclePorts): Promise<CharacterRecycleOutcome> {
  if (!ports.bin.ready) throw new Error('回收站还没准备好，什么都没删，稍后再试。');
  const ids = forgetMemories ? recycleIds() : CARD_ROWS;
  for (const id of ids) { const port = ports.registry[id]; if (port?.per === 'character') await port.ready?.(characterId); } // before anything: what cannot be opened stops it all
  if (forgetMemories) await ports.bin.purge().catch(() => 0); // an entry of hers whose time is over ends while what it finishes (the moving memory's list) is still here: rawEntries does not carry it
  const rows = await captureRows(characterId, ids, ports, true);
  const data: CharacterEntryData = { kind: WHOLE, characterId, memories: forgetMemories, rows };
  const kept = new KeptRows(rows, now => ports.bin.put({ characterId, characterName, part: 'character', count: Object.keys(now).length, memories: forgetMemories,
    label: forgetMemories ? '角色卡和她的全部记忆' : '角色卡和模型关联' }, { ...data, rows: now }), id => ports.bin.discard(id));
  const entry = await kept.keep();
  try { await ports.removeCard(characterId); }
  catch (error) {
    // The card can already be gone when saving the switch fails. Its entry is now the only way back.
    if (!ports.cardExists(characterId)) throw new Error('角色卡已放进回收站，但没能完成切换。她的记忆还留在原处。', { cause: error });
    await ports.bin.discard(entry.id).catch(() => { /* Cleared at the bin's next load. */ });
    throw error;
  }
  const failed: RecycleId[] = [];
  for (const id of removeOrder(ids)) {
    if (REMOVED_WITH_CARD.includes(id)) continue;
    const port = ports.registry[id];
    if (!port) continue;
    try {
      // A row that was empty then may have something now: it goes the same way, into the entry first.
      const row = rows[id] ?? (id === 'recycle-bin' ? undefined : (await captureRows(characterId, [id], ports, true))[id]);
      if (!row) { if (port.per === 'character') await port.drop?.(characterId); continue; }
      if (!await eachTarget(port, characterId, row, (one, target) => takeKept(one, target, kept.of(id, target)))) failed.push(id);
    } catch { failed.push(id); }
  }
  return { entry: kept.entry ?? entry, failed };
}

/**
 * T-307 (Codex, checked on main 2026-11-26): whether what a store holds now for one row is what the entry kept, i.e. it is back. The bin's
 * own earlier entries are back when every kept one is there (the entry being restored, and any new one, sit beside them; one that ended
 * meanwhile: the port's isBack). Where hers stand in a file shared with the others is not asked: what the others lost while she was in the bin moves the places.
 */
export function rowIsBack(id: RecycleId, now: CapturedRow | undefined, kept: CapturedRow): boolean {
  if (!now) return false;
  if (id === 'recycle-bin' && now.per === 'character' && kept.per === 'character') {
    const there = (now.value as { entries?: unknown[] } | null)?.entries, wanted = (kept.value as { entries?: unknown[] } | null)?.entries;
    return Array.isArray(there) && Array.isArray(wanted) && wanted.every(entry => there.some(item => sameData(item, entry)));
  }
  return sameHeld(now, kept);
}

/** A row as captureRows writes it: nothing in it is empty (a row she had nothing in is not written down at all). */
const wholeRow = (row: CapturedRow | null | undefined): boolean => row?.per === 'character' ? row.value !== null && row.value !== undefined
  : row?.per === 'scope' && !!row.values && typeof row.values === 'object' && Object.values(row.values).every(value => value !== null && value !== undefined);

/**
 * Puts a character entry back. Anything of hers that appeared since (it should not: her id was gone) goes into a new entry first, so
 * nothing is lost. The entry leaves the bin only when every part is back and reads back as kept; otherwise it stays, `failed` names what
 * is missing, and finding back again finishes it (T-307: an earlier try that stopped part-way is picked up row by row, never assumed).
 */
export async function restoreCharacterEntry(entryId: unknown, ports: CharacterRecyclePorts): Promise<CharacterRestoreOutcome> {
  const { summary, data } = await ports.bin.read(entryId);
  const value = data as CharacterEntryData | null;
  if (!value || (value.kind !== WHOLE && value.kind !== 'character') || value.characterId !== summary.characterId || !value.rows || typeof value.rows !== 'object')
    throw new Error('回收站里这一项的数据不完整，原文件已保留。');
  const characterId = summary.characterId;
  const known = new Set<string>(recycleIds());
  const ids = (Object.keys(value.rows) as RecycleId[]).filter(id => known.has(id));
  // A row of a later version cannot be put back here, and the entry would leave the bin with it: refused whole.
  if (ids.length !== Object.keys(value.rows).length || !ids.every(id => wholeRow(value.rows[id]))) throw new Error('回收站里这一项的数据不完整，原文件已保留。');
  // What the entry holds, without what turned out meanwhile to be somebody just talking (the store leaves that out itself). Nothing left of a row: nothing to put back.
  const wanted = (id: RecycleId): CapturedRow | undefined => HEARD_ROWS.includes(id) ? ports.bin.asKnown('character', value).rows[id] : value.rows[id];
  // No room for her card: said before anything is written. Put back without it, the rest would be files of a character who is nowhere, which
  // 「永久删除」 of this entry does not reach (docs/claude/2026-12-25-night-bin.md).
  if (ids.includes('character-cards') && !ports.cardExists(characterId)) ports.registry['character-cards']?.room?.();
  // What every row holds now (a read that fails changes nothing). A row that already reads as kept is back (an earlier try put it back).
  // One whose file cannot be opened is named as missing and waits for the next try: what it has now is not known, so nothing is put over it.
  const notOpened: RecycleId[] = [], now = await captureRows(characterId, ids, ports, true, notOpened, true);
  // Her card, its reaction settings and its picture can be changed by the user once the card is back: a card row that holds something
  // while the card is there is theirs now and stays. One that holds nothing (an earlier try stopped before it) is put back.
  const cardThere = ports.cardExists(characterId);
  const isBack = async (id: RecycleId, held: CapturedRow | undefined) => {
    const port = ports.registry[id], row = wanted(id);
    if (!row || rowIsBack(id, held, row)) return true;
    return !!port && port.per === 'character' && row.per === 'character' && !!await port.isBack?.(characterId, row.value);
  };
  const back = new Set<RecycleId>();
  for (const id of ids) if (!notOpened.includes(id) && await isBack(id, now[id])) back.add(id);
  const todo = ids.filter(id => !back.has(id) && !notOpened.includes(id) && !(cardThere && CARD_ROWS.includes(id) && (id === 'character-cards' || now[id])));
  // What is there now under her id and is not the kept copy goes into the bin first, then out of the way (a row that is back is not in todo,
  // so what an earlier try already put back is not kept twice).
  const residue: Partial<Record<RecycleId, CapturedRow>> = {};
  for (const id of todo) if (!CARD_ROWS.includes(id) && id !== 'recycle-bin' && !ports.registry[id]?.adds && now[id]) residue[id] = now[id];
  const replacing = (rows: CharacterEntryData['rows']) => new KeptRows(rows, now => ports.bin.put({ characterId, characterName: summary.characterName, part: 'character', count: Object.keys(now).length, memories: true,
    label: '找回时换下来的记忆' }, { kind: WHOLE, characterId, memories: true, rows: now } satisfies CharacterEntryData), id => ports.bin.discard(id));
  const kept = replacing(residue);
  if (Object.keys(residue).length) {
    await kept.keep();
    for (const id of removeOrder(Object.keys(residue) as RecycleId[])) {
      const port = ports.registry[id], row = residue[id];
      if (port && row && !await eachTarget(port, characterId, row, (one, target) => takeKept(one, target, kept.of(id, target)))) throw new Error(`「${label(id)}」一直在变，先没有换回来。回收站里还留着，稍后再试。`);
    }
  }
  let replaced: RecycleSummaryView | null = kept.entry;
  const failed: RecycleId[] = [...notOpened], written: RecycleId[] = [];
  for (const id of restoreOrder(todo)) {
    const port = ports.registry[id], row = wanted(id);
    if (!row) continue;
    if (!port) { failed.push(id); continue; }
    try {
      // Something saved to it since it was cleared: an entry of its own (the one above holds what was there before), then the kept copy goes in.
      const late = replacing({});
      if (await eachTarget(port, characterId, row, (one, target, captured) => putKept(one, target, captured, late.of(id, target)))) written.push(id); else failed.push(id);
      replaced ??= late.entry;
    } catch { failed.push(id); }
  }
  // Read back: a row whose restore said nothing went wrong but does not read as kept is missing all the same.
  const check = await captureRows(characterId, written, ports, false);
  for (const id of written) if (!await isBack(id, check[id])) failed.push(id);
  if (!failed.length) await ports.bin.remove(summary.id);
  if (!failed.length) await ports.bin.purge().catch(() => 0); // an earlier entry of hers whose time ran out meanwhile ends now that what it finishes is back (else the hourly one ends it)
  return { restored: summary, failed: restoreOrder(failed), replaced };
}
