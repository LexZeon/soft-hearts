// 2026-12-26 (trial of f25fe70bf, D3; docs/claude/2026-12-26-night-mic.md): after her page had died too often and was left dead, the
// microphone said 正在打开 for ever: the window was still on the screen, so the opening was handed to a page that could not answer.
// A dead page holds no device, and an opening nobody answers ends.
// Reads as text (test-affected selects it): 'electron/wiring/senses-listen-wiring.ts'.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { watchPage, type PageHostWindow } from '../electron/foundation/page-life/host';
import { AudioCaptureHost } from '../electron/senses/audio-capture-host';
import { OPENING_WAIT_MS } from '../electron/senses/opening-wait';
import { MediaRuntime } from '../electron/senses/media-runtime';
import { canHoldCapture, pageRunning } from '../electron/senses/page-running';
import type { AudioCaptureState } from '../shared/senses/audio-capture';

const COMPANION = 'pet' as const; // no-pet-ok: the companion window's id in every capture message
const page = (crashed: boolean) => ({ isDestroyed: () => false, webContents: { isCrashed: () => crashed } });

test('a window that is on the screen with a dead page holds no capture; a living one does; one off the screen does not', () => {
  assert.equal(canHoldCapture(page(true), () => true), false);
  assert.equal(canHoldCapture(page(false), () => true), true);
  assert.equal(canHoldCapture(page(false), () => false), false);
  assert.equal(canHoldCapture(null, () => true), false);
});

test('the listen wiring asks that before it hands a device to a window', () => {
  const source = fs.readFileSync(new URL('../electron/wiring/senses-listen-wiring.ts', import.meta.url), 'utf8');
  assert.match(source, /return canHoldCapture\(owner === 'pet' \? pet : controls, onScreen\); \},/); // no-pet-ok: the wiring's existing names
  assert.match(source, /look\.media\.pageRunning = owner => pageRunning\(windowOf\(owner\)\);/);
  assert.match(source, /intent\.enabled && \(sender !== pet\?\.webContents\.id \|\| !canHoldCapture\(pet, onScreen\)\)/); // no-pet-ok: the wiring's existing names
});

test('「发图片」 does not turn on for a window whose page is dead: it says so instead of reading as on', () => {
  const media = new MediaRuntime();
  media.pageRunning = () => false;
  assert.throws(() => media.update({ cameraImages: true }, COMPANION), /页面没在运行/);
  assert.equal(media.state.cameraSharing, false);
  assert.equal(media.cameraOpening(), false, 'nothing waits for a frame');
  media.pageRunning = () => true;
  assert.equal(media.update({ cameraImages: true }, COMPANION).cameraImages, true);
  media.pageRunning = () => false;
  assert.equal(media.update({ screenSharing: true }, COMPANION).cameraImages, true, 'what is on already is not this change');
  assert.equal(media.update({ cameraSharing: false }, COMPANION).cameraSharing, false, 'off always works');
});

/** A window whose page is watched as the app watches it (electron/foundation/page-life/host.ts); the retry waits until the test runs it. */
function watched() {
  const heard = new Map<string, ((...args: any[]) => void)[]>(), waits: (() => void)[] = [];
  const contents = { isDestroyed: () => false, isCrashed: () => false, isDevToolsOpened: () => false, forcefullyCrashRenderer: () => {},
    mainFrame: { executeJavaScript: async () => 0 }, on: (event: string, listener: (...args: any[]) => void) => { heard.set(event, [...(heard.get(event) ?? []), listener]); } };
  const win = { isDestroyed: () => false, webContents: contents };
  let loads = (): Promise<unknown> => Promise.resolve();
  watchPage(win as unknown as PageHostWindow, { closing: () => false, load: () => loads(), record: () => {}, lost: () => {}, back: () => {}, stopped: () => {},
    later: run => { waits.push(run); return () => { const at = waits.indexOf(run); if (at >= 0) waits.splice(at, 1); }; }, every: () => () => {} });
  const emit = (event: string, ...args: any[]) => { for (const listener of heard.get(event) ?? []) listener(...args); };
  emit('did-finish-load');
  return { win, emit, failNext: () => { loads = () => Promise.reject(Object.assign(new Error('no page'), { errno: -6 })); }, loadNext: () => { loads = async () => {}; },
    retry: async () => { waits.pop()!(); await new Promise<void>(resolve => setImmediate(resolve)); } };
}

