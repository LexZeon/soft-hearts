// A line said aloud never takes the words typed beside a waiting picture, even when they are word for word the same
// (docs/claude/2026-12-26-small-after-package.md; Codex T-1989).
import assert from 'node:assert/strict';
import test from 'node:test';
import { receiveUnboundSay } from '../src/brain/pause-talk-send';
type SendOutcome = Awaited<ReturnType<Parameters<typeof receiveUnboundSay>[1]['send']>>;

async function hear(draft: string, lines: string[]) {
  const box = { value: draft }, sent: string[] = [];
  let last: Promise<void> | null = null;
  for (const [n, text] of lines.entries()) last = receiveUnboundSay({ text, line: n + 1, sentAt: 1, spoken: true }, {
    box: () => box, answering: () => false, stop: async () => {}, ack: () => {},
    send: async (): Promise<SendOutcome> => { sent.push(box.value); box.value = ''; return 'sent' as SendOutcome; },
  });
  await last;
  return { box: box.value, sent };
}

test('the typed caption comes back when the same words were said', async () => {
  assert.deepEqual(await hear('请看看这块积木', ['请看看这块积木']), { box: '请看看这块积木', sent: ['请看看这块积木'] });
  assert.equal((await hear('另一句配文', ['请看看这块积木'])).box, '另一句配文');
});
test('the same words said twice keep the one caption once, and an empty box stays empty', async () => {
  assert.equal((await hear('配文', ['配文', '配文'])).box, '配文');
  assert.equal((await hear('', ['你好', '你好'])).box, '');
});
