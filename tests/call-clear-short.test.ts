// A clear but not loud-enough-to-duck clip can be collected halfway through her story.
// Exercise the host boundary, with a fixed recognizer result. No devices or saved speech.
import test from 'node:test';
import assert from 'node:assert/strict';
import { markClip, hearClip, type HearClipNeeds } from '../electron/voice/voice-clip';
import type { VoiceAppCapture } from '../electron/voice/voice-chat-host-ports';
import { encodeWav } from '../src/senses/MediaInput';
import { judgeUtterance } from '../shared/behaviors/interrupt/judge';

const story = '好呀。从前有一座很小的邮局。猫每天早上把信叼到门口。有一天来了一封没有地址的信。';
const clip = { sure: false, clear: true };
const decide = (text: string, herStart = story, herLines = story, clear = true, overHer = true) =>
  judgeUtterance({ text, continuous: true, attentive: true, overHer, herText: herStart, levels: null,
    onWay: { sure: false, clear, herStart, herLines } });

test('a four-character interjection heard over her survives recognition and interrupts once', async () => {
  const events: string[] = [];
  const ports: HearClipNeeds['ports'] = {
    transcribe: async () => { events.push('recognized'); return '想死你了。'; },
    gate: {
      continuous: () => true, herVoice: () => true, attentive: () => true, herText: () => story, herLines: () => story,
      held: (why, _over, _owner, n) => { events.push([why, n?.chars, n?.match].join('/')); },
      interrupted: (_owner, by) => { events.push(by); },
    },
  };
  const words = await hearClip({ ports, current: () => true, left: () => undefined, event() {}, tone() {} },
    { owner: 'controls' } as VoiceAppCapture, encodeWav(new Float32Array(16000).fill(0.12)), new AbortController().signal, markClip(ports, clip));
  assert.deepEqual({ words, events }, { words: '想死你了。', events: ['recognized', 'chars'] });
});

test('separate words follow the interruption minimum; no special case for one phrase', () => {
  for (const words of ['别走开', '不想活了', '晚饭吃什么', '我明天要去爬山']) {
    const result = decide(words);
    assert.equal(result.pass && result.interrupt, 'chars', words);
  }
  const command = decide('等等');
  assert.equal(command.pass && command.interrupt, 'command');
});

test('no short pass for weak evidence, swallowed echoes, acknowledgements or very short clips', () => {
  for (const words of ['喜欢', '嗯嗯嗯', '对对对', '邮局', '小的邮局', '叼到门', '有一天来', '在门口了', '叼上门了', '下雨天', 'hi'])
    assert.equal(decide(words).pass, false, words);
  assert.equal(decide('下雨天', '没关系。', '明天会放晴。').pass, false);
  assert.equal(decide('想死你了', story, story, false).pass, false);
  assert.equal(decide('想死你了', '', '').pass, false);
  assert.equal(decide('想死你了', story, story, true, false).pass, false);
  assert.equal(decide('想死你了', story, '其实我也想你。').pass, false);
  assert.equal(decide('再问了', '怎么了？跟我说说吧。', '').pass, false);
});

const english = 'How was it? I left the window open a little.';
const another = "Don't worry. The street outside went quiet.";
const chinese = '冷不冷？晚一点我们一起听那首歌。';

for (const [words, reading] of [['还不行。', english], ['江国伟。', another], ['go now', chinese], ['还不行。', '¿Cómo está? ４２…']]) {
  test('a different writing system is not by itself evidence against echo: ' + words + ' / ' + reading, () => {
    const result = decide(words, reading, '此前说过另一段。 Earlier sentence.');
    assert.equal(!result.pass && result.held, 'fragment');
  });
}

test('only the new uncertain short pass changes; real commands, clear ownership and the original over gate survive', () => {
  for (const [text, reading] of [['等等', english], ['stop', chinese]]) {
    const result = decide(text, reading);
    assert.equal(result.pass && result.interrupt, 'command');
  }
  for (const evidence of [{ sure: true, alone: true }, { sure: true }, { sure: false, over: true }]) {
    const result = judgeUtterance({ text: '还不行。', continuous: true, attentive: true,
      overHer: true, herText: english, levels: null, onWay: { ...evidence, clear: true, herStart: english } });
    assert.equal(result.pass && result.interrupt, 'chars');
  }
  assert.equal(decide('hold on', chinese).pass, true);
  assert.equal(decide('今天下午去开会', english).pass, true);
});

test('same script, mixed writing, kana and a prior line in another script are not a mismatch', () => {
  for (const [words, reading, earlier] of [
    ['go up', 'Bad day.', chinese], ['想死你了', story, english], ['还不行', 'Good morning 早安。', ''],
    ['买AI', 'Hello.', ''], ['まだだ', 'Quiet now.', ''], ['잠시만', 'Quiet now.', ''],
  ]) assert.equal(decide(words, reading, earlier).pass, true, words);
});
