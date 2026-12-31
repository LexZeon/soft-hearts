// I-144 回收站：完整复原，放在删东西的地方旁边 (docs/claude/2026-11-16-recycle-bin-plan.md; record docs/claude/2026-11-16-i144-recycle-bin.md).
// The live stores → the recycle registry electron/foundation/data-map.ts asks for (one capture / remove / restore per 'take' row), the
// three single deletions that now go through the bin (a memory note, the moving memory, a listening note), finding any entry back, and the
// control window's IPC. electron/main.ts only hands over the stores it has (read at the moment of each action) and wraps each change in its
// mutation queue. The windows and the agent channel only ever see names, kinds, counts and times (shared/foundation/recycle-bin.ts).
// No Electron import: tests build all of it from real stores in a temporary folder.
import type { MemoryScope } from '../../shared/memory/memory';
import type { MemoryNoteState } from '../../shared/memory/memory-notes/interface';
import type { MovingMemoryView } from '../../shared/memory/moving-memory';
import type { RecycleBinView, RecycleEntryKind, RecycleRestoreSaid } from '../../shared/foundation/recycle-bin';
import type { ListenTogetherView } from '../../shared/senses/listen-together';
import type { KeywordRecord } from '../../shared/memory/memory-keywords/keyword-index';
import { relationshipFileName } from './relationship/store';
import { characterKey } from './memory-keywords/store';
import { removeUnreadable } from '../foundation/unreadable-file';
import path from 'node:path';
import { userProfileScopeId } from './user-profile';
import type { MemoryStore } from './memory';
import type { MemoryRecycleBin, RecycleRawEntry, RecycleSummaryView } from './memory-recycle-bin';
import type { MemoryNotes } from './memory-notes/host';
import type { MemoryNotesPart } from './memory-notes/core';
import type { KeywordRecall } from './memory-keywords/recall';
import type { UserProfileStore } from './user-profile';
import type { UpcomingHost } from './upcoming/host';
import type { HerNoteStore } from './her-note/store';
import type { MovingMemoryHost } from './moving-memory/wiring';
import { herDayFiles, type HerDayStore } from './her-day/store';
import type { RelationshipHost } from './relationship/host';
import type { SpecialDayHost } from './special-day/host';
import type { SemanticRecall } from './memory-semantic/recall';
import type { ForgetAround } from '../foundation/keyed-part';
import { filesPort, plainForget, type CharacterPort, type MomentCheck, type RecyclePort, type RecycleRegistry, type ScopePort } from './recycle/ports';
import { exchangePort, type ExchangePort, type OneStep } from './recycle/one-step';
import { recycleCharacter, restoreCharacterEntry, type CharacterRecycleOutcome, type CharacterRestoreOutcome } from './recycle/character';
import type { RpsStore } from '../initiative/rps/store';
import type { FeedRecognitionStore } from '../senses/feed-recognition/store';
import type { SongMemoryHost } from '../senses/song-memory';
import type { ListenTogether } from '../senses/listen-together/host';
import type { ListenNotePart } from '../senses/listen-together/core';
import type { WatchTogether } from '../senses/watch-notes/wiring';
import type { HandsStore } from '../initiative/hands/store';
import type { OurThingsStore } from '../initiative/give/store';
import type { KeepsakeHost } from '../initiative/her-folder/keepsake';
import type { AudioReadingArchive } from '../voice/audio-reading-archive';
import type { AmbientScopePart } from '../senses/ambient-audio-store';
import type { CharacterCardStore } from '../cards/character-cards';
import type { StickerRepository } from '../cards/character-sticker-store';
import type { CharacterResponseStore } from '../cards/character-response';
import type { CharacterAvatarStore } from '../cards/character-avatars';
import type { UpcomingPort } from './upcoming/store';
import type { SecretSignalStore } from '../initiative/secret-signal/store';
import type { ReviewPort } from './period-review/store';
import type { TextMemorialHost } from './text-memorial-host';
import { characterFilePorts, type CharacterFileStores } from './recycle/character-files';
import { compileCharacterPersona } from '../../shared/cards';
import { ITEM_RESTORERS, isItemKind, plansOfNote, type ItemTake } from './recycle/items-wiring';
import { known, nothingWent, openedFirst, openNow, putOnDisk, takenOut } from './recycle/safe-steps';
import { herDayDaysPort } from './recycle/her-day-part';
import { HEARD_ENTRIES, withoutTaken } from './recycle/listen-taken';
import { onHeardTaken } from '../senses/listen-together/heard-cleared';
import type { ProfileExtraRow } from './recoverable-forget';
import { ASSISTANT_NAME } from '../../shared/foundation/assistant-name';
export { songsThroughBin } from './recycle/songs-through-bin-wiring';
export { stickerKeeper } from './recycle/sticker-items-wiring';
export { clearDiaryThroughBin } from './recycle/clear-diary-wiring';
export { registerRecycleIpc, recycleSuspendsProfile } from './recycle/window-ipc';
export { takeHerDayEntry, takeHerDayFile, takeHerDayWorld } from './recycle/her-day-items-wiring'; // I-287 step 1i: her day's single deletions (electron/wiring/her-day-page-wiring.ts wires them)
export { takeAmbientTranscript, takeAssistantChat, takeChatRecord, takeDiary, takeCardMilestone, takeObjectNote, takeHerNickname, takeHerNote, takeLeftLetter, takeListenRaw, takeNickname, takeOurThing, takePlans, takeProfileEntry, takeReview, takeSongs, takeTextMemorial, type ItemTake } from './recycle/items-wiring'; // I-144b: what main.ts wires around each single deletion

