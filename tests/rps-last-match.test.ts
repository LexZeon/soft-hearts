// 猜拳 (2026-12-26): after a match she is told what happened (who won, the score, cut short or not), once, on the user's next message.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { RpsHost, type RpsCharacterState } from '../electron/initiative/rps/host';
import { RpsStore } from '../electron/initiative/rps/store';
import { RPS_TIMING, rpsRevealAfterMs, type RpsView } from '../shared/initiative/rps';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { seeded } from './helpers/seeded';

async function harness(language: 'zh-CN' | 'en' = 'zh-CN') {
  let now = 1_000_000, next = 0, timers: { at: number; fn: () => void; id: number }[] = [];
  const advance = (ms: number) => {
    const end = now + ms;
    for (;;) { timers.sort((a, b) => a.at - b.at); const due = timers[0]; if (!due || due.at > end) break; timers.shift(); now = Math.max(now, due.at); due.fn(); }
    now = end;
  };
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rps-last-'));
  const store = new RpsStore({ file: () => path.join(dir, 'rps.json'), now: () => now }); await store.load();
  const state = { id: 'gene' };
  const views: (RpsView | null)[] = [];
  const host = new RpsHost({ store,
    character: () => ({ id: state.id, persona: 'p', parameters: DEFAULT_MOOD_PARAMETERS, snapshot: { primary: 'happy', values: { D: 70, O: 50, E: 55, N: 50, C: 40 } }, fatigue: null, herLife: 'company' }) as RpsCharacterState,
    visible: () => true, recording: () => true, localDate: () => '2026-11-03', publish: view => views.push(view), mood: () => {}, chatBusy: () => false,
    speechLanguage: () => language, clock: () => now, random: seeded(5), nonce: () => `n${++next}`, createId: () => `id${++next}`,
    timers: { set: (fn, ms) => { const id = ++next; timers.push({ at: now + ms, fn, id }); return id; }, clear: id => { timers = timers.filter(t => t.id !== id); } } });
  const start = () => { host.chatTurn('go', '来玩猜拳'); host.chatDone('go', true); advance(800); assert.ok(host.active); };
  const playOut = () => {
    for (let guard = 0; guard < 600 && host.active; guard++) {
      const view = views.at(-1)!;
      if (view.accepting && view.userHand === null) { advance(200); host.throwHand({ gameId: view.id, round: view.round, hand: 'rock', source: 'click' }); continue; }
      advance(250);
    }
  };
  return { host, store, state, views, advance, start, playOut, close: async () => { host.dispose(); await store.flush(); await rm(dir, { recursive: true, force: true }); } };
}

test('a match that was played to the end: the next message carries who won and the score, once', async () => {
  const h = await harness();
  h.start(); h.playOut(); h.advance(RPS_TIMING.endMs + 100);
  const record = h.store.games('gene').at(-1)!;
  const her = record.rounds.filter(r => r.outcome === 'her').length, user = record.rounds.filter(r => r.outcome === 'user').length;
  const context = h.host.chatTurn('a', '今天好累') ?? '';
  assert.match(context, record.result === 'her' ? /你赢了/u : /用户赢了/u);
  assert.match(context, new RegExp(`你 ${her}，用户 ${user}`, 'u'));
  assert.equal(h.host.chatTurn('b', '嗯'), null, 'once');
  await h.close();
});

test('a match cut short by a message says so in that same turn', async () => {
  const h = await harness();
  h.start();
  h.advance(RPS_TIMING.readyMs);
  const context = h.host.chatTurn('a', '我去吃饭啦') ?? '';
  assert.match(context, /打断/u);
  await h.close();
});

test('closed with the ×, and asking again at once: both the last result and the new start are told', async () => {
  const h = await harness('en');
  h.start(); h.advance(RPS_TIMING.readyMs + rpsRevealAfterMs(RPS_TIMING) + 100);
  h.host.respond({ id: h.views.at(-1)!.id, action: 'quit' }); h.advance(10_000);
  const context = h.host.chatTurn('a', '来玩猜拳') ?? '';
  assert.match(context, /the user closed it/u);
  assert.match(context, /wants to play/u);
  await h.close();
});

test('it is her own match only, and it is gone when the user cleared the records', async () => {
  const h = await harness();
  h.start(); h.playOut(); h.advance(RPS_TIMING.endMs + 100);
  h.state.id = 'other';
  assert.equal(h.host.chatTurn('a', '嗯'), null, 'another character does not hear it');
  h.state.id = 'gene';
  h.store.forget('gene');
  assert.equal(h.host.chatTurn('b', '嗯'), null);
  await h.close();
});

const playToTheEndScreen = (h: Awaited<ReturnType<typeof harness>>, until: 'reveal' | 'end') => {
  for (let guard = 0; guard < 600 && h.host.active; guard++) {
    const view = h.views.at(-1)!;
    const decided = view.score.her >= view.firstTo || view.score.user >= view.firstTo;
    if (until === 'end' ? view.phase === 'end' : view.phase === 'reveal' && decided) return;
    if (view.accepting && view.userHand === null) { h.advance(200); h.host.throwHand({ gameId: view.id, round: view.round, hand: 'rock', source: 'click' }); continue; }
    h.advance(100);
  }
  assert.fail(`never reached ${until}`);
};

for (const until of ['reveal', 'end'] as const) {
  test(`typed while the decided match is still on screen (${until}): it was played to the end, not cut short`, async () => {
    const h = await harness();
    h.start(); playToTheEndScreen(h, until);
    const context = h.host.chatTurn('a', '刚才谁赢了呀') ?? '';
    assert.match(context, /打完了/u);
    assert.doesNotMatch(context, /打断/u);
    assert.notEqual(h.store.games('gene').at(-1)!.result, 'none', 'the record keeps who won');
    await h.close();
  });
}
