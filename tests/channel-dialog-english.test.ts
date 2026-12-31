// What the agent channel's dialogs ask is in the interface language (2026-12-26, docs/claude/2026-12-25-night-channel.md): with the interface in English
// every dialog was Chinese, so the user was asked to allow something they could not read. Every tool, sample and way of calling of the channel's golden
// world (tests/helpers/app-tools-world.ts) runs in both languages: the same dialogs open, and everything but their words is the same.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { behaviourGolden } from './helpers/app-tools-world';
import { AGENT_SETTINGS, AGENT_SETTING_STATE_LABELS, AGENT_TOOLS } from '../shared/safety';
import { setUiLanguage, uiCopy } from '../shared/foundation/ui-language';
import { confirmDialogWords } from '../electron/safety/agent-channel/dialog-words';
import { dialogWordsLine } from '../electron/safety/agent-channel/registry';
import { describe as describeValue } from '../electron/safety/agent-channel/tools/setting-values';
import { AgentChannelHost } from '../electron/safety/agent-channel/host';
import { characterVoiceConfirmation } from '../electron/safety/agent-channel/tools/voice-spend';
import { VOICE_KEEP_TITLE, voiceKeepChannelTool } from '../electron/voice/voice-keep/channel-tool';

afterEach(() => setUiLanguage('zh-CN'));
type Dialog = { title: string; detail: string; buttons?: [string, string]; toolTitle: string };
type Run = { dialogs?: Dialog[]; informs?: { title: string; detail: string }[] } & Record<string, unknown>;
const HAN = /[㐀-鿿　-〿＀-￯]/u;
/** What the fake world's own people, files and the user's words are called: the user's, not the app's copy. */
const OWN = ['阿棠二号', '阿棠', '小雨', '新来的', 'Gene（预装）', '好的，就这样做吧', '你好，我会在这里，陪你度过平常的一天。'];
const withoutOwn = (text: string) => OWN.reduce((rest, own) => rest.split(own).join('_'), text);

function* runs(world: Awaited<ReturnType<typeof behaviourGolden>>): Generator<[string, Run]> {
  for (const [tool, samples] of Object.entries(world)) for (const [sample, modes] of Object.entries(samples)) for (const [mode, run] of Object.entries(modes))
    if (typeof run === 'object' && run) yield [`${tool} ${sample} (${mode})`, run as Run];
}
const shown = (text: Dialog) => { const words = confirmDialogWords({ ...text, tool: 'x', timeoutMs: 60_000 } as never); return [words.title, words.message, words.detail, ...words.buttons]; };

test('the interface in English: every dialog of every tool opens exactly as in Chinese, and only its words differ', async () => {
  const chinese = [...runs(await behaviourGolden())];
  setUiLanguage('en');
  const english = new Map(runs(await behaviourGolden()));
  let dialogs = 0, informs = 0;
  for (const [key, zh] of chinese) {
    const en = english.get(key);
    assert.ok(en, `${key}: missing in English`);
    assert.equal(en.dialogs?.length ?? 0, zh.dialogs?.length ?? 0, `${key}: the same number of dialogs`);
    assert.equal(en.informs?.length ?? 0, zh.informs?.length ?? 0, `${key}: the same number of notices`);
    const rest = ({ dialogs: _d, informs: _i, notices, ...other }: Run) => ({ ...other, notices: (notices as { tool: string }[] | undefined)?.map(notice => notice.tool) });
    assert.deepEqual(rest(en), rest(zh), `${key}: the answer, the record and what is done do not depend on the language`);
    for (const [i, dialog] of (en.dialogs ?? []).entries()) {
      dialogs++;
      assert.equal(!!dialog.buttons, !!zh.dialogs![i].buttons, `${key}: its own buttons`);
      assert.equal(dialog.detail.split('\n').length, zh.dialogs![i].detail.split('\n').length, `${key}: no line is lost`);
      for (const text of shown(dialog)) { assert.ok(text.trim(), `${key}: empty`); assert.doesNotMatch(withoutOwn(text), HAN, key); assert.doesNotMatch(text, /\{\d+\}|〔/u, key); }
    }
    for (const text of en.informs ?? []) { informs++; assert.doesNotMatch(withoutOwn(`${text.title}\n${text.detail}`), HAN, key); }
  }
  assert.ok(dialogs > 300, `the world opens dialogs (${dialogs})`);
  assert.ok(informs > 0);
});

