// The receipt of a small control read once or not at all, whatever comes in between (docs/claude/2026-12-23-command-receipt-voice-review.md):
// commands one after another, choices left open, expiry, a stop, another character, 「新对话」, a call, the full-screen stage, another voice, with
// the window and the host a hop apart (tests/helpers/receipt-orders-world.ts). RECEIPT_SEEDS=600 RECEIPT_FIRST=1 runs more evenings.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { seeded } from './helpers/seeded';
import { ordersWorld, type OrdersOptions, type OrdersWorld } from './helpers/receipt-orders-world';
import { isCloudTtsProvider, type TtsProvider } from '../shared/voice/tts';

const STEP = 5, PROVIDERS: readonly TtsProvider[] = ['instrument', 'system', 'bailian', 'fish'];
async function pass(ms: number): Promise<void> {
  for (let at = 0; at < ms; at += STEP) { mock.timers.tick(STEP); for (let i = 0; i < 3; i++) await new Promise(resolve => setImmediate(resolve)); }
}
async function inWorld(options: Partial<OrdersOptions> & { provider: TtsProvider }, run: (world: OrdersWorld) => Promise<void>): Promise<void> {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  try { await run(ordersWorld({ hopMs: 5, soundMs: 60, synthMs: 20, saveMs: () => 20, archiveMs: () => 15, ...options })); } finally { mock.timers.reset(); }
}
const readOf = (w: OrdersWorld, id: string) => w.read.filter(row => row.id === id).map(row => row.text).join('');
const madeFor = (w: OrdersWorld, id: string) => w.made.filter(row => row.replyId === id).length;

test('two small controls one after the other, then a reply: each is read once, a voice that bills reads the reply only', async () => {
  for (const provider of PROVIDERS) await inWorld({ provider }, async w => {
    for (const [id, text] of [['cmd-1', '朗读音量调到50%'], ['cmd-2', '保持置顶'], ['say-1', '你在干嘛']]) { assert.ok(w.type(id, text)); await pass(500); }
    const bills = isCloudTtsProvider(provider);
    for (const id of ['cmd-1', 'cmd-2', 'say-1']) assert.equal(readOf(w, id), bills && id !== 'say-1' ? '' : w.words.get(id), `${provider} ${id}`);
    assert.deepEqual([madeFor(w, 'cmd-1') + madeFor(w, 'cmd-2'), madeFor(w, 'say-1')], [0, bills ? 2 : 0], provider);
    assert.deepEqual([w.errors, w.rows, w.host.busy()], [[], [], false], provider);
  });
});

test('her voice becomes one that bills between the receipt\'s two sentences: it ends there, nothing is made, nothing is said, and her voice is free', async () => {
  await inWorld({ provider: 'instrument' }, async w => {
    w.type('cmd-1', '关闭鼠标跟随'); await pass(500);
    assert.equal(readOf(w, 'cmd-1'), w.words.get('cmd-1'));
    w.type('cmd-2', '隐藏桌宠并置顶'); // no-pet-ok: a line people type; its question has two sentences
    while (!w.read.some(row => row.id === 'cmd-2')) await pass(STEP);
    w.settings.provider = 'fish'; await pass(3000);
    assert.equal(w.read.filter(row => row.id === 'cmd-2').length, 1);
    assert.deepEqual([w.made, w.errors, w.host.busy()], [[], [], false]);
  });
});

test('a receipt lost by an accident is not read late by a voice that bills, whoever took her voice since', async () => {
  for (const between of [false, true]) {
    let fail = true;
    await inWorld({ provider: 'instrument', bubbleFails: () => fail }, async w => {
      w.type('cmd-1', '保持置顶'); await pass(400); // her bubble did not come up: the reading is lost, the ledger wants it read late
      fail = false; w.settings.provider = 'bailian';
      if (between) w.ownLine('own-1');
      await pass(6000);
      assert.equal(madeFor(w, 'cmd-1'), 0, `an own line between: ${between}`);
      assert.equal(w.host.busy(), false);
    });
  }
  let fail = true;
  await inWorld({ provider: 'instrument', bubbleFails: () => fail }, async w => {
    w.type('cmd-1', '保持置顶'); await pass(400); fail = false; await pass(6000);
    assert.equal(readOf(w, 'cmd-1'), w.words.get('cmd-1'), 'a free voice still reads it late');
  });
});

const LINES = ['朗读音量调到50%', '朗读音量调到500%', '保持置顶', '别挡着我', '取消置顶', '关闭鼠标跟随', '打开鼠标跟随', '隐藏桌宠并置顶'] as const; // no-pet-ok: lines people type
const SHAKE = ['command', 'command', 'command', 'say', 'control', 'voice', 'off', 'on', 'new', 'switch', 'stage', 'call', 'stop', 'choose', 'late', 'own'] as const;
interface Evening { replies: string; breaks: boolean; quiet: number; receipts: number }