/**
 * 边说边演 (electron/brain/speech-beats/archive.ts): what describes her replies follows her chat records. Structural, so this part does not import the brain's.
 * A copy is what the bin keeps (no words of anyone: the vocabulary's words, positions, the grey line).
 */
export interface SpeechBeatsPort {
  /** Throws while its file cannot be opened. */
  opened?(): Promise<void>;
  copyScope(scope: MemoryScope): unknown | null;
  copyTurns(scope: MemoryScope, turnIds: readonly string[]): unknown | null;
  removeScope(scope: MemoryScope): Promise<void>;
  restore(scope: MemoryScope, part: unknown): Promise<void>;
}

/** The stores the bin reads and writes; null/undefined = not running in this session. Read at the moment of each action. */
export interface RecycleStores {
  /** The stores that hold in memory what a per-character file says (electron/wiring/recycle-in-step-wiring.ts). */
  inStep?: CharacterFileStores | null;
  profileDirectory: string;
  bin: MemoryRecycleBin;
  memory: MemoryStore;
  textInvitations?: MemoryStore | null;
  notes?: MemoryNotes | null;
  keywords?: KeywordRecall | null;
  semantic?: Pick<SemanticRecall, 'forgetCharacter'> | null;
  profiles?: UserProfileStore | null;
  upcoming?: Pick<UpcomingHost, 'marks'> | null;
  speechBeats?: SpeechBeatsPort | null;
  herNote?: HerNoteStore | null;
  movingMemory?: Pick<MovingMemoryHost, 'store' | 'view'> | null;
  herDay?: Pick<HerDayStore, 'relativeFiles' | 'relativeDaysFiles' | 'clear' | 'restore' | 'entryCopy' | 'putEntryBack' | 'putFileBack' | 'oneStep'> | null;
  relationship?: Pick<RelationshipHost, 'forget'> & Partial<Pick<RelationshipHost, 'nicknameCopy' | 'restoreNickname' | 'herNicknames' | 'restoreHerNickname' | 'ensureCardMilestone' | 'restoreCardMilestone' | 'objectNotes' | 'restoreObjectNote'>> | null;
  rps?: RpsStore | null;
  feeding?: FeedRecognitionStore | null;
  songs?: SongMemoryHost | null;
  /** The sticker library (a replaced picture is found back into it). */
  stickers?: StickerRepository | null;
  /** 只有你们懂的暗号: one forgotten is found back into it (recycle/secret-signal-items-wiring.ts). */
  secretSignals?: SecretSignalStore | null;
  listen?: ListenTogether | null;
  watch?: Pick<WatchTogether, 'forgetCharacter' | 'texts' | 'notes'> | null;
  hands?: HandsStore | null;
  ourThings?: OurThingsStore | null;
  keepsakes?: KeepsakeHost | null;
  specialDay?: SpecialDayHost | null;
  ambient?: Pick<AudioReadingArchive, 'recycleCopy' | 'forgetScope' | 'recycleRestore' | 'transcriptCopy' | 'commentCopy' | 'restoreItem'> | null;
  cards?: CharacterCardStore | null;
  responses?: CharacterResponseStore | null;
  avatars?: Pick<CharacterAvatarStore, 'remove'> | null;
  /** I-144b: the stores single deletions take from (plans, look-backs, text memorials, the Claude assistant). */
  upcomingStore?: Pick<UpcomingPort, 'itemsCopy' | 'restoreItems' | 'recording'> | null;
  reviews?: Pick<ReviewPort, 'reviewCopy' | 'restoreReview'> | null;
  textMemorials?: Pick<TextMemorialHost, 'entryCopy' | 'restoreEntry'> | null;
  assistant?: { historyCopy(): Promise<unknown[]>; restoreHistory(messages: unknown): Promise<unknown[]> } | null;
}

const PLAIN_ID = /^[A-Za-z0-9_-]{1,100}$/u;
const SONG_ID = /^[A-Za-z0-9._-]{8,80}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const nothing = async () => undefined;

function scopePort(port: Omit<ScopePort, 'per'>): ScopePort { return { per: 'scope', ...port }; }
function characterPort(port: Omit<CharacterPort, 'per'>): CharacterPort { return { per: 'character', ...port }; }

/**
 * The ports the profile part carries in its bin entry (PROFILE_EXTRA_ROWS): the registry's own, except her day, which brings only its days and ledger (the
 * registry's row is all three files, for deleting a character; the world page is the user's own and is not carried by "画像").
 */
