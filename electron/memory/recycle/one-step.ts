// Swapping something of hers through the bin without losing a save made at the same moment (docs/claude/2026-12-11-profile-restore-one-step.md).
// A whole 「画像和日记」 entry spans six stores with six write queues. Finding it back was: copy what is there now, put the copy into the bin, write the old one
// over it. A save that landed after the copy was in neither place; deleting had the same gap between the copy and the removal.
// Now each store answers `exchange`: as ONE step of its own write queue it looks at what is there, and only when that is exactly the copy the bin already has
// does it write the old one (or take it out). When it is not, it changes nothing and hands over what is there; the caller puts THAT into the bin and asks again
// (exchangeKept). So at any moment what is about to go is in the bin, whatever is saved meanwhile.
//  Why not one lock over all six queues: the profile's queue waits for the plans' and look-backs' ones, and the bin's queue for the moving memory's (an entry
//  that expires, recycle-wiring.ts finalize). Held together, an innocent order of waiting would stop every save for good. Here a step of one store only ever
//  touches that store's own files, so it can wait for nobody.
//  What this does not promise: the six are not swapped at one instant. A process that stops in the middle leaves some of them old and some new; the entry is
//  still in the bin and so is the copy of what was replaced, and finding it back again finishes the rest.
// No Electron import.
import { rm } from 'node:fs/promises';
import { allowedRels, captureFiles, capturedEntries, insideRoot, placeBytes, stageBytes, type CapturedFiles, type MomentCheck } from './ports';
import { sameData } from './safe-steps';
import type { MemoryScope } from '../../../shared/memory/memory';

/** What a step came to. `touched`: the store's files were changed, so what it holds in memory has to be read from them again. */
export interface StepOutcome { touched: boolean }
/** 'look': nothing is changed; 'take': what is there goes; 'put': the bin's copy is written. */
export type StepKind = 'look' | 'take' | 'put';
/**
 * A store's own part of it: `run` as one step of its write queue. A change it holds that did not reach the disk is written first (when the disk refuses, it
 * throws and `run` never starts); when `run` touched the files, what is held is dropped before the next step of the queue. When `run` throws, nothing was touched.
 */
export type OneStep<T = MemoryScope> = <R extends StepOutcome>(scope: T, kind: StepKind, run: () => Promise<R>) => Promise<R>;

/** `done`: what was asked is so now. Not done: something else than `expected` is there (`now`), and nothing was changed. */
export interface Exchanged { done: boolean; now: unknown }
/** What rides in the profile part's entry has to be exchangeable (the type makes a port without it a compile error). */
export interface ExchangePort<T = MemoryScope> {
  /** What is there now, the store's unsaved changes included. */
  look(scope: T): Promise<unknown>;
  /**
   * In one step of the store's queue: what is there is exactly `expected` (null: nothing) → it becomes `put` (null: taken out). Throws, with what was there
   * still there, when the disk refuses. `refuse` (2026-12-25): asked first in that same step when something is to be written; it throws when it may not
   * be written any more (「允许记录」 turned off while this was waiting for its turn: nothing is put under a switch that is off).
   */
  exchange(scope: T, expected: unknown, put: unknown, refuse?: () => void): Promise<Exchanged>;
}

/** The one-step exchange over the files of one connection (or of one character). */
export function exchangePort<T = MemoryScope>(options: { root(): string; rels(scope: T): string[]; step: OneStep<T> }): ExchangePort<T> {
  return {
    look: async scope => (await options.step(scope, 'look', async () => ({ touched: false, now: await captureFiles(options.root(), options.rels(scope)) }))).now,
    exchange: async (scope, expected, put, refuse) => {
      const root = options.root(), rels = options.rels(scope), allowed = allowedRels(rels);
      const result = await options.step(scope, put === null ? 'take' : 'put', async () => {
        if (put !== null) refuse?.();
        const now = await captureFiles(root, rels);
        if (sameData(now, put)) return { touched: false, done: true, now };
        if (!sameData(now, expected ?? null)) return { touched: false, done: false, now };
        const failed = await swapFiles(root, now, put as CapturedFiles | null, allowed);
        return failed ? { touched: !failed.undone, done: false, now, error: failed.error } : { touched: true, done: true, now: await captureFiles(root, rels) };
      });
      if ('error' in result) throw result.error;
      return { done: result.done, now: result.now };
    },
  };
}

/**
 * The files of `now` become those of `put` (null: they go). Everything new is written beside its place first, so a full disk (or a copy that is not whole)
 * is met before anything is touched; then the names change. When that fails part-way, what was there is put back. Resolves to null, or to why it failed and whether all of it was undone.
 */
