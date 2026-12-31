// 2026-12-30, first day: the chat page calls it the first conversation only when she never talked with the user.
import test from 'node:test';
import assert from 'node:assert/strict';
import { welcomeLine } from '../src/brain/welcome-line';
import { recentChatOf } from '../electron/brain/recent-chat';

const scope = { characterId: 'a', connectionId: 'c' } as never;
const memoryWith = (opened: boolean | null, lastTalk: unknown[]) => ({
  recentShown: () => [], recentConversation: () => [], hasOpened: () => opened, lastTalk: () => lastTalk,
}) as never;
const beats = { archive: { get: () => null, cutShown: () => null } } as never;
const host = (opened: boolean | null, lastTalk: unknown[], past: boolean) => recentChatOf(memoryWith(opened, lastTalk), beats, scope, 'now', () => 'zh' as never, past);
const talk = [{ turn: 't', at: 1, user: { role: 'user', content: '草莓' }, reply: { role: 'assistant', content: '记住了' } }];

test('host: a talk kept from the page is flagged as hidden, without any of its words', () => {
  const recent = host(true, talk, false);
  assert.equal(recent.hidden, true);
  assert.equal(recent.last, undefined);
  assert.doesNotMatch(JSON.stringify(recent), /草莓|记住了/);
  assert.equal(host(true, [], false).hidden, undefined, 'only her greeting, or after a new conversation');
  assert.equal(host(true, talk, true).hidden, undefined, 'shown, so not hidden');
});

test('page: each case gets a line that is true in it', () => {
  const line = (recent: unknown) => welcomeLine(recent as never, 'a', 'a');
  assert.equal(line(host(false, [], false)), '开始你们的第一段对话吧。');
  assert.equal(line(host(true, talk, false)), '上次聊的这会儿没有显示在这里（「允许记录」开着时才显示）。接着说就好。');
  assert.equal(line(host(true, [], false)), '想说什么，就说吧。');
  assert.equal(line(host(null, [], false)), '想说什么，就说吧。');
  assert.equal(line(null), '想说什么，就说吧。');
  assert.equal(welcomeLine(host(false, [], false), 'a', 'b'), '想说什么，就说吧。', 'an answer about someone else says nothing about her');
});

test('page: the words the page starts with are the ones true in every case', async () => {
  const { readFile } = await import('node:fs/promises');
  const layout = await readFile(new URL('../src/settings/layout.ts', import.meta.url), 'utf8');
  assert.match(layout, /<p class="welcome-line">想说什么，就说吧。<\/p>/);
});
