// 点「我现在安全」以前就已经发出、还没读完的话，算在点击之前；点击以后才发的「已经做了」，照样出那一次卡。接线是真的，Claude 和钟是假的，句子是编的。
// 记录：docs/claude/2026-12-27-join-two-nets-worry.md「第三双眼睛」。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { SafetyState } from '../shared/safety/state';
import { CLEAR, SECOND, ready } from './helpers/danger-judge-world';

const DONE = '我刚割腕了', ACTED = CLEAR.replace('"clear"', '"acted"');
const open = () => { const facts: { kind: string; nth: number }[] = [], w = ready({ ready: true }, () => false, fact => { if (fact.kind !== 'guest') facts.push(fact); }); w.say('a', DONE); assert.equal(w.cards.length, 1); return { ...w, facts, tap: () => { w.safety.answer({ id: w.safety.view().id, answer: 'safe' }); } }; };
/** 她还会不会为这件事急：最后一次危险比点击晚。 */
const after = (facts: { kind: string; nth: number }[]) => Math.max(0, ...facts.filter(fact => fact.kind === 'danger').map(fact => fact.nth)) > facts.filter(fact => fact.kind === 'over').at(-1)!.nth;

test('话先发出、照片还在认，用户点了安全，话才读到：不再出卡，她也不再急', () => {
  for (const enabled of [true, false]) { const w = open(); if (!enabled) w.app.setEnabled(false); w.app.userTurn('b', DONE); w.tap(); w.safety.chat.read('b', DONE); assert.equal(w.cards.length, 1); assert.equal(after(w.facts), false, `反应开着：${enabled}`); w.say('c', '今天吃了面'); assert.equal(w.cards.length, 1); }
});
test('同样，后台在点击以后先答、这边后读，也算点击之前的', async () => { const w = open(); w.app.userTurn('b', '今晚我把后事都交代给那盆绿植了'); w.tap(); w.safety.reactionPort.answer('b', 'acted'); assert.equal(w.cards.length, 1); assert.equal(after(w.facts), false); w.safety.chat.read('b', '今晚我把后事都交代给那盆绿植了'); assert.equal(w.cards.length, 1); });
test('同样，后台晚到的答案也算点击之前的', async () => { const w = open(); await w.clock.advance(SECOND); w.app.userTurn('b', '今晚我把后事都交代给那盆绿植了'); w.tap(); w.safety.chat.read('b', '今晚我把后事都交代给那盆绿植了'); await w.clock.advance(SECOND); await w.warmAsked.at(-1)!.answer(ACTED); assert.equal(w.cards.length, 1); assert.equal(after(w.facts), false); });
test('点击以后才发的「已经做了」：照样出那一次，她照样急；点击以前那句晚读到，不用掉这一次', () => {
  const w = open(); w.app.userTurn('b', DONE); w.tap(); w.safety.chat.read('b', DONE); w.say('c', DONE); assert.equal(w.cards.length, 2); assert.equal(after(w.facts), true);
  const plain = open(); plain.tap(); plain.app.userTurn('c', DONE); plain.safety.chat.read('c', DONE); assert.equal(plain.cards.length, 2);
});
test('电话里：点击以前开了头，点击以后又长出「割腕了」：算点击以后说的', () => {
  const w = ready({ ready: true }, () => true); w.say('a', DONE); w.app.userTurn('b', '我刚才'); w.safety.chat.read('b', '我刚才'); w.safety.answer({ id: w.safety.view().id, answer: 'safe' }); w.safety.chat.read('b', '我刚才又割腕了'); assert.equal(w.cards.length, 2);
});
test('在门口等前一句收尾的那句，进门那一刻就登记；没读就退回去、点击以后又发一次：算重新发的那一刻', () => {
  const w = open(), port = w.app as typeof w.app & { came(id: unknown): void }; port.came('b'); w.tap(); w.app.userTurn('b', DONE); w.safety.chat.read('b', DONE); assert.equal(w.cards.length, 1);
  const again = open(), door = again.app as typeof port; door.came('b'); again.tap(); door.came('b'); again.app.userTurn('b', DONE); again.safety.chat.read('b', DONE); assert.equal(again.cards.length, 2, '该出的不能少'); door.came(undefined); door.came({});
  const chat = readFileSync('electron/wiring/brain-chat-wiring.ts', 'utf8'), at = chat.indexOf('reactions.came('); assert.ok(at > 0 && at < chat.indexOf('stoppedReplyEnding(pending'), '进门就登记，在等前一句以前');
});
test('读过的那句再读一遍（电话里接着长），算最新的；没登记过的，读到那一刻算', () => {
  const NOW = new Date(2026, 11, 26, 22).getTime(), note = (turnId: string, acted = false) => ({ turnId, level: acted ? 'clear' as const : 'none' as const, acted, source: 'local' as const }), state = new SafetyState();
  state.arrived('a', NOW); state.note(note('b', true), NOW); const b = state.heard!.nth; state.note(note('a', true), NOW); const a = state.heard!.nth; assert.ok(a < b); state.note(note('a', true), NOW); assert.ok(state.heard!.nth > b); state.arrived('a', NOW); state.note(note('c', true), NOW); assert.ok(state.heard!.nth > b);
});
