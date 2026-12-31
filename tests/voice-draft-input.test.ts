import test from 'node:test';
import assert from 'node:assert/strict';
import { sayGivenBack, VoiceDraftInput } from '../src/voice/VoiceDraftInput';
test('two cancelled groups cannot overwrite one recovered input; only the same group can update it', () => {
  const recovery = new VoiceDraftInput(), input = { value: '' }, fallback: string[] = [];
  for (const [key, text] of [['epoch/group-a', '第一组原文'], ['epoch/group-b', '第二组原文'], ['epoch/group-c', '第三组原文']])
    if (!recovery.place(input, key, text)) fallback.push(text);
  assert.equal(input.value, '第一组原文'); assert.deepEqual(fallback, ['第二组原文', '第三组原文']);
  assert.equal(recovery.place(input, 'epoch/group-a', '第一组完整原文'), true);
  assert.equal(input.value, '第一组完整原文');
  assert.equal(recovery.place(input, 'new-epoch/group-a', '另一代原文'), false);
});
test('I-298: words said before a character switch stay when the chat is cleared for the next one; an ordinary voice draft after them is cleared as before', () => {
  const recovery = new VoiceDraftInput(), input = { value: '' };
  recovery.giveBack(input, 'left', '我今天好累'); recovery.clear(input); assert.equal(input.value, '我今天好累');
  recovery.giveBack(input, 'left', '我今天好累\n想早点睡'); assert.equal(input.value, '我今天好累\n想早点睡');
  input.value = ''; recovery.place(input, 'a', '语音A'); recovery.clear(input); assert.equal(input.value, '');
});
test('I-298: words given back join what the box holds, each once, and never need a place of their own', () => {
  const recovery = new VoiceDraftInput(), input = { value: '' };
  recovery.giveBack(input, 'one', '明天早上'); recovery.giveBack(input, 'two', '记得叫我'); recovery.giveBack(input, 'one', '明天早上\n七点'); recovery.giveBack(input, 'two', '记得叫我');
  assert.equal(input.value, '明天早上\n记得叫我\n七点'); assert.equal(recovery.returned(input), input.value);
  input.value = '用户手打'; recovery.giveBack(input, 'three', '周末去海边'); assert.equal(input.value, '用户手打\n周末去海边');
  assert.equal(recovery.returned(input), '', 'with words the user typed it is theirs');
});
test('I-298: only what was given back, exactly as it was, counts as given back; once taken it is gone', () => {
  const recovery = new VoiceDraftInput(), input = { value: '' };
  assert.equal(recovery.returned(input), ''); input.value = '你好'; assert.equal(recovery.returned(input), '');
  input.value = ''; recovery.giveBack(input, 'one', '周末去海边'); input.value += '吧'; assert.equal(recovery.returned(input), '');
  recovery.giveBack(input, 'two', '好不好'); assert.equal(recovery.returned(input), '');
  input.value = ''; recovery.giveBack(input, 'three', '早点睡'); assert.equal(recovery.returned(input), '早点睡');
});
test('I-298: in a call, sending what was given back says it in the call; anything else, or no call, is an ordinary message', async () => {
  const world = (inCall: boolean, taken: boolean | Error = true) => {
    const drafts = new VoiceDraftInput(), input = { value: '' }, said: string[] = [], refused: number[] = [];
    const send = () => sayGivenBack(input, drafts, { inCall: () => inCall, say: async text => { said.push(text); if (taken instanceof Error) throw taken; return taken; }, refused: () => { refused.push(1); } });
    return { drafts, input, said, refused, send };
  };
  const w = world(true); w.drafts.giveBack(w.input, 'one', '周末去海边');
  const first = w.send(), second = w.send(); // pressed twice
  assert.equal(await first, true); assert.equal(await second, false, 'the second one finds an empty box');
  assert.deepEqual(w.said, ['周末去海边']); assert.equal(w.input.value, '');
  w.input.value = '周末去海边'; assert.equal(await w.send(), false, 'the same words typed later are typed');
  const typed = world(true); typed.input.value = '你好'; assert.equal(await typed.send(), false); assert.deepEqual(typed.said, []); assert.equal(typed.input.value, '你好');
  const off = world(false); off.drafts.giveBack(off.input, 'one', '周末去海边'); assert.equal(await off.send(), false); assert.deepEqual(off.said, []); assert.equal(off.input.value, '周末去海边');
  for (const taken of [false, Error('ipc')]) { // the call is on but could not take it: the words stay, and the call is not ended by them
    const no = world(true, taken); no.drafts.giveBack(no.input, 'one', '周末去海边');
    assert.equal(await no.send(), true); assert.equal(no.input.value, '周末去海边'); assert.equal(no.refused.length, 1); assert.equal(no.drafts.returned(no.input), '周末去海边');
  }
});
test('manual text survives recovery and scope clear; clear removes only this path owned text', () => {
  const recovery = new VoiceDraftInput(), input = { value: '用户手打草稿' };
  assert.equal(recovery.place(input, 'a', '语音A'), false); assert.equal(input.value, '用户手打草稿');
  recovery.clear(input); assert.equal(input.value, '用户手打草稿');
  input.value = ''; assert.equal(recovery.place(input, 'a', '语音A'), true);
  input.value = '用户修改后的内容'; assert.equal(recovery.place(input, 'a', '更新语音A'), false);
  recovery.clear(input); assert.equal(input.value, '用户修改后的内容');
  input.value = ''; recovery.place(input, 'b', '语音B'); recovery.clear(input); assert.equal(input.value, '');
});
