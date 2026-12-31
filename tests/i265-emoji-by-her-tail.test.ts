// I-265, A: on a turn whose mood book is her own state tail (most typed turns, every call, anyone else on stage), she decides
// with the same sentence. The haiku's half: tests/i265-emoji-by-haiku.test.ts. Record: docs/claude/2026-11-30-emoji-both-places.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ProviderConfig } from '../shared/foundation/settings';
import type { JournalInput } from '../shared/memory';
import type { EmojiChoice } from '../shared/stage';
import { CompanionService, type CompanionTurn } from '../electron/brain/companion';
import { MoodReplyProtocol } from '../electron/mood/mood-chat';
import type { SpeakOnlyJudgeOptions } from '../electron/brain/speak-only/judge-host';
import type { VoiceTextLeg, VoiceTextSettlement } from '../electron/voice/voice-text-continuation';
import { steadyClock } from './helpers/steady-clock';

steadyClock(); // the steps of a test here belong to one moment, however busy the computer is

const provider: ProviderConfig = { kind: 'claude', baseUrl: 'https://first.example/v1', model: 'a' };
const HEART: EmojiChoice = { id: 'heart', label: '爱心' }, SMILE: EmojiChoice = { id: 'smile', label: '微笑' };
const SENTENCE = '第七字段emoji：你说完这句，像真人聊天时会顺手发一个表情，就写一个最合适的；多数时候不写。只能从这里选：heart(爱心)/smile(微笑)。';
const fields = (extra: Record<string, unknown> = {}) => JSON.stringify({ context: 'support', delta: { O: 2 }, reason: '被关心', confidence: 0.9, gesture: 'none', ...extra });

const fixedNonce = (text: string) => text.replace(/sh-([a-z]+)-[a-f0-9]+/gu, 'sh-$1-N');
test('her tail: the same sentence with 你, only while some are offered; none: byte for byte what it was; never beside the nickname question; not on a turn the haiku keeps', () => {
  const plain = fixedNonce(new MoodReplyProtocol(() => {}).instruction());
  assert.equal(fixedNonce(new MoodReplyProtocol(() => {}, { emoji: [] }).instruction()), plain);
  const asked = fixedNonce(new MoodReplyProtocol(() => {}, { emoji: [HEART, SMILE] }).instruction());
  assert.equal(asked.replace(SENTENCE, ''), plain, 'one sentence more, nothing else');
  assert.ok(!new MoodReplyProtocol(() => {}, { emoji: [HEART], nicknameAsk: true }).instruction().includes('emoji'), 'the nickname is the seventh field then');
  assert.ok(!new MoodReplyProtocol(() => {}, { emoji: [HEART], speakOnly: true }).instruction().includes('emoji'));
});

test('her tail is read: an offered one counts; anything else is none and the mood stands; not offered: an unknown field, as before', () => {
  const read = (tail: string, emoji?: readonly EmojiChoice[]) => {
    const protocol = new MoodReplyProtocol(() => {}, emoji ? { emoji } : {});
    protocol.push(`好。\n${protocol.start}${tail}${protocol.end}`);
    return { appraisal: protocol.finish(), emoji: protocol.emojiChoice() };
  };
  assert.equal(read(fields({ emoji: 'heart' }), [HEART, SMILE]).emoji, 'heart');
  assert.equal(read(fields(), [HEART, SMILE]).emoji, null);
  for (const other of ['sad', 'none', '', null, 3, ['heart'], '❤️']) {
    const got = read(fields({ emoji: other }), [HEART, SMILE]);
    assert.equal(got.emoji, null, JSON.stringify(other)); assert.equal(got.appraisal?.context, 'support');
  }
  assert.equal(read(fields({ emoji: 'heart' })).appraisal, null, 'never offered');
  assert.equal(read(fields({ emoji: 'heart', other: 1 }), [HEART]).appraisal, null, 'one new field, not any field');
  const low = read(fields({ emoji: 'heart', confidence: 0.4 }), [HEART]); assert.deepEqual([low.appraisal, low.emoji], [null, null], 'an unconfident tail is ignored whole');
});

