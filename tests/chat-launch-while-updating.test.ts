// 2026-12-25 (docs/claude/2026-12-25-night-limit.md): Claude Code updates itself while the app runs, and for a moment its file is not there. Fake waits, fake launchers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chatLaunch, provideChatLaunch } from '../electron/brain/chat-slot/launch';
import { EDITION, type Edition } from '../shared/foundation/edition.mjs';

/** A slot whose program is found or not as `there` says; every wait passes at once and is counted. */
function slot(agent: string) {
  const state = { there: true, looked: 0, waited: 0, backAfter: Infinity };
  provideChatLaunch(agent, async () => { state.looked++; if (!state.there) throw new Error('未找到'); return { program: 'C:\\bin\\x.exe', leadingArgs: [] }; });
  const edition = { ...EDITION, slots: { ...EDITION.slots, chat: agent } } as unknown as Edition;
  return { state, launch: () => chatLaunch(edition, async ms => { state.waited += ms; if (state.waited >= state.backAfter) state.there = true; }) };
}

test('gone for a moment while it is being updated: waited for, and nobody hears that it is missing', async () => {
  const { state, launch } = slot('test-updating');
  await launch();
  assert.equal(state.waited, 0);
  state.there = false; state.backAfter = 1500;
  assert.equal((await launch()).program, 'C:\\bin\\x.exe');
  assert.equal(state.waited, 1500);
});

test('really gone: said after a few seconds, and from then on at once', async () => {
  const { state, launch } = slot('test-uninstalled');
  await launch();
  state.there = false;
  await assert.rejects(launch(), /未找到/);
  assert.ok(state.waited > 0 && state.waited <= 5_000, `${state.waited}`);
  const before = state.waited;
  await assert.rejects(launch(), /未找到/);
  assert.equal(state.waited, before);
});

test('never found in this run (not installed): said at once', async () => {
  const { state, launch } = slot('test-never-installed');
  state.there = false;
  await assert.rejects(launch(), /未找到/);
  assert.equal(state.waited, 0);
});
