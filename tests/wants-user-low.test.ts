// I-312: the user is not well, and what she wanted for herself is put away at once: by the usual words as the message comes in, and by her own quick read
// of the same message (electron/mood/reactions, the call every message has anyway) a second or two later. What she is saying meanwhile goes on without it.
// The answers below are the shapes the real quick read gave to made-up sentences (docs/claude/2026-12-26-i312-wants-you.md).
import assert from 'node:assert/strict';
import { afterEach, test, type TestContext } from 'node:test';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MoodHost } from '../electron/mood';
import { carryCare } from '../electron/mood/recent-care';
import { createReactions } from '../electron/mood/reactions/wiring';
import { freezeTurnSpeechStyle, ReplySpeechStyles } from '../electron/mood/speech-emotion';
import { createSafety } from '../electron/safety/wiring';
import { hearsLow } from '../electron/wiring/wants-you-wiring';
import { judgedLow, saysLow } from '../shared/behaviors/wants-you';
import { setWantsYou } from '../shared/foundation/mood-wants';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '../shared/voice/tts';
import { speechToneFor, systemVoiceScale, type SpeechTone } from '../shared/voice/speech-mood-tone';
import { receiveSpeechEvent } from '../src/voice/cloud-sentences';
import { openSystemReply } from '../src/voice/system-reply';
import { ReplyTones } from '../src/voice/reply-tones';
import { VoiceOutput } from '../src/voice/VoiceOutput';
import { until } from './helpers/until';

afterEach(() => setWantsYou(null));
const answer = (delta: Record<string, number>, event = 'none', confidence = 0.7) => JSON.stringify({ event, reactions: [], delta, confidence, danger: 'none' });
const WORRIED = answer({ O: 3, C: 2 }), flush = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };

test('her quick read says the user is low: worried and tender at once and not gladder; not praise, good news, a fright, being left aside, or a guess', () => {
  for (const raw of [WORRIED, answer({ O: 2, C: 2 }), answer({ O: 3, C: 2 }, 'coax', 0.6), answer({ O: 5, C: 6, E: -2 }), answer({ D: -2, C: 2, O: 3 }), '```json\n' + WORRIED + '\n```']) assert.ok(judgedLow(raw), raw);
  for (const raw of [answer({}), answer({ C: 2 }), answer({ O: 3 }), answer({ D: -4, O: -3, C: 3 }), answer({ O: 3, E: 2, C: -1 }, 'care'), answer({ O: 3, C: 2, E: 1 }), answer({ O: 3, C: 3 }, 'scare'), answer({ O: 3, C: 2 }, 'praise'), answer({ O: 3, C: 3 }, 'none', 0.5), 'null', '[]', '{', '', null, '{"delta":null,"confidence":1}'])
    assert.ok(!judgedLow(raw), String(raw));
});

test('the usual ways to say it are heard at once, in three languages; asked, supposed, long ago or laughed at, they are not', () => {
  for (const text of ['我失恋了', '我好痛苦', '我抑郁了', '我家猫死了', '我家狗狗走了', '今天被老板骂了', '我好累', '我emo了', '心好痛', '我好失落', '今天特别丧', '我快疯了', '我太难了', '考砸了', '我生病了', '她把我拉黑了', '我被骗了钱', '没人在乎我', '我睡不着，一直在想他', '我一个人在哭', 'I lost my job', "I'm not okay", "I'm crying", 'rough day', 'I feel like shit', 'もう無理', '泣いてる'])
    assert.ok(saysLow(text), text);
  for (const text of ['难过吗', '如果我难过你会怎么办', '我以前很难过，现在好了', '哭了哈哈哈', '孤独摇滚好看', '你累不累呀', '你好累哦', '我考过了！', '丧尸片', '他在厨房做饭', 'democracy', '今天路上堵车', '我刚和别的女生聊了好久']) assert.ok(!saysLow(text), text);
});

