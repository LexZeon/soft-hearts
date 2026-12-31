// Her card's greeting read once, whatever comes in between (docs/claude/2026-12-23-greeting-voice-review.md): the host's real read-aloud
// wiring and both windows' real chat and voice code (tests/helpers/greeting-world.ts), each hop between them with its own delay.
// Reads as text (test-affected selects this test when they change): 'electron/wiring/voice-wiring.ts', 'electron/wiring/greeting-voice-wiring.ts',
// 'electron/wiring/brain-wiring.ts', 'electron/wiring/senses-look-wiring.ts', 'src/wiring/chat-wiring.ts', 'src/wiring/greeting-wiring.ts',
// 'src/wiring/senses-wiring.ts', 'src/wiring/voice-wiring.ts'.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { seeded } from './helpers/seeded';
import { GREETINGS, greetingWorld, LIMIT_USD, type GreetingWorld, type GreetingWorldOptions, type Provider } from './helpers/greeting-world';

const STEP = 5;
/** Run the world for `ms` of its own time. */
async function pass(ms: number): Promise<void> {
  for (let at = 0; at < ms; at += STEP) { mock.timers.tick(STEP); await new Promise(resolve => setImmediate(resolve)); await new Promise(resolve => setImmediate(resolve)); }
}
async function inWorld(options: GreetingWorldOptions, run: (world: GreetingWorld) => Promise<void>): Promise<void> {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  const world = greetingWorld(options);
  try { await run(world); } finally { world.close(); mock.timers.reset(); }
}
const PROVIDERS: Provider[] = ['instrument', 'system', 'fish'], NOT_AGREED: Provider[] = ['instrument', 'system', 'bailian'];
const greetingsHeard = (world: GreetingWorld) => world.heard.filter(row => Object.values(GREETINGS).includes(row.text));

test('the first start: her greeting is read once, in each kind of voice', async () => {
  for (const provider of PROVIDERS) await inWorld({ hop: () => 5, provider }, async world => {
    world.start(); await pass(1500);
    assert.deepEqual(greetingsHeard(world).map(row => row.text), [GREETINGS.a], provider);
    assert.equal(world.made.length, provider === 'fish' ? 1 : 0, provider);
    if (provider === 'fish') assert.equal(world.made[0].voice, 'v-a');
    assert.deepEqual(world.notices, [], provider);
  });
});

test('the world keeps its own time: her instrument voice does not wait for a message of the machine\'s loop', async () => {
  const real = globalThis.MessageChannel;
  globalThis.MessageChannel = class { port1 = { onmessage: null, close() {} }; port2 = { postMessage() {}, close() {} }; } as never; // a loop so busy it never delivers
  try {
    await inWorld({ hop: () => 5, provider: 'instrument' }, async world => {
      world.start(); await pass(1500);
      assert.deepEqual(greetingsHeard(world).map(row => row.text), [GREETINGS.a]);
    });
  } finally { globalThis.MessageChannel = real; }
});

test('「新对话」: her greeting stays on both pages and is read once, whichever message comes first', async () => {
  const late: [string, GreetingWorldOptions['hop']][] = [['even', () => 5], ['the page\'s own message is late', (from, to) => from === 'chat' && to === 'companion' ? 60 : 5], ['the host is late', (from, to) => to === 'host' || from === 'host' ? 40 : 1]];
  for (const provider of PROVIDERS) for (const senses of [false, true]) for (const [label, hop] of late) await inWorld({ hop, provider, senses }, async world => {
    const at = `${provider}, ${label}, a sense on: ${senses}`;
    world.host.opened.add('a');
    world.newChat(); await pass(1500);
    assert.deepEqual(world.chat.seen.answered, [GREETINGS.a], `the chat page shows it: ${at}`);
    assert.equal(world.companion.seen.bubble, GREETINGS.a, `her bubble shows it: ${at}`);
    assert.deepEqual(greetingsHeard(world).map(row => row.text), [GREETINGS.a], at);
    assert.equal(world.made.length, provider === 'fish' ? 1 : 0, at);
    assert.deepEqual(world.notices, [], at);
  });
});

