// What her card's greeting may cost, whatever comes in between (docs/claude/2026-12-23-greeting-in-drama-3.md, 复查): random evenings with the
// volume, this month's limit, a window that opens again, 「新对话」, other characters and voices, over the host's real read-aloud wiring and both
// windows' real code (tests/helpers/greeting-world.ts). The synthesizer is a stand-in; nothing paid is called.
// Reads as text (test-affected selects this test when they change): 'electron/wiring/voice-wiring.ts', 'electron/wiring/greeting-voice-wiring.ts',
// 'src/wiring/chat-wiring.ts', 'src/wiring/greeting-wiring.ts', 'src/wiring/voice-wiring.ts'.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { seeded } from './helpers/seeded';
import { greetingWorld, LIMIT_USD, type GreetingWorld, type GreetingWorldOptions } from './helpers/greeting-world';

const STEP = 5;
async function pass(ms: number): Promise<void> {
  for (let at = 0; at < ms; at += STEP) { mock.timers.tick(STEP); await new Promise(resolve => setImmediate(resolve)); await new Promise(resolve => setImmediate(resolve)); }
}
async function inWorld(options: GreetingWorldOptions, run: (world: GreetingWorld) => Promise<void>): Promise<void> {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  const world = greetingWorld(options);
  try { await run(world); } finally { world.close(); mock.timers.reset(); }
}
const greetingsMade = (world: GreetingWorld) => world.made.filter(row => row.replyId?.startsWith('greeting-'));

test('the volume goes to zero, or the voice to one nobody agreed to, while her greeting is on its way: nothing is made and nothing is said about it', async () => {
  let onTheWay = 0;
  for (const [label, happens] of [['volume', world => world.volume(0)], ['百炼', world => world.voice('bailian')]] as [string, (world: GreetingWorld) => void][])
    for (let at = 0; at <= 500; at += 20) await inWorld({ hop: () => 30 }, async world => {
      world.start(); await pass(at);
      if (world.companion.seen.greeted.length) onTheWay++;
      happens(world); await pass(1500);
      assert.deepEqual([world.made.length, world.notices], [0, []], `${label}, after ${at} ms`);
      if (label === 'volume') world.volume(0.8); // at 0 nothing is asked of a paid voice for any line (2026-12-25, c642-2)
      world.ownLine('line-1', '看，外面下雨了。'); await pass(1500);
      assert.deepEqual(world.notices, [], `${label}, after ${at} ms: her next line is not in its way`);
      assert.equal(world.made.at(-1)?.replyId, 'line-1', `${label}, after ${at} ms: her next line is read`);
    });
  assert.ok(onTheWay > 6, `it was on its way: ${onTheWay}`);
});

test('「新对话」 pressed twice in a row: her greeting is heard, and only the last one is paid for', async () => {
  for (const sealMs of [10, 250]) for (const gap of [20, 60, 100, 150, 200, 250]) await inWorld({ hop: () => 2, sealMs, synthMs: 120 }, async world => {
    world.host.opened.add('a');
    world.newChat(); await pass(gap); world.newChat(); await pass(2000);
    assert.deepEqual([world.made.length, world.heard.length, world.notices], [1, 1, []], `${gap} ms apart, the old conversation takes ${sealMs} ms to put away`);
  });
});

const SHAKE = ['newChat', 'switch', 'reopened', 'mute', 'loud', 'fish', 'bailian', 'instrument', 'off', 'on', 'own', 'typed', 'hide', 'show', 'spent'] as const;

test('random evenings: a greeting is paid for at most once in a conversation, never past the limit, at volume zero, with read-aloud off or by 百炼, and every one is in the month\'s count', async () => {
  const failures: string[] = [];
  let paid = 0, again = 0;
  for (let seed = 1; seed <= Number(process.env.GREETING_SEEDS ?? 80); seed++) try {
    const random = seeded(seed), pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
    const ways = new Map<string, number>();
    for (const way of ['host>companion', 'host>chat', 'companion>host', 'chat>host', 'chat>companion', 'companion>chat']) ways.set(way, 1 + Math.floor(random() * 45));
    ways.set('chat>host', Math.min(ways.get('chat>host')!, ways.get('chat>companion')! + ways.get('companion>host')!)); // as in greeting-voice-orders.test.ts
    await inWorld({ hop: (from, to) => ways.get(`${from}>${to}`)!, sealMs: 5 + Math.floor(random() * 120), loadMs: 20 + Math.floor(random() * 120), synthMs: 10 + Math.floor(random() * 120) }, async world => {
      world.start(); await pass(random() * 700);
      let line = 0, spent = false, atLimit = 0, other = 0;
      for (let step = 0; step < 14; step++) {
        const what = pick(SHAKE);
        if (what === 'newChat') world.newChat();
        else if (what === 'switch') void world.switchTo(world.host.active === 'a' ? 'b' : 'a');
        else if (what === 'reopened') { world.reopened(); again++; }
        else if (what === 'mute' || what === 'loud') world.volume(what === 'mute' ? 0 : 1);
        else if (what === 'fish' || what === 'bailian' || what === 'instrument') world.voice(what);
        else if (what === 'off' || what === 'on') world.readAloud(what === 'on');
        else if (what === 'own') world.ownLine(`line-${line++}`, '看，外面下雨了。');
        else if (what === 'typed') { const id = `line-${line++}`; world.typed(id); setTimeout(() => world.over(id), 300); }
        else if (what === 'hide' || what === 'show') world.show(what === 'show');
        else if (!spent && random() < 0.3) { spent = true; world.fishBudget.record(1_000_000, LIMIT_USD); other = 1_000_000; atLimit = world.made.length; }
        await pass(random() < 0.5 ? random() * 60 : random() * 1200);
      }
      await pass(1500);
      const greetings = greetingsMade(world), talks = greetings.map(row => row.talk), at = `seed ${seed}`;
      paid += greetings.length;
      assert.equal(new Set(talks).size, talks.length, `${at}: once in a conversation: ${talks.join(' ')}`);
      for (const row of greetings) assert.deepEqual([row.provider, row.enabled, row.volume > 0], ['fish', true, true], at);
      if (spent) assert.deepEqual(world.made.slice(atLimit).filter(row => row.provider === 'fish').map(row => row.replyId), [], `${at}: nothing past the limit`);
      assert.equal(world.fishBudget.view().bytes - 1 - other, world.made.filter(row => row.provider === 'fish').reduce((sum, row) => sum + Buffer.byteLength(row.text), 0), `${at}: the month counts every one`);
      // Any line of hers says something else when a switch or a free voice comes in the few ms before it is made (older than the greeting's voice; nothing is sent).
      assert.deepEqual(world.notices.filter((line, i) => world.noticesOf[i]?.startsWith('greeting-') && line === '这轮角色语音已结束或尚未就绪。'), [], `${at}: nothing is said about it`);
    });
  } catch (error) { failures.push((error as Error).message.split('\n').slice(0, 14).join('\n')); }
  if (process.env.GREETING_SEEDS) console.log({ paid, again, failures: failures.length });
  assert.deepEqual(failures, []);
  assert.ok(paid > 40 && again > 20, `the evenings did have greetings and windows that opened again: ${JSON.stringify({ paid, again })}`);
});
