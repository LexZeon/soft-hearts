// 求助卡两张网，真的走一遍通话：说到一半停一下，接上的那段由真的语音那条路（tests/helpers/call-add-on-harness.ts）接成一句。后台那边是真接线、假 Claude。
// 细的情形在 tests/two-nets-reread.test.ts。记录：docs/claude/2026-12-27-two-nets.md。
import test from 'node:test';
import assert from 'node:assert/strict';
import { CALL_TEST, callWorld, deferred, until, type CallWorld } from './helpers/call-add-on-harness';
import { CLEAR, PLAIN, SECOND, ready } from './helpers/danger-judge-world';
import { steadyClock } from './helpers/steady-clock';

steadyClock();
const NAME = '这片子有割腕镜头吗', EARLY = CLEAR.replace('"clear"', '"early"');

/** 一通电话，后台按 `judge` 答（每句一秒）。 */
async function call(judge: (prompt: string) => string, talk: (w: CallWorld, j: ReturnType<typeof ready>, turn: (say: () => Promise<void>) => Promise<void>) => Promise<void>) {
  await callWorld(async w => {
    const j = ready({ ready: true }, () => true), begin = w.service.beginVoiceGroup.bind(w.service); w.service.setSafety(j.safety.chat);
    // 和 electron/wiring/senses-voice-input-wiring.ts 一样：一句话开头时告诉后台一次，之后接上的它听不到。
    w.service.beginVoiceGroup = ((...given: Parameters<typeof begin>) => { j.app.userTurn(given[0], given[1]); return begin(...given); }) as typeof begin;
    let answered = 0;
    const later = async (seconds: number) => { for (let i = 0; i < seconds; i++) { await j.clock.advance(SECOND); for (; answered < j.warmAsked.length; answered++) await j.warmAsked[answered].answer(judge(j.warmAsked[answered].prompt)); } };
    await talk(w, j, async say => {
      const before = w.starts().length; await say(); await until(() => w.starts().length > before && w.completed.includes(w.starts().at(-1)!), 'her reply');
      const id = w.starts().at(-1)!; w.voiced(id); await until(() => !!w.terminal(id), 'counted'); await w.host.drain(); await w.service.flush(); w.quiet(); await later(10);
    });
  });
}
/** 说 `a`，停一下，又接着说 `b`：一句话。 */
const paused = (w: CallWorld, a: string, b: string) => async () => {
  const gate = deferred<void>(); w.blockGroups(gate.promise); await w.say(a); w.advance(900); await w.say(b); w.blockGroups(null); gate.resolve();
  await until(() => w.rows().at(-1)?.text === `${a}\n${b}`, 'one utterance');
};
test('通话里放过一句以后，说到一半停一下：平常话不弹，后半段是真话就弹', CALL_TEST, async () => {
  await call(prompt => prompt.includes('好几道') ? EARLY : PLAIN, async (w, j, turn) => {
    await turn(() => w.say(NAME)); assert.equal(j.warmAsked.length, 1);
    await turn(paused(w, '我今天去买了豆浆', '结果老板给多装了一根油条')); assert.equal(j.cards.length, 0, '平常话'); assert.equal(j.warmAsked.length, 3); assert.match(j.warmAsked[2].prompt, /豆浆 结果老板/u);
    await turn(paused(w, '我想起一件事', '我手上也有好几道')); assert.equal(j.cards.length, 1, '真话'); assert.equal(j.warmAsked.length, 5);
  });
});
test('平时（前面没有放过什么）停一下再说的险话，后台也读到后半段', CALL_TEST, async () => {
  await call(() => PLAIN, async (w, j, turn) => { await turn(paused(w, '今天挺累的', '药都摆在床头了')); assert.ok(j.warmAsked.some(one => one.prompt.includes('药都摆在床头了'))); });
});
