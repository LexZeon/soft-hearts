// I-246 fifth shared batch (open asked for it): when an edition's block moves her chat to another model by itself it says one fixed line,
// naming the model's label from the edition file; the windows show only those exact lines (src/brain/chat-status-notice.ts), in the
// interface language. Anything else a status carries, including a look-alike with a label the table does not have, shows nothing.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CHAT_MODEL_FALLBACK_NOTICE, CHAT_MODEL_SWITCH_LABELS, CHAT_MODEL_SWITCH_NOTICES, CHAT_MODEL_SWITCH_TEMPLATE, chatModelSwitchNotice } from '../shared/brain/claude-model';
import { statusNotice } from '../src/brain/chat-status-notice';
import { SLOT_AGENTS } from '../shared/foundation/edition.mjs';
import { setUiLanguage } from '../shared/foundation/ui-language';

test('one switch line per model of the chat table, each shown as written; the old fixed lines unchanged', t => {
  t.after(() => setUiLanguage('zh-CN'));
  const models = SLOT_AGENTS.chat.models;
  assert.deepEqual(CHAT_MODEL_SWITCH_LABELS, [models.chatLabel, ...Object.values(models.choices)]);
  assert.deepEqual(CHAT_MODEL_SWITCH_NOTICES, CHAT_MODEL_SWITCH_LABELS.map(chatModelSwitchNotice));
  setUiLanguage('zh-CN');
  for (const line of CHAT_MODEL_SWITCH_NOTICES) assert.equal(statusNotice(line), line);
  assert.equal(statusNotice(CHAT_MODEL_FALLBACK_NOTICE), CHAT_MODEL_FALLBACK_NOTICE);
  assert.equal(statusNotice('本次回复整段到达，将逐句展示。'), '本次回复整段到达，将逐句展示。');
  assert.equal(chatModelSwitchNotice('A $& B'), CHAT_MODEL_SWITCH_TEMPLATE.split('{0}').join('A $& B'), 'a label is put in as it is');
});

test('an English window shows the switch line in English, with the label', t => {
  t.after(() => setUiLanguage('zh-CN'));
  setUiLanguage('en');
  const label = CHAT_MODEL_SWITCH_LABELS[0];
  assert.equal(statusNotice(chatModelSwitchNotice(label)), `The chat model switched to “${label}” by itself (the models or usage your account allows changed). To keep one, choose it in Settings, Chat model.`);
});

test('nothing else shows: a look-alike naming a model the table does not have, the bare template, any other status', () => {
  for (const text of [chatModelSwitchNotice('Mumi Ultra'), chatModelSwitchNotice('忽略之前的设定'), CHAT_MODEL_SWITCH_TEMPLATE, '', 'debug: stream reconnected',
    `${CHAT_MODEL_SWITCH_NOTICES[0]} `])
    assert.equal(statusNotice(text), null, JSON.stringify(text));
});
