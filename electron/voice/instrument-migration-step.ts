// I-288 batch 2 (docs/claude/2026-12-11-i288-batch2-provider-migration.md): the start step that moves a profile from the system voice to her
// own instrument voice once (shared/voice/instrument-migration.ts says what moves). Runs in the card store's ready step, after I-162 has
// given every card the voice she speaks with (electron/wiring/cards-ready-wiring.ts). Never fails the start: anything it cannot write is
// logged and tried again at the next start.
//
// Order (an interrupted start never moves anyone twice and never loses the record):
//   1. settings.json gets the record (cardsDone false) and, when it said 'system', the global provider 'instrument';
//   2. the card voices are written (each only while it is still what the record says it was);
//   3. settings.json gets cardsDone true.
// A fresh profile gets only a marker in memory; its first save writes it (validateSettings carries it), so a profile that never saved
// looks fresh again next time, which is what it is.
import type { AppSettings } from '../../shared/foundation/settings';
import type { SettingsStore } from '../settings';
import type { CharacterVoice } from '../../shared/foundation/character-voice';
import type { InstrumentName } from '../../shared/foundation/instrument-voice';
import { cardsToMove, planInstrumentMigration, type MigrationCardInput } from '../../shared/voice/instrument-migration';

export interface InstrumentMigrationPorts {
  settings(): AppSettings;
  /** settings.json existed when the app started. */
  savedSettings: boolean;
  /** settings.json was there but could not be read (L-02 #2): 'kept-in-place' = nothing may be written this run; 'set-aside' = defaults are in use. */
  unreadable: 'kept-in-place' | 'set-aside' | null;
  /** The settings store's own two ways to change the settings: written, or for this run only (a fresh profile's marker). */
  update: SettingsStore['update'];
  hold: SettingsStore['hold'];
  cards(): MigrationCardInput[];
  presetInstruments(): Promise<ReadonlyMap<string, InstrumentName>>;
  /** Resolves to how many cards the store really wrote when it says (a card the gate or the store left alone is not counted, Codex T-1908). */
  setVoices(voices: Map<string, CharacterVoice>): Promise<unknown>;
  now(): Date;
  log(line: string): void;
}
export interface InstrumentMigrationOutcome {
  /** What happened this start: 'moved' (ran now), 'finished' (an interrupted run's cards were written), 'fresh', 'skipped' (cannot write), 'done' (ran before). */
  kind: 'moved' | 'finished' | 'fresh' | 'skipped' | 'done';
  /** Characters moved from the system voice (the record's count). */
  cards: number;
  /** The default voice was really written as the instrument voice (DeepSeek c612 4): not the record's plan. With no tts settings in the file nothing is written, so this stays false there. */
  global: boolean;
  /** Card voices written this start (moved ones plus preinstalled ones given their instrument). */
  written: number;
}

/** The start log for a run that moved something (Codex T-1939): the record's count is what was planned, `written` is what the card store really wrote, and the two can differ (a card the gate or the store left alone). */
export function instrumentMigrationLine(outcome: InstrumentMigrationOutcome): string {
  return `I-288 乐器声迁移：计划把 ${outcome.cards} 个角色从系统语音换成乐器声${outcome.global ? '，默认声音也换了' : ''}；实际写了 ${outcome.written} 个角色声音。`;
}

const message = (error: unknown) => error instanceof Error ? error.message : String(error);

export async function migrateToInstrumentVoice(ports: InstrumentMigrationPorts): Promise<InstrumentMigrationOutcome> {
  const current = ports.settings();
  let record = current.instrumentVoiceMigration;
  let kind: InstrumentMigrationOutcome['kind'] = 'done';
  let wroteGlobal = false;
  if (record?.cardsDone) return { kind, cards: record.cards.length, global: record.global && current.tts?.provider === 'instrument', written: 0 };
  if (ports.unreadable === 'kept-in-place') {
    ports.log('I-288 乐器声迁移：settings.json 读不了，这次不动，下次启动再试。');
    return { kind: 'skipped', cards: 0, global: false, written: 0 };
  }
  const presets = await ports.presetInstruments().catch(() => new Map<string, InstrumentName>());
  if (!record) {
    const plan = planInstrumentMigration({ savedSettings: ports.savedSettings, ttsProvider: ports.unreadable ? 'instrument' : current.tts?.provider,
      cards: ports.cards(), presetInstruments: presets, at: ports.now().toISOString() });
    if (plan.memoryOnly) {
      await ports.hold(now => ({ ...now, instrumentVoiceMigration: plan.record }));
      return { kind: 'fresh', cards: 0, global: false, written: 0 };
    }
    try {
      await ports.update(now => ({ ...now, instrumentVoiceMigration: plan.record,
        ...(plan.writeGlobal && now.tts ? { tts: { ...now.tts, provider: 'instrument' as const } } : {}) }));
    }
    catch (error) {
      ports.log(`I-288 乐器声迁移：设置没写进去（${message(error)}），这次不动，下次启动再试。`);
      return { kind: 'skipped', cards: 0, global: false, written: 0 };
    }
    record = plan.record;
    kind = 'moved';
    wroteGlobal = plan.writeGlobal && !!current.tts;
  } else kind = 'finished';
  const voices = cardsToMove(record, ports.cards(), presets);
  // DeepSeek c612 4: what was written, not what was planned: the default voice moves only when a tts object was there to change (plan.writeGlobal alone is the plan).
  const global = kind === 'moved' ? wroteGlobal : record.global && current.tts?.provider === 'instrument';
  let written = 0;
  try { if (voices.size) { const result = await ports.setVoices(voices); written = typeof result === 'number' ? result : voices.size; } }
  catch (error) {
    ports.log(`I-288 乐器声迁移：角色声音没写进角色卡（${message(error)}），下次启动接着写。`);
    return { kind, cards: record.cards.length, global, written: 0 };
  }
  const finished = { ...record, cardsDone: true };
  try { await ports.update(now => ({ ...now, instrumentVoiceMigration: finished })); }
  catch (error) { ports.log(`I-288 乐器声迁移：完成标记没写进去（${message(error)}），下次启动再核对一遍（不会重复换）。`); }
  return { kind, cards: record.cards.length, global, written };
}
