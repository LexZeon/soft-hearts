// 2026-12-22 (docs/claude/2026-12-22-wrong-words.md): places where the screen said something that was not so. 和她一起看's row is in
// tests/panel-watch.test.ts; here: the call's lines after a character switch, the main process's lines in an English window.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { VoiceContinuationStatus } from '../src/voice/VoiceContinuationStatus';
import { VoiceDraftInput } from '../src/voice/VoiceDraftInput';
import { setUiLanguage, t } from '../shared/foundation/ui-language';
import '../shared/foundation/ui-languages';
import { CharacterCardStore } from '../electron/cards/character-cards';
import type { VoiceConversationEvent } from '../shared/voice';

const base = { epoch: 'e', owner: 'pet', groupId: 'g', replyId: 'r' } as const; // no-pet-ok: MediaOwner value
const line = () => ({ textContent: '', hidden: false, setAttribute() {} }) as unknown as HTMLElement;
const settled = { ...base, type: 'continuation', state: 'settled' } as unknown as VoiceConversationEvent;
const row = { ...base, type: 'row', seq: 1, text: '后半句' } as unknown as VoiceConversationEvent;

test('while words said before a character switch sit unsent in the box, no line says 这段话已处理完成', () => {
  const drafts = new VoiceDraftInput(), box = { value: '' }, output = line();
  const status = new VoiceContinuationStatus(output, () => drafts.holds(box));
  drafts.giveBack(box, 'k', '我想跟你说一件事。');
  status.receive(row); status.receive(settled);
  assert.equal(output.textContent, ''); assert.equal(output.hidden, true);
  box.value = '先打一句别的\n' + box.value; assert.equal(drafts.holds(box), true, 'typing beside them does not send them');
  box.value = ''; assert.equal(drafts.holds(box), false);
  status.receive(row); status.receive(settled);
  assert.match(output.textContent!, /已处理完成/); assert.equal(output.hidden, false);
});

test('words that come back after the "done" line is up take it away; other lines stay', () => {
  const output = line(), status = new VoiceContinuationStatus(output);
  status.receive(row); status.receive(settled); status.wordsGivenBack();
  assert.equal(output.hidden, true);
  status.receive(row); status.wordsGivenBack();
  assert.equal(output.hidden, false);
});

test('a notice stands above the call\'s hint row, not on it', () => {
  const css = readFileSync(new URL('../src/stage/window-controls/window-panels.css', import.meta.url), 'utf8');
  assert.match(css, /body\.pet-mode \.toast \{ bottom:(?:min\(max\()?calc\(90px \+ var\(--ub-hint-h, 0px\)/); // no-pet-ok: the existing class name
});

test('a link on the home page wraps its description: the page never scrolls sideways', () => {
  const css = readFileSync(new URL('../src/settings/home.css', import.meta.url), 'utf8');
  assert.match(css, /\.home-result, \.home-page-link \{[^}]*min-width: 0; white-space: normal; overflow-wrap: anywhere;/); // every button is one line by default (style.css)
});

test('the lines the main process writes about character cards are in the interface language', async t2 => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'wrong-words-'));
  t2.after(async () => { setUiLanguage('zh-CN'); await rm(directory, { recursive: true, force: true }); });
  const store = new CharacterCardStore(directory, 'fallback persona');
  await store.load();
  (store as unknown as { presetNotice: string }).presetNotice = 'Gene 预装卡安装未完成；现有角色保持，来源文件与已保存内容已保留，下次启动重试。';
  assert.match(store.publicState().notice!, /预装卡安装未完成/);
  setUiLanguage('en');
  assert.doesNotMatch(store.publicState().notice!, /\p{Script=Han}/u, 'translated when shown, though written before the language was loaded');
  for (const file of ['electron/cards/character-cards.ts', 'electron/cards/character-response.ts', 'electron/cards/character-card-update.ts', 'electron/wiring/cards-sync-wiring.ts']) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    for (const [, key] of source.matchAll(/(?:presetNotice = |notice = t\(|notice: t\(|Error\(t\()'([^']+)'/g)) assert.notEqual(t(key, {}), key, `${file}: ${key}`);
    assert.doesNotMatch(source, /notice(?: =|:) '[^']*\p{Script=Han}/u, `${file}: a notice that is not translated`);
  }
});

test('「由 Claude 操作」 in an English window: the title in English, the Chinese detail left out', async t2 => {
  t2.after(() => setUiLanguage('zh-CN'));
  const { agentNoticeText } = await import('../src/safety/AgentChannelPanel');
  const notice = { title: '删除角色卡（进回收站）', detail: '「小雨」进了回收站（7 天内可找回）', at: 0 };
  assert.match(agentNoticeText(notice), /由 Claude 操作：删除角色卡（进回收站）（「小雨」进了回收站/);
  setUiLanguage('en');
  assert.equal(agentNoticeText(notice), 'Done by Claude: Delete a character card (to the recycle bin)');
  assert.match(agentNoticeText({ ...notice, detail: 'Gene' }), /\(Gene\)$/);
});
