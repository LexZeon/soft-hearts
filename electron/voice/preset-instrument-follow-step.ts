// I-296: the start step that lets an installed preinstalled card follow its preset to a new instrument once (shared/voice/preset-instrument-follow.ts
// says which and why). Runs in the card store's ready step right after the I-288 move (electron/wiring/cards-ready-wiring.ts). Never fails the
// start: what it cannot write is logged.
//
// Order (DeepSeek c592 items 5 and 6; the user's later choice always wins, losing the one-time switch in a rare failure is the smaller harm):
//   0. The I-288 record must say its card writes are done (cardsDone). Until then nothing here runs and nothing is recorded: the old
//      record's card write would land after this and undo it, and the follow's id would stop it from ever running again.
//   1. A follow id still pending from an earlier start (the card write was started, how far it got is not known) is settled: it goes to
//      `followed` and no card is touched, whatever the card says now.
//   2. settings.json gets the id as pending BEFORE the card is written (if that write fails, nothing is switched; the next start tries again).
//   3. The card voices are written, each only where the card still has the voice the plan saw: the user may have chosen while step 2 was
//      in flight (c593 item 7), and her later choice always wins. The store checks it again inside its own write lock (setVoices' `only`).
//      A card she changed is skipped; the follow is settled all the same. If the write fails the follow is settled all the same (no retry: a retry could land after the user chose);
//      the user can pick the cello by hand.
//   4. settings.json gets the id as followed (no longer pending). If that write fails the id stays pending, and step 1 settles it next start.
import type { AppSettings } from '../../shared/foundation/settings';
import type { SettingsStore } from '../settings';
import { identicalCharacterVoice, type CharacterVoice } from '../../shared/foundation/character-voice';
import type { MigrationCardInput } from '../../shared/voice/instrument-migration';
import { planPresetFollows, seenFollows, withFollowPending, withFollowSettled } from '../../shared/voice/preset-instrument-follow';

export interface PresetFollowPorts {
  settings(): AppSettings;
  /** settings.json existed when the app started (a profile that never saved is left unwritten, as I-288's marker is). */
  savedSettings: boolean;
  /** 'kept-in-place' = settings.json could not be read and nothing may be written this run. */
  unreadable: 'kept-in-place' | 'set-aside' | null;
  update: SettingsStore['update'];
  hold: SettingsStore['hold'];
  cards(): MigrationCardInput[];
  /** The installed preinstalled cards' preset keys by card id (electron/cards/preset-instruments.ts). */
  presetKeys(): Promise<ReadonlyMap<string, string>>;
  /** `only`: write a card only while its voice is still the one given here (CharacterCardStore.setVoices checks it inside its lock). */
  /** Resolves to how many cards the store really wrote (c594): a card it skipped inside its lock is not counted. */
  setVoices(voices: Map<string, CharacterVoice>, only?: ReadonlyMap<string, unknown>): Promise<number>;
  log(line: string): void;
}

/** The planned voices of the cards whose voice is still what the plan saw (a card the user changed since keeps what she chose). */
export function stillTheSame(planned: ReadonlyMap<string, CharacterVoice>, before: ReadonlyMap<string, unknown>, now: readonly MigrationCardInput[]): Map<string, CharacterVoice> {
  const live = new Map(now.map(card => [card.id, card.voice] as const));
  return new Map([...planned].filter(([id]) => identicalCharacterVoice(live.get(id) as CharacterVoice | undefined, before.get(id) as CharacterVoice | undefined)));
}

const message = (error: unknown) => error instanceof Error ? error.message : String(error);

/** Returns how many card voices were written. */
export async function followPresetInstruments(ports: PresetFollowPorts): Promise<number> {
  if (ports.unreadable === 'kept-in-place') return 0;
  const record = ports.settings().instrumentVoiceMigration;
  if (!record) return 0; // the I-288 move has not run (it could not write): it comes first, and a record made here would stop it
  if (!record.cardsDone) return 0; // its card writes are not done: the follow waits for a later start (the cards must be what I-288 leaves)
  if (record.followPending?.length) { // an earlier start began a follow and did not finish recording it: settled, never switched again
    await ports.update(now => ({ ...now, instrumentVoiceMigration: withFollowSettled(now.instrumentVoiceMigration ?? record) }))
      .catch(error => ports.log(`I-296 预装角色乐器：上次没记完的跟随没能记下来（${message(error)}），下次启动再记（不会再换）。`));
  }
  const presets = await ports.presetKeys().catch(() => null);
  if (!presets) return 0;
  const seen = ports.cards(), plan = planPresetFollows(seenFollows(record), seen, presets);
  const before = new Map(seen.map(card => [card.id, card.voice] as const));
  if (!plan.ran.length) return 0;
  const base = ports.settings().instrumentVoiceMigration ?? record;
  if (!ports.savedSettings && !plan.voices.size) { await ports.hold(now => ({ ...now, instrumentVoiceMigration: withFollowSettled(now.instrumentVoiceMigration ?? base, plan.ran) })); return 0; } // a fresh profile's marker rides on its first save
  try { await ports.update(now => ({ ...now, instrumentVoiceMigration: withFollowPending(now.instrumentVoiceMigration ?? base, plan.ran) })); }
  catch (error) { ports.log(`I-296 预装角色乐器：设置没写进去（${message(error)}），这次不换，下次启动再试。`); return 0; }
  const unchanged = stillTheSame(plan.voices, before, ports.cards()); // the pending write above took time: what is on the cards now
  let written = 0;
  try { if (unchanged.size) { written = await ports.setVoices(unchanged, new Map([...unchanged.keys()].map(id => [id, before.get(id)] as const))); } }
  catch (error) { ports.log(`I-296 预装角色乐器：声音没写进角色卡（${message(error)}），不再重试；想用大提琴可以在角色页自己选。`); }
  await ports.update(now => ({ ...now, instrumentVoiceMigration: withFollowSettled(now.instrumentVoiceMigration ?? base, plan.ran) }))
    .catch(error => ports.log(`I-296 预装角色乐器：记录没写进设置（${message(error)}），下次启动再记一遍（不会重复换）。`));
  return written;
}
