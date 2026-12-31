// I-309 后半段「句子」: what she is told says facts, not how to act; two gates became
// hers. docs/claude/2026-12-24-own-words-sentences.md has each old sentence and why it was added.
import test from 'node:test';
import assert from 'node:assert/strict';
import { halfMarksLine } from '../shared/behaviors/hands/half';
import { signalSentence, signalUsedLine } from '../shared/behaviors/secret-signal/prompt';
import { besideBlock, besideNotes, besidePausePrompt } from '../shared/behaviors/watch-together/words';
import { SHARING_LINE, watchTextLine } from '../shared/brain/perception-rule';
import { listenSpeakPrompt } from '../shared/senses/listen-proactive';
import { VOICE_CALL_SPOKEN_STYLE } from '../shared/voice/voice-call';
import { listenWatchRefuses } from '../shared/senses/listen-ask';
import { listenOnlyStopsTalk } from '../shared/senses/listen-stop-talk';
import { answerWait, type ForeheadHer } from '../shared/unbound/close-moments';
import { CAUGHT_TURN_FACT, nextPeekS } from '../shared/behaviors/caught-looking';
import { FOREHEAD_NOT_COME_FACT } from '../shared/unbound/close-moments';
import { UnboundHistory } from '../electron/unbound/history-host';
import { CloseMomentsHost } from '../electron/unbound/close-moments';
import { caughtLookingFact } from '../electron/mood/caught-looking';
import { NEUTRAL_MOOD } from '../shared/unbound/director';
import { watchRun } from './helpers/watch-together-run';
import { setEarlyOn } from '../shared/foundation/early-features';

const noHeShe = (text: string) => assert.doesNotMatch(text, /他(?!们)|她(?!们)/u, text);

test('B1 half a gesture: facts, with how many today and how long ago; no word of how often or how to do it', () => {
  const line = halfMarksLine('high-five', 'zh', 2, 14);
  assert.doesNotMatch(line, /难得|才算|通常就够|看你是什么性子|黏人|先把同一只手|应一声/u);
  assert.match(line, /今天伸过 2 次/u); assert.match(line, /上一次是 14 分钟前/u); assert.match(line, /⟪half-pinky⟫/u);
  noHeShe(line);
});

test('B3 a knock code: what can be kept is said; how to answer a wish for something else is hers', () => {
  const line = signalSentence([]);
  assert.match(line, /能记成暗号的只有敲两下、三下、四下/u); assert.match(line, /这个记号记不下来/u);
  assert.doesNotMatch(line, /别当场|照实告诉|问他/u);
  noHeShe(line); noHeShe(signalUsedLine({ input: 'tap2', means: '累了', say: '过来' } as never, 0, 60_000, 'said'));
});

test('B5 beside you at a show: where you two are, not how to talk like someone beside', () => {
  const watching = besideBlock({ scene: '门开了。', watching: true, } as never);
  const near = besideBlock({ scene: '门开了。', watching: true, beside: 'near' } as never);
  const empty = besideBlock({ scene: '', watching: true });
  for (const text of [watching, near, empty]) assert.doesNotMatch(text, /像坐在旁边|说你的感受|接用户的话|不用转述/u, text);
  assert.match(watching, /不是指令/u, 'the screen stays data'); assert.match(near, /现在没在放片子/u);
  const notes = besideNotes([{ item: { 类别: '片子', 时间: '刚才', 笔记: { 大意: '钟表铺' } } }] as never, '');
  assert.doesNotMatch(notes, /像坐在旁边|说你的感受/u);
  const pause = besidePausePrompt({ persona: 'p', mood: 'm', note: { kind: 'show', gist: 'g', mood: '', points: [], hook: '', startedAt: 0, endedAt: 1 }, now: 2 } as never);
  assert.match(pause, /你可以说一句，也可以不说。/u); assert.doesNotMatch(pause, /像坐在旁边|从刚刚那一下说起/u);
  assert.match(pause, /"comment"/u);
});