test('「发图片」 does not turn on for a window whose page did not load, and does again once it has (no dead process: the page is just not there)', async () => {
  const page = watched(), media = new MediaRuntime();
  media.pageRunning = () => pageRunning(page.win);
  page.emit('did-fail-load', {}, -3, '', '', true); // replaced by another navigation: nothing happened
  page.emit('did-fail-load', {}, -6, '', '', false); // a frame inside it
  assert.equal(pageRunning(page.win), true);
  page.failNext();
  page.emit('did-fail-load', {}, -6, '', '', true);
  assert.equal(canHoldCapture(page.win, () => true), false);
  assert.throws(() => media.update({ cameraImages: true }, COMPANION), /页面没在运行/);
  assert.equal(media.state.cameraSharing, false);
  await page.retry(); // that one failed too
  assert.throws(() => media.update({ cameraImages: true }, COMPANION), /页面没在运行/);
  page.loadNext();
  await page.retry();
  assert.equal(media.state.cameraSharing, false, 'nothing turns it on by itself');
  assert.equal(media.update({ cameraImages: true }, COMPANION).cameraImages, true);
});

function fixture() {
  let sequence = 0;
  const timers = new Set<{ run(): void; ms: number }>();
  const published: AudioCaptureState[] = [], lost: unknown[][] = [];
  const host = new AudioCaptureHost({
    available: () => true, publish: state => { published.push(structuredClone(state)); },
    lost: (source, owner, token, deviceLost) => { lost.push([source, owner, token?.epoch ?? null, deviceLost]); },
    id: () => `capture-${++sequence}`,
    later: (run, ms) => { const timer = { run, ms }; timers.add(timer); return () => timers.delete(timer); },
  });
  const pass = () => { for (const timer of [...timers]) { timers.delete(timer); timer.run(); } };
  const ack = (phase: 'ready' | 'released', value = published.flatMap(s => s.slots.microphone ?? []).at(-1)!) =>
    host.ack(value.owner, { id: value.id, source: value.source, revision: value.revision, phase });
  return { host, timers, lost, published, pass, ack };
}

test('a microphone nobody reports ready is given up, said, and can be asked for again', () => {
  const f = fixture();
  f.host.setChat(COMPANION);
  assert.equal(f.host.opening('microphone'), true);
  assert.deepEqual([...f.timers].map(t => t.ms), [OPENING_WAIT_MS]);
  f.pass();
  assert.equal(f.host.opening('microphone'), false);
  assert.equal(f.host.getState().slots.microphone, null);
  assert.deepEqual(f.lost, [['microphone', COMPANION, null, 'timeout']]);
  // The window never said it let go: the next opening waits for that, and that wait ends too.
  f.host.setChat(COMPANION);
  assert.equal(f.host.opening('microphone'), true);
  f.pass();
  assert.equal(f.host.opening('microphone'), false);
  assert.equal(f.lost.length, 2);
  assert.equal(f.timers.size, 0);
});

test('a late "ready" after giving up opens nothing', () => {
  const f = fixture();
  f.host.setChat(COMPANION);
  const asked = f.published.at(-1)!.slots.microphone!;
  f.pass();
  assert.equal(f.ack('ready', asked), false);
  assert.equal(f.host.getState().slots.microphone, null);
});

test('a microphone that says it is ready, or is turned off, is not timed', () => {
  const f = fixture();
  f.host.setChat(COMPANION);
  f.ack('ready');
  assert.equal(f.timers.size, 0);
  f.host.setChat(null);
  f.ack('released');
  f.host.setChat(COMPANION);
  f.host.setChat(null);
  assert.equal(f.timers.size, 0);
  assert.deepEqual(f.lost, []);
});

test('a listening capture that never opens rejects its wait and is told by its token', async () => {
  const f = fixture();
  const lease = f.host.acquire({ scopeId: 'scope', source: 'system-audio', epoch: 3, signal: new AbortController().signal });
  f.pass();
  await assert.rejects(lease);
  assert.deepEqual(f.lost, [['system-audio', COMPANION, 3, 'timeout']]);
});
