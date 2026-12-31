// A visitor's words (I-135: the camera says clearly that someone else sits at the computer) are lived by her, and count for nothing between her and
// the user (docs/claude/2026-12-11-deepseek-c517.md item 5). Real CompanionService, archive and relationship store in a temporary folder, typed
// (state tail, and the judged book) and spoken; then the call's window line and the port that says who is speaking.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService } from '../electron/brain/companion';
import { buildLongChatWindow } from '../electron/brain/long-chat/window';
import { speakOnlyAppJudge } from '../electron/brain/speak-only/wiring';
import { voiceSpeakerFor } from '../electron/senses/face/chat-turn';
import { windowLead } from '../electron/voice/voice-chat-host';
import { NICKNAME_ASK_INSTRUCTION } from '../shared/memory/relationship';
import { careAskedLine, careKindsAsked } from '../shared/senses/care-asked';
import { VISITOR_MARK } from '../shared/senses/visitor-turn';
import { CALL_TEST, callWorld, until } from './helpers/call-add-on-harness';

type Speaker = { speaker?: 'visitor' };
const provider = { kind: 'claude' as const, baseUrl: 'https://c517.invalid/v1', model: 'fixture' };
const ASKS = '先去睡觉好不好？', CARE = careAskedLine(careKindsAsked(ASKS));
const PLAIN = { context: 'neutral', delta: {}, confidence: 0.9, reason: '测试' };
const TIRED = { context: 'concern', delta: { O: 2, C: 1 }, reason: '累', confidence: 0.9, gesture: 'none', user: { state: 'tired', confidence: 0.85, reason: '加班' } };

async function withService(run: (service: CompanionService, seen: { moods: string[]; routes: string[] }) => Promise<void>) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-c517-visitor-')), service = new CompanionService(directory, () => {});
  const seen = { moods: [] as string[], routes: [] as string[] };
  const event = service.mood.event.bind(service.mood);
  service.mood.event = (...args) => { seen.moods.push(args[0].type); event(...args); };
  service.setNicknameRoute(id => { seen.routes.push(id); });
  try { await service.load(); await service.context('gene', provider, '原创测试角色'); await run(service, seen); }
  finally { await service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
}
async function typed(service: CompanionService, id: string, text: string, options: Speaker = {}, tail: Record<string, unknown> = TIRED, reply = ASKS) {
  const turn = await service.begin(id, text, 'Gene', () => {}, options), marker = turn.persona.match(/<sh-state-[a-f0-9]+>/u)![0];
  turn.push('delta', `${reply}\n${marker}${JSON.stringify(tail)}${marker.replace('<', '</')}`);
  await turn.finish('complete'); await service.relationship.flush();
  return turn;
}
async function spoken(service: CompanionService, id: string, text: string, options: Speaker = {}) {
  const group = await service.beginVoiceGroup(id, text, 'Gene', options);
  const leg = await group.beginLeg({ replyId: `${id}-leg`, groupId: id, epoch: 'fixture', kind: 'initial', merged: false, inputText: text, priorUserText: '', fromSeq: 1, throughSeq: 1, canonicalUserText: text, segments: [] }, () => {});
  const marker = leg.persona.match(/<sh-state-[a-f0-9]+>/u)![0];
  leg.push(`快歇歇。\n${marker}${JSON.stringify(TIRED)}${marker.replace('<', '</')}`);
  await leg.finish('complete');
  await group.settle({ groupId: id, epoch: 'fixture', lastSeq: 1, canonicalUserText: text, status: 'complete', appraisalReplyId: `${id}-leg`, unsentSequences: [] });
  await service.relationship.flush();
  return group;
}
async function between(service: CompanionService) {
  const state = await service.relationship.snapshot('gene');
  return { rounds: state.today.rounds, quality: state.qualityDays.length, read: service.userState.view('gene')?.state ?? null, day: service.dayRead.chatContext() };
}
const NOTHING = { rounds: 0, quality: 0, read: null, day: '' };

test('typed: her mood moves, and nothing of a visitor\'s turn counts between her and the user; the user\'s own turn still does', () => withService(async (service, seen) => {
  const turn = await typed(service, 'visitor', '今天加班到十点，好累', { speaker: 'visitor' });
  assert.deepEqual([seen.moods, seen.routes], [['chat', 'appraisal'], []]);
  assert.ok(turn.speechMood(), 'the reply itself is a finished one');
  assert.deepEqual(await between(service), NOTHING);
  const user = await typed(service, 'user', '今天加班到十点，好累');
  assert.ok(CARE && !user.persona.includes(CARE), 'what she asked the visitor she has not asked the user');
  assert.ok((await service.begin('next', '嗯嗯', 'Gene', () => {})).persona.includes(CARE), 'what she asked the user she has');
  const mine = await between(service);
  assert.deepEqual([mine.rounds, mine.quality, mine.read, seen.routes], [1, 1, 'tired', ['user']]);
}));

test('typed, the judged book: the same', () => withService(async (service, seen) => {
  service.setSpeakOnly(speakOnlyAppJudge(true, async () => JSON.stringify(TIRED), () => null));
  for (const [id, options, quality, read] of [['visitor', { speaker: 'visitor' }, 0, null], ['user', {}, 1, 'tired']] as const) {
    seen.moods.length = 0;
    const turn = await service.begin(id, '今天加班到十点，好累', 'Gene', () => {}, options);
    turn.push('delta', '辛苦了。'); await turn.finish('complete');
    assert.equal((await turn.speakOnlyJudged!())?.kind, 'judged');
    await service.relationship.flush();
    assert.deepEqual(seen.moods, ['chat', 'appraisal'], id);
    const now = await between(service);
    assert.deepEqual([now.quality, now.read], [quality, read], id);
  }
}));

