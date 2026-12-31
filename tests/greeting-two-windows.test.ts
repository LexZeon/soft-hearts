// 2026-11-28 (docs/claude/2026-11-28-first-greeting-race.md). Pretrial K15: on a busy machine the companion window's bubble and voice for her first
// greeting were 0. Both windows refill and show it; the chat page archived first, the host's `opened` turned true, and the companion's gate
// closed. Now the chat page asks the host with a mode and the host archives for it only while the companion window is not alive.
// Real CompanionService (temporary folder) and GreetingArchive; the two windows are the real gate and presenter with the host rule between.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService } from '../electron/brain/companion';
import { GreetingArchive, greetingArchiveWanted } from '../electron/brain/long-chat/greeting';
import type { ProviderConfig } from '../shared/foundation/settings';
import { mayShowOpeningGreeting } from '../src/brain/greeting-gate';
import { greetingArchiveMode, presentGreetingLine, type GreetingArchiveMode } from '../src/brain/greeting-presenter';

const provider: ProviderConfig = { kind: 'claude', baseUrl: 'http://127.0.0.1:11434/v1', model: '' };
const GREETING = 'Partner, are you online?';

async function withService(run: (service: CompanionService, directory: string) => Promise<void>) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-greeting-race-'));
  try {
    const service = new CompanionService(directory, () => {}); await service.load(); await service.context('gene', provider, '角色名称：Gene');
    await run(service, directory); await service.flush();
  } finally { await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); }
}

/** One window's start: ask the host, run the gate, show, and archive through the host rule (what greeting-wiring.ts builds from the real ones). */
function windowStart(service: CompanionService, archive: GreetingArchive, companion: boolean, companionAlive: boolean, log: string[]) {
  const recent = service.recentChat(), greeted = new Set<string>(), archived: Promise<unknown>[] = [];
  const shows = mayShowOpeningGreeting(recent, 'gene', 'gene', greeted);
  if (shows) presentGreetingLine({
    card: () => ({ id: 'gene', greeting: GREETING }),
    companionBubble: companion ? (text, _id, voiced) => { log.push(`bubble:${text}:${voiced}`); } : null,
    row: text => { log.push(`row:${text}`); }, mayVoice: () => true, stopSpeech: () => {}, hostVoice: async () => true, speechTurn: () => 0,
    speak: async text => { log.push(`speak:${text}`); }, ended: () => {}, newId: () => 'greeting-1',
    remember: () => { const mode: GreetingArchiveMode = greetingArchiveMode(companion); archived.push(greetingArchiveWanted(mode, companionAlive) ? archive.remember() : Promise.resolve(false)); },
  }, greeted);
  return { shows, done: () => Promise.all(archived) };
}
const makeArchive = (service: CompanionService, rows: string[]) => new GreetingArchive({ enabled: true, memory: () => service.memory, scope: () => service.currentScope(), greeting: () => GREETING, identity: () => 'x',
  id: () => `greeting-${rows.length + 1}`, journal: (_c, why) => { rows.push(why); } });

test('the chat page answers first, the companion window after: the companion still shows her bubble once and reads it once, one record', async () => {
  await withService(async service => {
    const rows: string[] = [], log: string[] = [], archive = makeArchive(service, rows);
    const page = windowStart(service, archive, false, true, log);
    await page.done();
    const bubbleWindow = windowStart(service, archive, true, true, log);
    await bubbleWindow.done();
    assert.equal(page.shows, true); assert.equal(bubbleWindow.shows, true, 'the chat page did not close her gate');
    assert.deepEqual(log, [`row:${GREETING}`, `bubble:${GREETING}:true`, `speak:${GREETING}`]);
    assert.deepEqual(rows, ['first'], 'one journal row, one archive line');
    assert.equal(service.recentChat().opened, true, 'the companion window archived it');
    assert.equal(mayShowOpeningGreeting(service.recentChat(), 'gene', 'gene', new Set()), false, 'a later start is quiet');
  });
});

test('no companion window (gone or crashed): the chat page archives it once, so the next start is quiet', async () => {
  await withService(async service => {
    const rows: string[] = [], log: string[] = [], archive = makeArchive(service, rows);
    await windowStart(service, archive, false, false, log).done();
    assert.deepEqual(rows, ['first']);
    assert.equal(mayShowOpeningGreeting(service.recentChat(), 'gene', 'gene', new Set()), false);
  });
});

test('the rule itself: the companion window and an unknown caller always archive; the chat page only without a companion window', () => {
  assert.equal(greetingArchiveMode(true), undefined);
  assert.equal(greetingArchiveMode(false), 'only-if-no-companion');
  assert.equal(greetingArchiveWanted(undefined, true), true);
  assert.equal(greetingArchiveWanted('anything else', true), true);
  assert.equal(greetingArchiveWanted('only-if-no-companion', true), false);
  assert.equal(greetingArchiveWanted('only-if-no-companion', false), true);
});
