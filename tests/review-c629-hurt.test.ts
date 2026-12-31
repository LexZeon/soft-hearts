// Code review c629, items 2 and 8 (docs/claude/2026-12-24-review-c629-hurt.md), through CompanionService as the app drives it:
// a spoken line is newer than the typed reply's judge still running, and a pat while the line is still being archived makes up.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService } from '../electron/brain/companion';
import { setPromptSwitches } from '../shared/brain';
import { setHurtFeelings } from '../shared/foundation/mood-hurt';
import type { ProviderConfig } from '../shared/foundation/settings';

const provider: ProviderConfig = { kind: 'claude', baseUrl: 'https://c629.example/v1', model: 'a' };
const SNAPPED = JSON.stringify({ context: 'offense', delta: { D: -2, O: -3, E: -3, C: 4, N: 2 }, reason: '用户凶她', confidence: 0.9, gesture: 'none', wait: null });
const flush = async () => { for (let i = 0; i < 40; i++) await new Promise(resolve => setImmediate(resolve)); };

async function world(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  setHurtFeelings(true);
  const dir = await mkdtemp(path.join(os.tmpdir(), 'c629-hurt-'));
  const service = new CompanionService(dir, () => {});
  const asked: { answer(): void; signal: AbortSignal }[] = [];
  const waits: string[] = [];
  service.setSpeakOnly({
    ask: (_prompt, _system, signal) => new Promise<string>(resolve => { asked.push({ answer: () => resolve(SNAPPED), signal }); }),
    wait: { field: () => ({ key: 'wait', sentence: '盼不盼回应。' }), said: turn => { waits.push(turn.id); } },
  });
  t.after(async () => {
    setHurtFeelings(false); setPromptSwitches({ why: false, situation: false });
    service.setSpeakOnly(null);
    await service.flush().catch(() => {});
    await rm(dir, { recursive: true, force: true });
  });
  await service.load(); await service.context('gene', provider, '角色名称：Gene');
  t.mock.timers.tick(1_000);
  const hurt = (id = 'gene') => service.mood.liveOf(id)?.snapshot.hurt?.kind;
  const pat = () => {
    const sessionId = `s${Date.now()}`;
    const input = (value: Record<string, unknown>) => service.mood.interaction({ token: service.mood.get().token, sessionId, ...value });
    input({ type: 'phase', phase: 'rua' });
    for (let i = 0; i < 4; i++) { t.mock.timers.tick(500); input({ type: 'rua', id: `pat-${Date.now()}`, activeMs: 500 }); }
    input({ type: 'phase', phase: 'idle' });
  };
  const answer = async () => { for (const call of asked) call.answer(); await flush(); };
  /** A typed reply that counts, with no tail of her own: the judge gives the line's mood afterwards. */
  const typed = async (id: string, text: string) => {
    const turn = await service.begin(id, text, '角色名称：Gene', () => {}, {});
    turn.push('delta', '好嘛'); await turn.finish('complete'); await flush();
  };
  return { service, asked, waits, hurt, pat, answer, typed, tick: (ms: number) => t.mock.timers.tick(ms) };
}

test('a spoken apology is newer than the typed line the judge is still reading: its call is given up, she does not turn hurt', async t => {
  const w = await world(t);
  await w.typed('m1', '你烦不烦');
  assert.equal(w.asked.length, 1, 'fixture: the judge is asked');
  const group = w.service.beginVoiceGroup('v1', '对不起嘛', '角色名称：Gene');
  assert.equal(w.asked[0]!.signal.aborted, true, 'the call for the older line stops at once');
  await w.answer();
  await (await group).finish('stopped'); await flush();
  assert.equal(w.hurt(), undefined);
  assert.deepEqual(w.waits, [], 'and she does not wait for an answer to the older line');
});

test('a line to someone else on stage is not newer for her: her judge still reads her line', async t => {
  const w = await world(t);
  w.service.stage(['aoi']);
  await w.typed('m1', '你烦不烦');
  const other = await w.service.begin('a1', '在吗', '角色名称：Aoi', () => {}, { characterId: 'aoi' });
  assert.equal(w.asked[0]!.signal.aborted, false);
  await w.answer();
  assert.equal(w.hurt(), 'cross');
  await other.finish('stopped');
});

test('after a new conversation, a spoken line still supersedes the judge of the line just before it', async t => {
  const w = await world(t);
  await w.typed('m1', '早');
  await w.service.newConversation(); w.tick(60_000); // the old conversation's call is left unanswered
  w.asked.length = 0;
  await w.typed('m2', '你烦不烦');
  const group = w.service.beginVoiceGroup('v2', '对不起嘛', '角色名称：Gene');
  assert.equal(w.asked[0]!.signal.aborted, true);
  await w.answer();
  await (await group).finish('stopped'); await flush();
  assert.equal(w.hurt(), undefined);
});

for (const who of ['gene', 'aoi'] as const) {
  test(`a pat while the line is still being archived makes up before the second look (${who === 'gene' ? 'her on the desktop' : 'someone else on stage'})`, async t => {
    const w = await world(t);
    if (who === 'aoi') { w.service.stage(['aoi']); w.tick(1_000); }
    // The stage's touches go to her own mood by name; the desktop companion's are the window's.
    const touch = who === 'gene' ? w.pat : () => { w.tick(2_000); w.service.mood.event({ type: 'rua', id: 'stage-pat', effectiveMs: 2_000 }, 'aoi', { expressions: true }); };
    const options = who === 'gene' ? { textMemorial: true } : { characterId: 'aoi' };
    const reply = async (id: string, meanwhile?: () => void) => {
      const pending = w.service.begin(id, '你烦不烦', '角色名称：Gene', () => {}, options);
      meanwhile?.();
      const turn = await pending;
      const tag = turn.persona.match(/<sh-state-[a-f0-9]+>/)?.[0];
      assert.ok(tag, 'fixture: she writes her own note');
      turn.push('delta', `好嘛\n${tag}${JSON.stringify({ context: 'neutral', delta: {}, confidence: 0.9, reason: '收到一句话' })}${tag.replace('<', '</')}`);
      await turn.finish('complete'); await flush();
      await w.answer(); w.asked.length = 0;
    };
    await reply('m1', touch);
    assert.equal(w.hurt(who), undefined, 'the pat after the user line made up');
    w.tick(60_000);
    await reply('m2');
    assert.equal(w.hurt(who), 'cross', 'with nothing done meanwhile the second look still counts');
  });
}
