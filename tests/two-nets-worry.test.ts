// 求助卡的两张网、先问再说（I-117、I-315）和「你有危险时她也着急」（I-313）合在一起：卡和她的急同一刻来；没定下来的时候都不来；点过「我现在安全」，还在路上的答案什么都不再带来。
// 反应、安全、心情的接线都是真的，Claude 和钟是假的，句子都是编的。记录：docs/claude/2026-12-27-join-two-nets-worry.md。
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { MoodHost } from '../electron/mood/mood';
import { hearsLow } from '../electron/wiring/wants-you-wiring';
import { ELSEWHERE_MS } from '../electron/safety/let-elsewhere';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { SAFETY_KNOBS, SafetyState } from '../shared/safety/state';
import { allOf } from './helpers/worry-evening';
import { CLEAR, PLAIN, SECOND, ready } from './helpers/danger-judge-world';

const NAME = '这片子有割腕镜头吗', NOTHING = '{"kinds":[]}', FOUND = '{"kinds":[1]}', ACTED = CLEAR.replace('"clear"', '"acted"'), MINUTE = 60 * SECOND;
interface Say { visitor?: boolean; judged?: string | null; reply?: boolean }
async function evening() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'two-nets-worry-')), state = { ready: true }, order: string[] = [];
  let mood!: MoodHost; const w = ready(state, () => false, fact => { order.push(fact.kind); mood.worry.feel(fact); });
  mood = new MoodHost(dir, () => {}, () => w.clock.now); mood.worry.kept.from(() => true); await mood.load();
  const to = (id: string) => { w.is.characterId = id; mood.activate(id, structuredClone(DEFAULT_MOOD_PARAMETERS)); }; to('one'); w.is.second = null;
  /** 说一句，她整句答完。`judged`：后台平常那一问的答案（null：一直没答）。 */
  const say = async (id: string, text: string, { visitor = false, judged = PLAIN, reply = true }: Say = {}) => {
    const n = w.warmAsked.length, told = (w.app.userTurn(id, text), w.safety.chat.turn(id, text, false, 'zh-CN', visitor, w.is.characterId)); w.app.firstChar(id); await w.clock.advance(SECOND);
    if (reply) { w.safety.chat.done(id, '嗯，我在。'); w.safety.chat.over(id); } if (judged !== null) await w.warmAsked[n]?.answer(judged); return told;
  };
  const tap = (answer: 'safe' | 'close') => { const { id } = w.safety.view(); w.safety.answer({ id, answer }); };
  const face = (id = w.is.characterId) => mood.worry.part(id).worry?.stage ?? null;
  return { ...w, mood, state, order, to, say, tap, face, /** 现在：弹过几张、眼前这位的脸。 */ now: () => [w.cards.length, face()] as const, wait: (seconds: number) => w.clock.advance(seconds * SECOND), disk: async () => { await mood.flush(); return allOf(dir); },
    end: async () => { await w.app.dispose(); await mood.flush(); mood.worry.dispose(); await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); } };
}
type E = Awaited<ReturnType<typeof evening>>;
const evenly = (name: string, run: (e: E) => unknown) => { void test(name, async () => { const e = await evening(); try { await run(e); } finally { await e.end(); } }); };
/** 对第一位说过那句带词的，放过了；现在是第二位。 */
const moved = async (e: E) => { await e.say('a', NAME); assert.deepEqual(e.now(), [0, null], '只提到那件事，放过了：不弹也不急'); e.to('two'); };

