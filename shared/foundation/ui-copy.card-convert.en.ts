/**
 * English for the popup that asks before a character is converted to the other language (2026-12-26): electron/cards/character-convert/tools.ts, with
 * its lines from shared/cards/character-convert.ts and service.ts. Names, nicknames and proper nouns are the user's own and go in as they are.
 */
export const ENGLISH_CARD_CONVERT_UI_COPY: Readonly<Record<string, string>> = {
  '把「{0}」转成{1}？': 'Convert “{0}” to the {1}?', '英文版': 'English version', '中文版': 'Chinese version', '英文': 'English',
  '不转换': 'Don’t convert', '开始转换': 'Start converting',
  '会新建一个角色「{0}」，原来的「{1}」一个字都不动，之后两边各过各的、记忆不同步。': 'A new character “{0}” is made. Not a word of the original “{1}” changes. From then on each lives on her own, and their memories are not synced.',
  '带过去（翻译后复制一次）：': 'Carried over (translated and copied once):', '不带：': 'Not carried over:',
  '带过去的设置：': 'Settings carried over:', '不带、保持关着的设置：': 'Settings not carried over, which stay off:', '声音：{0}': 'Voice: {0}',
  '转换前先备份；中途取消或出错，不会留下半个角色。': 'A backup is made first. If you cancel or something fails, no half-made character is left behind.',
  // names
  '她在新卡上的名字': 'Her name on the new card', '你叫她的昵称': 'Your nickname for her', '她叫你的昵称': 'Her nickname for you',
  '她的记忆里常出现的称呼或名字': 'A form of address or name often found in her memories', '角色设定里的专有名词（组织、头衔、地名）': 'A proper noun in her setting (organisation, title, place)',
  '你补的': 'added by you', 'Claude 在人设里找到的': 'found by Claude in the persona', 'Claude 在记忆里找到的': 'found by Claude in her memories', '另外补的': 'added',
  '{0}（{1}）：{2}': '{0} ({1}): {2}',
  '「{0}」不是专有名词，按普通词翻译': '“{0}” is not a proper noun, translated as an ordinary word', '「{0}」不是称呼，忽略': '“{0}” is not a form of address, ignored',
  '「{0}」先不带，以后在聊天里起': '“{0}” is left for now, to be chosen in chat later', '保留「{0}」': 'keep “{0}”', '「{0}」换成「{1}」': '“{0}” becomes “{1}”',
  '「{0}」先不带，这些写法也一起拿掉（模型看不到）：{1}': '“{0}” is left for now, and these spellings are taken out with it (the model does not see them): {1}',
  '她叫你的称呼这次先不带：新卡上她会再自然地问你一次想让她怎么叫你': 'What she calls you is left out this time: on the new card she asks you once more, in her own way, what you would like to be called',
  // what is carried
  '人设：按意思翻成{0}（不逐字，不用原作台词），之后跑一遍导入自查': 'Persona: put into {0} by meaning (not word for word, no lines from the original work), then run through the import check',
  '聊天笔记（她整理的聊天要点）：{0} 条，翻成{1}': 'Chat notes (the key points she keeps): {0}, into {1}',
  '聊天笔记（她整理的聊天要点）：{0} 条（共 {1} 条，带最近的 {0} 条），翻成{2}': 'Chat notes (the key points she keeps): {0} (the latest {0} of {1}), into {2}',
  '你的画像：{0} 条，翻成{1}': 'Your profile: {0} entries, into {1}',
  '最近 {0} 天的日记：{1} 天（含只属于你们的梗 {2} 个），翻成{3}': 'Her diary of the last {0} days: {1} days (with {2} jokes that are only yours), into {3}',
  '她写的每周、每月回顾：最近的 {0} 段，翻成{1}': 'Her weekly and monthly look-backs: the latest {0}, into {1}',
  '认识的天数和熟悉度：{0} 天，原样带过去': 'Days known and closeness: {0} days, carried over as they are',
  '认识的天数和熟悉度：{0} 天（{1} 认识），原样带过去': 'Days known and closeness: {0} days (since {1}), carried over as they are',
  '模型：和原来一样': 'Model: the same as before',
  // what is not
  '原始聊天记录（太长，翻译太费额度）': 'The original chat history (too long, translating it would use too much of your quota)',
  '心情数值（新角色从自己的基线开始）': 'Mood values (the new character starts from her own baseline)',
  '按心情反应细调、她的反应倾向、贴图和动作细调（新卡用默认的，可以在角色页再调）': 'Fine-tuning by mood, her reaction tendencies, stickers and motion tuning (the new card uses the defaults; adjust them on the character page)',
  '“更真实的情绪”开关（要你在新卡上自己同意一次）': 'The “Realer emotions” switch (you agree to it yourself on the new card)',
  '她的声音、卡里声明的里程碑和物件（新卡上要重新选、重新声明）': 'Her voice, and the milestones and objects declared in the card (choose and declare them again on the new card)',
  '你说过的带时间的打算（用户画像里的“她记得的事”）': 'Plans with a time that you told her (“What she remembers” under “About you”)',
  // her settings
  '「允许记录」：原来开着，新卡也开着——这是所有角色共用的一个开关（跟着你最后一次的选择），转换不改它': '“Profile recording”: on before and on for the new card. All characters share this one switch (it follows your last choice), and converting does not change it',
  '「允许记录」：这是所有角色共用的一个开关（跟着你最后一次的选择），现在关着，新卡也关着。带过去的画像和日记在打开之前不会被用到；想用要在用户画像里自己打开': '“Profile recording”: all characters share this one switch (it follows your last choice). It is off now, so it is off for the new card. The profile and diary carried over are not used until it is on; turn it on yourself under “About you”',
  '「允许记录」：原来开着，新卡也开着{0}（带过去的画像和日记要靠它才会被用到，她也才会继续写新的日记）': '“Profile recording”: on before and on for the new card{0} (the profile and diary carried over are used only with it, and only then does she go on writing her diary)',
  '「允许记录」：原来就关着，新卡也关着{0}。带过去的画像和日记在打开之前不会被用到，也不会写新的日记；想用要在用户画像里自己打开': '“Profile recording”: off before and off for the new card{0}. Until it is on, the profile and diary carried over are not used and no new diary is written; turn it on yourself under “About you”',
  '（按带过去的那份画像：当前连接没有画像，用的是之前用过的另一个连接的）': ' (going by the profile carried over: this connection has none, so the one from another connection used before is taken)',
  '“更真实的情绪”、屏幕、摄像头、麦克风、付费朗读等授权：不带，要你在新卡上或全局设置里自己同意': 'Permissions such as “Realer emotions”, screen, camera, microphone and paid reading: not carried over, you agree to them yourself on the new card or in the global settings',
  '“更真实的情绪”、屏幕、摄像头、麦克风等授权：不带，要你在新卡上或全局设置里自己同意': 'Permissions such as “Realer emotions”, screen, camera and microphone: not carried over, you agree to them yourself on the new card or in the global settings',
  // her voice, and what it all costs
  '百炼的风格文字': 'Bailian’s style text', 'Drama 3 的表演提示': 'Drama 3’s acting notes',
  '她没有自己的朗读设置：新卡用全局的声音（系统声音会自动选这种语言的）': 'she has no reading settings of her own, so the new card uses the global voice (the system voice picks one of that language by itself)',
  '同一个模型的朗读设置带过去，{0}按新语言改写': 'the reading settings of the same model are carried over, with {0} rewritten for the new language',
  '同一个模型的朗读设置带过去，她没有风格文字或表演提示，没有要改写的': 'the reading settings of the same model are carried over; she has no style text or acting notes, so there is nothing to rewrite',
  'Drama 3 的声音编号不带（那是原来语言的声音），新卡先用 Drama 3 全局的声音，之后可以在朗读设置里给新卡换': 'the Drama 3 voice ID is not carried over (it is a voice of the old language), so the new card starts with the global Drama 3 voice, and you can change it in the reading settings later',
  '密钥和每月上限都不碰': 'keys and the monthly limit are not touched',
  '新角色的默认声音现在是百炼，新卡会跟着用它：换到她以后，用百炼每读一句都会用你的百炼账号计费；不想花钱，可以在「角色」页「她的声音」里给新卡换成免费的声音。': 'The default voice for new characters is Bailian now, and the new card follows it: once you switch to her, every line read with Bailian is charged to your Bailian account. If you would rather not pay, give the new card a free voice under “Her voice” on the “Characters” page.',
  '新角色的默认声音现在是 Drama 3，新卡会跟着用它：换到她以后，用 Drama 3 每读一句都会用你的 Fish Audio 账号计费；不想花钱，可以在「角色」页「她的声音」里给新卡换成免费的声音。': 'The default voice for new characters is Drama 3 now, and the new card follows it: once you switch to her, every line read with Drama 3 is charged to your Fish Audio account. If you would rather not pay, give the new card a free voice under “Her voice” on the “Characters” page.',
  '会用你自己的 {0}（{1}，思考强度{2}）：一共 {3} 次调用（人设 1 次、记忆 {4} 次）；哪一次翻得不合格会重问一次，每次多 1 次，最多一共 {5} 次。算在你的套餐额度里，不另外花钱。大约要几分钟，可以随时取消。': 'It uses your own {0} ({1}, {2} effort): {3} calls in all (1 for the persona, {4} for the memories). A call whose translation is not good enough is asked once more, one extra each time, {5} at most. This counts towards your plan and costs nothing extra. It takes a few minutes, and you can cancel at any time.',
  '会用你自己的 {0}（{1}，思考强度{2}）：一共 {3} 次调用（人设 1 次）；哪一次翻得不合格会重问一次，每次多 1 次，最多一共 {5} 次。算在你的套餐额度里，不另外花钱。大约要几分钟，可以随时取消。': 'It uses your own {0} ({1}, {2} effort): {3} calls in all (1 for the persona). A call whose translation is not good enough is asked once more, one extra each time, {5} at most. This counts towards your plan and costs nothing extra. It takes a few minutes, and you can cancel at any time.',
};
