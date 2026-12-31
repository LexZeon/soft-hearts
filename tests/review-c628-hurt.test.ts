/**
 * Review c628, what hurt her. The small model's second look (electron/brain/speak-only/second-read.ts) counts making up from the user's line,
 * not from when her reply was done; it reads and reaches the character whose turn it was, on the full-screen stage too; and the situation
 * form of her mood carries what she is told while something hurts. The real CompanionService, mood host and judge host; the model is a fake
 * whose answer is held until the test lets it out. Made-up lines only.
 */
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService, type CompanionTurn } from '../electron/brain/companion';
import { MoodHost } from '../electron/mood';
import { HURT_WORDINGS } from '../electron/mood/hurt-words';
import { StageTouchMood } from '../electron/mood/stage-touch';
import { setPromptSwitches } from '../shared/brain';
import { setHurtFeelings } from '../shared/foundation/mood-hurt';
import type { ProviderConfig } from '../shared/foundation/settings';

const provider: ProviderConfig = { kind: 'claude', baseUrl: 'https://c628.example/v1', model: 'a' };
const SNAPPED = JSON.stringify({ context: 'offense', delta: { D: -2, O: -3, E: -3, C: 4, N: 2 }, reason: '用户凶她', confidence: 0.9, gesture: 'none', wait: null });

beforeEach(() => setHurtFeelings(true));
after(() => { setHurtFeelings(false); setPromptSwitches({ why: false, situation: false }); });

type Rig = {
  service: CompanionService; wait(ms: number): void; asked(): number;
  /** One typed line to `who`; her own note says nothing happened. `finish` ends her reply (and it counts). */
  line(id: string, who?: string): Promise<{ turn: CompanionTurn; finish(): Promise<void> }>;
  /** The small model answers now. */
  answer(): Promise<void>;
  hurt(who: string): string | undefined;
  pat(): void; patStage(who: string): void;
};
async function rig(t: import('node:test').TestContext, run: (r: Rig) => Promise<void>): Promise<void> {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const directory = await mkdtemp(path.join(os.tmpdir(), 'c628-hurt-'));
  const service = new CompanionService(directory, () => {});
  const held: (() => void)[] = []; let asked = 0;
  service.setSpeakOnly({ ask: () => new Promise<string>(resolve => { asked++; held.push(() => resolve(SNAPPED)); }),
    wait: { field: () => ({ key: 'wait', sentence: '盼不盼回应。' }), said: () => {} } });
  const wait = (ms: number) => t.mock.timers.tick(ms);
  const flushed = async () => { for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve)); };
  const stageTouch = new StageTouchMood({ event: (event, id) => service.mood.event(event, id), lift: (lift, id) => service.mood.lift(lift, id), view: id => service.moodOf(id), clock: () => Date.now() });
  const touch = (input: (value: Record<string, unknown>) => unknown) => {
    input({ type: 'phase', phase: 'rua' });
    for (let i = 0; i < 4; i++) { wait(500); input({ type: 'rua', id: `pat-${Date.now()}`, activeMs: 500 }); }
    input({ type: 'phase', phase: 'idle' });
  };
  try {
    await service.load(); await service.context('gene', provider, '角色名称：Gene');
    await run({
      service, wait, asked: () => asked,
      async line(id, who) {
        wait(1_000);
        // A turn that carries an offer keeps her own state tail (the desktop companion); someone on stage always writes her own.
        const turn = await service.begin(id, '你烦不烦', `角色名称：${who ?? 'Gene'}`, () => {}, who ? { characterId: who } : { textMemorial: true });
        return { turn, async finish() {
          const tag = turn.persona.match(/<sh-state-[a-f0-9]+>/)?.[0]; assert.ok(tag, 'she writes her own note this turn');
          turn.push('delta', `好嘛\n${tag}${JSON.stringify({ context: 'neutral', delta: {}, confidence: 0.9, reason: '收到一句话' })}${tag.replace('<', '</')}`);
          await turn.finish('complete'); await flushed();
        } };
      },
      async answer() { for (const go of held.splice(0)) go(); await flushed(); },
      hurt: who => service.mood.liveOf(who)?.snapshot.hurt?.kind,
      pat: () => { const sessionId = `s${Date.now()}`; touch(value => service.mood.interaction({ token: service.mood.get().token, sessionId, ...value })); },
      patStage: who => { const sessionId = `s${Date.now()}`; touch(value => { const view = service.moodOf(who)!; return stageTouch.interaction(who, { token: view.token, conversation: view.conversation, sessionId, ...value }); }); },
    });
  } finally { await service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
}

test('nothing in between: the second look still finds the hurt her own note missed', t => rig(t, async r => {
  const reply = await r.line('m1'); r.wait(3_000); await reply.finish(); r.wait(3_000); await r.answer();
  assert.equal(r.asked(), 1); assert.equal(r.hurt('gene'), 'cross');
}));

