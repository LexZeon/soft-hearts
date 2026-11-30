// I-246 fourth shared batch (gem found it, 11-28): the shared outlet for "her chat may still be in the user's own agent's history"
// (electron/brain/agent-history.ts) and its experience-journal row. An edition whose agent saves every session in the user's own history
// deletes what its own processes made (gem's agy block: only ids its own processes reported, one preview that names exactly that id
// first, nothing when unsure); when it gives up or cannot tell, it reports here. The row holds the block's agent id and one closed word,
// never a conversation id, a title or a word of the chat. The Claude edition never reports (nothing of hers is left in a history there).
import assert from 'node:assert/strict';
import test from 'node:test';
import { agentHistoryRow, observeAgentHistory, reportAgentHistory, type AgentHistoryReport } from '../electron/brain/agent-history';
import { buildJournalEntry, describeJournalEntry } from '../shared/memory/journal';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { uiText } from '../src/foundation/ui-language';

const AT = new Date(2026, 10, 28, 9, 30).getTime();

test('a report reaches every listener as just the agent id and the closed word; a failing listener changes nothing; stopping stops', () => {
  const seen: AgentHistoryReport[] = [];
  const stopThrowing = observeAgentHistory(() => { throw new Error('a listener broke'); });
  const stop = observeAgentHistory(report => seen.push(report));
  try {
    // A block that hands more than it should (an id, a title) is cut down to the two fields before anyone sees it.
    reportAgentHistory({ agent: 'antigravity', outcome: 'left', conversationId: '0f8fa1c2-1b2c-4d5e-8f90-123456789abc', title: '她的人设开头' } as AgentHistoryReport);
    assert.deepEqual(seen, [{ agent: 'antigravity', outcome: 'left' }]);
    assert.ok(Object.isFrozen(seen[0]));
    stop();
    reportAgentHistory({ agent: 'codex', outcome: 'unsure' });
    assert.equal(seen.length, 1, 'no longer listening');
  } finally { stop(); stopThrowing(); }
});

test('the journal row: agent id and closed word only; an id, a title or any other word is never written', () => {
  const row = agentHistoryRow({ agent: 'antigravity', outcome: 'unsure' }, 'one');
  const entry = buildJournalEntry(row, AT)!;
  assert.ok(entry);
  const { v, at, time, reason, ...rest } = entry as unknown as Record<string, unknown>;
  assert.deepEqual(rest, { type: 'agent-history', characterId: 'one', agent: 'antigravity', outcome: 'unsure' });
  assert.equal(typeof reason, 'string'); assert.equal(v, 1); assert.equal(at, AT); assert.equal(typeof time, 'string');
  // Fields a careless caller adds are dropped by the writer.
  const padded = buildJournalEntry({ ...row, title: '她的人设开头', conversationId: '0f8fa1c2-1b2c-4d5e-8f90-123456789abc', text: '你好' } as never, AT)!;
  assert.deepEqual(Object.keys(padded).filter(key => !['v', 'at', 'time', 'reason'].includes(key)).sort(), ['agent', 'characterId', 'outcome', 'type']);
  // Not an agent id (a conversation id, a title, a path, too long, upper case) or not one of the two words: no row at all.
  for (const agent of ['0f8fa1c2-1b2c-4d5e-8f90-123456789abc', '她的人设开头', 'Antigravity', 'agy history', 'a/b', 'x'.repeat(33), '', 7, null])
    assert.equal(buildJournalEntry({ type: 'agent-history', characterId: null, agent, outcome: 'left' } as never, AT), null, String(agent));
  for (const outcome of ['deleted', 'gone', '', null, 'left ']) assert.equal(buildJournalEntry({ type: 'agent-history', characterId: null, agent: 'codex', outcome } as never, AT), null, String(outcome));
});

test('the line the control window shows, in Chinese and English', t => {
  t.after(() => setUiLanguage('zh-CN'));
  const left = buildJournalEntry(agentHistoryRow({ agent: 'antigravity', outcome: 'left' }, null), AT)!;
  const unsure = buildJournalEntry(agentHistoryRow({ agent: 'codex', outcome: 'unsure' }, null), AT)!;
  assert.equal(describeJournalEntry(left, uiText), '09:30 她的聊天可能还留在你自己的 agent 的会话历史里：软件删了几次都没删掉（antigravity）');
  assert.equal(describeJournalEntry(unsure, uiText), '09:30 她的聊天可能还留在你自己的 agent 的会话历史里：软件认不准是不是她的，没有删（codex）');
  setUiLanguage('en');
  for (const entry of [left, unsure]) assert.doesNotMatch(describeJournalEntry(entry, uiText), /[一-鿿]/u);
});
