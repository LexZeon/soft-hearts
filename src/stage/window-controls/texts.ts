// I-259: the words the new small-window interface adds (the controls that already existed keep the words and English they had in
// shared/foundation/ui-copy.en.ts). Importing this file registers them; the registry imports it, so a control cannot exist without them.
import { registerUiMessages } from '../../../shared/foundation/ui-language';

registerUiMessages({
  en: {
    '她能感知什么': 'What she can sense',
    '更多': 'More',
    '更多：窗口、镜头、设置等不常用的': 'More: window, camera view, settings and the things you use less',
    '拖动': 'Move',
    '屏幕': 'Screen',
    '窗口大小': 'Window size',
    '画像': 'Profile',
    '开发者': 'Developer',
    '收起这排按钮': 'Hide these buttons',
    '收起这排按钮：感知条、说话栏和面板都收起，只剩她；共享、朗读、通话都不停，点她一下回来':
      'Hide these buttons: the sense strip, the talk bar and the panels go away and only she stays; sharing, reading aloud and a call go on. Click her to bring them back.',
    '通话开着，麦克风在听：点一下把按钮拿回来': 'A call is open and the microphone is listening: click to bring the buttons back',
    '通话开着，点一下拿回按钮': 'A call is open: click to bring the buttons back',
    '{0}：开着': '{0}: on',
    '在这里和她说话': 'Talk to her here',
    '和她说话…': 'Talk to her…',
    '让她停下来': 'Make her stop',
    '说话…': 'Talk…',
    '在接通…': 'Connecting…',
    '接通…': 'Joining…',
    '喇叭还没醒，再等一下…': 'Waiting for the speaker…',
    '喇叭还没醒…': 'Speaker asleep…',
    '等喇叭…': 'Speaker…',
    '等麦克风…': 'Mic…',
    '等待…': 'Wait…',
    '在听…': 'Listening…',
    '她在说话': 'She is talking',
    '说话中…': 'Talking…',
  },
  'zh-CN': {},
});

/** The shorter wordings of the talk box's words for a narrow window (bottom-bar.ts, BarTexts.shorter), longest first; the full ones are in the wiring. */
export const SHORTER_BAR_WORDS = Object.freeze({
  base: ['说话…'],
  first: ['和她说话…', '说话…'],
  waiting: ['在接通…', '接通…'],
  speaker: ['喇叭还没醒，再等一下…', '喇叭还没醒…', '等喇叭…'],
  listening: ['在听…'],
  her: ['她在说话', '说话中…'],
} as const);
