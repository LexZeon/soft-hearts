// L-02 #4 (docs/claude/2026-11-26-l02-power-cut.md; the lead came from DeepSeek's L-02 report): text-invitations.jsonl is appended
// exactly like the chat journal, but only the chat journal recognised an incomplete last append. A power cut during one invitation
// write made load() fail on every start, and the memorial invitations stayed off for good (the file was there, never read). Now both
// journals recover the same way: what was completely written comes back and the user is told. Damage inside the file costs only that line
// (2026-12-11, docs/claude/2026-12-11-deepseek-c517.md; until then it closed the whole archive) and the file stays as it is.
// Real MemoryStore in a temporary folder, a made-up invitation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MemoryStore } from '../electron/memory/memory';

const scope = { characterId: 'role', providerScope: 'provider' }, at = 1_800_000_000_000;
const input = { id: 'invitation_one', text: '你愿意把这件小事留作文字纪念吗？', at,
  origin: { kind: 'proactive' as const, id: 'invitation_one', at, sources: ['text' as const], labels: ['本次文字纪念邀请'] } };

async function owned(run: (directory: string) => Promise<void>) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-l02-invitations-'));
  try { await run(directory); } finally { await rm(directory, { recursive: true, force: true }); }
}
async function oneInvitation(directory: string) {
  const store = new MemoryStore(directory, 'text-invitations'); await store.load();
  const handle = await store.appendInitiative(scope, input, () => true); await store.flush();
  return handle;
}

for (const [what, tail] of [
  ['half of a line', '{"type":"initiative","scopeKey":"x","id":"invitation_two","te'],
  ['zeros (NTFS after a cut)', '\0'.repeat(64)],
] as const) {
  test(`L-02 · an invitation archive ending in ${what} opens again, keeps what was complete and says so`, async () => owned(async directory => {
    const handle = await oneInvitation(directory), file = path.join(directory, 'text-invitations.jsonl');
    await appendFile(file, tail);
    const reopened = new MemoryStore(directory, 'text-invitations');
    await reopened.load(); // used to reject on every start: "聊天记忆格式不正确…请检查 memories.jsonl"
    assert.equal(reopened.read(scope, handle.recordId, {}, at)!.messages[0].content, input.text);
    assert.match(reopened.getNotice() ?? '', /主动邀请记录/);
    const text = await readFile(file, 'utf8');
    assert.ok(text.endsWith('\n') && !text.includes('\0') && !text.includes('invitation_two'), 'rewritten from the complete part only');
    const conversation = new MemoryStore(directory); await conversation.load();
    assert.match(conversation.list(scope, {}, at, reopened).notice ?? '', /主动邀请记录/, 'the memory page shows the notice');
    assert.deepEqual(await reopened.appendInitiative(scope, input), handle, 'still once-only after the recovery');
  }));
}

test('L-02 · damage inside the invitation archive (not its last line) costs only that line and names the right file', async () => owned(async directory => {
  const handle = await oneInvitation(directory);
  const file = path.join(directory, 'text-invitations.jsonl');
  const lines = (await readFile(file, 'utf8')).split('\n');
  const damaged = [lines[0], '{"broken', ...lines.slice(1)].join('\n');
  await writeFile(file, damaged);
  const store = new MemoryStore(directory, 'text-invitations');
  await store.load();
  assert.equal(store.read(scope, handle.recordId, {}, at)!.messages[0].content, input.text);
  assert.match(store.getNotice() ?? '', /text-invitations\.jsonl 里有 1 行读不出来/);
  assert.equal(await readFile(file, 'utf8'), damaged, 'the original is kept untouched');
}));