test('a visitor\'s 「好啊」 does not answer her nickname question; the user\'s next words still can, and she never asks a visitor', () => withService(async service => {
  await typed(service, 'u1', '一', {}, PLAIN); await typed(service, 'u2', '二', {}, PLAIN);
  const visit = await service.begin('v1', '三', 'Gene', () => {}, { speaker: 'visitor' });
  assert.ok(!visit.persona.includes(NICKNAME_ASK_INSTRUCTION));
  await visit.finish('complete');
  const asks = await service.begin('u3', '四', 'Gene', () => {});
  assert.ok(asks.persona.includes(NICKNAME_ASK_INSTRUCTION), 'the question is still there for the user');
  const marker = asks.persona.match(/<sh-state-[a-f0-9]+>/u)![0];
  asks.push('delta', `叫你阿澄好不好？\n${marker}${JSON.stringify({ ...PLAIN, nick: '阿澄' })}${marker.replace('<', '</')}`);
  await asks.finish('complete'); await service.relationship.flush();
  await typed(service, 'v2', '好啊', { speaker: 'visitor' }, PLAIN);
  assert.ok(!(await service.relationship.snapshot('gene')).nickname);
  await typed(service, 'u4', '好啊', {}, PLAIN);
  assert.equal((await service.relationship.snapshot('gene')).nickname, '阿澄');
}));

test('spoken: archived as a visitor\'s, her mood moves, and no round, no quality day, no read of the user', () => withService(async (service, seen) => {
  const group = await spoken(service, 'visitor', '今天加班到十点，好累', { speaker: 'visitor' });
  const line = service.memory.read(group.scope, group.recordId)!.messages.find(message => message.role === 'user')!;
  assert.equal(line.speaker, 'visitor');
  assert.ok(seen.moods.includes('appraisal') && group.speechMood());
  const visit = await between(service);
  assert.deepEqual([visit.rounds, visit.quality, visit.read], [0, 0, null]);
  await spoken(service, 'user', '今天加班到十点，好累');
  const mine = await between(service);
  assert.deepEqual([mine.rounds, mine.read], [1, 'tired']);
}));

test('a call: the line of a visitor reaches her marked, exactly as every later window writes it, so the warm process stays', () => {
  const at = Date.UTC(2026, 11, 10, 4), knobs = { beforeDay: 3, dayStartHour: 4, windowMaxChars: 100_000 };
  const source = { role: 'user' as const, content: '你好呀', createdAt: at, speaker: 'visitor' as const };
  const now = buildLongChatWindow({ messages: [], now: at, knobs, current: { content: source.content, createdAt: at, speaker: 'visitor' } }).current!;
  const later = buildLongChatWindow({ messages: [source], now: at + 1000, knobs }).history.at(-1)!;
  assert.equal(now.content, later.content);
  assert.ok(now.content.includes(VISITOR_MARK));
  assert.ok(!buildLongChatWindow({ messages: [], now: at, knobs, current: { content: '你好呀', createdAt: at } }).current!.content.includes(VISITOR_MARK));
  const asked: unknown[] = [];
  const lead = windowLead({ longChatCurrent: (_id, text, speaker) => { asked.push(speaker); return now.content.endsWith(text) ? now.content : null; } }, 'group', '你好呀', 'visitor');
  assert.deepEqual([asked, lead + '你好呀'], [['visitor'], now.content]);
});

test('who is speaking: only a clear "not you" makes a visitor; off, unsure or a failing check is the user', () => {
  const face = (state: () => 'you' | 'not-you') => ({ host: { state, strangerLine: () => null } });
  assert.equal(voiceSpeakerFor(face(() => 'not-you')), 'visitor');
  assert.equal(voiceSpeakerFor(face(() => 'you')), undefined);
  assert.equal(voiceSpeakerFor(null), undefined);
  assert.equal(voiceSpeakerFor(face(() => { throw Error('camera'); })), undefined);
});

test('the voice host asks once as an utterance begins, and files it as that speaker\'s', CALL_TEST, async () => {
  const answers: ('visitor' | undefined)[] = ['visitor', undefined]; let asked = 0;
  await callWorld(async w => {
    for (const [index, text] of ['你好呀', '我回来了'].entries()) {
      await w.say(text);
      await until(() => w.starts().length === index + 1 && w.completed.includes(w.starts()[index]), 'reply');
      w.voiced(w.starts()[index]); await w.host.drain(); w.quiet();
    }
    await w.service.flush();
    const users = w.records().flatMap(record => record.messages).filter((message: { role: string }) => message.role === 'user');
    assert.deepEqual(users.map((message: { content: string; speaker?: string }) => [message.content, message.speaker]), [['你好呀', 'visitor'], ['我回来了', undefined]]);
    assert.equal(asked, 2);
  }, { speaker: () => answers[asked++] });
});

test('the app hands the voice host the face check (the wiring itself needs Electron: read as text, as the other wiring checks are)', async () => {
  const wiring = await readFile(path.join(import.meta.dirname, '..', 'electron', 'wiring', 'senses-voice-input-wiring.ts'), 'utf8');
  for (const line of ['speaker: () => voiceSpeakerFor(faceCheck),', 'beginVoiceGroup(id, text, persona, options);', '...(speaker ? { speaker } : {}) } })', 'if (!voiceSpeakerFor(faceCheck)) needs.companion?.dayRead.noteTone(tone);'])
    assert.ok(wiring.includes(line), line);
});
