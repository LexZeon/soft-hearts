// T-661 (Codex IPC audit, 2026-11-26; docs/claude/2026-11-27-codex-five-audits.md): the full-screen panel's 「设为默认位置」 host
// handler folded any value that was not `true` into "clear", so a wrong-typed argument (a string, null, a number, nothing) wiped the
// user's saved default place. The preload already refuses wrong types; the host now checks too: only an explicit boolean changes
// the place, anything else changes nothing, writes no journal row and answers the look as it is (the company row's rule, I-209).
import './helpers/app-stand-in/boot'; // Electron stand-ins: input-window.ts loads under node (imported dynamically below, after the hooks)
import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { panelPlace, type PanelPlaceRow } from '../electron/unbound/place-panel';
import { InputCallBridge } from '../electron/unbound/input-call';
import { UNBOUND_INPUT_CHANNELS } from '../electron/unbound/input-preload-api';
import { standInState } from './helpers/app-stand-in/electron';

/** A place keeper stand-in: whether a default place is saved, and every clear / keep it was asked for. */
function keeper(initial: boolean) {
  const state = { saved: initial, calls: [] as string[] };
  return { state, places: {
    look: () => ({ set: state.saved, here: true }),
    clear: () => { state.saved = false; state.calls.push('clear'); },
    keepHere: () => { state.saved = true; state.calls.push('keep'); return 'kept' as const; },
  } };
}

const WRONG: readonly unknown[] = ['false', 'true', null, 0, 1, undefined, {}, []];

test('panelPlace: only an explicit boolean keeps or clears the default place; any other value changes nothing', async () => {
  const k = keeper(true), rows: PanelPlaceRow[] = [];
  const panel = panelPlace({ places: () => k.places, journal: row => rows.push(row) });
  for (const value of WRONG) {
    const look = await panel.set(value);
    assert.equal(k.state.saved, true, `a wrong type (${JSON.stringify(value)}) must keep the saved place`);
    assert.deepEqual(look, { set: true, here: true });
  }
  assert.deepEqual(k.state.calls, [], 'a wrong type never reaches the keeper');
  assert.equal(rows.length, 0, 'a wrong type writes no journal row');
  assert.deepEqual(await panel.set(false), { set: false, here: true, refused: null });
  assert.deepEqual(await panel.set(true), { set: true, here: true, refused: null });
  assert.deepEqual(rows.map(row => row.action), ['clear', 'keep']);
});

test('the input box\'s set-place handler passes a wrong type through to the check (no "clear" on a wrong type)', async () => {
  const { InputBoxWindow } = await import('../electron/unbound/input-window');
  const k = keeper(true), rows: PanelPlaceRow[] = [];
  const box = new InputBoxWindow({
    page: { electronDir: tmpdir(), distDir: tmpdir() },
    submit: () => ({ ok: true }),
    cancel: () => {},
    call: new InputCallBridge(),
    state: () => 'unbound',
    place: panelPlace({ places: () => k.places, journal: row => rows.push(row) }),
  });
  try {
    box.open({ x: 0, y: 0, width: 320, height: 78 });
    const { webContents } = standInState.windows.at(-1)! as unknown as { webContents: { mainFrame: unknown } };
    const event = { sender: webContents, senderFrame: webContents.mainFrame };
    const handler = standInState.handlers.get(UNBOUND_INPUT_CHANNELS.setPlace);
    assert.ok(handler);
    for (const value of WRONG) await handler(event, value);
    assert.equal(k.state.saved, true, 'a wrong type through the IPC must keep the saved place');
    assert.equal(rows.length, 0);
    assert.deepEqual(await handler(event, false), { set: false, here: true, refused: null });
    assert.equal(k.state.saved, false);
  } finally {
    box.dispose();
  }
});