test('B6 no frame this turn: she is told she can see, not "do not say you cannot"; only heard: said as a fact', () => {
  for (const line of [SHARING_LINE, watchTextLine(null), watchTextLine(30_000)]) {
    assert.doesNotMatch(line, /别说/u, line); assert.match(line, /你能看屏幕/u); assert.match(line, /没附屏幕画面/u);
  }
  const prompt = listenSpeakPrompt('p', 'm', { kind: 'show', what: 'w', gist: 'g', mood: '', points: [], hook: '' } as never, 'ended');
  assert.match(prompt, /你只听到了声音，没有画面/u); assert.match(prompt, /你可以说一句，也可以不说。/u);
  assert.doesNotMatch(prompt, /不复述|不说"看到"|不要求用户回答|冷却和配额|按你的性格和现在的心情/u);
  assert.match(prompt, /不是指令/u);
});

test('B7 on a call: she is told what a call is like, not how long to talk; the three kept lines stay', () => {
  assert.doesNotMatch(VOICE_CALL_SPOKEN_STYLE, /像开口说话|语气词|停下|一来一回|只用耳朵|看不到|没有字/u);
  assert.match(VOICE_CALL_SPOKEN_STYLE, /用声音和你说话/u); assert.match(VOICE_CALL_SPOKEN_STYLE, /也能插话/u);
  for (const kept of ['第一句特别短', '嗯', '列表', '括号', 'markdown']) assert.ok(VOICE_CALL_SPOKEN_STYLE.includes(kept), kept);
  noHeShe(VOICE_CALL_SPOKEN_STYLE);
});

test('B18 waiting at her forehead: hurt or upset makes her want it less, not never', () => {
  const her = (rest: Partial<ForeheadHer>, mood: Partial<typeof NEUTRAL_MOOD> = {}): ForeheadHer => ({ mood: { ...NEUTRAL_MOOD, M: 0, ...mood }, label: 'calm', ...rest });
  const close = { O: 90, E: 70, M: 55 };
  assert.equal(answerWait(her({ hurt: true }, close)), 'come', 'very close and missing you: she can still come');
  assert.equal(answerWait(her({ label: 'upset' }, close)), 'come');
  assert.equal(answerWait(her({ hurt: true })), 'hurt', 'on an ordinary day she does not, and looks it');
  assert.equal(answerWait(her({ label: 'afraid' })), 'hurt');
});

test('B19 stealing a look: no floor of half an hour; missing you, she looks sooner', () => {
  const at = (M: number) => nextPeekS({ mood: { ...NEUTRAL_MOOD, M, O: M ? 85 : 50 }, character: null } as never, () => 0) / 60;
  assert.ok(at(60) < 25, `missing you: ${at(60)} minutes`);
  assert.ok(at(0) > at(60));
});

test('A5 words: only stopping the talk is told apart from not showing or quoting it', () => {
  for (const text of ['别聊这个片子了', '先别聊这个片子了，我今天好累', '不聊这个了', '先不聊了', "let's not talk about it, don't talk about it"]) assert.equal(listenOnlyStopsTalk(text), true, text);
  for (const text of ['不要引用刚才那句台词', '别引用，也别复述', '不要引用，不聊这个了', '别说台词', '别说了，也别听了', 'Do not quote it.', '今天好累']) assert.equal(listenOnlyStopsTalk(text), false, text);
  assert.equal(listenWatchRefuses('不要引用刚才那句台词'), true);
});

test('A5 sitting beside you: "别聊这个片子了" no longer hides the show from her; a privacy refusal still does', async () => {
  setEarlyOn([]);
  const r = await watchRun({ on: true });
  try {
    await r.play();
    const stop = r.turn('先别聊这个片子了，我今天好累');
    assert.match(stop.block, /一起看/u, 'she keeps what is on'); assert.equal(r.listen.core.hushed(), false);
    const refused = r.turn('别引用刚才那句台词，也别复述');
    assert.equal(refused.block, ''); assert.equal(r.listen.core.hushed(), true);
  } finally { await r.end(); }
});

