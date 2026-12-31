/**
 * Lines the English interface still showed in Chinese on 2026-12-22 (docs/claude/2026-12-22-control-window-leftovers.md): what the main process
 * or a data file writes and the window showed as it came, a few memory labels, and the voice and blush lines. Authored copy only.
 */
import { ENGLISH_ERROR_LINES_UI_COPY } from './ui-copy.error-lines.en';

export const ENGLISH_LEFT_UI_COPY: Readonly<Record<string, string>> = {
  ...ENGLISH_ERROR_LINES_UI_COPY,
  // motion packs' licence notes (shared/actions/motion-catalog.json)
  "BVH→VMD：为 Gene 重定向，裁去 T-pose，转为 30 FPS，固定根位移并平滑循环接缝。英文命名与 tags 由 soft hearts 添加。": "BVH→VMD: retargeted to Gene, T-pose trimmed, converted to 30 FPS, root position fixed and loop seams smoothed. English names and tags added by soft hearts.",
  "BVH→VMD：截取会话片段并重定向 Gene 上半身，保留站姿下肢、固定根位移、转为 30 FPS 并平滑接缝。添加英文命名与 tags。": "BVH→VMD: conversation clips cut and retargeted to Gene’s upper body, standing lower body kept, root position fixed, converted to 30 FPS and seams smoothed. English names and tags added.",
  "BVH→VMD：从 FSB 的合格生成手势中截取两段并重定向 Gene 上半身，转为 30 FPS、固定根位移并平滑接缝。": "BVH→VMD: two clips cut from FSB’s accepted generated gestures and retargeted to Gene’s upper body, converted to 30 FPS, root position fixed and seams smoothed.",
  "Split Dance 原始 VMD 内容未改写，仅使用英文文件名、分类与 tags。": "The original Split Dance VMD is unchanged; only the English file name, category and tags are used.",
  "无改动：VMD 字节就是 Codex 交来的原样（T-211 第 1–7 批，2026-11-04；指一指和鼓掌换成第 9 批的修订版，2026-11-05；鼓腮、撅嘴、眨一只眼、吐舌头是第 6、7 批只有脸部形态的四个，2026-11-05 随 T-215 的“短暂独占”收进来）。英文命名与 tags 由 soft hearts 添加。": "Unchanged: the VMD bytes are exactly as Codex delivered them (T-211 batches 1–7, 2026-11-04; point and clap replaced by the batch 9 revisions, 2026-11-05; puffed cheeks, pout, wink and tongue are the four face-only items of batches 6 and 7, taken in on 2026-11-05 with T-215’s “brief exclusive”). English names and tags added by soft hearts.",
  // body physics and blush
  '模型没有可验证的 MMD 刚体与关节结构': 'The model has no MMD rigid bodies and joints that can be verified',
  '模型缺少带权重和有效锚点连接的头发物理结构': 'The model has no weighted, properly anchored hair physics structure',
  '模型缺少带权重和有效锚点连接的胸部物理结构': 'The model has no weighted, properly anchored chest physics structure',
  // the line is cut at every ； before it is looked up
  '主眼几何校准': 'Calibrated from the main eye geometry', '偏移单位仍为原眼骨距': 'offsets are still in units of the original eye-bone spacing',
  '眼骨参考': 'Eye bones as reference', '未确认可信主眼几何，可手动校准': 'no trustworthy main eye geometry, you can calibrate by hand',
  '嘴点按下脸表面比例估算，可校准': 'Mouth point estimated from the lower face’s proportions, can be calibrated',
  '嘴点按眼距估算，可校准': 'Mouth point estimated from the eye spacing, can be calibrated',
  '已用嘴骨参考': 'Mouth bone used as reference',
  '嘴点取自模型档案（口型 morph 的实际位置）': 'Mouth point from the model profile (where the mouth morphs really are)',
  '已确认脸部材质，使用局部双颊贴色': 'Face material confirmed; colour is applied to the two cheeks only',
  '按双颊附近顶点确认同一局部皮肤材质，使用保守贴色': 'Same skin material confirmed from the vertices near both cheeks; conservative colouring',
  '实际遮挡与大角度表现仍需模型实测': 'Occlusion and large angles still need a try on the model',
  // what the main process says about the character cards (shown by the control window's notice)
  'Gene 预装卡安装未完成；现有角色保持，来源文件与已保存内容已保留，下次启动重试。': 'The preinstalled card was not fully installed. Your characters are as they were, the source file and what was saved are kept, and it is tried again at the next start.',
  '角色卡已达上限，Gene 预装卡暂未添加；现有角色保持。': 'You have the most character cards allowed, so the preinstalled card was not added. Your characters are as they were.',
  'Gene 预装卡已保存，来源登记尚未完成；保留当前角色，下次启动重试登记。': 'The preinstalled card is saved but its source record is not finished. Your current character stays; it is recorded at the next start.',
  '角色卡已导入，反应细调尚未保存；请在这张新卡上重试保存细调，勿重复导入。': 'The card was imported but its reaction settings were not saved. Save them again on the new card; do not import it twice.',
  '角色卡已删除，旧反应细调暂未清理；该编号已停用，不会影响其他角色。': 'The card was deleted; its old reaction settings are not cleared yet. Its number is retired and affects no other character.',
  '人设已经更新；反应细调没能一起更新，可以在「心情与反应」里再调。': 'The persona is updated; the reaction settings could not be. You can adjust them under “Mood and reactions”.',
  '角色已启用，但关联模型不可用，暂时保留当前模型。': 'The character is active, but its model cannot be used, so the current model stays for now.',
  '最多保存 {count} 张角色卡；请先删除一张，再给这个模型建角色卡。': 'You can keep {count} character cards at most. Delete one, then make a card for this model.',
  '这张角色卡已经不再关联这个模型，请重新载入模型。': 'This card is no longer linked to this model. Load the model again.',
  '这张角色卡已经关联了别的模型，请重新载入模型。': 'This card is already linked to another model. Load the model again.',
  '换某个角色自己的声音': 'Change one character’s own voice', '删除角色卡（进回收站）': 'Delete a character card (to the recycle bin)',
  // voice
  '当前角色是中文：系统朗读会用「{0}」': 'This character is Chinese: system speech will use “{0}”',
  '当前角色是中文：系统朗读会用系统默认中文声音': 'This character is Chinese: system speech will use the default Chinese system voice',
  '当前角色是英文：系统朗读会用英文声音「{0}」': 'This character is English: system speech will use the English voice “{0}”',
  '当前角色是英文：没找到英文系统声音，会用系统默认声音': 'This character is English: no English system voice found, the default system voice is used',
  '二十出头的女生，声音亮亮的，有点软，语速不快，笑起来会轻轻拖一点尾音。': 'A young woman in her early twenties, a bright and slightly soft voice, not fast, trailing off a little when she laughs.',
  // tasks
  '默认关闭。打开后，桌宠可以把任务交给你本机的 {0}，只在你选定的文件夹里操作。': 'Off by default. When on, your companion can hand tasks to the {0} on this computer, working only in the folder you choose.',
  '没有找到 {0}。请先安装官方 {0} 并在终端运行 claude 登录。': '{0} was not found. Install the official {0} and run claude in a terminal to sign in.',
  '还没有选择文件夹。请先选择一个文件夹，{0} 只能在这个文件夹里操作。': 'No folder chosen yet. Choose a folder first; {0} can only work inside it.',
  '读文件自动放行；改文件和运行命令每次都会先问你；不能联网，不能碰文件夹以外的位置。': 'Reading files is allowed; changing files and running commands ask you every time; no network, nothing outside the folder.',
  // Claude Code link
  '三方互通或内部通道关着，不会自动接上你的 {0}。': 'The three-way link or the internal channel is off, so your {0} is not connected by itself.',
  '正在检查你的 {0}…': 'Checking your {0}…',
  '这是测试用的配置目录，不会自动接上你的 {0}。': 'This is a test profile folder, so your {0} is not connected by itself.',
  '没找到你的 {0}。装好并登录后重新打开 soft hearts，或者复制下面的命令自己运行一次。': 'Your {0} was not found. Install it, sign in and reopen soft hearts, or copy the command below and run it once yourself.',
  '已接上你的 {0}（{1}）。': 'Connected to your {0} ({1}).',
  '已接上你的 {0}：刚把 {1} 加了进去，新开的 {0} 会话里就能用。': 'Connected to your {0}: {1} was just added and works in new {0} sessions.',
  '你的 {0} 里现在没有 {1}（以前自动接上过，可能是你移除了），所以没有再加。需要时点「重新接上」。': 'Your {0} no longer has {1} (it was connected before; you may have removed it), so it was not added again. Click “Reconnect” when you want it.',
  '没能自动接上你的 {0}（{1}）。可以复制下面的命令自己运行一次。': 'Could not connect your {0} ({1}). You can copy the command below and run it once yourself.',
  '没有在时限内结束': 'did not finish in time', '退出码 {0}': 'exit code {0}', '未知错误': 'unknown error',
  '已接上你的 {0}：{1} 原来指向别的版本，刚改成了这个版本，新开的 {0} 会话里就能用。': 'Connected to your {0}: {1} pointed at another version and now points at this one; it works in new {0} sessions.',
  '已接上你的 {0}：{1} 刚改成了这个版本；多出来的临时登记 {2} 没能删掉，下次打开 soft hearts 会再清理。': 'Connected to your {0}: {1} now points at this version; the extra temporary entry {2} could not be removed and will be cleared next time soft hearts opens.',
  '你的 {0} 里的 {1} 指向的不是这个版本。没有它是自动登记的记录，所以没有改；要改成这个版本，点「重新接上」。': 'The {1} in your {0} does not point at this version. There is no record that it was added automatically, so it was not changed; click “Reconnect” to point it here.',
  '你的 {0} 里有 {1}，但没能读出它指向哪个程序，没有核对是不是这个版本。用不了时点「重新接上」。': 'Your {0} has {1}, but which program it points at could not be read, so the version was not checked. If it does not work, click “Reconnect”.',
  '没能把 {0} 改成这个版本（{1}）。原来的登记没动，原来的程序还在时照样能用；可以点「重新接上」再试。': 'Could not point {0} at this version ({1}). The old entry is untouched and works while the old program is there; click “Reconnect” to retry.',
  '{0} 暂时没能改好（{2}），现在先用临时名字 {1} 接着这个版本。下次打开 soft hearts 会自动改回 {0}，也可以点「重新接上」。': '{0} could not be changed yet ({2}); the temporary name {1} points at this version for now. soft hearts will change {0} back next time it opens, or click “Reconnect”.',
  '没能确认 {0} 改好了没有（{1}）。下次打开 soft hearts 会自动再检查一次；用不了时点「重新接上」。': 'Could not confirm that {0} was changed ({1}). soft hearts checks again next time it opens; if it does not work, click “Reconnect”.',
  '没能在配置目录里记下改动进度，为了不弄丢登记，这次没有改 {0}。可以点「重新接上」再试。': 'The progress could not be written to the profile folder, so {0} was left as it is to keep the entry safe. Click “Reconnect” to retry.',
  '你的 {0} 里的 {1} 指向的不是这个版本；要用来过渡的名字 {2} 已经被占用（不是自动加的），所以没有改。': 'The {1} in your {0} does not point at this version; the name {2} needed for the change is taken (not added automatically), so nothing was changed.',
  '你的 {0} 里的 {1} 指向另一个配置目录里的 soft hearts，不是这个配置自动登记的，所以没有改；要改成这个版本，点「重新接上」。': 'The {1} in your {0} points at a soft hearts of another profile folder and was not added by this one, so it was not changed; click “Reconnect” to point it here.',
  '没能把 {0} 改成这个版本（{2}），原来的 {0} 没动；现在先用临时名字 {1} 接着这个版本。下次打开 soft hearts 会再试，也可以点「重新接上」。': 'Could not point {0} at this version ({2}); the old {0} is untouched and the temporary name {1} points here for now. soft hearts retries next time it opens, or click “Reconnect”.',
  '{0} 刚被别的登记占用了（不是这个配置自动登记的），没有动它；现在先用临时名字 {1} 接着这个版本。要改回 {0}，点「重新接上」。': '{0} was just taken by another entry (not added by this profile) and was left alone; the temporary name {1} points at this version for now. To get {0} back, click “Reconnect”.',
  '临时名字 {0} 指向这个版本，先留着它，这期间照样能用。': 'The temporary name {0} points at this version and is kept for now; it works meanwhile.',
  '临时名字 {0} 没能读出来': 'the temporary name {0} could not be read',
  '以前改到一半留下的临时名字 {0} 先留着。': 'The temporary name {0} left from an unfinished change is kept for now.',
  // why she spoke first, and the memory list
  '角色主动': 'Companion-initiated', '主动 · {0}': 'Initiated · {0}', '三人同框': 'Three on stage', '同框 · {0}': 'On stage · {0}', '喂食：{0}': 'Feeding: {0}',
  '开场问候': 'Opening greeting', '自己想说的': 'Something she wanted to say', '提醒': 'Reminder', '外部音频资料': 'Outside audio',
  '刚看了一眼摄像头': 'Just glanced through the camera', '刚看了一眼屏幕': 'Just glanced at the screen', '刚听了一下电脑声音': 'Just listened to the computer',
  '摄像头没开': 'Camera is off', '屏幕共享没开': 'Screen sharing is off', '一起听没开': 'Listening together is off',
  '一起看的屏幕共享断了': 'The screen share stopped', '在台上接了话': 'Chimed in on stage',
  // developer panel: what the inner loop decided, and Unbound
  '不做': 'Nothing', '小动作': 'Small gesture', '说一句': 'Say something', '换件事做': 'Switch activity', '邀请玩猜拳': 'Invite to rock-paper-scissors',
  '已显示': 'Shown', '未能显示': 'Not shown', '回答不合格': 'Unusable answer', '被打断': 'Interrupted', '调用失败': 'Call failed',
  'Unbound（试验）': 'Unbound (trial)',
  '她离开桌宠小窗，站进屏幕后面的世界：离得远就小，凑近就大；拉“她离屏幕”她会走过去。点不到她的地方，鼠标照常点到下面的窗口。只在开发者模式下可用；关掉这里、关掉开发者模式或退出应用，都会回到普通桌宠。':
    'She leaves her small window and stands in the world behind the screen: small when far away, large when near. Move “Her distance from the screen” and she walks there. Where she is not, clicks reach the window underneath as usual. Only in developer mode; turning this or developer mode off, or quitting, brings back the small window.',
  '对比 A / B': 'Compare A / B',
  '先存两套，来回切着看（只在这个窗口里，保存、恢复原样都不影响；换模型或关了窗口就没了）。':
    'Store two sets and switch between them (only in this window; saving and clearing do not touch them; they are gone when the model changes or the window closes).',
  '普通模式': 'Normal mode', '正在进入…': 'Entering…', '已进入 Unbound': 'In Unbound', ' 进入 Unbound': ' Enter Unbound',
  '她离屏幕 ': 'Her distance from the screen ', ' 米': ' m', '你离屏幕 ': 'Your distance from the screen ', ' 厘米': ' cm', '走路速度 ': 'Walking speed ', ' 米/秒': ' m/s',
  '步长 ': 'Step length ', '站姿 ': 'Stance ', '双脚': 'Both feet', '左脚单脚站': 'On the left foot', '右脚单脚站': 'On the right foot', ' 地面网格和数字': ' Floor grid and numbers',
  '她自己的生活（第 4 步）': 'Her own life (step 4)', '快进她的一天': 'Fast-forward her day', '停止快进': 'Stop fast-forward',
  // the physics lab's own buttons for saving and clearing what is stored for a model (the rest of the lab is left in Chinese)
  '保存为这个模型的设置': 'Save for this model', '存在本机，按模型内容区分；桌宠和 Unbound 用它。不进模型文件，不进角色卡。': 'Stored on this computer, matched to the model’s content; the companion window and Unbound use it. It goes into neither the model file nor a character card.',
  '恢复原样': 'Clear saved tuning', '删掉这个模型保存的调参，桌宠回到没有调参台时的样子': 'Delete the tuning saved for this model; she goes back to how she was without the lab',
  '调参数据不对，没有保存。': 'The tuning values are not valid; nothing was saved.', '已保存为这个模型的设置：桌宠和 Unbound 现在用这套。': 'Saved for this model: the companion window and Unbound use it now.',
  '没有保存：{0}': 'Not saved: {0}', '已恢复原样：桌宠回到模型原来的物理。': 'Saved tuning cleared: she is back to the model’s own physics.',
  '这个模型本来就没有保存的调参。': 'There was no saved tuning for this model.', '没有恢复：{0}': 'Not cleared: {0}',
};