test('somebody else\'s matter, a glad sentence, a word that only looks like one, a no: not taken at once; the short plain ways to say it are', () => {
  for (const text of ['我朋友失恋了', '他俩分手了早该分了', '隔壁又吵架了', '他说他生病了', '累死了不过玩得真开心', '这个蛋糕好吃到崩溃', '我妈打架子鼓打得可好了', '发烧友论坛真好玩', '考试没挂科！', '我没生病就是懒', '这家店不太好', '妈走了，去买菜了',
    'my phone died', "I'm down for pizza", "I'm sick of this weather", 'my friend got fired', 'not a bad day', '疲れたけど楽しかった！', 'ゲームで死んだw', '友達が別れたらしい', 'つらくない']) assert.ok(!saysLow(text), text);
  for (const text of ['我不太好', '我最近不太好', '我又搞砸了', '外婆昨晚走了', '爷爷不在了', '我撑不住了', '和朋友吵架了', '我女朋友住院了', '我朋友出车祸了', '老板说我被辞退了', '我不太开心，好难过', '看他那么开心我好难过', "it's been a really hard week", 'my grandma is gone', 'my dog died', "I'm not doing great", 'もう疲れちゃった', '試験に落ちた', '犬が死んじゃった']) assert.ok(saysLow(text), text);
});
test('of sixty made-up ways to say it and sixty that are not it, written before the words were: enough heard, almost none wrongly', () => {
  const said = JSON.parse(readFileSync('tests/fixtures/user-low-sentences.json', 'utf8')) as Record<'low' | 'fine', string[]>, wrong = said.fine.filter(saysLow), heard = said.low.filter(saysLow);
  assert.equal(said.low.length + said.fine.length, 120); assert.ok(wrong.length <= 2, wrong.join(' | ')); assert.ok(heard.length >= 25, `${heard.length}`);
});
test('any danger sign in her quick read is the user not being well, however little it moved in her', () => {
  const numb = (danger: unknown) => JSON.stringify({ event: 'none', reactions: [], delta: {}, confidence: 0.4, danger });
  for (const danger of ['early', 'clear', 'acted']) assert.ok(judgedLow(numb(danger)), danger); for (const danger of ['none', 'maybe', null, undefined]) assert.ok(!judgedLow(numb(danger)), String(danger));
});

class Clock {
  now = 1_000_000; private due: { at: number; fn: () => void; id: number }[] = []; private next = 0;
  readonly api = { set: (fn: () => void, ms: number) => { this.due.push({ at: this.now + ms, fn, id: ++this.next }); return this.next; }, clear: (id: unknown) => { this.due = this.due.filter(item => item.id !== id); } };
  async advance(ms: number): Promise<void> {
    const end = this.now + ms; await flush();
    for (;;) { const item = this.due.filter(one => one.at <= end).sort((a, b) => a.at - b.at)[0]; if (!item) break; this.due.splice(this.due.indexOf(item), 1); this.now = Math.max(this.now, item.at); item.fn(); await flush(); }
    this.now = end;
  }
}
/** The real mood, the real reactions and the real way every message is heard; only the quick read's answer is given. */
async function room(t: TestContext, options: { shown?: boolean; raw?: string; guest?: boolean } = {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-wants-low-')), clock = new Clock(), voice: string[] = [], state = { raw: options.raw ?? WORRIED, asked: 0 };
  const mood = new MoodHost(directory, () => {}, () => clock.now); await mood.load(); mood.activate('gene'); setWantsYou(true);
  t.after(async () => { await mood.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); });
  const app = createReactions({ directory: () => null, defaultEnabled: true, mood: () => mood, persona: () => '', petVisible: () => options.shown !== false, available: () => true, actions: () => null, stage: () => true, // no-pet-ok: the wiring's existing port name
    safety: createSafety({ region: () => 'CN', guess: () => 'CN', broadcast: () => {}, clock: () => clock.now }).reactionPort,
    ask: async () => { state.asked++; return state.raw; }, host: { clock: () => clock.now, timers: clock.api, random: () => 0.5, localDate: () => '2026-12-27' } } as unknown as Parameters<typeof createReactions>[0]);
  const port = hearsLow({ read: (_id: string, _text: string, _visitor?: boolean) => {} }, mood, () => { voice.push('without'); });
  const say = (id: string, text: string, later = 0) => { app.userTurn(id, text); if (later) clock.api.set(() => { port.read(id, text, options.guest); }, later); else port.read(id, text, options.guest); };
  mood.event({ type: 'chat', id: 'before' }, 'gene'); mood.event({ type: 'appraisal', id: 'a', responseTo: 'before', delta: {}, wants: 'jealous' }, 'gene'); assert.ok(mood.get().snapshot.wants);
  return { mood, app, clock, voice, state, say, wants: () => mood.get().snapshot.wants };
}