async function evening(seed: number, paid: boolean): Promise<Evening> {
  const random = seeded(seed), slow = seeded(seed * 13 + 5), fails = seeded(seed * 17 + 3), pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
  const plan = Array.from({ length: 26 }, (_, n) => ({ what: pick(SHAKE), line: pick(LINES), provider: pick(PROVIDERS), wait: random() < 0.55 ? Math.floor(random() * 60) : 150 + Math.floor(random() * 700), id: `${n}` }));
  const breaks = random() < 0.3, result: Evening = { replies: '', breaks, quiet: 0, receipts: 0 };
  await inWorld({ provider: pick(PROVIDERS), paid, hopMs: 1 + Math.floor(random() * 25), soundMs: 20 + Math.floor(random() * 90), synthMs: 5 + Math.floor(random() * 60), saveMs: () => Math.floor(slow() * 80), archiveMs: () => Math.floor(slow() * 60), bubbleFails: () => breaks && fails() < 0.2 }, async w => {
    let last = '', left = 0; const calm: { id: string; bills: boolean; from: number }[] = [], changed: number[] = [], voices: number[] = [];
    const at = () => Date.now(), bills = () => isCloudTtsProvider(w.settings.provider);
    for (const step of plan) {
      const now = at();
      if (step.what === 'command') { if (w.type(`cmd-${step.id}`, step.line)) { last = `cmd-${step.id}`; if (w.settings.enabled) calm.push({ id: last, bills: bills(), from: now }); } }
      else if (step.what === 'say') { if (w.type(`say-${step.id}`, '你在干嘛')) last = `say-${step.id}`; }
      else if (step.what === 'control') w.type(`apart-${step.id}`, '停止朗读', true);
      else if (step.what === 'voice') { w.settings.provider = step.provider; voices.push(now); }
      else if (step.what === 'off' || step.what === 'on') w.readAloud(step.what === 'on');
      else if (step.what === 'new') w.turnOver(() => { w.seat.conversation++; });
      else if (step.what === 'switch') w.turnOver(() => { w.seat.active = w.seat.active === 'c1' ? 'c2' : 'c1'; });
      else if (step.what === 'stage') w.turnOver(() => { w.seat.stage = w.seat.stage ? null : 'guest'; });
      else if (step.what === 'call') w.seat.call = !w.seat.call;
      else if (step.what === 'stop') { if (last) w.stop(last); }
      else if (step.what === 'choose') { const open = (w.commands as unknown as { current: { requestId: string; options: Map<string, unknown> } | null }).current, id = open && [...open.options.keys()][0]; if (id) void w.commands.choose(7, { requestId: open.requestId, choiceId: id }); }
      else if (step.what === 'late') { w.commands.refresh(); await pass(3500); }
      else w.ownLine(`own-${step.id}`);
      if (step.what !== 'late') changed.push(now);
      await pass(step.wait); left = Math.max(left, w.chat.pending.size);
    }
    await pass(9000);
    assert.ok(left <= 1);
    const label = `seed ${seed}, paid ${paid}`;
    // Read-aloud turned off between the end of a reply and the page's first ask: any reply's plan is then kept until the next line (as before this change).
    const kept = w.plan.identity()?.id;
    assert.ok(!w.host.busy() || w.rows.some(row => row.id === kept && row.by === 'switch'), `${label}: her voice is free at the end`);
    const receipts = [...w.words.keys()].filter(id => id.startsWith('cmd-') || id.startsWith('apart-'));
    result.receipts = receipts.length;
    for (const id of receipts) {
      if (!paid) assert.equal(madeFor(w, id), 0, `${label}: ${id} is not paid for`);
      const rows = w.read.filter(row => row.id === id);
      assert.equal(new Set(rows.map(row => row.index)).size, rows.length, `${label}: ${id} is read once`);
      assert.ok(w.words.get(id)!.startsWith(rows.map(row => row.text).join('')), `${label}: ${id} is read as it is shown`);
      if (id.startsWith('apart-')) assert.equal(rows.length, 0, `${label}: ${id} is never read`);
    }
    // Left as it is: a voice that bills chosen while the first sentence is on its way to be spoken; nothing is made, the page may say it once.
    if (!breaks) assert.deepEqual(w.errors.filter(row => !(row.message.includes('尚未确认显示') && voices.some(when => when <= row.at && when > row.at - 150))), [], `${label}: nothing is reported`);
    // Nothing happened around it: read once, whole; by a voice that bills, not at all.
    for (const one of calm) if (!breaks && !changed.some(when => when > one.from && when < one.from + 700) && w.over.get(one.id) === 'done') {
      result.quiet++;
      assert.equal(readOf(w, one.id), one.bills && !paid ? '' : w.words.get(one.id), `${label}: ${one.id}`);
    }
    result.replies = JSON.stringify([...w.words.keys()].filter(id => id.startsWith('say-')).map(id => [id, w.words.get(id), readOf(w, id), madeFor(w, id)]));
    // Quiet again: the next one is read, whatever the evening left behind.
    w.settings.enabled = true; w.settings.provider = 'instrument'; w.type('cmd-end', '朗读音量调到30%'); await pass(9000);
    if (!breaks) assert.equal(readOf(w, 'cmd-end'), w.words.get('cmd-end'), `${label}: the last one`);
    assert.ok(w.words.get('cmd-end'));
  });
  return result;
}

test('evenings in random order: a receipt is read at most once and never paid for, her own replies are what they were', async () => {
  const first = Number(process.env.RECEIPT_FIRST ?? 1), count = Number(process.env.RECEIPT_SEEDS ?? 25);
  let quiet = 0, receipts = 0, replies = 0;
  for (let seed = first; seed < first + count; seed++) {
    const shut = await evening(seed, false), open = await evening(seed, true);
    if (!shut.breaks) assert.equal(shut.replies, open.replies, `seed ${seed}: her own replies do not depend on the switch`);
    quiet += shut.quiet; receipts += shut.receipts; replies += JSON.parse(shut.replies).length;
  }
  if (process.env.RECEIPT_SEEDS) console.log({ evenings: count * 2, receipts, quiet, replies });
  assert.ok(quiet > count / 5 && receipts > count * 2 && replies > count / 3, `${quiet} calm, ${receipts} receipts, ${replies} replies`);
});
