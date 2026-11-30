/** 体验记录: the journal's English for each model turn's usage (I-246 step 4, shared/brain/turn-usage-journal.ts) and a chat model that changed by itself. Authored copy only. */
export const ENGLISH_JOURNAL_USAGE_UI_COPY: Readonly<Record<string, string>> = {
  '她的一轮聊天用了多少（只记数字）': 'What one turn of her chat used (numbers only)',
  '一次小调用用了多少（只记数字）': 'What one small call used (numbers only)',
  '不知道（这一轮没有正常结束，或对方没报）': 'not known (the turn did not finish normally, or nothing was reported)',
  '输入 {0} · 输出 {1} · 写缓存 {2} · 读缓存 {3}': 'input {0} · output {1} · cache written {2} · cache read {3}',
  ' · 约 {0} 美元': ' · about {0} US dollars',
  // I-246 third batch: her chat model changed by itself (shared/brain/model-switch-journal.ts).
  '聊天型号自己换了（只记型号名和原因）': 'Her chat model changed by itself (model names and the reason only)',
  '{0}：{1} → {2}（{3}）': '{0}: {1} → {2} ({3})',
  '账号用不了原来的型号': 'the account cannot use the model it had',
  '原来的型号用量到了上限': 'the model it had reached its usage limit',
  '原来的型号问得太频繁': 'the model it had was asked too often',
  '原来的型号又能用了，换回来': 'the model it had works again, back to it',
};
