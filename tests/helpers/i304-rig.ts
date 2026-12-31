/** I-304: the real moments host and the real wait on a fake clock, for tests/i304-wait-answer*.test.ts. Made-up lines only. */
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MomentHost, type MomentHostPorts, type MomentJournalRow } from '../../electron/initiative/moments/host';
import { MomentStateStore } from '../../electron/initiative/moments/state-store';
import { WAIT_SETTLE_MS, WaitForAnswer, type StageFollowUp } from '../../electron/initiative/moments/wait-answer';
import { eveningNightKey } from '../../shared/behaviors/moments/bedtime';
import type { PresenceView } from '../../shared/senses';

const temps: string[] = [], writes: (() => Promise<unknown>)[] = []; // what is on its way to the disk arrives before its folder goes
test.after(async () => { for (const arrived of writes) await arrived(); for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });
export const SEC = 1000, MIN = 60_000;
export const NOW = new Date(2026, 11, 22, 14, 0).getTime();
export const minuteOf = (ms: number) => { const d = new Date(ms); return d.getHours() * 60 + d.getMinutes(); };
export const HERE: PresenceView = { presence: 'idle', interrupt: 'yes', source: 'input' } as PresenceView;
export const presence = (value: string, interrupt = 'yes', why?: string) => ({ presence: value, interrupt, source: 'input', ...(why ? { why } : {}) }) as unknown as PresenceView;

export interface State {
  now: number; on: boolean; characterId: string | null; conversations: Record<string, string>; call: boolean; sounding: boolean; presence: PresenceView | null;
  quiet: boolean; typing: boolean; answering: boolean; asleep: boolean; visible: boolean; contacts: { kind: string; at: number; words?: string }[]; take: 'inner' | 'quiet' | 'held' | null;
}
export type StageCall = { owner: string; facts: string; signal: AbortSignal; clear(): boolean; end(outcome: StageFollowUp): void };
export interface Rig { waits: WaitForAnswer; host: MomentHost; state: State; rows: MomentJournalRow[]; asks: string[]; stage: StageCall[]; run(ms: number): void; ask(seconds?: unknown, owner?: string | null): string; heard(id: string): void; words(): string[] }
let serial = 0;
/** The id of the last reply `ask` made. */
export const lastReply = () => `r${serial}`;
export function rig(over: Partial<State> = {}, port: Partial<MomentHostPorts> = {}): Rig {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-i304-')); temps.push(dir);
  const state: State = { now: NOW, on: true, characterId: 'gene', conversations: { gene: 'c1', mumi: 'm1' }, call: false, sounding: false, presence: HERE, quiet: false, typing: false, answering: false, asleep: false, visible: true, contacts: [], take: 'inner', ...over };
  const rows: MomentJournalRow[] = [], asks: string[] = [], stage: StageCall[] = [];
  const waits = new WaitForAnswer({
    on: () => state.on, characterId: () => state.characterId, conversation: owner => state.conversations[owner] ?? null, call: () => state.call, sounding: () => state.sounding, answering: () => state.answering,
    presence: () => state.presence, quiet: () => state.quiet, contacts: owner => owner === state.characterId ? state.contacts : [], clock: () => state.now, journal: row => { rows.push(row); },
    speakOnStage: (owner, facts, signal, clear) => new Promise(resolve => { stage.push({ owner, facts, signal, clear, end: resolve }); }),
  });
  const ports: MomentHostPorts = {
    clock: () => state.now, random: () => 1, createId: () => `m${++serial}`, characterId: () => state.characterId, localMinute: minuteOf, enabled: () => true, typing: () => state.typing, call: () => state.call,
    asleep: () => state.asleep, visible: () => state.visible, presence: () => state.presence, idleSeconds: () => 5, lastInteractionAt: () => state.now - MIN,
    nightKey: n => eveningNightKey(n, minuteOf(n)), restUsed: () => true, state: new MomentStateStore(() => path.join(dir, 'moments-state.json')), waits,
    askSpeech: mode => { asks.push(mode); const claim = host.claims({ id: `cue${asks.length}`, kind: 'speech' }); if (claim && state.take) claim.put(state.take); return true; },
    journal: row => { rows.push(row); }, ...port,
  };
  const host = new MomentHost(ports);
  writes.push(() => host.flushNight());
  return {
    waits, host, state, rows, asks, stage,
    run: ms => { for (let left = ms; left > 0; left -= SEC) { state.now += SEC; host.tick(); } },
    ask: (seconds = 120, owner = null) => { const id = `r${++serial}`; waits.userTurn(state.now, id); waits.take(owner, id, seconds, '明天是我生日。'); return id; },
    heard: id => { waits.shown(id); },
    words: () => rows.map(row => `${row.outcome}${row.why ? `:${row.why}` : ''}`),
  };
}
/** The user spoke, she answered and hopes for an answer, all of it was seen, `ms` of the wait went by. */
export const waiting = (over: Partial<State> = {}, seconds: unknown = 120) => { const r = rig(over); r.heard(r.ask(seconds)); return r; };
export const DUE = 2 * MIN + WAIT_SETTLE_MS;
