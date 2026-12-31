// I-162 step 2: English copy for 「她的声音」 (the character page), the renamed 「新角色的默认声音」, the update-from-file tick and the notice's link.
// Authored application copy only; never run private content through this catalog.
export const ENGLISH_CHARACTER_VOICE_UI_COPY: Readonly<Record<string, string>> = {
  '这次朗读继续用她自己的乐器声；按现在的额度，下一次朗读先用卡上的声音（编号 {0}），补写成功后才用这个模型绑定的声音（编号 {1}）。': 'This reading carries on in her instrument voice. With the current limit, the next reading uses the card voice first (id {0}); the voice bound to this model (id {1}) only after the pending save succeeds.',
  '这次朗读继续用她自己的乐器声；按现在的额度，下一次朗读会用这个模型绑定的声音（编号 {0}）。': 'This reading carries on in her instrument voice. With the current limit, the next reading will use the voice bound to this model (id {0}).',
  '这次朗读继续用卡上的声音（编号 {0}）；本月额度已经用完，下一次朗读会改用她自己的乐器声；额度回来且补写成功后才用这个模型绑定的声音（编号 {1}）。': 'This reading carries on in the card voice (id {0}). This month\'s limit is used up, so the next reading switches to her instrument voice; the voice bound to this model (id {1}) only once the limit is back and the pending save has succeeded.',
  '这次朗读继续用这个模型绑定的声音（编号 {0}）；本月额度已经用完，下一次朗读会改用她自己的乐器声。': 'This reading carries on in the voice bound to this model (id {0}). This month\'s limit is used up, so the next reading switches to her instrument voice.',
  '现在读她的不是 Drama 3 的声音；补写成功后会用这个模型绑定的声音（编号 {0}），但本月额度用完了，到时会先用她自己的乐器声；额度回来后才用它。': 'The voice reading her now is not a Drama 3 voice. Once the pending save succeeds she will use the voice bound to this model (id {0}), but this month\'s limit is used up, so she will use her instrument voice first; the bound voice only once the limit is back.',
  '这次朗读继续用开始时的声音（编号 {0}）；本月额度已经用完，下一次朗读会改用她自己的乐器声。': 'This reading carries on in the voice it started in (id {0}). This month\'s limit is used up, so the next reading switches to her instrument voice.',
  '这次朗读继续用开始时的声音（编号 {0}）；下一次朗读先用卡上的声音（编号 {1}），补写成功后才用这个模型绑定的声音（编号 {2}）。': 'This reading carries on in the voice it started in (id {0}). The next reading uses the card voice first (id {1}); the voice bound to this model (id {2}) only after the pending save succeeds.',
  '这次朗读继续用开始时的声音（编号 {0}）；下一次朗读会用这个模型绑定的声音（编号 {1}）。': 'This reading carries on in the voice it started in (id {0}). The next reading will use the voice bound to this model (id {1}).',
  '她的声音': 'Her voice',
  '这张卡自己的声音：服务商、那家的声音、语速和音调，还有一段「声音描述」。换了人，她的声音不会跟着变；没有自己声音的卡，用「新角色的默认声音」。':
    "This card's own voice: the provider, that provider's voice, pace and pitch, and a voice description. Switching characters does not change her voice; a card without a voice of her own uses the default voice for new characters.",
  '系统声音（免费）': 'System voice (free)',
  '百炼（需要自己的 Key）': 'Bailian (needs your own key)',
  'Drama 3（Fish Audio，付费）': 'Drama 3 (Fish Audio, paid)',
  'Drama 3 的声音编号（reference_id）；不填就不用 Drama 3': "Drama 3 voice id (reference_id); leave empty and Drama 3 is not used",
  '现在用的是这个模型绑定的声音（编号 {0}），卡上没填。这里留空保存，不会清掉它。': 'The voice bound to this model is in use now (id {0}); the card has none. Saving with this box empty does not remove it.',
  '这个模型绑定的声音（编号 {0}）本月额度用完了，现在先用她自己的乐器声；下个月或调高上限后会回到它。': 'The voice bound to this model (id {0}) has used up this month\'s limit, so her own instrument voice speaks for now; it comes back next month or once you raise the limit.',
  '不填就继续用这个模型绑定的声音': 'Leave empty to keep using the voice bound to this model',
  '这个模型绑定的声音（编号 {0}）本月额度用完了，现在先用她自己的乐器声；额度回来后先按卡上现有的声音读，补写成功后才用它。': 'The voice bound to this model (id {0}) has used up this month\'s limit, so her own instrument voice speaks for now; once the limit is back the voice on her card plays first, and the bound voice only after the pending write lands.',
  '补写成功后会用这个模型绑定的声音（编号 {0}）；现在还在用卡上的声音（编号 {1}）。': 'Once the pending write lands, the voice bound to this model (id {0}) will be used; for now the card’s own voice (id {1}) still plays.',
  '补写成功后会用这个模型绑定的声音（编号 {0}）；现在还没有用 Drama 3 的声音。': 'Once the pending write lands, the voice bound to this model (id {0}) will be used; no Drama 3 voice plays for now.',
  '不填，补写成功后用这个模型绑定的声音': 'Leave empty: the voice bound to this model is used once the pending write lands',
  '例如：{0}': 'For example: {0}',
  '服务商': 'Provider',
  '声音': 'Voice',
  '声音编号': 'Voice id',
  '语速': 'Pace',
  '音调（只有系统声音能调）': 'Pitch (only the system voice can change it)',
  '声音描述（兼容提示词）': 'Voice description (compatibility prompt)',
  '写她的性别、年纪感、音色、语速、笑起来的样子。她用的服务商没有现成的声音时，会按这段话挑最接近的；百炼会把它当作说话风格。Drama 3 不用这段话（它会把长段描述念出来），Drama 3 的表演提示在朗读设置里另写一句短的。字怎么念写在下面的「读法」里。已知是另一个性别的声音不会被用上。':
    "Describe her gender, age feel, timbre, pace and how she laughs. When her provider has no ready voice for her, the closest one is picked from this; Bailian takes it as her speaking style. Drama 3 does not use it (it reads a long description aloud): Drama 3's acting style is a separate short line in the read-aloud settings. How a word is read goes in Reading below. A voice known to be of the other gender is never used.",
  '这里只存选择，不会读出任何声音，也不会花钱；Key 在「百炼语音」「Drama 3 语音」里填，不在角色卡里，也不会导出。':
    'This only stores a choice: nothing is read aloud and nothing is spent. Keys are filled in under "Bailian voice" and "Drama 3 voice", not in the character card, and are never exported.',
  '百炼是云端朗读：朗读的文字会发给你自己的百炼账号。只选它不会花钱，也不会马上读；要读之前需要先在「百炼语音」填好连接和 Key。':
    'Bailian reads in the cloud: the text is sent to your own Bailian account. Choosing it spends nothing and starts nothing; before it can read, fill in the connection and key under "Bailian voice".',
  'Drama 3 是付费云端朗读，按字节收费，朗读的文字会发给 Fish Audio。只选它不会花钱，也不会马上读；要读之前需要先填好 Key，试听和每月上限照旧。':
    'Drama 3 is a paid cloud voice, charged by the byte; the text is sent to Fish Audio. Choosing it spends nothing and starts nothing; fill in the key first. Previews and the monthly limit work as before.',
  '系统声音是免费的，读的文字不会离开这台电脑。': 'The system voice is free and the text never leaves this computer.',
  'Drama 3 的 Key 还没有填：先用别的声音读（你可以在「Drama 3 语音」里填）。': 'The Drama 3 key is not filled in yet, so another voice reads for now (you can fill it in under "Drama 3 voice").',
  '百炼的连接和 Key 还没有填：先用别的声音读（你可以在「百炼语音」里填）。': 'The Bailian connection and key are not filled in yet, so another voice reads for now (you can fill them in under "Bailian voice").',
  '去填 Drama 3 的 Key': 'Go fill in the Drama 3 key',
  '去填百炼的 Key': 'Go fill in the Bailian key',
  '按声音描述自动挑': 'Pick by the voice description',
  '女声': 'female', '男声': 'male',
  '她现在的声音（列表里没有）': 'Her current voice (not in the list)',
  '保存她的声音': 'Save her voice',
  '恢复成新角色的默认声音': 'Back to the default voice for new characters',
  '试听她现在的声音': 'Preview her current voice',
  '只能试听正在使用的角色；先换成她': 'Only the character in use can be previewed; switch to her first',
  '先保存，再试听': 'Save first, then preview',
  '她现在用「新角色的默认声音」。': 'She now uses the default voice for new characters.',
  '她的声音已保存。': 'Her voice is saved.',
  // The renamed global choice and its note
  '去她的声音设置': 'Go to her voice settings',
  '新角色的默认声音': 'Default voice for new characters',
  '这里选的是新建角色（和还没有自己声音的角色）用的声音服务商；已有角色各用自己卡上的声音，改这里不会让她们的声音变。每个角色自己的声音在「角色」页的「她的声音」里设。':
    "This is the voice provider that new characters (and characters without a voice of their own) use. Existing characters use the voice on their own card, so changing this does not change theirs. Each character's own voice is set under \"Her voice\" on the Characters page.",
  '（点这里去她的声音设置）': '(click here to go to her voice settings)',
  // Updating a card from a file
  '也换成文件里的声音（{0}）；不勾就保留她现在的声音。': "Also switch to the file's voice ({0}); leave this unticked to keep her current voice.",
  '系统声音': 'System voice', '百炼': 'Bailian', '指定的声音': 'a chosen voice',
  '声音：换成文件里的。': 'Voice: replaced with the file\'s.',
  '声音：文件里带了另一个声音；默认保留她现在的（在角色页更新时可以勾选「也换成文件里的声音」）。': "Voice: the file carries another voice; hers stays by default (when updating on the Characters page you can tick \"also switch to the file's voice\").",
  // I-164 reading map
  '读法': 'Reading',
  '她说的字不变，只改声音读的字：名字怎么读、口癖（切、啧）怎么出声。左边是显示的字，右边是读的字；留空的一行不会保存。只有一个字的会在单独出现时才读，所以「关切」里的切不受影响。':
    'What she says on screen stays as it is; only what the voice reads changes: how a name is read, how a tic (like a click of the tongue) sounds. Left is the shown text, right is what is read; an empty row is not saved. A single character is read this way only when it stands alone, so the same character inside a longer word is not affected.',
  '加一条读法': 'Add a reading', '试听读法': 'Hear the readings', '删掉': 'Remove', '显示的字': 'Shown text', '读的字': 'Read as', '用在哪个声音': 'Used for which voice',
  '所有声音': 'Every voice', '只在单独出现时读': 'Only when it stands alone',
  // Codex T-1771 (src/cards/card-voice-set-aside.ts): a voice chosen in the settings that her card did not take up after all, told once.
  '之前没写进「{0}」角色卡的声音没有补上：她的角色卡后来被改过。': 'A voice chosen for "{0}" that never reached her card was not written: her card was changed since.',
  '你在声音设置里给「{0}」选的声音，当时没能写进她的角色卡。那之后她角色卡上的声音被别的操作改过（比如用角色卡文件更新过她），所以没有补写，她保持角色卡现在的声音。想用那个声音，在声音设置或她的角色页里再选一次就好。':
    'The voice you chose for "{0}" in the voice settings could not be written to her character card at the time. Since then the voice on her card was changed another way (for example by updating her from a card file), so it was not written now, and she keeps the voice her card has. To use that voice, choose it again in the voice settings or on her character page.',
  '之前没写进「{0}」角色卡的声音没有补上：没法确认它还是你最后的选择。': 'A voice chosen for "{0}" that never reached her card was not written: there is no way to tell it is still your latest choice.',
  '这条没写进「{0}」角色卡的声音记录是旧版本留下的，里面没有能证明它还是你最后一次选择的信息，所以没有补写，她保持角色卡现在的声音。想用那个声音，在声音设置或她的角色页里再选一次就好。':
    'This record of a voice that never reached the card of "{0}" was left by an older version and holds nothing that proves it is still your latest choice, so it was not written, and she keeps the voice her card has. To use that voice, choose it again in the voice settings or on her character page.',
  '这次朗读继续用系统声音；': 'This reading carries on in the system voice; ',
  '这次朗读继续用百炼的声音；': 'This reading carries on in the Bailian voice; ',
  '这次朗读继续用她自己的乐器声；': 'This reading carries on in her instrument voice; ',
  '本月额度已经用完，下一次朗读会改用她自己的乐器声。': 'this month\'s limit is used up, so the next reading switches to her instrument voice.',
  '下一次朗读先用卡上的声音（编号 {0}），补写成功后才用这个模型绑定的声音（编号 {1}）。': 'the next reading uses the card voice first (id {0}); the voice bound to this model (id {1}) only after the pending save succeeds.',
  '下一次朗读会用这个模型绑定的声音（编号 {0}）。': 'the next reading will use the voice bound to this model (id {0}).',
  '{0}（还有 {1} 条，见详情）': '{0} ({1} more in the details)',
  // 2026-12-22: taking the model's bound voice off, and back.
  '解除这个模型绑定的声音': 'Remove the voice bound to this model',
  '解除后，她改用{0}读。': 'After removing it, her voice is: {0}.',
  '这个声音记在另一个模型上，解除后换回那个模型也不会再用。': ' This voice is stored on another model; once removed it is not used when you switch back to that model either.',
  '已解除这个模型绑定的声音，现在用{0}读她。': 'The voice bound to this model is removed. Her voice now: {0}.',
  '百炼的声音': 'Bailian voice', 'Drama 3 的声音': 'Drama 3 voice',
  // 关掉不等于删掉 (docs/claude/2026-12-25-kept-voice-sticker-models.md)
  '她以前的声音留下的短句已经到上限了：这个声音的短句先不做（也不花钱）。到角色页「她的声音」可以清掉旧的。': 'The short sounds kept from her earlier voices have reached the limit, so none are made for this voice (nothing is charged). Clear the old ones under “Her voice” on the character page.',
  '清掉这些旧短句': 'Clear the old short sounds',
  '通话里用过的声音做好的短句还留着：{0} 套，约 {1} MB。换回那个声音，做好的直接用，不用再做。': 'Short sounds made for voices you used in calls are still here: {0} sets, about {1} MB. Switch back and what is already made is used as it is.',
  '清掉以前的声音留下的 {0} 套短句？现在用的声音不动。清掉找不回来；付费声音的以后换回去要重新做，会再花钱。': 'Clear {0} sets of short sounds left by earlier voices? The current voice is not touched. This cannot be undone; a paid voice you switch back to has to make them again and is charged again.',
  '只能整理正在使用的角色的声音。': 'Only the voice of the character in use can be cleared.',
};
