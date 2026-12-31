// A spoken turn goes on growing after it began (MemoryStore.extendOpenUser). Words added while 「允许记录」 was off must not be written down later either:
// not as words of the user's she keeps, not as a plan, not through the copy someone else on the stage heard (docs/claude/2026-12-25-behind-gap.md).
// Real stores in a temporary folder; made-up characters and words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { StageHearing } from '../electron/brain/stage-chat/hearing';
import { SaidWordsHost } from '../electron/initiative/said-words/host';
import { SaidWordsStore } from '../electron/initiative/said-words/store';
import { MemoryStore } from '../electron/memory/memory';
import { UpcomingHost } from '../electron/memory/upcoming/host';
import { UserProfileStore } from '../electron/memory/user-profile';
import type { UpcomingBook } from '../shared/behaviors/upcoming/interface';

const NOON = new Date(2026, 10, 2, 12).getTime(), MIN = 60_000;
const scope = (characterId: string) => ({ characterId, providerScope: 'claude:default' });

test('words added to a spoken turn while it was off are kept nowhere, though it is on again before she is done', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'soft-gaps-spoken-')), clock = { now: NOON };
  const profiles = new UserProfileStore(path.join(root, 'user-profiles'), { now: () => clock.now }), memory = new MemoryStore(root);
  const said = new SaidWordsStore(() => path.join(root, 'said-words.json'));
  try {
    await memory.load(); await profiles.activate(scope('card-one')); await said.load();
    const upcoming = new UpcomingHost({ directory: path.join(root, 'user-profiles'), book: {} as UpcomingBook, recording: () => profiles.view().enabled, scopeOf: () => null });
    await upcoming.marks.load();
    let record = '';
    memory.onTurnBegun(info => { record = info.recordId; profiles.noteUserTurn(); upcoming.turnBegun(info); }); // as electron/wiring/memory-profile-wiring.ts
    const copies: Promise<unknown>[] = [];
    const hearing = new StageHearing({ present: () => ['card-one', 'card-two'], scopeOf: id => scope(id), speaker: id => ({ characterId: id, name: id }),
      append: (to, line) => { const done = memory.appendStageLine(to, line); copies.push(done); return done; } });
    memory.onStageLine(event => hearing.event(event));
    const host = new SaidWordsHost(said, { on: () => true, recording: () => profiles.view().enabled, saidWhileOff: (at, until) => profiles.saidWhileOff(at, until),
      english: () => false, scopeKey: one => memory.noteScope(one), words: (key, turn) => memory.userWords(key, turn) });

    profiles.setEnabled(true);
    clock.now += MIN;
    await memory.beginTurn(scope('card-one'), { id: 'spoken', userText: '开着起头', at: clock.now });
    assert.equal(upcoming.marks.has(record), true);
    clock.now += MIN; profiles.setEnabled(false);
    clock.now += MIN; await memory.extendOpenUser(scope('card-one'), 'spoken', '开着起头\n明天下午关着接着说', clock.now);
    clock.now += MIN; profiles.setEnabled(true);
    clock.now += MIN; await memory.appendAssistant(scope('card-one'), 'spoken', '嗯', clock.now);
    await memory.finishTurn(scope('card-one'), 'spoken', 'complete', clock.now);
    await Promise.all(copies);

    assert.equal(upcoming.marks.has(record), false, 'no plan is asked of that stretch of chat');
    assert.equal(host.take(['said|keep'], { owner: 'card-one', turnId: 'spoken', scope: scope('card-one'), visitor: false }), false, 'not kept as words of theirs');
    const heard = memory.conversationMessages(scope('card-two'), 0, clock.now + 1);
    assert.equal(heard.length, 2, 'the other one did hear it: the chat memory is as it was');
    assert.deepEqual(profiles.withoutOffWords(heard), [], 'and nothing of it is written from');
    assert.deepEqual(profiles.withoutOffWords(memory.conversationMessages(scope('card-one'), 0, clock.now + 1)), []);

    // The same way with the switch on the whole time: all of it is kept, as before.
    clock.now += MIN;
    await memory.beginTurn(scope('card-one'), { id: 'plain', userText: '开着说', at: clock.now });
    clock.now += MIN; await memory.extendOpenUser(scope('card-one'), 'plain', '开着说\n接着开着说', clock.now);
    await memory.appendAssistant(scope('card-one'), 'plain', '好', clock.now);
    await memory.finishTurn(scope('card-one'), 'plain', 'complete', clock.now);
    await Promise.all(copies);
    assert.equal(upcoming.marks.has(record), false, 'the stretch stays unmarked once something in it was said while off');
    assert.equal(host.take(['said|keep'], { owner: 'card-one', turnId: 'plain', scope: scope('card-one'), visitor: false }), true);
    assert.deepEqual(profiles.withoutOffWords(memory.conversationMessages(scope('card-two'), 0, clock.now + 1)).map(line => line.content), ['开着说\n接着开着说', '好']);
  } finally {
    await said.flush(); await profiles.settled(); profiles.dispose(); await memory.flush();
    await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
  }
});
