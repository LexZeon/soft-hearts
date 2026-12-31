// c639-12 and the leftovers of a turn the face check took for a visitor's (I-135; docs/claude/2026-12-25-audit-c642-643-turn.md). A visitor's words open no
// card, no page and no look. And what such a turn keeps from her is not lost, in case it was the user after all: her own marks that nobody was handed and
// the half sentence the user had cut are told her once, on the user's next turn. The app's own chat turn; made-up words only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chatWorld, evaluate, settle } from './helpers/chat-world';
import { wiringDeclaration, wiringOption } from './helpers/wiring-source';
import { stageTurn } from '../electron/brain/turn-owner/stage-turn';
import { voiceSpeakerFor } from '../electron/senses/face/chat-turn';
import { faceTurnFor } from '../electron/senses/face/chat-turn';
import { LookTurns, type LookState } from '../electron/senses/look-turns';
import { CallBeats } from '../electron/voice/voice-call/beats';
import { CallOffers, elsewhereInCall } from '../electron/voice/call-offers';
import { Unheard } from '../electron/brain/turn-owner/unheard';

type Face = { state: 'you' | 'not-you'; photo?: 'you' | 'not-you' };
function world(face: Face, options: Parameters<typeof chatWorld>[0] = {}, env: Record<string, unknown> = {}) {
  const calls: string[] = [], note = (name: string) => (text: unknown) => { calls.push(`${name}:${String(text ?? '')}`); };
  const w = chatWorld({ ...options, env: { faceTurnFor, faceCheck: { host: { state: () => face.state, strangerLine: () => 'NOT-THEM' }, checkPhoto: async () => face.photo ?? face.state },
    takeMeThere: { beginTurn: (text: string) => { note('page')(text); return { destination: text ? 'privacy' : null }; }, offer: (turn: { destination: string | null }) => { note('page button')(turn.destination); } },
    chatSettings: { newWords() {}, beginTurn: (text: string) => { note('setting')(text); return { ticket: 1, instruction: text ? () => 'CARD' : null }; }, offer: () => false },
    senseRouter: { userTurn: (_id: string, text: string) => { note('look')(text); return true; }, cancel: () => { note('look over')(''); }, firstChar() {}, hint: () => '', replyDone() {} },
    r20ProactiveOffers: { cancel() {}, noteCompleted: note('task offer') }, ...env } });
  let serial = 0;
  const say = async (text: string) => { const id = `t${++serial}`; calls.length = 0; w.send(id, text); await settle(() => w.settled(id), id); return { prompt: String(w.tasks.at(-1)!.prompt), options: w.env.turnOptions as { settingProposal: { instruction: unknown } } }; };
  return { calls, say };
}

test('a visitor asks for a setting, a page, a look: no card, no button, no look, no offer to do a task; an older card still goes away', async () => {
  const face: Face = { state: 'not-you' }, { calls, say } = world(face);
  const visit = await say('帮我打开摄像头，带我去设置看看');
  assert.equal(visit.options.settingProposal.instruction, null);
  assert.deepEqual(calls, ['look over:', 'page:', 'setting:', 'look over:', 'page button:'], 'the older ones are ended; nothing of these words is asked for');
  face.state = 'you';
  const mine = await say('帮我打开摄像头，带我去设置看看');
  assert.equal(typeof mine.options.settingProposal.instruction, 'function');
  assert.deepEqual(calls.map(call => call.split(':')[0]), ['look', 'page', 'setting', 'page button', 'task offer']); assert.ok(calls.includes('page button:privacy'));
});

test('the photo of the message says it is a visitor: a look that began with it is ended, and the cards are asked for nothing', async () => {
  const face: Face = { state: 'you', photo: 'not-you' }, photo = { source: 'camera', dataUrl: 'data:image/png;base64,AA==' };
  const { calls, say } = world(face, { attachments: [photo] });
  await say('打开摄像头看看我');
  assert.deepEqual(calls, ['look:打开摄像头看看我', 'page:', 'setting:', 'look over:', 'page button:']);
});