export function profileExtraPorts(registry: RecycleRegistry, s: RecycleStores): Record<ProfileExtraRow, ExchangePort | null> {
  return { 'upcoming-plans': registry['upcoming-plans'], 'period-reviews': registry['period-reviews'], 'her-note': registry['her-note'], 'moving-memory': registry['moving-memory'],
    'her-day': herDayDaysPort(() => s.profileDirectory, () => s.herDay) };
}

/** The registry: every 'take' row of the data map from the live stores (the type makes a missing row a compile error). */
export function recycleRegistry(s: RecycleStores, listed?: (id: string) => string[]): RecycleRegistry {
  const root = () => s.profileDirectory;
  const sid = (scope: MemoryScope) => userProfileScopeId(scope);
  type Forget<T> = (target: T, around?: ForgetAround) => Promise<unknown>;
  const files = (rels: (id: string) => string[], remove: Forget<string>, more: { reloaded?(id: string): unknown; folders?(id: string): string[]; putBack?(id: string, around: Required<ForgetAround>): Promise<unknown> } = {}) =>
    filesPort<'character', string>('character', { root, rels, remove, ...more });
  const scopeFiles = (rel: (scope: MemoryScope) => string, remove: Forget<MemoryScope>) => filesPort<'scope', MemoryScope>('scope', { root, rels: scope => [rel(scope)], remove });
  /**
   * What rides in the profile part's entry: one file of a store with its own write queue. Looked at, taken out and written back as one step of that queue
   * (`step`, recycle/one-step.ts), so a save at the same moment is never between the bin's copy and the swap.
   */
  const steppedFiles = (rel: (scope: MemoryScope) => string, remove: (scope: MemoryScope) => Promise<unknown>, step: OneStep): ScopePort & ExchangePort => ({
    ...filesPort<'scope', MemoryScope>('scope', { root, rels: scope => [rel(scope)], remove, putBack: (scope, around) => step(scope, 'put', async () => { await around.before(); await around.after(); return { touched: true }; }) }),
    ...exchangePort({ root, rels: scope => [rel(scope)], step }),
  });
  const herDayRel = (id: string) => herDay ? herDay.relativeFiles(id) : herDayFiles(id);
  const plainRemove = (rels: string[], around?: ForgetAround) => plainForget(s.profileDirectory, rels)(around);
  /** Nothing of hers to keep: what her own file was moved aside to (unreadable) still goes (the store's forget does both). */
  const asides = async (rels: string[]) => { for (const rel of rels) await removeUnreadable(path.join(s.profileDirectory, rel)); };
  /** A shared store whose copy and removal are both immediate (the file is written after): asked and taken out with nothing in between. */
  const atOnce = (now: unknown, check: MomentCheck | undefined) => { check?.(now); };
  const { memory, notes, keywords, semantic, profiles, upcoming, herNote, movingMemory, herDay, relationship, rps, feeding, songs, listen, watch, hands, ourThings,
    keepsakes, specialDay, ambient, cards, responses, avatars, textInvitations, bin, speechBeats } = s;
  const cardTexts = { ids: () => cards?.publicState().cards.map(card => card.id) ?? [],
    persona: (id: string) => cards?.publicState().cards.some(card => card.id === id) ? compileCharacterPersona(cards.getCard(id)) : null };

  const keywordRel = (id: string) => [`memory-keywords/${characterKey(id)}.json`];
  const vectorRel = (id: string) => [`memory-vectors/${characterKey(id)}.json`];
  const watchRel = (id: string) => [`watch-notes/${characterKey(id)}.json`];
  const relationshipRel = (id: string) => [`relationship/${relationshipFileName(id)}`];
  const songRel = (id: string) => SONG_ID.test(id) ? [`song-memory-${id}.json`] : [];
  const handsRel = (id: string) => PLAIN_ID.test(id) ? [`hands/${id}.json`] : [];
  const thingsRel = (id: string) => PLAIN_ID.test(id) ? [`our-things/${id}.json`] : [];
  const thingsFolder = (id: string) => PLAIN_ID.test(id) ? [`our-things/${id}`] : [];
  const peopleRel = (id: string) => PLAIN_ID.test(id) ? [`people-things/${id}.json`] : [];
  const avatarRel = (id: string) => UUID.test(id) ? [`character-avatars/${id.toLowerCase()}.png`] : [];
  const profileRel = (scope: MemoryScope) => `user-profiles/profile-${sid(scope)}.json`;
  const upcomingRel = (scope: MemoryScope) => `user-profiles/upcoming-${sid(scope)}.json`;
  const reviewRel = (scope: MemoryScope) => `user-profiles/review-${sid(scope)}.json`;
  const herNoteRel = (scope: MemoryScope) => `user-profiles/her-note-${sid(scope)}.json`;
  const movingRel = (scope: MemoryScope) => `user-profiles/moving-memory-${sid(scope)}.json`;
  const journalPort = (store: MemoryStore) => scopePort({
    capture: scope => store.recycleCopy(scope),
    remove: (scope, _captured, check) => store.forgetScope(scope, undefined, check),
    restore: async (scope, captured) => { await store.recycleRestore(scope, captured); },
  });

  return {
    ...characterFilePorts(root, () => s.inStep ?? {}, cardTexts),
    'chat-memory': journalPort(memory),
    'memory-scopes': characterPort({
      capture: async id => memory.ownersCopy(id),
      remove: (id, _captured, check) => memory.forgetOwners(id, check),
      restore: (id, captured) => memory.restoreOwners(id, captured),
      ready: async id => {
        await openedFirst('memory-scopes', { opened: () => memory.ownersOpened() });
        try { await memory.verifyOwners(id, listed?.(id) ?? []); }
        catch (cause) { throw new Error('聊天或画像还有无法确认归属的连接，或连接索引未能保存，什么都没删。如果还要删记忆，请点“取消”，先保留角色卡。可以在角色页对别的角色各点一次“换成她”，再回来试。如果还是不行，说明有些旧聊天已经认不出是谁的，暂时删不了记忆。只想删卡，请取消勾选“同时删除她的记忆”，再点“删除”。只删卡会保留记忆，但卡在回收站到期后，这些记忆就打不开了，重新导入也接不上。', { cause }); }
      },
    }),
    // Her notebook leaves with her chat memory (MemoryStore tells it); its copy is taken first and put back after the chat memory.
    'memory-notes': notes ? scopePort({
      capture: async scope => known(notes, () => notes.recycleCopy(memory.recordIds(scope))),
      remove: async (scope, _captured, check) => atOnce(check && notes.recycleCopy(memory.recordIds(scope)), check),
      restore: (_scope, captured) => notes.recycleRestore(captured as MemoryNotesPart),
    }) : null,
    // Their entries also go with a chat record's turns (MemoryStore.onTurnsRemoved); this is the whole scope's copy, put back with it.
    'speech-beats': speechBeats ? scopePort({
      capture: async scope => { await openNow(speechBeats); return speechBeats.copyScope(scope); },
      remove: (scope, _captured, check) => { atOnce(check && speechBeats.copyScope(scope), check); return speechBeats.removeScope(scope); },
      restore: (scope, captured) => speechBeats.restore(scope, captured),
    }) : null,
    'memory-keywords': files(keywordRel, (id, around) => keywords ? keywords.forgetCharacter(id, around) : plainRemove(keywordRel(id), around)),
    'memory-vectors': files(vectorRel, (id, around) => semantic ? semantic.forgetCharacter(id, around) : plainRemove(vectorRel(id), around)),
    // Her plans and look-backs are rows of their own: here the profile's file alone goes (the profile store would take them with it, kept or not).
    'user-profile': scopeFiles(profileRel, (scope, around) => profiles ? profiles.forgetFile(scope, around) : plainRemove([profileRel(scope)], around)),
    'upcoming-plans': steppedFiles(upcomingRel, scope => profiles ? profiles.forgetCompanion(scope, 'upcoming') : plainRemove([upcomingRel(scope)]),
      (scope, _kind, run) => profiles?.companionStores().upcoming?.oneStep(sid(scope), run) ?? run()),
    'upcoming-marks': upcoming ? scopePort({
      capture: async scope => known(upcoming.marks, () => upcoming.marks.recycleCopy(memory.recordIds(scope))),
      remove: async (scope, captured, check) => {
        atOnce(check && upcoming.marks.recycleCopy(memory.recordIds(scope)), check);
        const ids = (captured as { items?: { value: string }[] } | null)?.items?.map(item => item.value) ?? []; upcoming.marks.remove(ids); await upcoming.marks.flush();
      },
      restore: (_scope, captured) => upcoming.marks.recycleRestore(captured as never),
    }) : null,
    'period-reviews': steppedFiles(reviewRel, scope => profiles ? profiles.forgetCompanion(scope, 'reviews') : plainRemove([reviewRel(scope)]),
      (scope, _kind, run) => profiles?.companionStores().reviews?.oneStep(sid(scope), run) ?? run()),
    'her-note': steppedFiles(herNoteRel, scope => herNote ? herNote.clear(scope) : plainRemove([herNoteRel(scope)]), (scope, _kind, run) => herNote?.oneStep(scope, run) ?? run()),
    'moving-memory': steppedFiles(movingRel, scope => movingMemory ? movingMemory.store.clear(scope) : plainRemove([movingRel(scope)]),
      (scope, _kind, run) => movingMemory?.store.oneStep(scope, run) ?? run()),
    // I-287: her day (the time bar, her entries, her world, the ledger of when she was seen): one pair of files per character, byte for byte.
    // Taken out and put back as one step of the store's queues (her-day/store.ts oneStep), so no write of hers lands between the bin's copy and the swap.
    'her-day': { ...files(herDayRel, (id, around) => herDay ? herDay.clear(id) : plainRemove(herDayRel(id), around), { putBack: (id, around) => herDay ? herDay.restore(id, 'all', around.after) : plainRemove(herDayRel(id), around) }),
      ...exchangePort<string>({ root, rels: herDayRel, step: (id, kind, run) => herDay ? herDay.oneStep(id, kind, run, 'all') : run() }) },
    relationship: files(relationshipRel, (id, around) => relationship ? relationship.forget(id, around) : plainRemove(relationshipRel(id), around)),
    rps: rps ? characterPort({
      capture: async id => { await openNow(rps); return rps.recycleCopy(id); },
      remove: async (id, _captured, check) => { atOnce(check && rps.recycleCopy(id), check); await takenOut(rps, () => rps.forget(id)); },
      restore: async (id, captured, check) => { atOnce(check && rps.recycleCopy(id), check); await putOnDisk('rps', rps, () => rps.recycleRestore(id, captured as never), () => rps.recycleTakeOut(id)); },
    }) : null,
    feeding: feeding ? characterPort({
      capture: async id => { await openNow(feeding); return feeding.recycleCopy(id); },
      remove: async (id, _captured, check) => { atOnce(check && feeding.recycleCopy(id), check); await takenOut(feeding, () => feeding.forget(id)); },
      restore: async (id, captured, check) => { atOnce(check && feeding.recycleCopy(id), check); await putOnDisk('feeding', feeding, () => feeding.recycleRestore(id, captured as never), () => feeding.recycleTakeOut(id)); },
    }) : null,
    'song-memory': { ...files(songRel, (id, around) => songs ? songs.clear(id, around) : plainRemove(songRel(id), around)), drop: (id: string) => songs ? songs.clear(id) : asides(songRel(id)) },
    'listen-together': listen ? characterPort({
      capture: async id => known(listen, () => listen.recycleCopy(id)),
      remove: async (id, _captured, check) => { atOnce(check && listen.recycleCopy(id), check); listen.forgetCharacter(id); await listen.core.flush(); },
      restore: (id, captured) => putOnDisk('listen-together', listen, () => listen.recycleRestore(id, captured as never), () => listen.core.forgetCharacter(id)),
    }) : null,
    // Her watch notes, their keywords and the screenshot cache go together; the keywords file is its own row (put back after this one).
    // drop: with no note yet there can still be cached screenshots and set-aside copies of hers, notes' and keywords' (the data map's watch-screens row follows this one).
    'watch-notes': { ...files(watchRel, (id, around) => watch ? watch.forgetCharacter(id, around) : plainRemove(watchRel(id), around),
      { putBack: (id, around) => watch ? watch.notes.putBack(id, around) : plainRemove(watchRel(id), around), reloaded: id => watch?.texts.forget(id) }), drop: (id: string) => watch ? watch.forgetCharacter(id) : asides(watchRel(id)) },
    hands: files(handsRel, (id, around) => hands ? hands.forget(id, around) : plainRemove(handsRel(id), around)),
    'our-things': files(thingsRel, (id, around) => ourThings ? ourThings.forget(id, around) : plainRemove([...thingsRel(id), ...thingsFolder(id)], around), { folders: thingsFolder }),
    'people-things': files(peopleRel, (id, around) => notes ? notes.people.forgetCharacter(id, around) : plainRemove(peopleRel(id), around), { reloaded: id => notes?.people.reloaded(id) }),
    'ambient-transcripts': ambient ? scopePort({
      capture: scope => ambient.recycleCopy(scope),
      remove: (scope, _captured, check) => ambient.forgetScope(scope, check),
      restore: (scope, captured) => ambient.recycleRestore(scope, captured as AmbientScopePart),
    }) : null,
    'text-invitations': textInvitations ? journalPort(textInvitations) : null,
    'special-day': specialDay ? characterPort({
      capture: async id => known(specialDay, () => specialDay.recycleCopy(id)),
      remove: async (id, _captured, check) => { atOnce(check && specialDay.recycleCopy(id), check); await specialDay.forgetCharacter(id); },
      restore: async (id, captured, check) => { atOnce(check && specialDay.recycleCopy(id), check); await putOnDisk('special-day', specialDay, () => specialDay.recycleRestore(id, captured), () => specialDay.forgetCharacter(id)); },
    }) : null,
    keepsakes: keepsakes ? characterPort({
      capture: async id => keepsakes.recycleCopy(id),
      remove: async (id, _captured, check) => { atOnce(check && keepsakes.recycleCopy(id), check); await keepsakes.forgetCharacter(id); },
      restore: async (id, captured, check) => { atOnce(check && keepsakes.recycleCopy(id), check); await putOnDisk('keepsakes', keepsakes, () => keepsakes.recycleRestore(id, captured), () => keepsakes.forgetCharacter(id)); },
    }) : null,
    // Her own earlier entries ride inside the new one, byte for byte, and go back into the bin under their own ids and times.
    'recycle-bin': characterPort({
      capture: async id => { const entries = await bin.rawEntries(id); return entries.length ? { entries } : null; },
      remove: async (id, captured) => {
        const ids = (captured as { entries?: { id: string }[] } | null)?.entries?.map(entry => entry.id) ?? bin.summaries(id).map(entry => entry.id);
        for (const entryId of ids) await bin.remove(entryId, true);
      },
      isBack: async (id, kept) => { const entries = (kept as { entries?: { raw: RecycleRawEntry }[] } | null)?.entries; return Array.isArray(entries) && bin.settled(id, entries.map(entry => entry?.raw)); },
      restore: async (id, captured) => {
        const entries = (captured as { entries?: { raw: RecycleRawEntry }[] } | null)?.entries;
        if (!Array.isArray(entries)) throw new Error('回收站里这一项的数据不完整，原文件已保留。');
        await bin.adoptRaw(id, entries.map(entry => entry.raw));
      },
    }),
    'character-cards': cards ? characterPort({
      capture: async id => cards.recycleCopy(id),
      remove: nothing, // the host removes the card itself (CharacterResponseService.remove)
      restore: async (id, captured) => { await cards.recycleRestore(id, captured); },
      room: () => cards.assertRoom(),
    }) : null,
    'character-response': responses ? characterPort({
      capture: async id => responses.recycleCopy(id),
      remove: nothing, // goes with the card
      restore: (id, captured) => responses.recycleRestore(id, captured),
    }) : null,
    'character-avatars': files(avatarRel, (id, around) => avatars && UUID.test(id) ? avatars.remove(id, around) : plainRemove(avatarRel(id), around)),
  };
}

