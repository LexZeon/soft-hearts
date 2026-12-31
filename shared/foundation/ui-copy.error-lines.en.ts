/**
 * English for lines an English window still showed in Chinese (2026-12-27, T-2041): the tray's tooltip, the save box, the windows-places part, entering
 * full screen, and what importing a card, saving a memory, a profile line or an avatar can fail with. Spread into ui-copy.english-left.en.ts.
 */
export const ENGLISH_ERROR_LINES_UI_COPY: Readonly<Record<string, string>> = {
  'soft hearts · 摄像头感知开启中（画面只在本机处理）': 'soft hearts · Camera sensing is on (the picture is worked on this computer only)',
  '存下来': 'Save', '她给你的图.png': 'A picture for you.png', '点心.jpg': 'Snack.jpg',
  '窗口在哪': 'Where your windows are',
  'soft hearts 启动失败': 'soft hearts couldn’t start',
  // entering full screen
  '页面没能打开。': 'The page couldn’t open.', '她没能出现。': 'She couldn’t appear on screen.', '窗口在她出现前关掉了。': 'The window closed before she appeared.',
  '打开她的窗口': 'opening her window', '读模型文件': 'reading the model file', '整理模型': 'preparing the model', '读动作': 'loading motion', '读贴图': 'loading textures', '第一次画她': 'drawing her for the first time',
  '等了 {cap} 秒，她的窗口还没开始加载（电脑可能太忙了）。': 'After {cap} seconds her window still hadn’t started loading (the computer may be busy).',
  '她的窗口 {first} 秒里没有开始加载（电脑可能太忙了）。': 'Her window didn’t start loading within {first} seconds (the computer may be busy).',
  '等了 {cap} 秒她还没出现，停在「{step}」（{at}）。': 'She still hadn’t appeared after {cap} seconds. Last step: {step} ({at}).',
  '等了 {cap} 秒她还没出现，停在「{step}」。': 'She still hadn’t appeared after {cap} seconds. Last step: {step}.',
  '她卡在「{step}」（{at}），{quiet} 秒没有进展（模型没有加载完）。': 'She got stuck {step} ({at}): no progress for {quiet} seconds. The model didn’t finish loading.',
  '她卡在「{step}」，{quiet} 秒没有进展（模型没有加载完）。': 'She got stuck {step}: no progress for {quiet} seconds. The model didn’t finish loading.',
  // importing a character card
  '角色卡文件无法读取。': 'The character card file can’t be read.', '角色卡文件超过 1 MB。': 'This character card is over 1 MB. Choose a smaller file.',
  '角色卡 JSON 格式不正确。': 'This character card isn’t valid JSON.', '角色卡 JSON 无法解析。': 'This character card isn’t valid JSON.',
  '导入角色卡必须是 1 MB 以内的 JSON 文字。': 'A character card to import must be JSON text of 1 MB or less.',
  '旧文字卡包含未支持字段；路径、连接、权限和运行数据不能导入。': 'This old text card has fields that aren’t supported; paths, connections, permissions and running data can’t be imported.',
  '角色卡文件包含未知字段或私人运行数据。': 'This character card has unknown fields or private running data.',
  '不支持此角色卡格式或版本。': 'This character card format or version isn’t supported.',
  'version 2 角色卡需要完整的 version 1 心情模板。': 'A version 2 character card needs a complete version 1 mood template.',
  'Tavern 文件包含未知字段。': 'The Tavern file has unknown fields.', '只支持 Tavern V2 JSON 文字卡。': 'Only Tavern V2 text cards in JSON format are supported.',
  '角色卡包含未支持字段；不能导入路径、连接、权限或私人状态。': 'This character card has fields that aren’t supported; paths, connections, permissions and private state can’t be imported.',
  '数值角色卡需要完整的 version 1 心情模板。': 'A numeric character card needs a complete version 1 mood template.',
  'version 3 角色卡缺少反应细调模板。': 'This version 3 character card is missing its reaction tuning template.',
  '反应细调导出需要当前应用生成的 version 2 基础卡。': 'Exporting reaction tuning needs a version 2 base card made by this app.',
  // saving a memory, a profile line, an avatar
  '记忆查询格式不正确。': 'That is too long or can’t be used: a title takes up to 80 characters, a tag up to 40.',
  '记忆编辑只允许标题、标签和分类。': 'Only a memory’s title, tags and category can be edited.', '记忆标题不能为空。': 'Enter a title for this memory.',
  '记忆标签需要 1～10 个。': 'Enter 1 to 10 tags.', '记忆标签不能为空。': 'A tag can’t be empty.', '记忆分类不正确。': 'That memory category isn’t valid.',
  '用户画像未能保存，请重新读取后重试。': 'Couldn’t save your profile. Reopen it and try again.',
  '角色或模型已经换了，头像没有保存。': 'The character or model changed. The avatar wasn’t saved.',
  '这张角色卡没有关联现在的模型，头像没有保存。': 'Link this card to the current model before saving the avatar.',
  '没有导入：这张卡带有扩展（extensions），当前只支持基础文字。': 'Not imported: this card has extensions (extensions), and only basic text is supported for now.',
  '没有导入：这是 V3 角色卡（chara_card_v3），当前只支持 Tavern V2 JSON 文字卡。': 'Not imported: this is a V3 card (chara_card_v3), and only Tavern V2 text cards in JSON are supported for now.',
  '没有导入：现在只支持基础文字，还不支持{0}。': 'Not imported: only basic text is supported for now, not {0}.',
  '{0}最多 {1} 字，这张有 {2} 字。': '{0} can have at most {1} characters; this one has {2}.',
  '角色卡的{0}必须是文字。': '{0} on a character card must be text.', '角色卡的{0}里有不能用的字符。': '{0} on this card has a character that can’t be used.',
  '角色卡组合后的人设超过 {0} 字，请缩短文字。': 'This card’s persona is over {0} characters put together. Shorten its text.', '最多保存 {0} 张角色卡。': 'Up to {0} character cards can be saved.',
  '名字': 'Name', '描述': 'Description', '系统提示词': 'System prompt',
  '世界书': 'a lorebook', '昵称': 'a nickname', '多语言作者备注': 'creator notes in several languages', '群聊开场白': 'group greetings', '创建日期': 'a creation date', '修改日期': 'a modification date',
  '这些内容没有用上：{0}。': 'These parts of the file are not used: {0}.', '作者备注': 'creator notes', '备用开场白': 'alternate greetings', '历史后指令': 'post-history instructions',
  '对着的那位刚才换了，这句还没发出去。再发一次，就说给现在这位。': 'The one you were talking to has just changed, so this line has not gone out. Send it again to say it to the one who is here now.',
};
