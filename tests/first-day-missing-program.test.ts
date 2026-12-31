// 2026-12-30, first day: with no Claude Code on the computer the panel is up right after the start, with no question asked of Claude.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ChatAvailability } from '../electron/brain/chat-availability';
import { noteMissingProgram } from '../electron/brain/missing-program';
import { evaluate } from './helpers/chat-world';
import { wiringFunction } from './helpers/wiring-source';

const throwing = (message: string) => () => Promise.reject(new Error(message));

test('a program that cannot be found lights the panel', async () => {
  for (const message of ['未找到 Claude Code。请先安装官方 Claude Code 并运行 claude 完成登录，或把 CLAUDE_PATH 设为 claude.exe 的完整路径。',
    'CLAUDE_PATH 指向的 Claude Code 可执行文件不存在。']) {
    const availability = new ChatAvailability();
    assert.equal(await noteMissingProgram(throwing(message), availability), true, message);
    assert.equal(availability.view().kind, 'not-found');
  }
});

test('a program that is there, and every other failure, change nothing', async () => {
  for (const launch of [async () => ({ program: 'claude' }), throwing('Not logged in · Please run /login'), throwing('fetch failed'), throwing('something else')]) {
    const availability = new ChatAvailability();
    assert.equal(await noteMissingProgram(launch, availability), false);
    assert.equal(availability.view().state, 'ok');
  }
});

test('the ready chain looks once, for the Claude provider only, and opens the control window only when the program is not there', async () => {
  for (const [kind, gone, looked, shown] of [['claude', true, 1, 1], ['claude', false, 1, 0], ['other', true, 0, 0]] as const) {
    let looks = 0, controls = 0;
    const nothing = () => {}, windows = { on: nothing };
    const attach = evaluate<(companion: unknown, controls: unknown) => void>(`${wiringFunction('attachChatWindows')}\nreturn attachChatWindows;`, {
      companion: { onContextChange: nothing, memory: { onTurnsRemoved: nothing } }, companionWindow: null, watchChatSeen: nothing, onUnboundModeChanged: nothing,
      claudeChat: { prewarm: nothing }, onRecordingOff: nothing, onReadGone: nothing, store: { current: { provider: { kind } } },
      noteMissingProgram: async () => { looks++; return gone; }, chatAvailability: {}, showControls: () => { controls++; } });
    attach(windows, windows);
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.deepEqual([looks, controls], [looked, shown], `${kind}, gone: ${gone}`);
  }
});
