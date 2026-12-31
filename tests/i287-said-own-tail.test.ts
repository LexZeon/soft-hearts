// I-287 (tried as the user, 2026-12-21): what she says about her day in a typed chat was never written down. A typed turn keeps her own state tail (the
// text memorial needs it as a carrier), so the mood book's small model, the only one asked for her day's field, never ran. The field is now asked in her
// own tail on such a turn, only while her day is on for her. docs/claude/2026-12-21-i287-tried-as-user.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ProviderConfig } from '../shared/foundation/settings';
import { SAID_FIELD, saidFieldSentence } from '../shared/memory/her-day/said-now';
import { CompanionService } from '../electron/brain/companion';
import type { SpeakOnlyHerDayPort } from '../electron/brain/speak-only/judge-host';
import { MoodReplyProtocol } from '../electron/mood/mood-chat';

const provider: ProviderConfig = { kind: 'claude', baseUrl: 'https://first.example/v1', model: 'a' };
const tailFields = (extra: Record<string, unknown> = {}) => JSON.stringify({ context: 'support', delta: {}, reason: '聊天', confidence: 0.9, gesture: 'none', ...extra });
const SAID = { text: '下午在洗衣机门口守了一会儿', when: 'now' };
const fixedNonce = (text: string) => text.replace(/sh-([a-z]+)-[a-f0-9]+/gu, 'sh-$1-N');

test('the sentence in her own tail says the same things to her; the judge\'s sentence is byte for byte what it was', () => {
  const judge = saidFieldSentence('zh-CN'), own = saidFieldSentence('zh-CN', undefined, true);
  assert.ok(judge.startsWith(`可选字段${SAID_FIELD}：reply里她讲她自己`));
  assert.ok(own.startsWith(`可选字段${SAID_FIELD}：你这次回复里你讲你自己`), own);
  assert.ok(!own.includes('reply') && !own.includes('她'), own);
  const field = { key: SAID_FIELD, sentence: own };
  const plain = fixedNonce(new MoodReplyProtocol(() => {}).instruction());
  assert.equal(fixedNonce(new MoodReplyProtocol(() => {}, { herDay: field }).instruction()).replace(own, ''), plain, 'one sentence more, nothing else');
});

test('her tail is read: the field comes out of an accepted tail only, and only when it was asked', () => {
  const read = (tail: string, herDay: boolean) => {
    const protocol = new MoodReplyProtocol(() => {}, herDay ? { herDay: { key: SAID_FIELD, sentence: 'x' } } : {});
    protocol.push(`好。\n${protocol.start}${tail}${protocol.end}`);
    return { appraisal: protocol.finish(), said: protocol.herDayChoice() };
  };
  assert.deepEqual(read(tailFields({ said: SAID }), true).said, SAID);
  assert.equal(read(tailFields(), true).said, undefined);
  assert.equal(read(tailFields({ said: SAID, confidence: 0.2 }), true).said, undefined, 'an unconfident tail is ignored whole');
  assert.equal(read(tailFields({ said: SAID }), false).appraisal, null, 'not asked: an unknown field, as before');
});

async function run(status: 'complete' | 'stopped', port: (seen: { own: unknown; said: unknown[] }) => SpeakOnlyHerDayPort) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-i287-said-tail-'));
  const seen = { own: undefined as unknown, said: [] as unknown[] };
  const service = new CompanionService(directory, () => {}, { journal: { record: () => {} } });
  service.setSpeakOnly({ ask: async () => tailFields(), herDay: port(seen) });
  try {
    await service.load(); await service.context('gene', provider, 'Gene');
    const turn = await service.begin('r', '你下午干嘛了', 'Gene', () => {}, { textMemorial: true });
    const marker = /<sh-state-[a-f0-9]+>/u.exec(turn.persona)![0];
    turn.push('delta', `${SAID.text}。\n${marker}${tailFields({ said: SAID })}${marker.replace('<', '</')}`);
    await turn.finish(status);
    return { seen, persona: turn.persona, speakOnly: turn.speakOnly };
  } finally { await service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
}
const port = (on: boolean) => (seen: { own: unknown; said: unknown[] }): SpeakOnlyHerDayPort => ({
  field: (_id, own) => { seen.own = own; return on ? { key: SAID_FIELD, sentence: saidFieldSentence('zh-CN', undefined, own) } : null; },
  said: (turn, value) => { seen.said.push({ turn, value }); },
});

test('a typed turn that keeps her tail hands her words to her day, once, with what was shown', async () => {
  const { seen, persona, speakOnly } = await run('complete', port(true));
  assert.equal(speakOnly, 'tail');
  assert.equal(seen.own, true, 'asked in the voice for her');
  assert.ok(persona.includes(saidFieldSentence('zh-CN', undefined, true)));
  assert.deepEqual(seen.said, [{ turn: { characterId: 'gene', userText: '你下午干嘛了', reply: `${SAID.text}。` }, value: SAID }]);
});

test('her day off for her: not a word about it in the turn; a stopped reply: nothing is handed over', async () => {
  const off = await run('complete', port(false));
  assert.ok(!off.persona.includes(SAID_FIELD));
  assert.deepEqual(off.seen.said, []);
  const stopped = await run('stopped', port(true));
  assert.deepEqual(stopped.seen.said, []);
});