test('「新对话」 when the other window has an older writing of the cards: the old talk and the pictures are gone there too, her greeting stays and is read once', async () => {
  for (const laggard of ['companion', 'chat'] as const) await inWorld({ hop: () => 5, provider: 'system' }, async world => {
    world.host.opened.add('a');
    if (laggard === 'companion') world.writtenForChatPage(); else world.companion.seen.revision = 9;
    const page = world.companion.state as { history: unknown[]; attachments: unknown[] };
    page.history = [{ role: 'user', content: '旧的话' }]; page.attachments = [{ source: 'screen', dataUrl: 'data:,' }];
    world.companion.seen.bubble = '旧的回答';
    world.newChat(); await pass(1500);
    assert.deepEqual((page.history as { content: string }[]).map(row => row.content), [GREETINGS.a], `the old talk is gone: ${laggard} is behind`);
    assert.deepEqual(page.attachments, [], 'and so are the pictures');
    assert.equal(world.companion.seen.bubble, GREETINGS.a, 'her bubble shows the greeting');
    assert.deepEqual(world.chat.seen.answered, [GREETINGS.a]);
    assert.deepEqual(greetingsHeard(world).map(row => row.text), [GREETINGS.a]);
  });
});

test('「新对话」 clicked while the other window still has the character before: it is cleared, and nobody greets in the wrong name', async () => {
  await inWorld({ hop: (from, to) => from === 'host' && to === 'companion' ? 400 : 5, provider: 'system' }, async world => {
    world.host.opened.add('a'); world.host.opened.add('b');
    void world.switchTo('b'); await pass(200);
    assert.deepEqual([world.chat.seen.active, world.companion.seen.active], ['b', 'a'], 'the companion window has not heard yet');
    world.companion.seen.bubble = '旧的回答';
    world.newChat(); await pass(50);
    assert.equal(world.companion.seen.bubble, null);
    await pass(1500);
    assert.deepEqual(world.heard.filter(row => row.text === GREETINGS.a), []);
  });
});

const SHAKE = ['newChat', 'switch', 'model', 'voice', 'off', 'on', 'own', 'typed', 'microphone', 'hide', 'show'] as const;
type Shake = (typeof SHAKE)[number];
interface Outcome { own: string; notices: number; made: GreetingWorld['made']; heard: GreetingWorld['heard']; quiet: number }

/**
 * One evening in random order. Everything random comes from `seed`, so the same evening can be run with the greeting asked for and as before.
 * `voices`: PROVIDERS has the one that bills and was agreed to for her greeting, NOT_AGREED the one that bills and was not.
 */
