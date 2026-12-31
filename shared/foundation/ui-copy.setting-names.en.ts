/**
 * English for the names of the settings and values a dialog of the agent channel shows (2026-12-26; shared/safety/agent-channel-catalog.json has the
 * Chinese ones): “Claude asks to set X to: Y”. Names the control window already had in English are not repeated. A value whose word means something else
 * on a button (关闭 is “Close” there) has its own entry with 〔设置值〕 (uiCopyIn in ui-language.ts).
 */
import { EARLY_FEATURES } from './early-features';
import { ENGLISH_SETTING_CARDS_UI_COPY } from './ui-copy.setting-cards.en';

/** The features still on trial carry their own English (early-features.ts): their names, what the user notices, and the choices made of them. */
const earlyFeatureCopy = (): Record<string, string> => Object.fromEntries(EARLY_FEATURES.flatMap(({ name, notice }) => [
  [name.zh, name.en], [notice.zh, notice.en], [`打开「${name.zh}」`, `on: “${name.en}”`], [`关掉「${name.zh}」`, `off: “${name.en}”`]]));

export const ENGLISH_SETTING_NAMES_UI_COPY: Readonly<Record<string, string>> = {
  ...ENGLISH_SETTING_CARDS_UI_COPY, // what only the chat card says; a name given below wins
  ...earlyFeatureCopy(),
  '打开〔设置值〕': 'On', '关闭〔设置值〕': 'Off', '关〔设置值〕': 'Off', '中〔设置值〕': 'Medium', '照常〔设置值〕': 'As usual', '未知〔设置值〕': 'unknown',
  '开着〔设置值〕': 'on', '关着〔设置值〕': 'off',
  '{0}天': '{0} day(s)', '{0}美元': '${0}', '{0}% 头宽': '{0}% of her head’s width',
  '这台电脑用不了': 'Not available on this computer', '已下载': 'Downloaded', '还没下载': 'Not downloaded yet', '没在通话': 'Not in a call', '正在通话': 'In a call',
  // the character and her voice
  '当前角色更真实的情绪': 'Realer emotions for the current character', '更真实': 'Realer',
  '当前角色的「她的一天」': '“Her day” for the current character', '让她写自己的一天': 'Let her write her own day', '不写': 'Not written',
  '新角色的默认声音（语音服务商）': 'Default voice for new characters (voice provider)', '百炼（按次付费）': 'Bailian (paid per use)', 'Drama 3（Fish Audio，按字节付费）': 'Drama 3 (Fish Audio, paid by the byte)',
  'Drama 3 每月上限': 'Drama 3 monthly limit', '系统声音语速': 'System voice speed', '她声音的语速': 'Speed of her voice', '心情影响系统语音': 'Mood affects the system voice',
  '和她通话（麦克风一直听）': 'Call with her (the microphone keeps listening)', '开始通话（麦克风一直听）': 'Start the call (the microphone keeps listening)',
  '打开（haiku 帮她定停在哪）': 'On (haiku helps decide where she pauses)', '关闭（照原来的节奏）': 'Off (her pace as before)',
  '打开（你一停顿她就先想）': 'On (she starts thinking as soon as you pause)', '打开（她可以等你回答）': 'On (she may wait for your answer)',
  '回收站保留天数': 'Days the recycle bin keeps things',
  // the window and the app
  '穿透': 'Click through', '不穿透': 'Do not click through', 'English（英文）': 'English', '简体中文〔设置值〕': 'Simplified Chinese', '浅色': 'Light', '深色': 'Dark',
  '一直跟着跳': 'Always dance along', '她自己决定': 'Up to her', '其他地区（只写当地的紧急电话）': 'Elsewhere (only your local emergency number)',
  'Opus（默认，最细、最占用量）': 'Opus (default, the finest and the most quota)', 'Sonnet（适中）': 'Sonnet (in between)', 'Haiku（快、省）': 'Haiku (fast, the least quota)',
  // what she sees and thinks by herself
  '打开（她会看画面找话题）': 'On (she looks at the picture for topics)', '认图': 'Recognise pictures', '不认图': 'Do not recognise pictures',
  '打开（haiku 帮她再想一想）': 'On (haiku thinks it over for her)', '打开（她知道你是不是在忙）': 'On (she knows whether you are busy)', '关闭（不读；只在麦克风或摄像头开着时锁屏那一刻读一次）': 'Off (not read, except once if the screen locks while the microphone or the camera is on)',
  '打开（只有位置）': 'On (places only)', '打开（新的反应方式）': 'On (the new way of reacting)', '关闭（照原来的规则）': 'Off (by the old rules)',
  '打开（她想看时自己看一眼）': 'On (she takes a look when she wants to)', '关闭（她不自己起意看你）': 'Off (she does not look at you of her own accord)',
  // how she stands and moves
  '实验功能': 'Experimental features', '关闭（默认）': 'Off (default)', '打开（默认）': 'On (default)', '关闭（以前的站法）': 'Off (how she stood before)', '少': 'A little', '多': 'A lot',
  '软软的（总开关）': 'Softness (main switch)', '软软的：整体手感': 'Softness: overall feel', '写实': 'Realistic', '卡通': 'Cartoon',
  '软软的：捏脸': 'Softness: pinching her cheek', '软软的：捏脸拉得多远': 'Softness: how far her cheek pulls', '软软的：捏脸回弹快慢': 'Softness: how fast her cheek springs back',
  '软软的：鼓脸': 'Softness: puffing her cheeks', '软软的：鼓脸鼓多大': 'Softness: how big her cheeks puff',
  '软软的：拉身体和衣服': 'Softness: pulling her body and clothes', '软软的：拉身体跟手多远': 'Softness: how far her body follows your hand', '软软的：拉身体回弹快慢': 'Softness: how fast her body springs back',
  '软软的：头和身体的肉感': 'Softness: flesh on her head and body', '软软的：肉感多少': 'Softness: how much flesh', '软软的：呼吸看得见多少': 'Softness: how much her breath shows',
  '软软的：贴到屏幕': 'Softness: pressed to the screen', '软软的：贴到屏幕再靠近多少': 'Softness: how much nearer to the screen',
  '软软的：眼睛更活': 'Softness: livelier eyes', '软软的：眼睛更活多少': 'Softness: how lively her eyes are',
  '软软的：头发晃一晃': 'Softness: hair sway', '软软的：头发晃多少': 'Softness: how much her hair sways', '软软的：头发晃回来快慢': 'Softness: how fast her hair swings back',
  '全屏里她出来的位置': 'Where she comes out in full screen', '把她现在站的位置设为默认': 'Make where she stands now the default', '不设默认位置（出来时站在上次的地方）': 'No default place (she comes out where she last stood)',
  // her own time
  '她自己的时间的额度': 'Quota for her own time', '小（每周约 5 封信）': 'Small (about 5 letters a week)', '中（每周约 30 封信）': 'Medium (about 30 letters a week)', '大（每周约 150 封信）': 'Large (about 150 letters a week)',
};