// ---- the three single deletions (each in its own panel), and finding any entry back ----

/** What the host provides around the bin: its stores, where she is now, and a wrapper that runs a change on its mutation queue. */
export interface RecycleHostDeps {
  /** The bin (the same one stores() hands over). */
  bin: MemoryRecycleBin;
  stores(): RecycleStores;
  /** The shown character and connection (the panels act on it), or null. */
  currentScope(): MemoryScope | null;
  characterName(characterId: string): string;
  /** Every connection she may have memories under (characterProviderScopes). */
  providerScopes(characterId: string): string[];
  cardExists(characterId: string): boolean;
  /** I-014: chat and profile entries keep their own restore (electron/memory/recoverable-forget.ts through the agent memory bridge). */
  restoreMemoryPart(entryId: string): Promise<unknown>;
  /** Runs a change on the host's mutation queue; `kind` and the character say what is about to change. */
  change<T>(kind: RecycleEntryKind | 'delete-character', characterId: string, run: () => Promise<T>): Promise<T>;
  /** After any change: the windows read the bin again (and what came back). */
  changed?(kind: RecycleEntryKind, characterId: string): void;
  /** Something left its place (deleted, or replaced by what was found back): what she already read of it has to leave her too (read-gone.ts). */
  gone?(kind: RecycleEntryKind, characterId: string): void;
}