test('every setting, every value of it and every tool a dialog can name has an English name', () => {
  setUiLanguage('en');
  for (const spec of AGENT_SETTINGS) {
    assert.doesNotMatch(uiCopy(spec.label), HAN, `${spec.id}: ${spec.label}`);
    const values = spec.kind === 'number' ? [spec.min, spec.max] : spec.choices.map(choice => choice.value);
    for (const value of values) assert.doesNotMatch(describeValue(spec, value, uiCopy), HAN, `${spec.id}=${String(value)}`);
  }
  for (const word of Object.values(AGENT_SETTING_STATE_LABELS)) assert.doesNotMatch(uiCopy(word), HAN, word);
  for (const tool of AGENT_TOOLS) assert.doesNotMatch(uiCopy(tool.title), HAN, tool.name);
});

test('on and off are the values, not the labels of a button; what an agent reads stays as written', () => {
  const spec = { kind: 'choice', id: 'x', choices: [{ value: true, label: '打开' }, { value: false, label: '关闭' }] } as never;
  setUiLanguage('en');
  assert.deepEqual([describeValue(spec, true, uiCopy), describeValue(spec, false, uiCopy), describeValue(spec, null, uiCopy)], ['On', 'Off', 'unknown']);
  assert.deepEqual([describeValue(spec, true), describeValue(spec, false), describeValue(spec, null)], ['打开', '关闭', '未知']);
  setUiLanguage('zh-CN');
  assert.deepEqual([describeValue(spec, true, uiCopy), describeValue(spec, false, uiCopy), describeValue(spec, null, uiCopy)], ['打开', '关闭', '未知']);
});

test('the frame of the dialog: refusing is the first button, and it is the one the line about the user\'s words names', () => {
  const request = { tool: 'load_model', toolTitle: '载入模型', title: 'T', detail: 'D', timeoutMs: 60_000 } as never;
  assert.deepEqual(confirmDialogWords(request), { title: 'soft hearts · Claude 的请求', message: 'T', detail: 'D\n\n来自 Claude（内部通道：载入模型）。60 秒内不回应视为拒绝。', buttons: ['拒绝', '允许'] });
  setUiLanguage('en');
  assert.deepEqual(confirmDialogWords(request), { title: 'soft hearts · a request from Claude', message: 'T', detail: 'D\n\nFrom Claude (internal channel: Load model). No answer within 60 seconds counts as a no.', buttons: ['Don’t allow', 'Allow'] });
  assert.match(dialogWordsLine('{0} do it'), /^You said in Claude: “\{0\} do it”\n.*click “Don’t allow”\.$/u, 'the user\'s words are shown as they are');
  assert.match(dialogWordsLine('x'.repeat(230)), /x… \(30 more characters not shown\)”/u);
});

test('keeping the sound of what she reads (dev build) asks in English too', () => {
  setUiLanguage('en');
  const text = voiceKeepChannelTool(() => null).tool.confirmation!({ on: true } as never);
  assert.doesNotMatch(`${text.title}\n${text.detail}\n${uiCopy(VOICE_KEEP_TITLE)}`, HAN);
});

// The two dialogs the golden world does not open: the channel's own (electron/safety/agent-channel/host.ts, not one of the app's tools), and the
// voice dialog of a change that costs nothing but takes her own voice and its description off the card.
test('the switch that lets ordinary things through without a dialog asks in English too', () => {
  const tools = (AgentChannelHost.prototype as unknown as { ownTools(this: object): { name: string; confirmation?(input: unknown): Dialog }[] }).ownTools.call({});
  const ask = () => tools.find(tool => tool.name === 'set_interconnect')!.confirmation!('on');
  const chinese = ask();
  assert.equal(chinese.title, 'Claude 请求打开“三方互通”');
  setUiLanguage('en');
  const english = ask();
  assert.doesNotMatch(`${english.title}\n${english.detail}`, HAN);
  assert.equal(english.detail.split('\n').length, chinese.detail.split('\n').length);
  assert.match(english.detail, /privacy, spending money .*deleting.*still ask/iu, 'what still asks every time is said');
});

test('a voice change that deletes her own voice and costs nothing says both in English', () => {
  setUiLanguage('en');
  for (const provider of ['instrument', 'system'] as const) {
    const text = characterVoiceConfirmation({ name: 'Ann', next: null, before: { provider: 'bailian', voiceId: '', description: 'soft' }, provider, previousProvider: 'bailian',
      readsWith: provider, ready: true, changed: true } as never, {} as never, new Date('2026-12-26'));
    assert.doesNotMatch(`${text.title}\n${text.detail}`, HAN, provider);
    assert.match(text.detail, /is free/iu);
    assert.match(text.detail, /deleted with it|deleted/iu);
  }
});