// A spoken line cannot join while her typed reply is open (the archive takes one reply at a time: it is stopped first, and never counts).
const meanwhile: Record<string, (r: Rig) => Promise<void> | void> = {
  'says sorry by voice': async r => { r.wait(1_000); const group = await r.service.beginVoiceGroup('v1', '对不起呀', '角色名称：Gene'); await group.finish('stopped'); },
  'pats her head, long before her reply ends': r => { r.pat(); r.wait(60_000); },
  'gives her a snack': r => { r.wait(1_000); r.service.mood.event({ type: 'food', id: 'snack' }, 'gene'); r.wait(60_000); },
};
for (const [name, act] of Object.entries(meanwhile)) for (const when of name === 'says sorry by voice' ? ['after her reply'] : ['while she is still writing', 'after her reply'])
  test(`the user ${name} ${when}: she does not turn upset after it`, t => rig(t, async r => {
    const reply = await r.line('m1');
    if (when === 'while she is still writing') await act(r);
    r.wait(2_000); await reply.finish();
    if (when === 'after her reply') await act(r);
    r.wait(2_000); await r.answer();
    assert.equal(r.hurt('gene'), undefined);
  }));

// A line typed while she is still writing stops that reply (it never counts); after it, the next line comes before the small model answers.
for (const who of [undefined, 'bea']) test(`the user types the next line before the small model answers${who ? ', on stage' : ''}: nothing`, t => rig(t, async r => {
  if (who) r.service.stage([who]);
  const reply = await r.line('m1', who); await reply.finish();
  await r.line('m2', who); await r.answer();
  assert.equal(r.hurt(who ?? 'gene'), undefined);
}));

test('the character is changed while she is still writing: neither of them is hurt', t => rig(t, async r => {
  const reply = await r.line('m1'); r.wait(1_000); await r.service.context('mumi', provider, '角色名称：Mumi'); await reply.finish(); await r.answer();
  assert.deepEqual([r.hurt('gene'), r.hurt('mumi')], [undefined, undefined]);
}));

test('someone else on the full-screen stage, snapped at: the hurt is hers, not the desktop companion\'s', t => rig(t, async r => {
  r.service.stage(['bea']);
  const first = await r.line('m1'); await first.finish(); await r.answer();
  assert.equal(r.hurt('gene'), 'cross');
  const reply = await r.line('b1', 'bea'); r.wait(1_000);
  r.pat(); // the user's hand on the other one is no making up with her
  await reply.finish(); r.wait(1_000); await r.answer();
  assert.equal(r.asked(), 2); assert.equal(r.hurt('bea'), 'cross');
}));

const onStage: Record<string, (r: Rig) => Promise<void> | void> = {
  'pats her': r => r.patStage('bea'),
};
for (const [name, act] of Object.entries(onStage)) for (const when of ['while she is still writing', 'after her reply'] as const)
  test(`on stage, the user ${name} ${when}: nothing`, t => rig(t, async r => {
    r.service.stage(['bea']);
    const reply = await r.line('b1', 'bea');
    if (when === 'while she is still writing') await act(r);
    r.wait(2_000); await reply.finish();
    if (when === 'after her reply') await act(r);
    r.wait(2_000); await r.answer();
    assert.equal(r.hurt('bea'), undefined);
  }));

test('the situation form of her mood carries what she is told while it hurts, and nothing extra otherwise', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'c628-words-'));
  const host = new MoodHost(directory, () => {}, () => 1_800_000_000_000);
  t.after(async () => { setPromptSwitches({ why: false, situation: false }); await host.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); });
  await host.load(); host.activate('gene');
  setPromptSwitches({ why: false, situation: true });
  host.event({ type: 'chat', id: 'm1', reason: '收到用户聊天' });
  assert.doesNotMatch(host.chatContext(), /还没哄好/u);
  host.event({ type: 'appraisal', id: 'a1', responseTo: 'm1', context: 'offense', delta: { C: 6, O: -4, D: -4 }, reason: '被嫌烦' });
  const told = host.chatContext();
  assert.ok(told.includes(`刚才的事让你不高兴，还没哄好。${HURT_WORDINGS.brief}。`), told);
  assert.ok(told.includes('起因是被嫌烦。'), told); assert.doesNotMatch(told, /最近原因|你刚才被冒犯/u);
  setHurtFeelings(false);
  assert.doesNotMatch(host.chatContext(), /还没哄好/u, 'switched off');
});

// The next line is taken in the moment it is sent, but her mood hears of it only once the archive holds it: the small model may answer in between.
for (const who of [undefined, 'bea']) test(`the small model answers while the next line is still on its way in${who ? ', on stage' : ''}: nothing`, t => rig(t, async r => {
  if (who) r.service.stage([who]);
  const reply = await r.line('m1', who); await reply.finish();
  const next = r.service.begin('m2', '逗你的啦', `角色名称：${who ?? 'Gene'}`, () => {}, who ? { characterId: who } : {});
  await r.answer(); await next;
  assert.equal(r.hurt(who ?? 'gene'), undefined);
}));

test('the small model answers while a spoken sorry is still on its way in: nothing', t => rig(t, async r => {
  const reply = await r.line('m1'); await reply.finish();
  const next = r.service.beginVoiceGroup('v1', '对不起呀', '角色名称：Gene');
  await r.answer(); await (await next).finish('stopped');
  assert.equal(r.hurt('gene'), undefined);
}));

test('a line to the other one on stage is no newer message to her', t => rig(t, async r => {
  r.service.stage(['bea']);
  const reply = await r.line('b1', 'bea'); await reply.finish();
  await r.line('m1'); await r.answer();
  assert.equal(r.hurt('bea'), 'cross');
}));