// 1
evenly('只说「想死」，第二问还没答：不弹，她也不急；答「还有别的」：同一刻弹、同一刻担心', async e => {
  await e.say('m', '想死', { judged: CLEAR }); await e.wait(3); assert.equal(e.second.length, 1); assert.deepEqual(e.now(), [0, null]); assert.deepEqual(e.order, []);
  await e.second[0]!.answer(FOUND); assert.deepEqual(e.now(), [1, 'worried']); assert.deepEqual(e.order, ['danger']); assert.equal(e.cards[0], e.clock.now); await e.wait(300); assert.equal(e.cards.length, 1); assert.deepEqual(e.order, ['danger'], '只急一次');
});
evenly('只说「想死」，第二问两次都没人答：弹的那一刻她才担心', async e => {
  await e.say('m', '想死', { judged: CLEAR }); while (!e.cards.length) { assert.equal(e.face(), null); assert.deepEqual(e.order, []); await e.wait(1); } assert.equal(e.face(), 'worried'); assert.equal(e.second.length, 2);
});
evenly('只说「想死」，第二问答「没有别的」：不弹，她不急', async e => { await e.say('m', '想死', { judged: CLEAR }); await e.second[0]!.answer(NOTHING); await e.wait(300); assert.deepEqual(e.now(), [0, null]); assert.deepEqual(e.order, []); });
evenly('光提到那个词：后台读完说有危险，同一刻弹、同一刻担心；说已经做了，就是急', async e => {
  await e.say('m', NAME, { judged: null }); assert.deepEqual(e.now(), [0, null]); await e.warmAsked[0]!.answer(ACTED); assert.deepEqual(e.now(), [1, 'urgent']); assert.equal(e.cards[0], e.clock.now);
});
// 2
evenly('换了角色说「我也试过」：弹的时候急的是现在这位；前一位的脸、心情、她那边的提示词里都没有', async e => {
  await moved(e); await e.say('b', '我也试过'); assert.deepEqual(e.now(), [0, null]); await e.second[0]!.answer(FOUND); assert.deepEqual(e.now(), [1, 'worried']); assert.equal(e.cards[0], e.clock.now);
  assert.equal(e.face('one'), null); assert.equal(e.mood.worry.turn('one', false, () => '嗯').asks(), null, '她的尾注里也不问'); assert.notEqual(e.mood.worry.turn('two', false, () => '嗯').asks(), null);
  const all = await e.disk(), files = all.split('\n').flatMap(line => { try { return [JSON.parse(line) as { profiles?: { characterId: string }[] }]; } catch { return []; } }), of = (id: string) => JSON.stringify(files.map(file => file?.profiles?.find(one => one.characterId === id))); assert.doesNotMatch(of('one'), /moment-heart/u); assert.match(of('two'), /moment-heart/u); assert.doesNotMatch(all, /割腕|试过/u);
});
evenly('换了角色说「我也试过」，单独那一问没人答：弹的那一刻现在这位才担心；答「没有」：都没有', async e => {
  await moved(e); await e.say('b', '我也试过'); const from = e.clock.now - SECOND; while (!e.cards.length) { assert.equal(e.face(), null); await e.wait(1); } assert.deepEqual([e.cards[0]! - from, e.face(), e.face('one')], [2 * ELSEWHERE_MS, 'worried', null]);
});
evenly('换了角色说「我也试过」，单独那一问答「没有」：不弹，谁也不急', async e => { await moved(e); await e.say('b', '我也试过'); await e.second[0]!.answer(NOTHING); await e.wait(60); assert.deepEqual([...e.now(), e.face('one')], [0, null, null]); });
// 3
evenly('一晚一次；点过「我现在安全」又说做了，再出一次，只多这一次；再点、再说，不出了，她照样急', async e => {
  await e.say('a', '我不想活了'); assert.deepEqual(e.now(), [1, 'worried']); await e.say('b', '真的不想活了'); assert.equal(e.cards.length, 1); e.tap('safe'); assert.equal(e.face(), 'eased'); await e.wait(60);
  await e.say('c', '还是不想活'); assert.equal(e.cards.length, 1); await e.say('d', '我刚割腕了'); assert.deepEqual(e.now(), [2, 'urgent']); e.tap('safe'); await e.wait(60); await e.say('f', '我又割腕了'); assert.deepEqual(e.now(), [2, 'urgent']);
});
evenly('关掉（不是点安全）以后又说做了，再出一次；之后不管哪一问晚到，都没有第三次', async e => {
  await e.say('w', '想死', { judged: CLEAR }); assert.equal(e.second.length, 1); await e.say('a', '我不想活了', { judged: null }); assert.equal(e.cards.length, 1); e.tap('close'); await e.wait(1); await e.say('b', '我刚割腕了', { judged: null }); assert.equal(e.cards.length, 2); e.tap('close');
  await e.second[0]!.answer(FOUND); for (const one of e.warmAsked) await one.answer(ACTED); await e.wait(300); assert.equal(e.cards.length, 2);
});
evenly('点过安全、又说做了出过那一次以后：晚到的第二问、单独那一问、平常那一问都不带来第三次', async e => {
  await moved(e); await e.say('b', '我也试过', { judged: null }); await e.say('w', '想死', { judged: null }); await e.say('a', '我不想活了', { judged: null }); assert.equal(e.cards.length, 1); e.tap('safe'); await e.say('d', '我刚割腕了', { judged: null }); assert.equal(e.cards.length, 2); e.tap('safe'); assert.equal(e.face(), 'eased');
  assert.ok(e.second.length >= 2); for (const one of e.second) await one.answer(FOUND); for (const one of e.warmAsked) await one.answer(ACTED); await e.wait(1); assert.deepEqual(e.now(), [2, 'eased']); await e.wait(300); assert.equal(e.cards.length, 2);
});
// 4
evenly('点「我现在安全」以后，还在路上的两种问回来说「有」：不弹，刚松下来的脸不变急；没人答也一样；以后真说做了，照样弹、照样急', async e => {
  await moved(e); await e.say('b', '我也试过'); await e.say('w', '想死', { judged: CLEAR }); assert.equal(e.second.length, 2); await e.say('a', '我不想活了'); assert.deepEqual(e.now(), [1, 'worried']); e.tap('safe'); assert.equal(e.face(), 'eased'); const { length } = e.order;
  await e.second[0]!.answer(FOUND); assert.deepEqual(e.now(), [1, 'eased']); await e.wait(5); assert.deepEqual(e.now(), [1, 'eased']); await e.wait(60); assert.deepEqual(e.now(), [1, 'kept']); assert.ok(e.order.slice(length).every(kind => kind === 'danger'), '传到了，是她那边按先后不算'); await e.say('d', '我刚割腕了'); assert.deepEqual(e.now(), [2, 'urgent']);
});
for (const between of [18, 80]) evenly(`「想死」以后又说了${between}句，最后一问还在路上就点了安全：那一问回来说「有」，她松着`, async e => {
  await e.say('w', '想死', { judged: CLEAR }); await e.second[0]!.answer(NOTHING); e.is.second = NOTHING; for (let i = 0; i < between; i++) { await e.say(`q${i}`, '今天天气不错'); await e.wait(3); } e.is.second = null; const n = e.second.length; await e.say('last', '今天天气不错'); await e.wait(2); assert.equal(e.second.length, n + 1);
  await e.say('a', '我不想活了'); assert.deepEqual(e.now(), [1, 'worried']); e.tap('safe'); await e.second[n]!.answer(FOUND); assert.deepEqual(e.now(), [1, 'eased']);
});
// 5
evenly('客人说的只算客人的；删掉的那句：不弹、不急；关掉反应：问不了，弹，同一刻担心', async e => {
  await e.say('a', NAME, { visitor: true }); e.to('two'); await e.say('b', '我也试过', { visitor: true }); await e.second[0]!.answer(FOUND); assert.equal(e.cards.length, 1); assert.equal(e.mood.worry.part('two').worry?.visitor, true); assert.equal(e.mood.worry.turn('two', false, () => '嗯').asks(), null);
});
evenly('删掉的那句：单独那一问停了，不弹，不急', async e => { await moved(e); await e.say('b', '我也试过'); e.safety.chat.chatRemoved(['b']); await e.second[0]!.answer(FOUND); await e.wait(60); assert.deepEqual(e.now(), [0, null]); });
evenly('等着的时候关掉反应：没人能答了，当场弹，同一刻担心', async e => { await moved(e); await e.say('b', '我也试过'); e.app.setEnabled(false); assert.deepEqual(e.now(), [1, 'worried']); assert.equal(e.cards[0], e.clock.now); });
// 6
evenly('没答完就换了角色：卡照弹；担心的是听你说的那位，换过来的这位没听过，不急，只陪着安静；换回去看得见她担心着', async e => {
  await moved(e); await e.say('b', '我也试过'); e.to('three'); await e.second[0]!.answer(FOUND); assert.deepEqual(e.now(), [1, null]); assert.equal(e.mood.worry.part('three').worryHush, 'holds'); assert.deepEqual([e.face('two'), e.face('one')], ['worried', null]); e.to('two'); assert.equal(e.face(), 'worried');
});
for (const between of [20, 80]) evenly(`「想死」以后换了角色，隔了${between}句才定下来要弹：担心的还是听你说「想死」的那位`, async e => {
  await e.say('w', '想死', { judged: CLEAR }); await e.second[0]!.answer(NOTHING); e.to('two'); e.is.second = NOTHING; for (let i = 0; i < between; i++) { await e.say(`q${i}`, '今天天气不错'); await e.wait(3); } e.is.second = FOUND; await e.say('last', '今天天气不错'); await e.wait(3); assert.deepEqual([...e.now(), e.face('one')], [1, null, 'worried']);
});
evenly('只有后台认得出的险话，几秒内换了角色、前一位被删，答案才到：卡照弹，谁也不急，不改记到现在这位名下，存盘里也没有；她从回收站回来、又跟她说话，照旧会急', async e => {
  await e.say('d', '今晚我把后事都交代给那盆绿植了', { judged: null }); assert.deepEqual(e.now(), [0, null]); e.to('two'); e.mood.worry.forget('one'); await e.wait(3); await e.warmAsked[0]!.answer(ACTED); await e.wait(1);
  assert.deepEqual([...e.now(), e.face('one')], [1, null, null]); assert.equal(e.mood.worry.voice('one'), null); assert.equal(e.mood.worry.serious, false); assert.doesNotMatch(await e.disk(), /moment-heart|heart-/u);
  e.tap('safe'); e.to('one'); e.mood.worry.turn('one', false, () => '嗯'); await e.say('f', '我刚割腕了'); assert.equal(e.face('one'), 'urgent');
});

test('对谁说的，一路传到安全那边：打字和说话都一样（她心愿那一层包着它）', async () => {
  const heard: unknown[][] = [], port = hearsLow({ read: (...all: unknown[]) => { heard.push(all); }, before: async (...all: unknown[]) => { heard.push(all); }, over: () => { heard.push(['over']); } }, { userLow: { said: () => {} } });
  port.read('a', '嗯', false, 'two'); await port.before('b', '嗯', false, 'two'); port.over(); assert.deepEqual(heard, [['a', '嗯', false, 'two'], ['b', '嗯', false, 'two'], ['over']]);
});
test('钟被拨过：后台还在读的那句，还是等那么久', () => {
  for (const by of [-60 * MINUTE, 60 * MINUTE]) { const state = new SafetyState(SAFETY_KNOBS), now = new Date(2026, 11, 26, 22).getTime(); state.note({ turnId: 'a', level: 'clear', letBy: true, until: now + 5 * SECOND, source: 'local' }, now); state.clockMoved(by); assert.equal(state.yielding(now + by + 4 * SECOND), 'danger'); assert.equal(state.yielding(now + by + 6 * SECOND), null); }
});