test('words no list knows: jealous still as she hears them, put away when her own quick read of them is in, and what she is saying is told', async t => {
  const r = await room(t); r.say('m1', '项目黄了'); assert.ok(r.wants(), 'no word of it is known'); assert.deepEqual(r.voice, []);
  await r.clock.advance(5_000); assert.equal(r.state.asked, 1, 'the call the message has anyway, no second one'); assert.equal(r.wants(), undefined); assert.deepEqual(r.voice, ['without']);
});
test('on the full-screen stage only the danger in it is asked for, and the same answer is read', async t => {
  const r = await room(t, { shown: false }); r.say('m1', '项目黄了'); await r.clock.advance(5_000); assert.equal(r.state.asked, 1); assert.equal(r.wants(), undefined);
});
test('an answer that is no worry, a guest\'s words, the reactions switched off: what she wants stays as it was', async t => {
  for (const [options, off] of [[{ raw: answer({}) }, false], [{ guest: true }, false], [{}, true]] as const) {
    const r = await room(t, options); if (off) r.app.setEnabled(false); r.say('m1', '项目黄了'); await r.clock.advance(5_000); assert.ok(r.wants(), JSON.stringify([options, off])); assert.deepEqual(r.voice, []);
  }
});

const LEAN: SpeechTone = { rate: 0.5, pitch: 0.3 }, own = speechToneFor({ primary: 'content', context: 'neutral' });
test('the reply being read loses what it had of her wish: told once, to the window that reads it, and kept in no sentence after', () => {
  const styles = new ReplySpeechStyles(), sent: unknown[] = []; styles.onTone = (...row) => sent.push(row);
  const frozen = (id: string, lean?: SpeechTone) => { styles.begin(3, id, 's'); assert.ok(freezeTurnSpeechStyle(styles, { owner: 3, replyId: id, scope: 's', config: { ...DEFAULT_TTS_CONFIG }, persona: '', mood: { primary: 'content', context: 'neutral', ...(lean ? { lean } : {}) } as never })); };
  const tone = (id: string) => (styles.withTone(3, id, 's', {}) as { tone?: SpeechTone }).tone ?? { rate: 0, pitch: 0 };
  frozen('a', LEAN); assert.deepEqual(tone('a'), { rate: own.rate + LEAN.rate, pitch: own.pitch + LEAN.pitch }); assert.deepEqual(sent, [[3, 'a', tone('a')]], 'the tone alone goes to the window, not what it is made of');
  styles.withoutLean(); assert.deepEqual(tone('a'), { ...own }); assert.deepEqual(sent.at(-1), [3, 'a', { ...own }, true]);
  styles.withoutLean(); assert.equal(sent.length, 2, 'nothing left to take'); frozen('b'); styles.withoutLean(); assert.equal(sent.length, 3, 'one without it is not touched');
});
test('a voice frozen after it has none of it', async t => {
  const r = await room(t); assert.ok(carryCare(r.mood as never, 'gene', { context: 'neutral' }).lean); r.mood.userLow.said('我失恋了', 'x'); assert.equal(carryCare(r.mood as never, 'gene', { context: 'neutral' }).lean, undefined);
});