async function swapFiles(root: string, now: CapturedFiles | null, put: CapturedFiles | null, allowed: (rel: string) => boolean): Promise<{ error: unknown; undone: boolean } | null> {
  const staged: { rel: string; temporary: string }[] = [], moved: string[] = [];
  try {
    for (const [rel, base64] of put ? capturedEntries(put, allowed) : []) staged.push({ rel, temporary: await stageBytes(insideRoot(root, rel), Buffer.from(base64, 'base64')) });
    for (const { rel, temporary } of staged) { await placeBytes(temporary, insideRoot(root, rel)); moved.push(rel); }
    for (const rel of Object.keys(now?.files ?? {})) if (!put || !Object.hasOwn(put.files, rel)) { await rm(insideRoot(root, rel), { force: true }); moved.push(rel); }
    return null;
  } catch (error) {
    for (const { temporary } of staged) await rm(temporary, { force: true }).catch(() => undefined);
    let undone = true;
    for (const rel of moved) {
      const file = insideRoot(root, rel), was = now?.files[rel];
      try { if (was === undefined) await rm(file, { force: true }); else await placeBytes(await stageBytes(file, Buffer.from(was, 'base64')), file); } catch { undone = false; }
    }
    return { error, undone };
  }
}

/** What the bin has of one row for one target, and how it gets something newer (a throw: the bin cannot be written; then the row stays as it is). */
export interface KeptCopy { copy(): unknown; keepAgain(now: unknown): Promise<void> }

/** How often a row is kept again before this try gives up (a store saving over and over; the entry stays for another try). */
const EXCHANGE_TRIES = 8;
/**
 * Exchanges one row until it went through: each time something newer is there, `keepAgain` puts that into the bin first (it throws when the bin cannot be
 * written: then the row stays as it is). Resolves to whether the row now reads as `put`.
 */
export async function exchangeKept<T = MemoryScope>(port: Pick<ExchangePort<T>, 'exchange'>, scope: T, put: unknown, kept: KeptCopy, refuse?: () => void): Promise<boolean> {
  for (let tries = 0; tries < EXCHANGE_TRIES; tries++) {
    const result = await port.exchange(scope, kept.copy() ?? null, put, refuse);
    if (result.done) return sameData(result.now ?? null, put ?? null); // read back in the same step
    await kept.keepAgain(result.now);
  }
  return false;
}

// ---- deleting and finding back a whole character (character.ts): some thirty rows, most without a file of their own to exchange ----

/**
 * Two captures hold the same, wherever in a shared list or object hers stand: `{ at, value }` is keyed-part.ts's place, and taking out one connection's
 * records moves the places of the next one's.
 */
export const sameHeld = (a: unknown, b: unknown): boolean => sameData(withoutPlaces(a), withoutPlaces(b));
function withoutPlaces(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutPlaces);
  if (!value || typeof value !== 'object') return value;
  const keys = Object.keys(value);
  if (keys.length === 2 && Object.hasOwn(value, 'at') && Object.hasOwn(value, 'value')) return { value: withoutPlaces((value as { value: unknown }).value) };
  return Object.fromEntries(keys.map(key => [key, withoutPlaces((value as Record<string, unknown>)[key])]));
}

/** Runs `change` (which hands what is there to `check` inside the store's own step) until the bin has exactly what is there at that moment. */
async function untilKept(kept: KeptCopy, change: (check: MomentCheck) => Promise<unknown>): Promise<boolean> {
  for (let tries = 0; tries < EXCHANGE_TRIES; tries++) {
    let newer: { now: unknown } | null = null;
    try {
      await change(now => {
        if (now === null || now === undefined || sameHeld(now, kept.copy() ?? null)) return;
        newer = { now };
        throw new Error('something newer is there');
      });
      return true;
    } catch (error) {
      if (!newer) throw error;
      await kept.keepAgain((newer as { now: unknown }).now);
    }
  }
  return false;
}
type Row<T> = { capture(target: T): Promise<unknown>; remove(target: T, captured: unknown, check?: MomentCheck): Promise<unknown>; restore(target: T, captured: unknown, check?: MomentCheck): Promise<void> } & Partial<ExchangePort<T>>;

/** One row of hers goes, with exactly what goes in the bin first. Resolves to whether it went; throws, with what was there still there, when its store refuses. */
export function takeKept<T>(port: Row<T>, target: T, kept: KeptCopy): Promise<boolean> {
  if (port.exchange) return exchangeKept(port as Pick<ExchangePort<T>, 'exchange'>, target, null, kept);
  return untilKept(kept, check => port.remove(target, kept.copy() ?? null, check));
}
/** One row of hers is written back; whatever it would write over goes into the bin first. Resolves to whether it was written. */
export function putKept<T>(port: Row<T>, target: T, captured: unknown, kept: KeptCopy): Promise<boolean> {
  if (port.exchange) return exchangeKept(port as Pick<ExchangePort<T>, 'exchange'>, target, captured, kept);
  return untilKept(kept, check => port.restore(target, captured, check));
}
