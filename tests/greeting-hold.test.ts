// 2026-11-27 (I-252, decisions checklist 1-22, docs/claude/2026-11-27-i252-memory-small-fixes.md). The explicit 「新对话」 button showed her
// greeting each click (kept) and also asked the host to archive it each time, leaving proactive 「开场问候」 records on the chat memory page
// before the user had said anything. Now the window holds the wish until the user sends: clicks alone archive nothing, the first send
// archives it once, a later clear or a chat that already happened (the other window, a voice turn) makes a held one stale.
// The window's pieces are the real ones (greeting presenter, hold); the host side is the real GreetingArchive on a real MemoryStore.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MemoryStore } from '../electron/memory/memory';
import { GreetingArchive } from '../electron/brain/long-chat/greeting';
import { createGreetingHold } from '../src/brain/greeting-hold';
import { presentGreetingLine } from '../src/brain/greeting-presenter';

interface Window { idle(): Promise<unknown>; asks(): number; click(): void; clearWithoutGreeting(): void; send(): void; chatHappened(): void; archived(): number }

async function rig(run: (window: Window) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-greeting-hold-'));
  const memory = new MemoryStore(directory);
  try {
    await memory.load();
    const scope = { characterId: 'gene', providerScope: 'claude:fixture' };
    let ids = 0;
    const archive = new GreetingArchive({ enabled: true, memory: () => memory, scope: () => scope, greeting: () => 'Hi, I am here.', identity: () => 'a', id: () => `greeting-${++ids}` });
    let asked = Promise.resolve<unknown>(true), asks = 0;
    // The window's own state: chatRefillGeneration (clearChat and refillChat move it) and how many lines `history` holds.
    let generation = 0, historyLength = 0;
    const hold = createGreetingHold(() => { asks++; asked = archive.remember(); }, () => generation);
    const greeted = new Set<string>();
    const present = () => presentGreetingLine({ card: () => ({ id: 'gene', greeting: 'Hi, I am here.' }), companionBubble: null, row: () => {}, mayVoice: () => false,
      stopSpeech: () => {}, hostVoice: async () => true, speechTurn: () => 0, speak: async () => {}, ended: () => {}, remember: () => hold.hold(), newId: () => 'x' }, greeted);
    await run({
      asks: () => asks, idle: () => asked,
      click() { generation++; historyLength = 0; present(); historyLength = 1; }, // clearChat(true, true): the greeting seeds history
      clearWithoutGreeting() { generation++; historyLength = 0; }, // clearChat(false): a switch or a settings change
      send() { if (!historyLength) historyLength = 1; hold.flush(historyLength > 1); }, // sendChat, just before the host call (it seeds history when empty)
      chatHappened() { historyLength += 2; }, // the other window's turn reached this window's history
      archived: () => memory.chatWindowSource(scope).filter(line => line.origin?.sources.includes('greeting')).length,
    });
    await asked;
  } finally { await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); }
}

test('new conversation clicked three times with nothing said: she greets each time, the memory page keeps no record', async () => {
  await rig(async window => {
    window.click(); window.click(); window.click();
    await window.idle();
    assert.equal(window.archived(), 0);
  });
});

test('the first message after the clicks archives her greeting once, and not again for the second message', async () => {
  await rig(async window => {
    window.click(); window.click(); window.click();
    window.send();
    await window.idle();
    assert.equal(window.archived(), 1);
    window.send(); window.send();
    await window.idle();
    assert.equal(window.archived(), 1);
    assert.equal(window.asks(), 1, 'the host was asked once, not once per message (its own dedup is not what holds this)');
  });
});

test('a conversation that already happened elsewhere makes the held greeting stale: it is not archived after that conversation', async () => {
  await rig(async window => {
    window.click(); window.chatHappened(); window.send();
    await window.idle();
    assert.equal(window.archived(), 0);
    assert.equal(window.asks(), 0);
  });
});

test('a later clear without a greeting (switch, settings) makes it stale too', async () => {
  await rig(async window => {
    window.click(); window.clearWithoutGreeting(); window.send();
    await window.idle();
    assert.equal(window.archived(), 0);
    assert.equal(window.asks(), 0);
  });
});

test('the hold is one wish: holding twice flushes once, a drop forgets it', () => {
  let asked = 0;
  const hold = createGreetingHold(() => { asked++; });
  assert.equal(hold.flush(false), false);
  hold.hold(); hold.hold();
  assert.equal(hold.held, true);
  assert.equal(hold.flush(false), true);
  assert.equal(hold.flush(false), false);
  hold.hold(); hold.drop();
  assert.equal(hold.flush(false), false);
  assert.equal(asked, 1);
});
