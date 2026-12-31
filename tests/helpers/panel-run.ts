/**
 * One run of the app for the full-screen panel's switches (tests/panel-switches.test.ts, tests/panel-watch.test.ts): the real switches
 * (createPerceptionSwitches), media runtime, permission bundle, entry, profile file, and the panel's wiring (electron/wiring/
 * unbound-switches-wiring.ts); only the windows, the capture devices and the other senses are stand-ins. Every "on" of a sense is written
 * down in order, so "never read again" is checked on every step, not only at the end.
 */
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createEntryBundle } from '../../electron/unbound/entry-bundle';
import { BUNDLE_ITEMS, BUNDLE_SIGNATURE, bundleFactsFrom, bundleSwitch, type BundleOutcome, type BundleSession } from '../../electron/unbound/permission-bundle';
import { until } from './until';
import { UnboundEntry } from '../../electron/unbound/entry';
import { UnboundEntryStore, type UnboundEntryStoreDeps } from '../../electron/unbound/entry-store';
import { wireUnboundSwitches } from '../../electron/wiring/unbound-switches-wiring';
import { createPerceptionSwitches, type IpcHandler } from '../../electron/safety/agent-channel/bridge';
import { MediaRuntime } from '../../electron/senses/media-runtime';
import { AudioCaptureHost } from '../../electron/senses/audio-capture-host';
import type { AudioCaptureDescriptor, AudioCaptureState } from '../../shared/senses/audio-capture';
import type { AmbientRefusal } from '../../electron/senses/asr/ambient-route';
import { noteReadingSwitched, noteRuntimeSwitched, noteSwitched, onSwitched, splitSwitchedBy, switchedBy } from '../../electron/senses/switch-hand';
import type { MediaOwner } from '../../shared/foundation/runtime-state';
import type { UnboundState } from '../../shared/unbound/scene';

const tick = () => new Promise(resolve => setTimeout(resolve, 0));
/** What the profile file is still writing: a switch waits for it, and on a busy machine the disk takes longer than any count of turns. */
const writing = new Set<Promise<unknown>>();
const onDisk = <T>(work: Promise<T>): Promise<T> => { writing.add(work); const done = () => { writing.delete(work); }; work.then(done, done); return work; };
/** Everything that needs no time has happened, the writing included. */
export const settle = async () => { for (let wrote = true; wrote;) { for (let i = 0; i < 8; i++) await tick(); wrote = writing.size > 0; await Promise.allSettled([...writing]); } };
export { until };
export const FACE = { supported: true, installed: true, enrolled: 3 };

