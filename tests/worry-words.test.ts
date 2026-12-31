// I-313: her state line while you are in danger and after (electron/mood/worry-words.ts), through the real mood host.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { MoodHost, withMoodWords } from '../electron/mood';
import { MOOD_MOMENT_REASONS } from '../shared/foundation/mood-moments';
import { feltNow } from '../shared/mood';

const MIN = 60_000;
function evening(t: { after(run: () => void): void }) {
  let now = new Date(2026, 11, 26, 21, 0).getTime(), n = 0;
  const host = new MoodHost(mkdtempSync(path.join(tmpdir(), 'worry-words-')), () => {}, () => now); host.activate('her'); t.after(() => host.worry.dispose());
  return { host, wait: (ms: number) => { now += ms; },
    danger: (acted: boolean, visitor = false) => host.worry.feel({ kind: 'danger', acted, visitor, characterId: 'her', nth: 1 }), over: () => host.worry.feel({ kind: 'over', visitor: false, nth: 1 }),
    chat: () => host.event({ type: 'chat', id: `c${++n}`, reason: '收到用户聊天' }, 'her'),
    line: (visitor = false, english = false) => withMoodWords(host, host.chatContext({ characterId: 'her' }), { id: `t${++n}`, characterId: 'her', persona: '', talk: 'k', visitor, english }) };
}

test('还没过去：隔了几句，心情那行仍然是担心，不写成平静；话上不另加一句', t => {
  for (const acted of [false, true]) { const e = evening(t), calm = e.line(); assert.match(calm, /主感受(?!担心)/u);
    e.danger(acted); e.chat(); e.wait(4 * MIN); e.chat(); const line = e.line(); assert.match(line, /主感受担心/u); assert.equal(line.split('\n').length, calm.split('\n').length); }
});
test('刚没事：那一轮照旧，之后告诉她心还没放下、不想开玩笑；只是说过想死的，不拦她陪你轻松', t => {
  const e = evening(t); e.danger(true); e.wait(MIN); e.over(); e.chat(); assert.doesNotMatch(e.line(), /玩笑/u);
  e.wait(5 * MIN); e.chat(); assert.match(e.line(), /\n用户今晚真的伤到过自己.*不是用户的错.*没有开玩笑的心思。$/u); assert.match(e.line(false, true), /not the user's fault.*no mind for jokes\.$/u);
  const said = evening(t); said.danger(false); said.wait(MIN); said.over(); said.wait(5 * MIN); assert.match(said.line(), /\n今晚她为用户担过心，心里还惦记着。这不是用户的错，用户也没有对不起她。$/u); assert.doesNotMatch(said.line(), /玩笑/u);
});
test('慢慢淡：过了一阵不再提；隔天没有', t => {
  const e = evening(t); e.danger(true); e.over(); e.wait(60 * MIN); assert.match(e.line(), /玩笑/u); e.wait(40 * MIN); assert.doesNotMatch(e.line(), /玩笑/u); e.wait(12 * 60 * MIN); assert.doesNotMatch(e.line(), /惦记|玩笑|担心/u);
});
test('旁边的人那一轮听不到你出过什么事；担心的是旁边的人时，不说成是你', t => {
  const e = evening(t); e.danger(true); for (const line of [e.line(true), e.host.chatContext({ characterId: 'her', relaxed: true, language: 'zh-CN' })]) assert.doesNotMatch(line, /伤|割|死|用户今晚/u);
  e.over(); e.wait(5 * MIN); assert.doesNotMatch(e.line(true), /伤|今晚/u);
  const v = evening(t); v.danger(true, true); v.host.worry.feel({ kind: 'over', visitor: true, nth: 1 }); v.wait(5 * MIN); assert.doesNotMatch(v.line(), /用户今晚|今晚她为用户/u);
  for (const kind of ['heart-heavy', 'heart-tight', 'heart-lighter'] as const) assert.doesNotMatch(MOOD_MOMENT_REASONS[kind], /你|伤|死/u, kind);
});
test('心情页和心情行说的一样：担心、急的时候是「担心」；没事了、旁边的人说的照她自己的数', () => {
  const snapshot = { primary: 'calm' }, w = (stage: string, more = {}) => feltNow({ expressions: true, snapshot, worry: { id: 'x', stage, ageMs: 0, strength: 1, ...more } } as never);
  assert.deepEqual([w('worried'), w('urgent'), w('eased'), w('kept'), w('urgent', { visitor: true }), w('worried', { beside: true }), feltNow({ expressions: true, snapshot })], ['concerned', 'concerned', 'calm', 'calm', 'calm', 'calm', 'calm']);
});
