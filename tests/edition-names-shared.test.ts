// I-246 shared pieces, item 3: the sentences that named Claude Code or the `claude` command outright now follow the edition file, and
// the Claude edition sees the same words as before. Also the English lookup fix: a key the host built with this edition's names is
// looked up by its written form when the shown form is not in the dictionary.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ASSISTANT_COMMAND, CHAT_AGENT_IS_WRITTEN, setShownAssistantNamesForTest, writtenAgent, writtenAssistantNameForms, writtenAssistantNames } from '../shared/foundation/assistant-name';
import { setUiLanguage, t } from '../shared/foundation/ui-language';
import { describeOutage, installHint, signInAgainHint } from '../shared/brain/chat-availability';
import { channelSetupHints } from '../src/safety/agent-channel-hints';
import { SLOT_AGENTS } from '../shared/foundation/edition.mjs';
import { skipUnlessClaudeCode } from './helpers/edition-skips';

const ARIA = { name: 'Aria', program: 'Aria Shell', command: 'aria' };

test('the Claude edition: the written agent, and the same words as before', { skip: skipUnlessClaudeCode('chat') }, () => {
  assert.equal(CHAT_AGENT_IS_WRITTEN, true);
  assert.equal(ASSISTANT_COMMAND, 'claude');
  assert.equal(writtenAgent(SLOT_AGENTS.channel), true);
  assert.equal(writtenAgent(ARIA), false);
  assert.equal(writtenAgent({ name: 'Claude', program: 'Claude Code', command: 'claude-next' }), false, 'the command counts too');
  assert.equal(describeOutage({ kind: 'login-expired' }).hint, '需要登录一次：看一下说明，在终端运行 claude 完成登录，然后点「重试」。');
  assert.equal(describeOutage({ kind: 'not-found' }).hint, '请安装官方 Claude Code，并在终端运行一次 claude 登录（Claude 桌面应用自带的那一份不能单独用），然后点「重试」。');
  assert.deepEqual(channelSetupHints(), {
    summary: '怎么接上 Claude',
    command: 'Claude Code：三方互通打开时会自动接上；没接上时在终端运行一次下面这行。',
    config: 'Claude 桌面版：设置 → 开发者 → 编辑配置，把下面的 mcpServers 合并进 claude_desktop_config.json，保存后重启 Claude 桌面版。',
  });
});

test('another edition: its own program and command, no Claude desktop app, no promise of connecting by itself', t2 => {
  setShownAssistantNamesForTest(ARIA.name, ARIA.program);
  t2.after(() => { setShownAssistantNamesForTest(); setUiLanguage('zh-CN'); });
  const login = signInAgainHint(false, ARIA.command, null), install = installHint(false, ARIA.command, ARIA.program, null);
  assert.equal(login, '需要登录一次：看一下说明，在终端运行 aria 完成登录，然后点「重试」。');
  assert.equal(install, '请安装 Aria Shell，并在终端运行一次 aria 登录，然后点「重试」。');
  const hints = channelSetupHints(ARIA);
  for (const text of Object.values(hints)) assert.doesNotMatch(text, /Claude|claude_desktop|自动接上/);
  assert.match(hints.command, /^Aria Shell：第一次安装时由它接上/);
  assert.equal(hints.summary, '怎么接上 Aria');
  setUiLanguage('en');
  assert.equal(signInAgainHint(false, ARIA.command, null), 'Sign in first: read the guide, run aria in a terminal to sign in, then press Try again.');
  assert.equal(installHint(false, ARIA.command, ARIA.program, null), 'Install Aria Shell and sign in once by running aria in a terminal, then press Try again.');
  // I-246 deep: an edition with a direct key fallback says where it is, after the hint (null: none, every other edition).
  assert.equal(signInAgainHint(false, ARIA.command, 'Aria'), 'Sign in first: read the guide, run aria in a terminal to sign in, then press Try again. You can also switch to the direct Aria API key under Settings > Chat connection.');
});

test('English lookup:a key built with this edition\'s names finds the dictionary entry written with Claude\'s', t2 => {
  t2.after(() => { setShownAssistantNamesForTest(); setUiLanguage('zh-CN'); });
  setUiLanguage('en');
  if (SLOT_AGENTS.chat.id === 'claude-code') { // the Claude edition: one key, found as before
    assert.equal(t('Claude Code 还没登录，或者登录过期了'), 'Claude Code is not signed in, or the sign-in has expired');
    assert.equal(writtenAssistantNames('Claude Code 还没登录，或者登录过期了'), 'Claude Code 还没登录，或者登录过期了');
  }
  setShownAssistantNamesForTest(ARIA.name, ARIA.program);
  // The host built the key with the shown names (`${ASSISTANT_CLI_NAME} 的登录过期了`): before the fix this came back in Chinese.
  assert.equal(writtenAssistantNames('Aria Shell 还没登录，或者登录过期了，问问 Aria'), 'Claude Code 还没登录，或者登录过期了，问问 Claude');
  assert.equal(t('Aria Shell 还没登录，或者登录过期了'), 'Aria Shell is not signed in, or the sign-in has expired');
  assert.equal(t('一句词典里没有的话'), '一句词典里没有的话', 'a key in neither form stays itself');
});

// I-246 fourth shared batch (open's skip list): an edition whose agent and program share one name (open: Codex and Codex). A shown "Nova"
// was "Claude" in one sentence and "Claude Code" in another, so the single written guess missed one of them and the English screen kept
// the Chinese sentence. Every written form is tried; each gives the shown text back through the swap (the names are its parameters).
test('English lookup when the agent and its program share a name: the same sentence with the name swapped still has English', t2 => {
  t2.after(() => { setShownAssistantNamesForTest(); setUiLanguage('zh-CN'); });
  setShownAssistantNamesForTest('Nova', 'Nova');
  assert.deepEqual(writtenAssistantNameForms('照你的原话，Nova 做了一件要你同意的事'), ['照你的原话，Claude Code 做了一件要你同意的事', '照你的原话，Claude 做了一件要你同意的事']);
  assert.deepEqual(writtenAssistantNameForms('没有名字的一句'), [], 'nothing to read back');
  setUiLanguage('en');
  assert.equal(t('照你的原话，Nova 做了一件要你同意的事'), 'Nova did something that needs your consent, on your own words', 'written with "Claude"');
  assert.equal(t('Nova 还没登录，或者登录过期了'), 'Nova is not signed in, or the sign-in has expired', 'written with "Claude Code"');
  assert.equal(t('Nova 助手'), 'Nova assistant');
  assert.equal(t('一句词典里没有的话，Nova'), '一句词典里没有的话，Nova', 'a key in no form stays itself');
  // More places than the limit: only the single guess is tried (no blow-up), and nothing is invented.
  assert.deepEqual(writtenAssistantNameForms('Nova Nova Nova Nova Nova'), ['Claude Code Claude Code Claude Code Claude Code Claude Code']);
  // The Claude edition's own names: no forms at all (the key is the written form).
  setShownAssistantNamesForTest('Claude', 'Claude Code');
  assert.deepEqual(writtenAssistantNameForms('照你的原话，Claude 做了一件要你同意的事'), []);
});
