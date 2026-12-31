/**
 * English for what only the chat settings card says (2026-12-27, docs/claude/2026-12-27-keys-english.md): its receipts, the number presets and the sense
 * cards. The names of settings and values come from the dictionaries that already had them. Spread first in ui-copy.setting-names.en.ts.
 */
import { ASSISTANT_NAME } from './assistant-name';
import { CAMERA_LOCK_SHORT_ENGLISH, CAMERA_LOCK_SHORT } from './camera-lock-text';

const OFF = 'To turn it off, press the switch on her window, or tell her.';
const OFF_ZH = '想关的时候点桌宠上的开关，或者跟她说。';
const FACE_OFF = 'To turn it off, use “Voice and senses → Recognizing you” in the control window, or tell her.';
const POSE_ZH = '打开摄像头的「姿势识别」：识别你在不在、朝向、坐着还是站着、动作幅度、挥手、点头摇头、画面里有几个人，以及你在画面里的位置、离屏幕大概多远和身体各个点的坐标；画面和坐标只在这台电脑上算，不保存、不上传；认出来的结果会用一句话告诉她，跟着聊天发出去（比如你挥手了、旁边还有别人；她问你时你点头或摇头，会当成你的回答发出去）；体验记录开着时，也会在这台电脑上记一个词。';