async function evening(seed: number, asBefore: boolean, voices = PROVIDERS): Promise<Outcome> {
  const random = seeded(seed), pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
  const ways = new Map<string, number>(), delay = seeded(seed * 7 + 1);
  for (const way of ['host>companion', 'host>chat', 'companion>host', 'chat>host', 'chat>companion', 'companion>chat']) ways.set(way, 1 + Math.floor(delay() * 45));
  // A page reaches the other one through the host process, so what it asks the host right after is there before the other page can ask anything.
  ways.set('chat>host', Math.min(ways.get('chat>host')!, ways.get('chat>companion')! + ways.get('companion>host')!));
  const plan: { at: number; what: Shake; again: boolean; provider: Provider; id: string }[] = [];
  for (let at = 0, n = 0; at < 6000; at += 5 + Math.floor(random() * (random() < 0.5 ? 60 : 1600))) plan.push({ at, what: n ? pick(SHAKE) : pick(['newChat', 'switch']), again: random() < 0.7, provider: pick(voices), id: `line-${n++}` });
  const result: Outcome = { own: '', notices: 0, made: [], heard: [], quiet: 0 };
  await inWorld({ hop: (from, to) => ways.get(`${from}>${to}`)!, provider: pick(voices), senses: random() < 0.5, sealMs: 5 + Math.floor(random() * 120), loadMs: 20 + Math.floor(random() * 120), synthMs: 10 + Math.floor(random() * 120), asBefore }, async world => {
    world.start(); await pass(random() * 700);
    const from = world.now(), done: { at: number; what: Shake }[] = [];
    for (const step of plan) {
      const wait = from + step.at - world.now(); if (wait > 0) await pass(wait);
      done.push({ at: world.now(), what: step.what });
      if (step.what === 'newChat') { if (step.again) world.writtenForChatPage(); world.newChat(); }
      else if (step.what === 'switch') { const to = world.host.active === 'a' ? 'b' : 'a'; if (step.again) world.host.opened.delete(to); void world.switchTo(to); }
      else if (step.what === 'model') world.model(`C:/m/${step.id}.pmx`);
      else if (step.what === 'voice') world.voice(step.provider);
      else if (step.what === 'off' || step.what === 'on') world.readAloud(step.what === 'on');
      else if (step.what === 'own') world.ownLine(step.id, '看，外面下雨了。');
      else if (step.what === 'typed') { world.typed(step.id); setTimeout(() => world.over(step.id), 400); }
      else if (step.what === 'microphone') world.microphone();
      else world.show(step.what === 'show');
    }
    await pass(1500);
    // Quiet again: 「新对话」 now is read once, whatever the evening left behind.
    world.readAloud(true); world.show(true); await pass(200);
    const before = greetingsHeard(world).length, paid = world.made.length;
    const pages = [world.companion, world.chat].map(one => one.state as { history: { role: string; content: string }[] });
    for (const page of pages) page.history = [{ role: 'user', content: '旧的话' }];
    world.writtenForChatPage(); world.newChat(); await pass(1500);
    for (const page of pages) assert.deepEqual(page.history.map(row => row.content), [GREETINGS[world.host.active]], `seed ${seed}: nothing of the old talk is left on either page`);
    if (!asBefore && voices === NOT_AGREED) {
      const billed = world.settings.provider === 'bailian';
      assert.equal(greetingsHeard(world).length - before, billed ? 0 : 1, `seed ${seed}: the last new conversation is read once, unless the voice bills`);
      assert.equal(world.made.length, paid, `seed ${seed}: and nothing is made for it`);
    }
    if (!asBefore && voices === PROVIDERS) {
      assert.equal(greetingsHeard(world).length - before, 1, `seed ${seed}: the last new conversation is read once`);
      assert.equal(world.made.length - paid, world.settings.provider === 'fish' ? 1 : 0, `seed ${seed}: and paid for once`);
      // A greeting shown with nothing around it but its own cause was read.
      for (const at of world.companion.seen.greeted) {
        const near = done.filter(step => step.at > at - 700 && step.at < at + 1200), last = (what: Shake[]) => done.filter(step => step.at <= at && what.includes(step.what)).at(-1)?.what;
        if (near.length > 1 || near.some(step => step.at >= at) || near.some(step => step.what !== 'newChat' && step.what !== 'switch') || last(['off', 'on']) === 'off' || last(['hide', 'show']) === 'hide' || near.length === 0 && at > from + 700 || at > done.at(-1)!.at) continue;
        result.quiet++;
        assert.equal(greetingsHeard(world).filter(row => row.at >= at && row.at < at + 1200).length, 1, `seed ${seed}: the greeting shown at ${at} is read once`);
      }
    }
    const own = (rows: { replyId: string | undefined }[]) => rows.filter(row => row.replyId?.startsWith('line-'));
    result.own = JSON.stringify([own(world.made), own(world.heard).map(row => ({ ...row, at: undefined }))]);
    result.notices = world.notices.length; result.made = world.made; result.heard = world.heard;
  });
  return result;
}

