import assert from 'node:assert/strict';
import test from 'node:test';
import { noteLineWithClaude, quickLineWithClaude, type InnerLoopStream } from '../electron/initiative/inner-loop/model';

test('writing a chat note asks for low effort, so it does not think for seconds; other small calls are as before', async () => {
  const asked: (string | undefined)[] = [];
  const stream: InnerLoopStream = async (task, _signal, emit) => { asked.push(task.effort); emit('delta', '{}'); return null; };
  const signal = new AbortController().signal;
  assert.equal(await noteLineWithClaude('p', 's', signal, stream), '{}');
  await quickLineWithClaude('p', 's', signal, stream);
  assert.deepEqual(asked, ['low', undefined]);
});
