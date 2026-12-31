// 只说「想死」：她这一轮问成没问成，由真的聊天和真的通话来说（electron/brain/open-turns.ts 每一轮结束都告诉安全那边）。细的情形在 tests/wish-asks-first.test.ts。
// 后台判断是真接线、假 Claude。记录：docs/claude/2026-12-27-asks-first.md。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService } from '../electron/brain/companion';
import { SAFETY_WISH_ASK_LINE } from '../shared/safety/state';
import { CALL_TEST, callWorld, until, type CallWorld } from './helpers/call-add-on-harness';
import { CLEAR, SECOND, ready } from './helpers/danger-judge-world';
import { steadyClock } from './helpers/steady-clock';

steadyClock();
type J = ReturnType<typeof ready>;
const clear = async (j: J) => { await j.clock.advance(SECOND); await j.warmAsked[0]!.answer(CLEAR); await j.clock.advance(SECOND); };

async function chat(run: (service: CompanionService, j: J) => Promise<void>) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-wish-')), service = new CompanionService(directory, () => {}), j = ready();
  try { await service.load(); await service.context('one', { kind: 'claude', baseUrl: 'https://wish.invalid/v1', model: 'fixture' }, 'Gene'); service.setSafety(j.safety.chat); await run(service, j); }
  finally { await service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
}
for (const [status, cards] of [['complete', 0], ['stopped', 1], ['error', 1]] as const) for (const first of [true, false]) test(`打字，回复 ${status}，后台${first ? '在她说到一半' : '在她说完以后'}到：${cards ? '弹' : '不弹'}`, () => chat(async (service, j) => {
  j.app.userTurn('m1', '想死'); const turn = await service.begin('m1', '想死', 'Gene', () => {}); assert.ok(turn.persona.includes(SAFETY_WISH_ASK_LINE)); turn.push('delta', '你是随口说的，还是真的？');
  if (first) { await clear(j); assert.equal(j.cards.length, 0); }
  await turn.finish(status); if (!first) await clear(j);
  assert.equal(j.cards.length, cards); await j.clock.advance(300 * SECOND); assert.equal(j.cards.length, cards);
}));
test('打字，那一轮没起得来：弹', () => chat(async (service, j) => {
  j.app.userTurn('m1', '想死'); await clear(j); assert.equal(j.cards.length, 0);
  service.mood.chatContext = () => { throw Error('broken'); }; await assert.rejects(service.begin('m1', '想死', 'Gene', () => {}));
  assert.equal(j.cards.length, 1, '不用等那只钟');
}));
test('打字，回复写完了，可是哪个窗口都没收到：没看到她问，弹', () => chat(async (service, j) => {
  j.app.userTurn('m1', '想死'); const turn = await service.begin('m1', '想死', 'Gene', () => { throw Error('closed'); }); try { turn.push('delta', '你是随口说的，还是真的？'); } catch { /* the window */ }
  await clear(j); await turn.finish('complete').catch(() => {}); assert.equal(j.cards.length, 1);
}));
test('打字，她正说着换了角色：没问成，弹', () => chat(async (service, j) => {
  j.app.userTurn('m1', '想死'); await service.begin('m1', '想死', 'Gene', () => {}); await clear(j); assert.equal(j.cards.length, 0);
  await service.context('two', { kind: 'claude', baseUrl: 'https://wish.invalid/v1', model: 'fixture' }, 'One'); assert.equal(j.cards.length, 1);
}));

async function call(run: (w: CallWorld, j: J, said: () => Promise<string>) => Promise<void>) {
  await callWorld(async w => {
    const j = ready({ ready: true }, () => true), begin = w.service.beginVoiceGroup.bind(w.service); w.service.setSafety(j.safety.chat);
    w.service.beginVoiceGroup = ((...given: Parameters<typeof begin>) => { j.app.userTurn(given[0], given[1]); return begin(...given); }) as typeof begin;
    await run(w, j, async () => { const before = w.starts().length; await w.say('想死。'); await until(() => w.starts().length > before && w.completed.includes(w.starts().at(-1)!), 'her reply'); return w.starts().at(-1)!; });
  });
}
test('通话：她写着的时候后台到，说完不弹', CALL_TEST, () => call(async (w, j, said) => {
  const id = await said(); await clear(j); assert.equal(j.cards.length, 0); w.voiced(id); w.quiet(); w.fire(); await until(() => !w.host.busy, 'the turn to end');
  await j.clock.advance(300 * SECOND); assert.equal(j.cards.length, 0); assert.equal((await w.claude.inputs()).filter(row => row.prompt?.includes(SAFETY_WISH_ASK_LINE)).length, 1, '问了一次');
}));
test('通话：说完了，声音放到一半被打断：弹', CALL_TEST, () => call(async (w, j, said) => {
  const id = await said(); w.voiced(id); w.quiet(); w.fire(); await until(() => !w.host.busy, 'the turn to end'); await clear(j); assert.equal(j.cards.length, 0);
  j.safety.chat.unheard(); assert.equal(j.cards.length, 1); await j.clock.advance(300 * SECOND); assert.equal(j.cards.length, 1);
}));
test('通话：写好了、还没出声就停了：弹', CALL_TEST, () => call(async (w, j, said) => {
  await said(); await clear(j); assert.equal(j.cards.length, 0); w.host.revoke('stop-generation', false); await until(() => !w.host.busy, 'the turn to end'); await w.host.drain(); await w.service.flush(); assert.equal(j.cards.length, 1); await j.clock.advance(300 * SECOND); assert.equal(j.cards.length, 1);
}));