test('a voice nobody agreed to (百炼), or this month\'s Drama 3 limit used up: nothing is asked for, her greeting stays on both pages, no other voice, nothing is said; the free voices read it once', async () => {
  for (const [provider, usedUp] of [['bailian', false], ['fish', true], ['instrument', true], ['system', true]] as const) for (const newChat of [false, true]) await inWorld({ hop: () => 5, provider, usedUp }, async world => {
    const at = `${provider}, limit used up: ${usedUp}, 「新对话」: ${newChat}`;
    if (newChat) { world.host.opened.add('a'); world.newChat(); } else world.start();
    await pass(1500);
    assert.equal(world.companion.seen.bubble, GREETINGS.a, `her bubble keeps it: ${at}`);
    assert.deepEqual(world.chat.seen.answered, [GREETINGS.a], `the chat page keeps it: ${at}`);
    assert.equal(world.made.length, 0, at);
    assert.deepEqual(greetingsHeard(world).map(row => row.text), provider === 'fish' || provider === 'bailian' ? [] : [GREETINGS.a], at);
    assert.deepEqual(world.notices, [], at);
  });
});

test('the limit runs out while her greeting waits for the host: it is not read in her instrument voice either', async () => {
  for (const [label, runsOut] of [['the limit lasts', false], ['it runs out', true]] as const) await inWorld({ hop: () => 20 }, async world => {
    world.start(); await pass(360);
    assert.equal(world.companion.seen.greeted.length, 1, label);
    assert.equal(world.heard.length + world.made.length, 0, `${label}: the answer is still on its way`);
    if (runsOut) world.fishBudget.record(1_000_000, LIMIT_USD);
    await pass(1500);
    assert.deepEqual([world.made.length, greetingsHeard(world).length], runsOut ? [0, 0] : [1, 1], label);
    assert.deepEqual(world.notices, [], label);
  });
});

test('Drama 3 at volume zero is asked for nothing', async () => {
  await inWorld({ hop: () => 5 }, async world => {
    world.volume(0); world.start(); await pass(1500);
    assert.deepEqual([world.companion.seen.bubble, world.made.length, world.notices], [GREETINGS.a, 0, []]);
  });
});

test('Drama 3 is paid once for each greeting: 「新对话」 three times, the window opened again, another character and back', async () => {
  await inWorld({ hop: () => 5 }, async world => {
    const paid = () => world.made.map(row => row.text);
    world.host.opened.add('a');
    for (let press = 1; press <= 3; press++) { world.newChat(); await pass(1500); assert.equal(world.made.length, press, `press ${press}`); }
    world.reopened(); await pass(1500);
    assert.equal(world.companion.seen.greeted.length, 4, 'the new window shows it');
    assert.deepEqual(paid(), [GREETINGS.a, GREETINGS.a, GREETINGS.a], 'and nothing is paid again');
    void world.switchTo('b'); await pass(1500);
    void world.switchTo('a'); await pass(1500); void world.switchTo('b'); await pass(1500);
    assert.deepEqual(paid(), [GREETINGS.a, GREETINGS.a, GREETINGS.a, GREETINGS.b], 'the other one once, nothing on the way back');
    const spent = world.fishBudget.view().bytes - 1;
    assert.equal(spent, paid().reduce((sum, text) => sum + Buffer.byteLength(text), 0), 'the month counts each once');
  });
  // Pressed faster than anything can be read: never more than one for each press.
  await inWorld({ hop: () => 5 }, async world => {
    world.host.opened.add('a');
    for (let press = 0; press < 3; press++) { world.newChat(); await pass(120); }
    await pass(1500);
    const ids = world.made.map(row => row.replyId);
    assert.ok(ids.length >= 1 && ids.length <= 3 && new Set(ids).size === ids.length, JSON.stringify(ids));
    assert.deepEqual(world.notices, []);
  });
});

