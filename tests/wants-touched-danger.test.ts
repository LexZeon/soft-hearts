// 两位同台，用户刚摸过甲，再对乙说了险话：乙那一轮的提示里不带「刚才，用户摸了甲的头」；她还没安静下来以前也不补，过了就过了（I-312 让着 I-313）。安全和心情的接线都是真的，句子是编的。
import assert from 'node:assert/strict';
import { afterEach, mock } from 'node:test';
import { onTouched } from '../electron/mood';
import { handOn } from '../electron/mood/wants-host';
import { touchedLine, touchedOver, wireTouched, wireWants, withTouched } from '../electron/wiring/wants-you-wiring';
import { setWantsYou, wantsGiveWay } from '../shared/foundation/mood-wants';
import { DONE, evenly, type Evening, MIN } from './helpers/worry-evening';

const NONE = { characterCards: { publicState: () => ({ cards: [] }) } };
const PATTED = '刚才，用户摸了甲的头。', FACTS = { sinceUserMs: 1000 };
afterEach(() => { mock.timers.reset(); touchedOver(); setWantsYou(null); onTouched(null); wantsGiveWay(() => false); calm(); });
/** 哪里都没有危险了。 */
const calm = () => wireWants({ ...NONE, safety: { yielding: () => null } });
const stage = (h: Evening, yielding = () => h.safety.yielding() as unknown) => {
  mock.timers.enable({ apis: ['Date'], now: h.now() }); setWantsYou(true); h.out('mumi');
  wireTouched(() => ['one', 'gene', 'mumi'], id => ({ one: '甲', gene: '乙', mumi: '丙' })[id] ?? '', () => false);
  wireWants({ ...NONE, safety: { yielding }, companion: { mood: h.mood } });
};
const later = (h: Evening, ms: number) => { h.wait(ms); mock.timers.setTime(h.now()); };

evenly('摸了甲，再对乙说险话：乙这一轮、丙接话时都没有这句；平常照旧说', h => {
  stage(h); handOn('one', 'pat'); h.say('今天吃了面'); assert.equal(touchedLine('gene'), PATTED);
  later(h, MIN); handOn('one', 'pat'); h.hear(DONE); assert.equal(touchedLine('gene'), ''); assert.equal('touched' in withTouched('mumi', FACTS, false), false); assert.equal('touched' in withTouched('mumi', FACTS, true), false);
});
evenly('收起来的那一句过了就过了：险话前摸的、她还急着时摸的，点了「我现在安全」以后都不补；她安静下来以后再摸，照旧说', h => {
  stage(h); handOn('one', 'pat'); h.hear(DONE); assert.equal(touchedLine('gene'), ''); later(h, 20_000); h.tap('safe'); calm(); assert.equal(touchedLine('gene'), '', '不补说');
  wireWants({ ...NONE, safety: h.safety, companion: { mood: h.mood } }); handOn('one', 'pat'); calm(); assert.equal(touchedLine('gene'), '', '那时摸的也不留着');
  wireWants({ ...NONE, safety: h.safety, companion: { mood: h.mood } }); later(h, 6 * 60 * MIN); handOn('one', 'pat'); assert.equal(touchedLine('gene'), PATTED);
});
evenly('安全那边已经不让了，她们心里还没放下：照旧不说', h => { stage(h, () => null); h.say(DONE); handOn('one', 'pat'); assert.equal(touchedLine('gene'), ''); });
evenly('问不到有没有危险：当作有，不说', h => { let broken = false; stage(h, () => { if (broken) throw new Error('not made yet'); return null; }); handOn('one', 'pat'); broken = true; assert.equal(touchedLine('gene'), ''); });