const day = (ms: number) => { const date = new Date(ms); return `${date.getMonth() + 1}月${date.getDate()}日`; };
/** L-01 #4: what finding a chat or profile entry back told (restoreRecoverably through the agent bridge): the newer profile swapped into the bin, and what to say. */
export function memoryPartTold(outcome: unknown): { replaced: RecycleSummaryView | null; said?: RecycleRestoreSaid[] } {
  const value = outcome && typeof outcome === 'object' ? outcome as { replaced?: unknown; said?: unknown } : {};
  const replaced = value.replaced && typeof value.replaced === 'object' ? value.replaced as RecycleSummaryView : null;
  const said = Array.isArray(value.said) ? value.said.filter((code): code is RecycleRestoreSaid => code === 'people-newer-decision') : [];
  return { replaced, ...(said.length ? { said } : {}) };
}

export interface RecycleHost {
  view(): RecycleBinView;
  /** removeCard: the host's card removal (CharacterResponseService.remove, then switching away from her); it may refuse (the last card). */
  deleteCharacter(characterId: string, forgetMemories: boolean, removeCard: () => Promise<void>): Promise<CharacterRecycleOutcome>;
  deleteMemoryNote(recordId: unknown): Promise<MemoryNoteState>;
  deleteMovingMemory(scope: MemoryScope | null, chosenAt: unknown): Promise<MovingMemoryView | null>;
  deleteListenNote(id: unknown): Promise<ListenTogetherView>;
  /**
   * I-144b: one single deletion (or clear) through the bin. `take` copies what is about to go (null: nothing to keep; the deletion runs as
   * before and reports its own error); the entry is written; then `remove` deletes as before. When `remove` fails having removed nothing (a
   * fresh `take` copies exactly what the entry holds), or `removed` says it did not remove anything, the entry is taken out again; when it
   * fails part-way, the entry stays (T-615 I2: it is the only copy of what did go). While the bin is not ready nothing is deleted.
   */
  recycled<T>(take: () => Promise<ItemTake | null> | ItemTake | null, remove: () => Promise<T> | T, removed?: (result: T) => boolean, entered?: (entry: RecycleSummaryView) => void): Promise<T>;
  restore(entryId: unknown): Promise<{ restored: RecycleSummaryView; failed: string[]; replaced: RecycleSummaryView | null; said?: RecycleRestoreSaid[] }>;
  deleteForGood(entryId: unknown): Promise<void>;
  setDays(days: unknown, deleteNow?: unknown): Promise<number>;
}

