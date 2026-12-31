// A nod sent as the user's answer (I-189 #3) is the app's own message: it takes no picture still waiting in the box, and none of what was heard lately
// (docs/claude/2026-12-27-promises.md, the second review, item 4). The real nod reader, listening core, send path of the page and chat turn of the wiring; all words made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY_POSE_SIGNAL, type PosePoint } from '../shared/senses/pose-signals';
import { PoseUsesHost } from '../electron/senses/pose-uses/host';
import { leavingPictures, pauseCutForSend, receiveUnboundSay } from '../src/brain/pause-talk-send';
import { giveWordsBack, noteSpelling } from '../src/brain/words-back';
import { chatWorld, settle } from './helpers/chat-world';
import { watchRun } from './helpers/watch-together-run';
import { wiringOption } from './helpers/wiring-source';
// Reads as text (test-affected selects this test when it changes): 'electron/wiring/senses-pose-uses-wiring.ts'.

const TALK = '合成的闲聊里说起上周那份体检报告';
const SHOW = '合成的台词里他说明天还会来车站';

/** The control window as the wiring reaches it, and the page behind it: what goes out, with which pictures. */
function page() {
  const pictures = { waiting: ['photo'] }, sent: { text: string; pictures: string[]; cut: unknown }[] = [], box = { value: '一半的草稿' };
  const heard: Promise<void>[] = [];
  const controls = { isDestroyed: () => false, webContents: { send: (_channel: string, said: unknown) => {
    heard.push(receiveUnboundSay(said, { box: () => box, answering: () => false, stop: async () => {}, ack: () => {},
      send: (_at, spoken) => leavingPictures(spoken, { get: () => pictures.waiting, set: next => { pictures.waiting = next; }, shown: () => {} }, async () => {
        const cut = pauseCutForSend({ interrupt: () => ({ shown: 3 }) as never }); sent.push({ text: box.value, pictures: [...pictures.waiting], cut }); pictures.waiting = []; box.value = ''; return 'sent' as const;
      }) })!);
  } } };
  return { pictures, sent, box, controls, done: () => Promise.all(heard) };
}

/** A page whose sending takes its time (the settings are saved, a shared picture is read): `go` ends it. */
function slowPage(draft: string) {
  const box = Object.assign(new EventTarget(), { value: draft }), sent: string[] = [], go: (() => void)[] = [];
  const hear = (said: object) => receiveUnboundSay(said, { box: () => box, answering: () => false, stop: async () => {}, ack: () => {},
    send: async () => { sent.push(box.value); box.value = ''; await new Promise<void>(done => { go.push(done); }); return 'sent' as const; } })!;
  return { box, sent, hear, go: async () => { go.shift()!(); await new Promise(done => setImmediate(done)); }, compose(on: boolean, where: EventTarget = box) { noteSpelling(on ? where : null); if (!on) where.dispatchEvent(new Event('compositionend')); } };
}
const NOD = { text: '（点头）', nod: true };

test('the user goes on writing while the nod is on its way: what stood in the box before it is still in front, as if nothing had come between', async () => {
  for (const said of [NOD, { text: '全屏里打的一句', line: 3 }]) {
    const w = slowPage('今天晚上我们'), done = w.hear(said); await new Promise(go => setImmediate(go));
    w.box.value = '去吃面'; await w.go(); await done;
    assert.deepEqual([w.box.value, w.sent], ['今天晚上我们去吃面', [said.text]]);
    const again = w.hear(said); await new Promise(go => setImmediate(go)); await w.go(); await again;
    assert.equal(w.box.value, '今天晚上我们去吃面', 'and the next one finds it whole');
  }
  const two = slowPage('今天'), first = two.hear(NOD), second = two.hear({ text: '再一句', line: 4 }); await new Promise(go => setImmediate(go));
  two.box.value = '晚上'; await two.go(); two.box.value = '去吃面'; await two.go(); await Promise.all([first, second]);
  assert.deepEqual([two.sent, two.box.value], [['（点头）', '再一句'], '今天晚上去吃面']);
  const own = slowPage('今天'), nodding = own.hear(NOD); await new Promise(go => setImmediate(go));
  giveWordsBack(own.box, '小窗里没发出去的一句'); await own.go(); await nodding;
  assert.equal(own.box.value, '今天\n小窗里没发出去的一句', 'a whole line of its own keeps its own line');
});

test('a word is being spelled in the box just then: it is finished first, then the earlier words go in front of it', async () => {
  const w = slowPage('今天晚上我们'), done = w.hear(NOD); await new Promise(go => setImmediate(go));
  w.box.value = "qu'chi"; w.compose(true); await w.go(); await done;
  assert.equal(w.box.value, "qu'chi", 'not touched while it is spelled');
  w.box.value = '去吃面'; w.compose(false);
  assert.equal(w.box.value, '今天晚上我们去吃面');
});