/** One run of the app on a profile folder: she can go out and come back, the switches are real, `reads` is every sense that came on, in order. */
export async function run(t: TestContext, directory: string, options: { refuse?: 'needs-component'; callOpenedMicrophone?: () => boolean; save?: (session: BundleSession | null) => Promise<void>; saveFace?: () => Promise<void>; files?: UnboundEntryStoreDeps } = {}) {
  let blocked = options.refuse ?? null;
  const reads: string[] = [], asks: string[] = [];
  const runtime = new MediaRuntime(undefined, { mode: () => blocked ? 'blocked' : 'local', blocked: () => blocked ?? 'unavailable' }, { blocked: () => blocked });
  // The computer's sound as electron/wiring/senses-listen-wiring.ts keeps it: its two uses, the rhythm (on with them, and alone when the words are
  // refused), a capture that failed, and why the words cannot come.
  const audio = { music: false, movie: false, failed: false, words: null as AmbientRefusal | null };
  // The rhythm is the real capture host's; only its window is a stand-in, which confirms a release at once (held: as long as a test says).
  const issued = new Map<string, AudioCaptureDescriptor>(), unreleased: AudioCaptureDescriptor[] = [];
  let holding = false;
  const release = (d: AudioCaptureDescriptor) => { capture.ack(d.owner, { id: d.id, source: d.source, revision: d.revision, phase: 'released' }); };
  const published = (state: AudioCaptureState) => {
    for (const source of ['system-audio', 'microphone'] as const) {
      const now = state.slots[source], before = issued.get(source);
      if (now) issued.set(source, now);
      else if (before) { issued.delete(source); if (holding) unreleased.push(before); else queueMicrotask(() => release(before)); }
    }
  };
  const capture = new AudioCaptureHost({ available: () => true, publish: published, lost: () => {} });
  const rhythm = (on: boolean) => { capture.setDance(on); };
  const opening = new Set<string>();
  let face = false, mode: UnboundState = 'normal', slow: (() => Promise<void>) | null = null;
  const window = (id: number) => ({ isDestroyed: () => false, isVisible: () => true, isMinimized: () => false, webContents: { id, isDestroyed: () => false, send: () => {} } });
  const owner = (id: number): MediaOwner => id === 2 ? 'pet' : 'controls'; // no-pet-ok: MediaOwner's own name for the companion window
  const seen = () => ({ camera: runtime.state.cameraLocal === true, images: runtime.state.cameraImages === true, microphone: runtime.state.voiceInput === true, screen: runtime.state.screenSharing === true, listen: audio.music || audio.movie || capture.dancing('system-audio'), face });
  let last = seen();
  const look = () => { const now = seen(); for (const item of BUNDLE_ITEMS) if (now[item] && !last[item]) reads.push(item); last = now; };
  const view = () => ({ sources: { 'system-audio': { music: { intent: audio.music }, movie: { intent: audio.movie }, capture: { phase: audio.failed ? 'error' : audio.music || audio.movie ? 'ready' : 'off' } } } });
  // The three handlers exactly as electron/wiring registers them (tests/audio-reading-app-wiring.test.ts runs the registrations themselves).
  const setRuntimeState: IpcHandler = (event, value) => { const { by, request } = splitSwitchedBy(value); const next = runtime.update(request, owner(event.sender.id)); look(); noteRuntimeSwitched(by, request, next); return next; };
  const setAudioReadingIntent: IpcHandler = async (_event, value) => {
    const { by, request } = splitSwitchedBy(value), v = request as { source: string; purpose: 'music' | 'movie'; enabled: boolean };
    if (v.enabled && audio.words) { rhythm(true); look(); noteReadingSwitched(by, v, capture.dancing('system-audio'), audio.words); return; } // I-016: no words, the rhythm still on
    audio[v.purpose] = v.enabled; const on = audio.music || audio.movie; rhythm(on); if (!on) audio.failed = false; look(); noteReadingSwitched(by, v, on);
  };
  const handlers: Record<string, IpcHandler> = {
    getRuntimeState: () => ({ ...runtime.state }), setRuntimeState, setAudioReadingIntent,
    getAudioReadingView: () => view(), getAudioCaptureState: () => capture.getState(),
    getFaceCheck: () => ({ enabled: face, phase: 'ready' }),
    setFaceCheck: async (_event, value, by) => { face = value === true; look(); noteSwitched({ item: 'face', asked: face, on: face, by: switchedBy(by) }); await options.saveFace?.(); },
  };
  // no-pet-ok: the shared switches' port name for the companion window
  const switches = createPerceptionSwitches({ operations: new Map(Object.entries(handlers)), controls: () => window(1), pet: () => window(2), admit: (_guard, go) => go() });
  const store = new UnboundEntryStore(directory, options.files);
  await store.ready;
  const setSession = store.setSession.bind(store), setOff = store.setOff.bind(store);
  store.setSession = session => onDisk(setSession(session)); store.setOff = (items, unsure) => onDisk(setOff(items, unsure));
  let ticker: (() => void) | null = null;
  const outcomes: BundleOutcome[] = [];
  const bundle = await createEntryBundle(store, {
    read: () => bundleFactsFrom(switches.read()), face: () => FACE,
    set: async (item, on, guard) => { if (on) asks.push(item); if (slow) await slow(); const { kind, purposes } = bundleSwitch(item, on); await switches.set(kind, on, purposes, guard, 'app'); },
    ...(options.save ? { save: options.save } : {}), callOpenedMicrophone: options.callOpenedMicrophone, out: () => mode !== 'normal',
    every: (_ms, go) => { ticker = go; return () => { ticker = null; }; },
  });
  const stop = onSwitched(note => bundle.switched(note)); t.after(stop);
  const entry = new UnboundEntry({ state: () => mode, enter: () => { mode = 'unbound'; }, exit: () => { mode = 'normal'; entry.modeChanged(mode); },
    ask: async () => ({ confirmed: true, remember: false }), skipAsk: () => BUNDLE_SIGNATURE, setSkipAsk: async () => {}, bundle, read: () => bundleFactsFrom(switches.read()), face: () => FACE, outcome: o => outcomes.push(o) });
  const wired = wireUnboundSwitches({ switches: () => switches, turnedOff: () => bundle.turnedOff, settled: () => bundle.settled(), cameraHeld: () => runtime.state.cameraHeld === true, view: () => view() as never, opening: source => opening.has(source), wordsBlocked: () => audio.words, state: () => mode });
  const panel = wired.switches;
  t.after(() => panel.dispose());
  const sender = (id: number) => ({ sender: { id }, senderFrame: null }) as never;
  return {
    /** The window keeps the released captures unconfirmed until this is called again with false. */
    holdRelease: async (on: boolean) => { holding = on; if (!on) { for (const d of unreleased.splice(0)) release(d); } await settle(); look(); }, capture,
    runtime, audio, opening, switches, bundle, entry, panel, watch: wired.watch, outsideLine: wired.outsideLine, reads, asks, outcomes, seen, store,
    go: async () => { await entry.toggle(); entry.modeChanged('unbound'); await until(() => slow !== null || bundle.active); await settle(); },
    out: async () => { const before = outcomes.length; await entry.toggle(); entry.modeChanged('unbound'); await until(() => outcomes.length > before); },
    back: async () => { await entry.toggle(); await until(() => !bundle.active); await bundle.restore('exit'); await store.setSession(null); },
    /** The run ends as it is (she may be out); everything it wrote is on disk. */
    dies: async () => { stop(); panel.dispose(); await store.setSession(bundle.current); },
    /** Her page or her mode says "out" again (she walked, her page reloaded). */
    again: async () => { entry.modeChanged('unbound'); await settle(); },
    /** One of the bundle's own seconds, and nothing awaited. */
    second: () => { ticker?.(); },
    /** The mode alone, told to nobody (`entry.modeChanged` tells it). */
    turn: (next: UnboundState) => { mode = next; },
    seconds: async (n: number) => { for (let i = 0; i < n; i++) { ticker?.(); await settle(); } },
    /** A click in a window of the app (the companion toolbar 2, the control window 1); `by` only when the page itself did it. */
    click: (patch: object, id = 2) => handlers.setRuntimeState!(sender(id), patch), sound: (value: object) => handlers.setAudioReadingIntent!(sender(2), value), faceClick: (on: boolean) => handlers.setFaceCheck!(sender(1), on),
    /** The host itself, past the switches (a turn ended, a call, a device gone). */
    host: (patch: object) => { runtime.update(patch, 'pet'); look(); }, hostSound: (on: boolean) => { audio.music = audio.movie = on; rhythm(on); look(); }, // no-pet-ok: MediaOwner value
    unblock: () => { blocked = null; }, hold: (gate: (() => Promise<void>) | null) => { slow = gate; }, get mode() { return mode; },
  };
}
export type Run = Awaited<ReturnType<typeof run>>;
export async function profile(t: TestContext): Promise<string> { const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-hearts-panel-')); t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 25 })); return directory; } // a save may still be landing