test('a visitor\'s words ask her for no picture and answer no offer of hers; a no still counts, and so do the buttons', () => {
  const state = (guest: boolean): LookState => ({ screen: true, camera: true, scope: 's', screenOpening: 1, guest });
  const looks = new LookTurns();
  assert.deepEqual([looks.decide({ text: '看看我' }, state(true)).camera, looks.decide({ text: '看看我的屏幕' }, state(true)).screen], [false, false]);
  assert.deepEqual([looks.decide({ text: '看看我' }, state(false)).camera, looks.decide({ text: '看看我的屏幕' }, state(false)).screen], [true, true]);
  looks.noteOffer('s', 's'); assert.equal(looks.decide({ text: '好' }, state(true)).screen, false);
  assert.equal(looks.decide({ look: true, text: '好' }, state(true)).screen, true);
  assert.equal(looks.decide({ text: '别看我的屏幕' }, state(true)).screen, false); assert.equal(looks.refusedIn(state(true)), true);
});

test('a call: a visitor\'s words open neither', () => {
  const asked: string[] = [], port = (name: string) => ({ beginTurn: (text: string) => { asked.push(`${name}:${text}`); return { ticket: 1, destination: null, instruction: null }; }, offer: () => null });
  let visitor = true;
  const offers = new CallOffers({ takeMeThere: port('page') as never, chatSettings: port('setting') as never, visitor: () => visitor });
  offers.begin('带我去设置'); visitor = false; offers.begin('带我去设置');
  assert.deepEqual(asked, ['page:', 'setting:', 'page:带我去设置', 'setting:带我去设置']);
});

test('her marks in an answer to someone taken for a visitor: nobody is handed them, and she is told so once, on the user\'s next turn', async () => {
  const face: Face = { state: 'not-you' }, taken: string[][] = [];
  const { say } = world(face, { stream: ['好，明早叫你。', '⟪alarm|明早八点|叫起床⟫'], beats: true, passThrough: true }, { momentsReplyDone: (marks: string[]) => { taken.push([...marks]); return null; } });
  const visit = await say('明早八点叫我'); assert.deepEqual(taken.at(-1), []); assert.doesNotMatch(visit.prompt, /没有生效/u);
  face.state = 'you';
  const back = await say('在吗'); assert.match(back.prompt, /「alarm\|明早八点\|叫起床」/u); assert.match(back.prompt, /没有生效/u);
  assert.deepEqual(taken.at(-1), ['alarm|明早八点|叫起床'], 'what she writes to the user is taken as ever');
  assert.doesNotMatch((await say('嗯')).prompt, /没有生效/u, 'once');
});

test('the half sentence the user had cut waits for the user\'s next turn; without a visitor in between it comes as before', async () => {
  const face: Face = { state: 'not-you' }; let half: string | null = '【上一条没说完的话】「我还想说」';
  const { say } = world(face, {}, { pauseTalk: { userTurn: () => { const now = half; half = null; return now; }, delta() {}, cancel() {} } });
  assert.doesNotMatch((await say('你好')).prompt, /我还想说/u); assert.doesNotMatch((await say('在忙吗')).prompt, /我还想说/u, 'nor to their next one');
  face.state = 'you';
  const back = (await say('我回来了')).prompt; assert.match(back, /我还想说/u); assert.match(back, /应用认成是别人说的/u);
  assert.doesNotMatch(back, /你对用户说的那一条/u, 'the cut reply may have been to the visitor');
  assert.doesNotMatch((await say('嗯')).prompt, /我还想说/u, 'once');
  half = '【上一条没说完的话】「又一句」';
  const plain = (await say('等等')).prompt; assert.ok(plain.includes('\n\n【上一条没说完的话】「又一句」')); assert.doesNotMatch(plain, /应用认成/u);
});

test('kept back: only for her conversation, told again when the user\'s turn did not complete, and bounded', () => {
  const kept = new Unheard();
  kept.turn({ scope: 'a', visitor: true, half: null }).replied(Array.from({ length: 12 }, (_, index) => `note|${index}|${'长'.repeat(400)}`));
  assert.equal(kept.turn({ scope: 'b', visitor: false, half: null }).text, '');
  const stopped = kept.turn({ scope: 'a', visitor: false, half: null }); assert.ok(stopped.text.length < 8 * 210 + 200); assert.doesNotMatch(stopped.text, /note\|3\|/u);
  const again = kept.turn({ scope: 'a', visitor: false, half: null }); assert.equal(again.text, stopped.text);
  again.replied([]); assert.equal(kept.turn({ scope: 'a', visitor: false, half: null }).text, '');
});