type Sent = string[];
async function withService(run: (service: CompanionService, sent: Sent, asked: string[], journal: JournalInput[]) => Promise<void>, options: Partial<SpeakOnlyJudgeOptions> = {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-i265-tail-'));
  const sent: Sent = [], asked: string[] = [], journal: JournalInput[] = [];
  const service = new CompanionService(directory, () => {}, { journal: { record: input => { journal.push(input); } } });
  service.setSpeakOnly({ ask: async prompt => { asked.push(prompt); return fields(); }, emoji: { offered: () => [HEART, SMILE], chosen: (id, emoji) => { sent.push(`${id} ${emoji}`); } }, ...options });
  try { await service.load(); await service.context('gene', provider, 'Gene'); await run(service, sent, asked, journal); }
  finally { await service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
}
const withTail = (persona: string, text: string, tail: string) => { const marker = /<sh-state-[a-f0-9]+>/u.exec(persona)?.[0]; assert.ok(marker, 'the turn asked for her tail'); return `${text}\n${marker}${tail}${marker.replace('<', '</')}`; };
async function say(service: CompanionService, id: string, tail: string, status: 'complete' | 'stopped' = 'complete', options: Parameters<CompanionService['begin']>[4] = { textMemorial: true }): Promise<CompanionTurn> {
  const turn = await service.begin(id, '我今天升职了', 'Gene', () => {}, options);
  turn.push('delta', withTail(turn.persona, '真的吗！', tail));
  await turn.finish(status);
  return turn;
}

test('a typed turn that keeps her tail: her choice goes to the stage once, the haiku is not asked, the mood-book line keeps which one', async () => {
  for (const [tail, want] of [[fields({ emoji: 'heart' }), ['r heart']], [fields(), []], [fields({ emoji: 'sad' }), []], [fields({ emoji: 'heart', confidence: 0.3 }), []]] as const)
    await withService(async (service, sent, asked, journal) => {
      const turn = await say(service, 'r', tail);
      assert.equal(turn.speakOnly, 'tail'); assert.ok(turn.persona.includes(SENTENCE));
      assert.deepEqual(sent, want); assert.equal(asked.length, 0, 'no call');
      const book = journal.find(line => line.type === 'mood-book') as { emoji?: string } | undefined;
      assert.equal(book?.emoji, want.length ? 'heart' : undefined);
    });
});

test('a stopped reply, nothing offered, a broken stage: none, and the mood is as ever', async () => {
  await withService(async (service, sent) => { await say(service, 'r', fields({ emoji: 'heart' }), 'stopped'); assert.deepEqual(sent, []); });
  await withService(async (service, sent) => { const turn = await say(service, 'r', fields()); assert.ok(!turn.persona.includes('emoji')); assert.deepEqual(sent, []); }, { emoji: { offered: () => [], chosen: () => assert.fail('never') } });
  await withService(async service => {
    const before = service.mood.get().snapshot.values.O;
    await say(service, 'r', fields({ emoji: 'heart' }));
    assert.ok(service.mood.get().snapshot.values.O > before);
  }, { emoji: { offered: () => [HEART], chosen: () => { throw new Error('window gone'); } } });
});

test('her mood was reset while she replied (another character, a switch): her emoji does not come late', async () => {
  await withService(async (service, sent) => {
    const turn = await service.begin('r', '你好', 'Gene', () => {}, { textMemorial: true });
    turn.push('delta', withTail(turn.persona, '嗯。', fields({ emoji: 'heart' })));
    service.mood.invalidate();
    await turn.finish('complete');
    assert.deepEqual(sent, []);
  });
});

test('someone else on stage decides too, with her own tail, under her own line', async () => {
  await withService(async (service, sent, asked) => {
    service.stage(['bea']);
    const turn = await say(service, 'b-1', fields({ emoji: 'smile' }), 'complete', { characterId: 'bea' });
    assert.equal(turn.speakOnly, 'tail', 'so nothing is added by her mood\'s name');
    assert.deepEqual(sent, ['b-1 smile']); assert.equal(asked.length, 0);
  });
});

const leg = (seq: number, text: string): VoiceTextLeg => ({ replyId: `reply-${seq}`, groupId: 'voice-group', epoch: 'e', kind: seq === 1 ? 'initial' : 'continuation', merged: false,
  inputText: text.split('\n').at(-1)!, priorUserText: text.split('\n').slice(0, -1).join('\n'), fromSeq: seq, throughSeq: seq, canonicalUserText: text, segments: [] });
const settled = (seq: number, text: string, replyId: string | null): VoiceTextSettlement => ({ groupId: 'voice-group', epoch: 'e', lastSeq: seq, canonicalUserText: text,
  status: replyId ? 'complete' : 'partial', appraisalReplyId: replyId, unsentSequences: [] });

test('a call: the last leg\'s choice, once the utterance is settled as complete; an earlier leg\'s or a cut one\'s never', async () => {
  await withService(async (service, sent) => {
    const group = await service.beginVoiceGroup('voice-group', 'A', 'Gene');
    const first = await group.beginLeg(leg(1, 'A'), () => {});
    assert.ok(first.persona.includes(SENTENCE));
    first.push(withTail(first.persona, '先回应。', fields({ emoji: 'heart' }))); await first.finish('complete');
    assert.deepEqual(sent, [], 'not before the utterance is settled');
    await group.extend('A\nB');
    const second = await group.beginLeg(leg(2, 'A\nB'), () => {});
    second.push(withTail(second.persona, '按B回应。', fields({ emoji: 'smile' }))); await second.finish('complete');
    await group.settle(settled(2, 'A\nB', 'reply-2'));
    assert.deepEqual(sent, ['reply-2 smile']);
  });
  await withService(async (service, sent) => {
    const group = await service.beginVoiceGroup('voice-group', 'A', 'Gene');
    const first = await group.beginLeg(leg(1, 'A'), () => {});
    first.push(withTail(first.persona, '好。', fields({ emoji: 'heart' }))); await first.finish('complete');
    await group.settle(settled(1, 'A', null));
    assert.deepEqual(sent, []);
  });
});

test('without speak-only there is no port: nothing is asked of her tail', async () => {
  await withService(async (service, sent) => {
    service.setSpeakOnly(null);
    const turn = await say(service, 'r', fields());
    assert.equal(turn.speakOnly, null); assert.ok(!turn.persona.includes('emoji')); assert.deepEqual(sent, []);
  });
});
