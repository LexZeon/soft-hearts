/** Fixed application copy for "chat is not available" (shared/brain/chat-availability.ts, src/brain/ChatAvailabilityNotice.ts). */
export const ENGLISH_OUTAGE_UI_COPY: Readonly<Record<string, string>> = {
  // Her generic sentences, used until a line in her own voice has been prepared for the active card.
  '我好像认不出自己的登录了……可以去设置里帮我看一眼吗？': 'I think I lost my sign-in... could you check the settings for me?',
  '我今天说得有点多，要先歇一会儿啦。': 'I have talked a lot today. I need to rest for a little while.',
  '好像连不上网了……等网络好了，我再陪你说话。': 'It looks like we are offline... I will talk with you again once the network is back.',
  '网络好像被什么拦住了，连不上安全的连接……可以去设置里看看说明吗？': 'Something seems to be blocking the secure connection... could you check the guide in the settings?',
  '我现在没办法好好思考……可以去设置里帮我看一眼吗？': 'I cannot think properly right now... could you check the settings for me?',
  '我有点转不过来了，让我缓一小会儿，好吗？': 'It is a bit too much at once. Give me a moment, okay?',
  '刚才好像出了点小问题，没能回答你……再试一次好吗？': 'Something went a little wrong just now and I could not answer... shall we try again?',
  '我回来啦。': 'I am back.',
  // The control window's status.
  '需要处理': 'Needs attention',
  '正在重试……': 'Trying again...',
  '查看 Claude Code 安装与登录说明': 'Claude Code install and sign-in guide',
  '打开系统网络设置': 'Open network settings',
  '查看公司代理和证书的说明': 'Proxy and certificate guide',
  '已经恢复，可以继续聊天了。': 'Chat is back. You can keep talking.',
  '还是不行，上面是最新的原因。': 'Still not working. The latest reason is above.',
  'Claude Code 的登录过期了': 'The Claude Code sign-in has expired',
  '需要重新登录一次：看一下说明，在终端运行 claude 完成登录，然后点「重试」。': 'Sign in once more: read the guide, run claude in a terminal to sign in, then press Try again.',
  // I-246 shared pieces: the same two hints on another edition, with its own command (shared/brain/chat-availability.ts).
  '需要重新登录一次：看一下说明，在终端运行 {0} 完成登录，然后点「重试」。': 'Sign in once more: read the guide, run {0} in a terminal to sign in, then press Try again.',
  '请安装 {1}，并在终端运行一次 {0} 登录，然后点「重试」。': 'Install {1} and sign in once by running {0} in a terminal, then press Try again.',
  // I-246 deep: an edition whose program has a direct agent with a key as the fallback says where it is (chat-availability.ts withKeyFallback).
  '也可以在设置的「聊天连接」里改用 {0} 的 API 密钥直连。': ' You can also switch to the direct {0} API key under Settings > Chat connection.',
  // I-246 fifth batch: an edition's block moved her chat to another model by itself (shared/brain/claude-model.ts CHAT_MODEL_SWITCH_TEMPLATE).
  '聊天模型自动换成了「{0}」（你的账号能用的模型或用量有变化）。想固定一个，在设置的「聊天模型」里选。': 'The chat model switched to “{0}” by itself (the models or usage your account allows changed). To keep one, choose it in Settings, Chat model.',
  'Claude 的使用额度暂时用完了':'Your Claude usage allowance is used up for now',
  '没有读到恢复时间，额度刷新后点「重试」就行。': 'No reset time was reported. Press Try again after your allowance refreshes.',
  '连不上 Claude，网络可能断开了': 'Cannot reach Claude. The network may be down.',
  '网络恢复后点「重试」。': 'Press Try again once the network is back.',
  '网络是通的，但安全连接被拦住了（常见于公司代理或杀毒软件的网络扫描）': 'The network is up, but the secure connection is being blocked (common with a company proxy or antivirus traffic scanning).',
  '这不是断网，重试多半没用。看一下说明里“公司代理和证书”一节，让网络管理员或安全软件放行后，再点「重试」。': 'This is not an outage, so retrying will most likely not help. Read the guide section on proxies and certificates, have your network administrator or security software allow the connection, then press Try again.',
  '找不到 Claude Code': 'Claude Code cannot be found',
  '请安装官方 Claude Code，并在终端运行一次 claude 登录（Claude 桌面应用自带的那一份不能单独用），然后点「重试」。': 'Install the official Claude Code and sign in once by running claude in a terminal (the copy inside the Claude desktop app cannot be used on its own), then press Try again.',
  'Claude 现在有点忙（请求太密或服务繁忙）': 'Claude is busy right now (too many requests or a busy service)',
  '过一小会儿再点「重试」。': 'Press Try again in a little while.',
  '这次没能得到 Claude 的回复，原因没认出来': 'No reply came back from Claude, and the reason was not recognised',
  '可以点「重试」。如果一直这样，打开开发者模式可以看到详情。': 'Press Try again. If this keeps happening, turn on developer mode to see the details.',
  '预计 {0} 恢复。': 'Expected back around {0}.',
  '已经过了预计的恢复时间，可以点「重试」。': 'The expected time has passed. You can press Try again.',
  '明天 {0}': 'tomorrow {0}',
};