export function createRecycleHost(deps: RecycleHostDeps): RecycleHost {
  const characterPorts = (removeCard: () => Promise<void> = () => Promise.reject(new Error('角色卡只能从角色页删除。'))) => {
    const stores = deps.stores();
    return { bin: stores.bin, registry: recycleRegistry(stores, id => deps.providerScopes(id)), providerScopes: (id: string) => deps.providerScopes(id),
      removeCard: () => removeCard(), cardExists: (id: string) => deps.cardExists(id) };
  };
  // An entry whose thing still lives in its own list (the moving memory stays there after "删掉这一件") is finished there when it expires.
  const finalize = async (summary: RecycleSummaryView, data: unknown) => {
    if (summary.part !== 'moving-memory') return;
    const value = data as { providerScope?: unknown; chosenAt?: unknown } | null;
    const moving = deps.stores().movingMemory;
    if (moving && typeof value?.providerScope === 'string' && typeof value.chosenAt === 'number')
      await moving.store.dropVersion({ characterId: summary.characterId, providerScope: value.providerScope }, value.chosenAt);
  };
  deps.bin.finalize = finalize;
  deps.bin.cleaner = (part, data) => { const taken = HEARD_ENTRIES.includes(part) ? deps.stores().listen?.core.taken : null; return taken ? withoutTaken(part, data, taken) : null; };
  onHeardTaken(() => void deps.bin.clean().catch(() => undefined));
  const ensureFinalize = () => deps.bin;
  const told = (kind: RecycleEntryKind, characterId: string) => { try { deps.changed?.(kind, characterId); } catch { /* Status only. */ } };
  const left: typeof told = (kind, characterId) => { told(kind, characterId); try { deps.gone?.(kind, characterId); } catch { /* It is gone all the same. */ } };

  return {
    view: () => { const b = ensureFinalize(); return { days: b.retentionDays, entries: b.ready ? b.summaries() : [], ready: b.ready }; },

    deleteCharacter: (characterId, forgetMemories, removeCard) => deps.change('delete-character', characterId, async () => {
      ensureFinalize();
      const outcome = await recycleCharacter(characterId, deps.characterName(characterId), forgetMemories, characterPorts(removeCard));
      left('character', characterId);
      return outcome;
    }),

    deleteMemoryNote: recordId => {
      const scope = deps.currentScope(), stores = deps.stores(), notes = stores.notes;
      if (!scope || !notes) return Promise.reject(new Error('这条笔记不存在或已经删除。'));
      return deps.change('memory-note', scope.characterId, async () => {
        const part = notes.noteCopy(recordId);
        const note = part?.notes?.items[0]?.value;
        if (!part || !note) throw new Error('这条笔记不存在或已经删除。');
        if (!stores.bin.ready) throw new Error('回收站还没准备好，这条笔记没有删，稍后再试。');
        const keyword = await stores.keywords?.entry(scope.characterId, note.recordId).catch(() => null) ?? null;
        // L-01 #3: the merged names only this note wrote (the prune after it clears them); notes that cannot be told are not pruned either.
        const peopleJoined = await notes.people?.joinedClearedWith(scope.characterId, [note.recordId]).catch(() => []) ?? [];
        const entry = await stores.bin.put({ characterId: scope.characterId, characterName: deps.characterName(scope.characterId), part: 'memory-note', count: 1,
          label: `${day(note.segmentAt)}那段聊天的笔记` }, { kind: 'memory-note', providerScope: scope.providerScope, ...await plansOfNote(stores, scope, note.recordId), part, keyword, ...(peopleJoined.length ? { peopleJoined } : {}) });
        try { const state = await notes.deleteNote(recordId); left('memory-note', scope.characterId); return state; }
        catch (error) { await stores.bin.discard(entry.id).catch(() => {}); throw error; }
      });
    },

    deleteMovingMemory: (scope, chosenAt) => {
      const stores = deps.stores(), moving = stores.movingMemory;
      if (!scope || !moving || typeof chosenAt !== 'number') return Promise.resolve(null);
      return deps.change('moving-memory', scope.characterId, async () => {
        const shown = moving.view(scope).versions.find(version => version.current && version.chosenAt === chosenAt);
        if (!shown) return moving.view(scope);
        if (!stores.bin.ready) throw new Error('回收站还没准备好，这一件没有删，稍后再试。');
        const entry = await stores.bin.put({ characterId: scope.characterId, characterName: deps.characterName(scope.characterId), part: 'moving-memory', count: 1,
          label: `最打动她的那一件（${shown.date}）` }, { kind: 'moving-memory', providerScope: scope.providerScope, chosenAt,
          version: moving.store.current(scope) }); // its words ride along, as her note's do: 「允许记录」 off empties the list the entry points into
        const deleted = await moving.store.deleteCurrent(scope, chosenAt).catch(error => { void stores.bin.discard(entry.id).catch(() => {}); throw error; });
        if (!deleted) await stores.bin.discard(entry.id).catch(() => {});
        else left('moving-memory', scope.characterId);
        return moving.view(scope);
      });
    },

    deleteListenNote: id => {
      const stores = deps.stores(), listen = stores.listen;
      if (!listen) return Promise.reject(new Error('这条记录不存在或已经删除。'));
      const copy = listen.noteCopy(id);
      if (!copy) return Promise.reject(new Error('这条记录不存在或已经删除。'));
      return deps.change('listen-note', copy.characterId, async () => {
        if (!stores.bin.ready) throw new Error('回收站还没准备好，这条记录没有删，稍后再试。');
        const note = copy.part.item.value;
        const keyword = await stores.keywords?.entry(copy.characterId, note.id).catch(() => null) ?? null;
        const entry = await stores.bin.put({ characterId: copy.characterId, characterName: deps.characterName(copy.characterId), part: 'listen-note', count: 1,
          label: `一起听的一条笔记（${day(note.startedAt)}）` }, { kind: 'listen-note', part: copy.part, keyword });
        try { const view = listen.deleteNote(id); left('listen-note', copy.characterId); return view; }
        catch (error) { await stores.bin.discard(entry.id).catch(() => {}); throw error; }
      });
    },

    recycled: async <T>(take: () => Promise<ItemTake | null> | ItemTake | null, remove: () => Promise<T> | T, removed?: (result: T) => boolean, entered?: (entry: RecycleSummaryView) => void): Promise<T> => {
      const stores = deps.stores();
      if (!stores.bin.ready) throw new Error('回收站还没准备好，这一项没有删，稍后再试。');
      const item = await take();
      if (!item) return await remove();
      const name = item.kind === 'assistant-chat' ? `${ASSISTANT_NAME} 助手` : deps.characterName(item.characterId);
      const entry = await stores.bin.put({ characterId: item.characterId, characterName: name, part: item.kind, count: item.count, label: item.label,
        ...(item.itemAt !== undefined ? { itemAt: item.itemAt } : {}) }, item.data);
      let result: T;
      try { result = await remove(); }
      catch (error) {
        // T-615 I2: taken out again only when nothing went (a fresh copy is exactly the kept one); otherwise it is now the only copy of what did go.
        if (await nothingWent(async () => (await take())?.data ?? null, item.data)) await stores.bin.discard(entry.id).catch(() => {});
        else left(item.kind, item.characterId);
        throw error;
      }
      if (removed && !removed(result)) await stores.bin.discard(entry.id).catch(() => {});
      else { left(item.kind, item.characterId); try { entered?.(entry); } catch { /* status only */ } }
      return result;
    },

    restore: async entryId => {
      const summary = await ensureFinalize().forPress(entryId, true);
      if (summary.part === 'chat' || summary.part === 'profile') {
        const outcome = await deps.restoreMemoryPart(summary.id);
        left(summary.part, summary.characterId);
        return { restored: summary, failed: [], ...memoryPartTold(outcome) }; // L-01 #4: the newer profile it swapped into the bin reaches the window too
      }
      return deps.change(summary.part, summary.characterId, async () => {
        const stores = deps.stores();
        let outcome: { restored: RecycleSummaryView; failed: string[]; replaced: RecycleSummaryView | null; said?: RecycleRestoreSaid[] };
        if (summary.part === 'character') {
          const result: CharacterRestoreOutcome = await restoreCharacterEntry(summary.id, characterPorts());
          outcome = { restored: result.restored, failed: result.failed, replaced: result.replaced };
        } else {
          const { data } = await stores.bin.read(summary.id);
          const value = data as Record<string, unknown> | null;
          if (!value || value.kind !== summary.part || !isItemKind(summary.part)) throw new Error('回收站里这一项的数据不完整，原文件已保留。');
          // I-144b: what was put there meanwhile goes into a new entry of the same owner first (the restorer says when).
          const said: RecycleRestoreSaid[] = [];
          const replaced = await ITEM_RESTORERS[summary.part](summary, value, { stores, say: code => { if (!said.includes(code)) said.push(code); }, discard: id => stores.bin.discard(id), keep: item => stores.bin.put({ characterId: item.characterId,
            characterName: summary.characterName, part: item.kind, count: item.count, label: item.label, ...(item.itemAt !== undefined ? { itemAt: item.itemAt } : {}) }, item.data) });
          await stores.bin.remove(summary.id);
          outcome = { restored: summary, failed: [], replaced, ...(said.length ? { said } : {}) };
        }
        left(summary.part, summary.characterId);
        return outcome;
      });
    },

    deleteForGood: async entryId => {
      const b = ensureFinalize();
      const summary = await b.forPress(entryId, false);
      await deps.change(summary.part, summary.characterId, () => b.deleteForGood(summary.id));
      told(summary.part, summary.characterId);
    },

    setDays: async (days, deleteNow) => { const value = await ensureFinalize().setRetentionDays(days, deleteNow); return value; },
  };
}