export const ENGLISH_SETTING_CARDS_UI_COPY: Readonly<Record<string, string>> = {
  // receipts
  '没有正好 {0} 这一档，取最近的 {1}。': 'There is no step at exactly {0}; the nearest is {1}.',
  '这张卡片已过期，设置没有改。': 'This card has expired. Nothing was changed.',
  '已取消，设置没有改。': 'Cancelled. Nothing was changed.',
  '请在弹出的确认框里决定。': 'Decide in the confirmation box that has opened.',
  '正在修改…': 'Changing it…', '正在切换…': 'Switching…', '操作失败。': 'It did not work.',
  '你没有在确认框里允许，设置没有改。': 'You did not allow it in the confirmation box. Nothing was changed.',
  '没有改成：{0}': 'Not changed: {0}', '没有切换：{0}': 'Not switched: {0}',
  '「{0}」本来就是 {1}，没有变化。': '“{0}” was already set to {1}. Nothing changed.',
  '「{0}」本来就是{1}，没有变化。': '“{0}” was already like that ({1}). Nothing changed.',
  '由 {0} 操作：已把「{1}」改为 {2}。随时可以在设置里改回。': 'Done by {0}: “{1}” is now {2}. You can change it back in settings at any time.',
  '由 {0} 操作：已开始下载本机语音识别，进度在设置「声音与感知 → 语音输入」里。下好以后跟她说“打开语音输入”就行。': 'Done by {0}: the on-device speech recognition is downloading; progress is in settings under “Voice and senses → Voice input”. When it is done, just tell her to turn voice input on.',
  '由 {0} 操作：已打开语音输入（麦克风）。想关的时候跟她说，或者在设置里关。': 'Done by {0}: voice input (the microphone) is on. To turn it off, tell her or use settings.',
  '由 {0} 操作：通话开始了，直接说话就行（不用按 T）。想挂的时候点「挂断」，或者跟她说。': 'Done by {0}: the call has started, just talk (no need to press T). To end it, press “Hang up” or tell her.',
  '由 {0} 操作：已挂断。': 'Done by {0}: the call has ended.',
  '{0}、{1}': '{0}, {1}', '都开着': 'all on', '都关掉': 'turn them all off', '关掉麦克风': 'turn the microphone off', '别的程序的窗口在哪': 'where your other windows are', '不让她知道窗口在哪': 'stop her knowing where windows are',
  '另外，{0}还开着，这张卡不会关它。': 'Still on, and not turned off by this card: {0}.', '{0}{1}': '{0} {1}',
  '点了才会关；没点之前，这几样都还开着。': 'They turn off when you press; until then they are all still on.',
  '现在正在通话，关掉麦克风会挂断这通电话。': 'A call is on: turning the microphone off ends it.',
  '已关掉{0}。': 'Off now: {0}.', '{0}本来就已经关着。': 'Already off before: {0}.', '以后想开再跟她说，或者点桌宠上的开关。': 'To turn one on again, tell her or press the switch on her window.',
  '以后想开再跟她说，或者到控制窗口的「声音与感知 → {0}」里开。': 'To turn it on again, tell her or use “Voice and senses → {0}” in the control window.',
  '以后想开再跟她说，或者点桌宠上的开关；「{0}」在控制窗口的「声音与感知」里开。': 'To turn one on again, tell her or press the switch on her window; “{0}” is under “Voice and senses” in the control window.',
  '已{0}。以后想开再跟她说，或者到控制窗口的「声音与感知 → 认出是不是你」里开。': 'Done: {0}. To turn it on again, tell her or use “Voice and senses → Recognizing you” in the control window.',
  '没有关掉{0}，请到设置里关。': '{0} was not turned off. Please turn it off in settings.',
  '没有打开{0}：可能缺少需要的组件，桌宠上会有说明。': '{0} was not turned on: a component it needs may be missing. Her window says more.',
  '已{0}。以后想开再跟她说，或者点桌宠上的开关。': 'Done: {0}. To turn it on again, tell her or press the switch on her window.',
  '已打开{0}（{1}）。{2}': '{0} is on ({1}). {2}',
  [OFF_ZH]: OFF,
  '想关的时候在控制窗口的「声音与感知 → 认出是不是你」里关，或者跟她说。': FACE_OFF,
  // a switch the tap turns on with its own, and a change that shows later (electron/brain/she-hears/in-force.ts)
  '会一起打开「{0}」，它关着时这一项看不出、也听不出变化。': 'This also turns on “{0}”; while that is off, this makes no difference.',
  '会一起打开「{0}」和「{1}」，它们关着时这一项看不出变化。': 'This also turns on “{0}” and “{1}”; while they are off, this makes no difference.',
  '{0}的声音（{1}）语速': '{0}: speaking speed ({1} voice)',
  '会用「{0}」念，每念一句都用你的额度（付费）。': 'She reads with {0}; every line she reads is paid from your quota.',
  '{0}会用「{1}」念，每念一句都用你的额度（付费）。': '{0} reads with {1}; every line read is paid from your quota.',
  '选「{0}」的话：{1}': 'If you choose “{0}”: {1}',
  '现在改这一项看不出、也听不出变化了，设置没有改。': 'Changing this makes no difference any more as things are now. Nothing was changed.',
  '刚才有东西变了，上面写的已经更新，设置还没有改。要改就再点一次。': 'Something changed meanwhile. The card above is up to date now, and nothing was changed yet. Tap again if you still want it.',
  '刚才有东西变了，上面写的已经更新，「{0}」还没有改。要改就再点一次。': 'Something changed meanwhile. The card above is up to date now, and “{0}” was not changed yet. Tap again if you still want it.',
  '现在改这一项看不出、也听不出变化了，「{0}」没有改。': 'Changing this makes no difference any more as things are now. “{0}” was not changed.',
  '这张卡片已过期，「{0}」没有改。': 'This card has expired. “{0}” was not changed.', '已取消，「{0}」没有改。': 'Cancelled. “{0}” was not changed.',
  '你没有在确认框里允许，「{0}」没有改。': 'You did not allow it in the confirmation box. “{0}” was not changed.',
  '「{0}」刚才已经打开了，还开着。': '“{0}” was turned on by your tap and is still on.',
  '她在通话里的短句是按现在的语速做好的，换了以后通话时要重新做一次（付费）；现在这套留着，改回来还能用。': 'Her short sounds in calls were made at the present speed; after a change they are made once more during a call (paid). The present ones are kept and used again if you change back.',
  '她现在用的声音没有自己的语速，什么都没改。': 'The voice she uses now has no speed of its own; nothing was changed.',
  '设置里刚选的声音没有自己的语速，什么都没改。': 'The voice just picked in the settings has no speed of its own; nothing was changed.',
  '设置里刚选的付费声音还没写进她的角色卡，写进去就开始花钱，语速没有改。请在「角色」页「她的声音」里再选一次。': 'The paid voice just picked in the settings is not on her character card yet. Writing it would start to cost money, so the speed was not changed. Please pick the voice again on the Characters page, under “Her voice”.',
  '她的声音刚刚又改过，语速没有改，请再试一次。': 'Her voice was changed again just now, so the speed was not changed. Please try again.',
  '这个版本还不能这样改她声音的语速，可以在「角色」页「她的声音」里改。': 'This version cannot change the speed of her voice this way; you can change it on the Characters page, under “Her voice”.',
  '她声音的语速没有写进去，请在「角色」页「她的声音」里改。': 'The speed of her voice was not saved; please change it on the Characters page, under “Her voice”.',
  '下次打开应用时才换。': 'It changes the next time you open the app.',
  '她现在藏着，等她出来才看得到。': 'She is hidden now; you will see it once she is out.',
  // number presets
  '小声 30%': 'Quiet 30%', '适中 60%': 'Medium 60%', '默认 80%': 'Default 80%', '最大 100%': 'Maximum 100%',
  '不呼吸': 'No breathing', '轻 25%': 'Light 25%', '默认 50%': 'Default 50%', '明显 80%': 'Clear 80%',
  '不律动': 'No movement', '轻 30%': 'Light 30%', '正常 100%': 'Normal 100%', '慢一点 80%': 'A bit slower 80%', '快一点 130%': 'A bit faster 130%', '慢一点 85%': 'A bit slower 85%', '快一点 115%': 'A bit faster 115%',
  '很快 160%': 'Very fast 160%', '不影响': 'No effect', '最明显 100%': 'Strongest 100%',
  '卡通 30': 'Cartoon 30', '写实 7': 'Realistic 7', '软糯 14': 'Soft 14', '慢 15': 'Slow 15', '适中 50': 'Medium 50', '快 85': 'Fast 85', '大 6': 'Big 6',
  '小 2': 'Small 2', '适中 5': 'Medium 5', '卡通 12': 'Cartoon 12', '写实 6': 'Realistic 6', '软糯 9': 'Soft 9', '最多 100': 'Most 100', '轻 25': 'Light 25',
  '看不见 0': 'Invisible 0', '最多 8': 'Most 8', '轻 3': 'Light 3', '轻 30': 'Light 30', '适中 60': 'Medium 60',
  // the sense cards
  '姿势识别（只在本机）': 'Pose recognition (on this computer only)', '发图片给她看': 'Send her pictures', '关掉摄像头': 'turn the camera off',
  [`${POSE_ZH}${CAMERA_LOCK_SHORT}${OFF_ZH}`]: `Turns on the camera's pose recognition: whether you are there, which way you face, sitting or standing, how much you move, waving, nodding and shaking your head, how many people are in view, where you are in the picture, roughly how far from the screen, and the coordinates of points on your body. The picture and the coordinates are worked out on this computer only, not saved and not uploaded; what was recognised is told to her in one sentence that goes out with the chat (for example that you waved, or that someone else is beside you; a nod or a shake of the head when she asks you something is sent as your answer); with the experience log on, a word is also noted on this computer. ${CAMERA_LOCK_SHORT_ENGLISH} ${OFF}`,
  [`打开摄像头的「发图片」：聊天时会附一张你的小画面发给 ${ASSISTANT_NAME}，她能看到你。${CAMERA_LOCK_SHORT}${OFF_ZH}`]: `Turns on the camera's picture sending: a small picture of you goes to ${ASSISTANT_NAME} with what you say, so she can see you. ${CAMERA_LOCK_SHORT_ENGLISH} ${OFF}`,
  '关掉摄像头（「发图片」和「姿势识别」都关）。以后想开再跟她说，或者点桌宠上的开关。': 'Turns the camera off (both picture sending and pose recognition). To turn it on again, tell her or press the switch on her window.',
  '发图片开着': 'sending pictures', '姿势识别开着': 'pose recognition on', '发图片和姿势识别都开着': 'sending pictures and pose recognition both on',
  '打开屏幕共享': 'Turn screen sharing on', '关掉屏幕共享': 'turn screen sharing off',
  [`打开屏幕共享：她能看到你的屏幕，聊天时会把屏幕画面发给 ${ASSISTANT_NAME}。想关的时候点桌宠上的开关，或者跟她说。`]: `Turns on screen sharing: she can see your screen, and a picture of it goes to ${ASSISTANT_NAME} with what you say. ${OFF}`,
  '关掉屏幕共享，她就看不到你的屏幕了。': 'Turns screen sharing off; she can no longer see your screen.',
  '陪你听音乐': 'Listen to music with you', '陪你看视频': 'Watch videos with you', '关掉电脑声音': 'turn computer sound off',
  '打开「和她一起听」（陪听音乐）：她能听到电脑里正在放的声音。想关的时候点桌宠上的开关，或者跟她说。': `Turns on “Listen together” (music): she can hear what the computer is playing. ${OFF}`,
  '打开「和她一起听」（陪看视频）：她能听到电脑里正在放的声音，跟着你看的内容聊。想关的时候点桌宠上的开关，或者跟她说。': `Turns on “Listen together” (videos): she can hear what the computer is playing and talk about what you are watching. ${OFF}`,
  '关掉电脑声音（陪听音乐和陪看视频都关）。': 'Turns computer sound off (both music and videos).',
  '这是这次打开应用以来，改动之前的值。': 'What it was before it was changed since the app was opened.',
  '这次打开应用以来没有改过，这是出厂的值。': 'Not changed since the app was opened: what it comes with.',
  '陪听音乐开着': 'listening to music together', '陪看视频开着': 'watching videos together', '陪听音乐和陪看视频都开着': 'music and videos together',
  '打开认出是不是你': 'Turn on recognising whether it is you', '关掉认出是不是你': 'turn off recognising whether it is you',
  '打开后，摄像头开着时她会在这台电脑上看一眼是不是你；只记你自己的脸，存的是一串数字不是照片，只在这台电脑上加密保存。想关的时候在控制窗口的「声音与感知 → 认出是不是你」里关，或者跟她说。': `While the camera is on she checks on this computer whether it is you. Only your own face is remembered, as a list of numbers, not a photo, kept encrypted on this computer only. ${FACE_OFF}`,
  '关掉认出是不是你。已经记下的脸部数据还在，要删在控制窗口的「声音与感知 → 认出是不是你」里删。': 'Turns recognising off. The face data already saved stays; to delete it, use “Voice and senses → Recognizing you” in the control window.',
};