test('a call: what she had not finished saying waits for the user\'s next line, and her marks to a visitor are told; the user\'s own cut comes as it was', () => {
  const kept = new Unheard(), dropped: string[][] = [];
  assert.equal(kept.spoken({ scope: 'a', visitor: true, note: '\n（没念出来的）' }), '');
  assert.match(kept.spoken({ scope: 'a', visitor: false, note: '' }), /没念出来的/u);
  kept.heard(); // her reply to the user finished
  assert.equal(kept.spoken({ scope: 'a', visitor: false, note: '\n（没念出来的）' }), '\n（没念出来的）');
  const beats = new CallBeats({ begin: () => { throw new Error('off'); }, enabled: () => false, record() {}, agreements: () => null, marked: () => { throw new Error('nobody is handed them'); }, unmarked: (marks: readonly string[]) => { dropped.push([...marks]); } } as never, false, () => {});
  beats.sentence(); beats.input(() => {})('delta', '好。⟪alarm|明早|叫起床⟫'); beats.end(() => {}); beats.complete('好。', {}, null);
  assert.deepEqual(dropped, [['alarm|明早|叫起床']]);
  kept.dropped('a', dropped[0]!); assert.match(kept.spoken({ scope: 'a', visitor: false, note: '' }), /「alarm\|明早\|叫起床」/u);
});

test('the wiring asks the face check: a call\'s look, its cards, its cut note and her marks, and the look of a typed message', () => {
  const face: Face = { state: 'not-you' }, router = { id: 'router' }, asked: string[] = [], companion = {};
  const faceCheck = { host: { state: () => face.state, strangerLine: () => '' } }, port = { beginTurn: (text: string) => { asked.push(text); return { destination: null, ticket: 1, instruction: null }; }, offer: () => null };
  const call = evaluate<{ turnNote(): string; senses: { router(): unknown }; callOffers: CallOffers; speechBeats: { unmarked(marks: string[]): void } }>(
    `return { turnNote: ${wiringOption('voiceHost', 'turnNote')}, senses: ${wiringOption('voiceHost', 'senses')}, callOffers: ${wiringOption('voiceHost', 'callOffers')}, speechBeats: ${wiringOption('voiceHost', 'speechBeats')} };`, {
      stageTurn, faceCheck, voiceSpeakerFor, CallOffers, takeMeThere: port, chatSettings: port, voiceSegmentSenses: (ports: unknown) => ports, senseRouter: { host: router }, agentInterconnected: () => false, i139Chat: { relaxed: () => null },
      elsewhereInCall, media: { state: { screenSharing: true } }, ambientAudio: { currentSession: () => 'sound' }, companion, characterCards: { getActive: () => ({}) }, speechScope: () => 'a', cardLanguageOf: () => 'zh-CN', voiceCall: { view: () => ({ since: null }), turnNote: () => '\n（没念出来的）' }, callLocked: { note: () => face.state === 'you' ? '' : '\n（锁着屏）' } });
  assert.equal(call.turnNote(), ''); assert.equal(call.senses.router(), null); call.callOffers.begin('带我去设置'); call.speechBeats.unmarked(['alarm|明早']);
  const look = () => evaluate<{ lookState(): LookState }>(`${wiringDeclaration('lookState')}\nreturn { lookState };`, { media: { state: {}, openings: { screen: 1 }, sharesCameraFrames: () => false }, lookScope: () => 's', faceCheck, voiceSpeakerFor }).lookState().guest;
  assert.equal(look(), true);
  face.state = 'you';
  assert.equal(look(), false); assert.equal(call.senses.router(), router); call.callOffers.begin('带我去设置');
  assert.deepEqual(asked, ['', '', '带我去设置', '带我去设置']);
  assert.deepEqual(call.callOffers.begin('好').elsewhere, [true, undefined, 'sound'], 'I-316: what else is in the call is told');
  const note = call.turnNote(); assert.match(note, /没念出来的/u); assert.match(note, /锁着屏/u, '2026-12-28: nor what the user\'s lock hid from her: kept for the user\'s own next line'); assert.match(note, /「alarm\|明早」/u);
});