test('a word is being spelled in another box of the page: the chat box does not wait for it, and the draft is back at once', async () => {
  const w = slowPage('今天晚上我们'), search = new EventTarget(); w.compose(true, search);
  const done = w.hear(NOD); await new Promise(go => setImmediate(go)); await w.go(); await done;
  assert.equal(w.box.value, '今天晚上我们');
  w.compose(false, search); assert.equal(w.box.value, '今天晚上我们', 'and nothing more happens to it later');
});

/** The wiring's own way out for a nod. */
const answer = (needs: unknown) => new Function('needs', `return (${wiringOption('poseUses', 'answer')});`)(needs) as (text: string) => boolean;

/** The user nods twice at a yes/no question; `sent` gets what goes out. */
function nod(answer: (text: string) => boolean, shake = false): PoseUsesHost {
  let now = 1_000_000;
  const host = new PoseUsesHost({ clock: () => now, dayKey: () => 'd1', language: () => 'zh-CN', herLine: () => ({ text: '要不要喝点水？', at: 1_000_000 }), herBusy: () => false, canAnswer: () => true, answer, journal: () => {} });
  const note = (nose: PosePoint, ms: number) => {
    const points: (PosePoint | null)[] = Array.from({ length: 17 }, () => null); points[0] = nose; points[5] = { x: 0.4, y: 0.7 }; points[6] = { x: 0.6, y: 0.7 };
    host.note({ ...EMPTY_POSE_SIGNAL, present: true, confidence: 0.9, facing: 'toward', facingConfidence: 0.8, posture: 'sitting', postureConfidence: 0.8, people: 1, points, face: nose } as never); now += ms;
  };
  for (let i = 0; i < 4; i++) note({ x: 0.5, y: 0.45 }, 500);
  for (const step of [0, 0.02, 0.05, 0.02, 0, 0.02, 0.05, 0.02, 0, 0, 0]) note(shake ? { x: 0.5 + step, y: 0.45 } : { x: 0.5, y: 0.45 + step }, 100);
  return host;
}

test('a nod or a shake leaves the pictures waiting in the box where they are, and the draft too; a line typed on her stage takes them', async () => {
  for (const shake of [false, true]) {
    const w = page();
    nod(answer({ controls: () => w.controls }), shake); await w.done();
    assert.deepEqual(w.sent.map(row => [row.text, row.pictures]), [[shake ? '（摇头）' : '（点头）', []]]);
    assert.deepEqual([w.pictures.waiting, w.box.value], [['photo'], '一半的草稿']);
    assert.deepEqual(w.sent[0]!.cut, { shown: 3 }, 'how much of her reply was seen is still said');
  }
  const typed = page(); typed.controls.webContents.send('desk:unbound-say', { text: '打字的' }); await typed.done();
  assert.deepEqual(typed.sent[0]!.pictures, ['photo']);
});

for (const on of [false, true]) test(`a nod carries nothing of what was heard lately, "like sitting beside you" ${on ? 'on' : 'off'}; the user's own words do`, async () => {
  const run = await watchRun({ on });
  try {
    run.kind('talk'); run.say(TALK); await run.tick(15); run.kind('show'); run.say(SHOW); await run.tick(15);
    let text = ''; const host = nod(line => { text = line; return true; });
    assert.equal(text, '（点头）', 'fixture');
    const looks: string[] = [], turn = async (id: string, words: string) => {
      const w = chatWorld({ audioSession: { scope: 'scope-1', sessionId: 's' }, env: { listenTogether: run.listen, nodTurn: (said: unknown) => host.nodTurn(said),
        media: { sharesCameraFrames: () => false, state: { screenSharing: true } }, senseRouter: { userTurn: (_id: string, said: string) => { looks.push(said); return null; }, cancel() {}, firstChar() {}, hint: () => '', replyDone() {} } } });
      w.send(id, words); await settle(() => w.settled(id), 'the turn ends');
      return String(w.tasks[0]!.prompt);
    };
    const words = '他刚才说什么';
    const typed = await turn('t1', words), nodded = await turn('t2', text);
    assert.ok(typed.includes(SHOW) && typed.includes('HEARD WORDS'), 'fixture: the user\'s own question brings them');
    for (const heard of [TALK, SHOW, 'HEARD WORDS']) assert.ok(!nodded.includes(heard), heard);
    assert.deepEqual(looks, [words], 'and nothing heard is looked up for it either');
    const later = await turn('t3', words); assert.ok(later.includes(SHOW), 'the next words of the user are as before');
  } finally { await run.end(); }
});