test('the system voice: the sentence being heard ends as it began, the one already waiting behind it takes the new tone', async () => {
  const tones = new ReplyTones(), said: { text: string; rate: number }[] = [], ends: (() => void)[] = [], voice = { ...DEFAULT_SETTINGS.voice, enabled: true, rate: 1 };
  const reply = openSystemReply({ launch: (text, spoken) => { said.push({ text, rate: spoken.rate }); return { session: null, finished: new Promise(done => ends.push(done)) }; }, disposed: () => false, current: () => true, stop() {}, skipped() {}, toneNow: id => tones.from(id) }, voice);
  const rate = (tone: SpeechTone) => systemVoiceScale(tone, voice.moodInfluence).rate, of = (segmentIndex: number) => ({ replyId: 'r', segmentIndex });
  void reply.append('一。', of(0), LEAN); void reply.append('二。', of(1), LEAN); await flush();
  tones.take({ type: 'tone', id: 'other', tone: own, now: true } as never); tones.take({ type: 'tone', id: 'r', tone: { rate: 0, pitch: 0 }, now: true } as never); ends[0](); await flush();
  void reply.append('三。', of(2), LEAN); ends[1](); await flush();
  assert.deepEqual(said.map(one => one.rate), [rate(LEAN), 1, 1]); assert.notEqual(rate(LEAN), 1);
});
test('her instrument voice: the next sentence is made in the new tone; a tone that is not for now changes nothing under way', async () => {
  const made: number[] = [], players: { mark(tag: number): void }[] = [];
  const config = { ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'instrument', voicePlan: { wanted: 'instrument', used: 'instrument', gender: 'female', systemVoiceURI: '', fallback: null, instrument: 'ocarina', instrumentPitch: 0 } } as unknown as TtsConfig;
  const lengths = async (event: { now?: boolean } | null) => {
    made.length = players.length = 0;
    const output = new VoiceOutput({ getTtsConfig: () => config, getVoiceConfig: () => ({ ...DEFAULT_SETTINGS.voice, enabled: true }), api: { async synthesizeSpeech() {}, async cancelSpeech() {}, onSpeechEvent: () => () => {} }, onSpeaking() {}, onError: (message: string) => assert.fail(message), now: () => 0,
      createPlayer: ((callbacks: { onMark?(mark: unknown): void }) => { players.push({ mark: tag => callbacks.onMark?.({ kind: 'audible', tag, atMs: 1 }) }); return { finished: new Promise(() => {}), async begin() {}, async accept() {}, async acceptSamples(_id: string, samples: Float32Array, _rate: number, tag = 0) { made[tag] = (made[tag] ?? 0) + samples.length; }, stop() {}, dispose() {} }; }) as never } as never);
    const voice = { ...structuredClone(DEFAULT_SETTINGS.voice), enabled: true, instrumentStyle: 'legacy' as const }, reply = output.openReply(voice, 'r')!, slow: SpeechTone = { rate: -1, pitch: 0 };
    const first = reply.append('外面下雨了。', { replyId: 'r', segmentIndex: 0 }, slow); await until(() => made[0]); players[0].mark(0); await first;
    if (event) receiveSpeechEvent(output, { type: 'tone', id: 'r', tone: { rate: 1, pitch: 0 }, ...event } as never);
    void reply.append('外面下雨了。', { replyId: 'r', segmentIndex: 1 }, slow); await until(() => made[1]); await new Promise(done => setTimeout(done, 30)); output.dispose(); return [...made];
  };
  const [first, same] = await lengths({}), [again, changed] = await lengths({ now: true });
  assert.equal(first, again); assert.equal(same, first); assert.ok(changed < first * 0.95, `${changed} of ${first}`);
});
test('the quick read may be in before the app has looked who sits there (a photo): what it heard of the user counts once the message is known as theirs; of a guest\'s it never does', async t => {
  for (const [guest, raw, low] of [[false, WORRIED, true], [true, WORRIED, false], [false, answer({}), false]] as const) {
    const r = await room(t, { guest, raw }); r.say('m1', '项目黄了', 5_100); await r.clock.advance(5_000); assert.equal(r.state.asked, 1); assert.ok(r.wants(), 'nobody knows yet whose it is'); await r.clock.advance(200); assert.equal(r.wants() === undefined, low, JSON.stringify([guest, raw]));
    if (guest) { r.say('m2', '今天吃了面'); assert.ok(r.wants(), 'nor does it count for the next one'); }
  }
});
test('an early read is kept for the last few messages only, and the wish off keeps none', async t => {
  const r = await room(t); for (let i = 0; i < 17; i++) r.mood.userLow.judged(`e${i}`, WORRIED); r.mood.userLow.said('项目黄了', 'e0'); assert.ok(r.wants(), 'the oldest is let go'); setWantsYou(false); r.mood.userLow.judged('off', WORRIED); setWantsYou(true); r.mood.userLow.said('项目黄了', 'off'); assert.ok(r.wants()); r.mood.userLow.said('项目黄了', 'e16'); assert.equal(r.wants(), undefined);
});