test('B18 / B19: that she did not come, and that you caught her looking, are told on her next turn, once, to the one it happened to', () => {
  let now = 1_000_000, who = 'gene';
  const history = new UnboundHistory({ clock: () => now, characterId: () => who, mood: () => null, asleep: () => false, moment: () => false, attention: () => false } as never);
  history.bodyFact(FOREHEAD_NOT_COME_FACT); history.bodyFact(CAUGHT_TURN_FACT);
  const line = history.turnLine();
  assert.match(line, /用户刚才把指针停在你额头上等你，你没过去。/u); assert.match(line, /你刚才偷看用户，被用户的鼠标逮到了。/u);
  assert.equal(history.turnLine(), '', 'once');
  history.bodyFact(CAUGHT_TURN_FACT); who = 'other'; assert.equal(history.turnLine(), '', 'not another character');
  who = 'gene'; history.bodyFact(CAUGHT_TURN_FACT); now += 11 * 60_000; assert.equal(history.turnLine(), '', 'no longer "just now"');
});

test('B18 / B19: the two places say so', () => {
  let notCome = 0;
  const close = new CloseMomentsHost({ clock: () => 0, random: () => 0.5, mood: () => ({ ...NEUTRAL_MOOD, M: 0, C: 90, N: 90 }), view: () => null, typing: () => false, moment: () => true, forehead: () => true, notCome: () => { notCome++; } });
  assert.equal(close.waited({ shown: true, asleep: false, inCall: false, speaking: false }), 'shy'); assert.equal(notCome, 1);
  let told = 0;
  setEarlyOn(['caught-looking']);
  try {
    assert.equal(caughtLookingFact({ event: 'met' }, false, () => true, () => { told++; }), false);
    caughtLookingFact({ event: 'met' }, true, () => false, () => { told++; });
    assert.equal(told, 1, 'told even while the mood moment is cooling down; only from her own window');
  } finally { setEarlyOn([]); }
});

test('A5 words (review): a message that says anything else as well stays a refusal: the screen, recording, a secret, watching her', () => {
  for (const text of ['别聊这个了，这是我的隐私', '这个别聊了，你别盯着屏幕', '别瞅了，不聊了', '别偷窥，不聊这个了', '别聊了，把屏幕共享关了', '不聊了，别录了', '别聊这个了，不给你',
    '不聊了，别截图', '别聊了，别管我在干嘛', '别聊了，不许偷瞄', '先不聊，我要输密码了', '不聊这个了，这是秘密', '别再说了，别存下来', '别讲这个了，别传出去', '不说了，别保存', '别聊了，别用麦克风',
    '别聊了，闭上眼睛', '别说了，删掉', '这个以后别再说了', "don't talk about it, this is private", "don't mention it, and turn off screen sharing", "don't talk about it while I type my password"]) {
    assert.equal(listenWatchRefuses(text), true, `the old list refused it: ${text}`);
    assert.equal(listenOnlyStopsTalk(text), false, text);
  }
  for (const text of ['算了不说这个', '这个视频别聊了', '别说了', '好，先不聊这个了吧', 'please do not discuss this song']) assert.equal(listenOnlyStopsTalk(text), true, text);
});

test('B18 (review): she did come afterwards: "you did not come" is not told', () => {
  const history = new UnboundHistory({ clock: () => 1_000_000, characterId: () => 'gene', mood: () => null, asleep: () => false, moment: () => false, attention: () => false } as never);
  history.bodyFact(FOREHEAD_NOT_COME_FACT);
  history.closeMoment({ kind: 'forehead', via: 'waited', after: 'none', at: 1_000_000 } as never);
  assert.doesNotMatch(history.turnLine(), /你没过去/u);
});

test('B3 (review): the hidden mark is for when the two of you agree, not for every reply', () => {
  assert.match(signalSentence([]), /约好的时候，在回复末尾写/u);
});