test('a line of hers begun just before the greeting is read all the same, and the greeting gives way', async () => {
  await inWorld({ hop: from => from === 'host' ? 30 : 5 }, async world => {
    world.start(); await pass(30);
    world.ownLine('line-1', '看，外面下雨了。'); // it reaches the page after the greeting has asked the host for her voice
    await pass(1500);
    assert.equal(world.companion.seen.greeted.length, 1);
    assert.deepEqual(world.made.map(row => row.replyId), ['line-1']);
    assert.deepEqual(world.heard.map(row => row.replyId), ['line-1']);
    assert.deepEqual(world.notices, []);
  });
});

test('read-aloud goes off while her greeting is already on its way to the synthesizer: nothing is made', async () => {
  for (const [label, off] of [['left on', false], ['turned off', true]] as const) await inWorld({ hop: from => from === 'host' ? 5 : 30 }, async world => {
    world.start(); await pass(430);
    assert.equal(world.made.length, 0, `${label}: the page has asked, the request is still on its way`);
    if (off) world.readAloud(false);
    await pass(1500);
    assert.equal(world.made.length, off ? 0 : 1, label);
    assert.deepEqual(world.notices, [], label);
  });
});

test('random evenings with 百炼, which was not agreed to: no greeting is ever sent to it, and her own lines are read as before', async () => {
  const failures: string[] = [];
  for (let seed = 1; seed <= 30; seed++) try {
    const now = await evening(seed, false, NOT_AGREED), before = await evening(seed, true, NOT_AGREED), at = `seed ${seed}`;
    assert.deepEqual(now.made.filter(row => row.replyId?.startsWith('greeting-')), [], `${at}: nothing paid for a greeting`);
    assert.equal(now.own, before.own, `${at}: her own lines are read exactly as before`);
    assert.equal(now.notices, 0, `${at}: nothing is said about it`);
  } catch (error) { failures.push((error as Error).message.split('\n').slice(0, 12).join('\n')); }
  assert.deepEqual(failures, []);
});

test('random evenings: another character, model or voice, read-aloud, typing, the microphone, her own lines and hiding, in any order', async () => {
  const seeds = Number(process.env.GREETING_SEEDS ?? 60), first = Number(process.env.GREETING_FIRST ?? 1), failures: string[] = [];
  let quiet = 0, paid = 0, read = 0, notices = 0, noticesBefore = 0;
  for (let seed = first; seed < first + seeds; seed++) try {
    const now = await evening(seed, false), before = await evening(seed, true), at = `seed ${seed}`;
    const greetings = now.made.filter(row => row.replyId?.startsWith('greeting-'));
    for (const row of greetings) {
      assert.equal(row.text, GREETINGS[row.character], `${at}: only the character who is here`);
      assert.equal(row.voice, `v-${row.character}`, `${at}: in her own voice`);
      assert.equal(row.enabled, true, `${at}: read-aloud is on`);
    }
    assert.equal(new Set(greetings.map(row => row.replyId)).size, greetings.length, `${at}: none is synthesized twice`);
    for (const row of now.heard.filter(item => item.replyId?.startsWith('greeting-'))) assert.equal(row.text, GREETINGS[row.windowCharacter], `${at}: heard from the one on stage`);
    assert.equal(now.own, before.own, `${at}: her own lines are read exactly as before`);
    quiet += now.quiet; notices += now.notices; noticesBefore += before.notices; paid += greetings.length; read += now.heard.filter(item => item.replyId?.startsWith('greeting-')).length;
  } catch (error) { failures.push((error as Error).message.split('\n').slice(0, 12).join('\n')); }
  if (process.env.GREETING_SEEDS) console.log({ seeds, quiet, paid, read, notices, noticesBefore, failures: failures.length });
  assert.deepEqual(failures, []);
  assert.ok(quiet > 0 && paid > seeds / 2 && read > seeds, `the evenings did have greetings: ${JSON.stringify({ quiet, paid, read })}`);
});
