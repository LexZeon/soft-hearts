// Where a mood change came from (体验记录's mood-event) and the fixed sentence for each. Split off journal-entries.ts for the 40 KB limit.

/** Where a mood change came from. The free-text reason of the event never goes further than `moodEventSource`. */
export const MOOD_EVENT_SOURCES = ['touch', 'cheek', 'hair', 'food', 'chat', 'voice', 'appraisal', 'game', 'soothed', 'dip', 'relief', 'chat-other', 'lift-other',
  // 心情第二批 (shared/foundation/mood-moments.ts): the moments that now come back to her mood
  'moment-back', 'moment-wake', 'moment-dance', 'moment-song', 'moment-special-day', 'moment-keepsake', 'moment-diary', 'moment-shy', 'moment-tailless',
  'moment-music-lift', 'moment-music-settle', 'moment-music-enjoy', 'moment-music-moved', 'moment-music-recognize', 'moment-music-ending', // I-077, music-body
  'moment-woken', 'moment-sleep-soothed', 'moment-stirred-back', // I-078 第 2 步
  'moment-gave-taken', // I-086
  'moment-call-started', 'moment-call-long', 'moment-call-cut', 'moment-call-dropped', // a voice call (2026-12-22)
  'moment-call-nod', // I-250
  'moment-eye-contact', // I-081
  'moment-said-after-all', // 话到嘴边
  'moment-held-hands', 'moment-high-five', 'moment-half-parting', 'moment-half-return', // I-087, 半个暗号
  'moment-spoke-answered', 'moment-spoke-unanswered', 'moment-invite-declined', // 松绑
  'moment-look-present', 'moment-look-smile', // I-085 steps 2 and 4
  'moment-peek-answered', // I-104 (Unbound U2): she came up to the lens and you answered
  'moment-waved', // Unbound step 4: the camera saw you wave to her
  'moment-kiss', 'moment-hug', 'moment-forehead', // I-184: in full-screen Unbound she kissed or hugged you
  'moment-body-spin', 'moment-body-point', 'moment-body-missed', 'moment-body-praised', 'moment-body-answered', 'moment-body-unanswered', // I-128: her body words
  'moment-secret-signal', 'moment-secret-signal-care', // 只有你们懂的暗号
  'moment-heart-heavy', 'moment-heart-tight', 'moment-heart-lighter', 'moment-heart-heavy-guest', // I-313: how her heart was, never what was said or that you were in danger (it is on the disk)
  'moment-watched', 'moment-own-humming', 'moment-own-daydream', 'moment-own-thinking', 'moment-shaken', // I-306
  'moment-quiet-together', 'moment-watch-lively', 'moment-watch-settle', 'moment-watch-shared', 'moment-saw-new'] as const; // I-233
export type MoodEventSource = (typeof MOOD_EVENT_SOURCES)[number];

export const SOURCE_REASON: Readonly<Record<MoodEventSource, string>> = {
  touch: '你摸了摸头', cheek: '你捏了捏脸', hair: '你捏了捏头发', food: '你喂了她点心', chat: '你发来一条消息', voice: '你用语音和她说话',
  appraisal: '你说的话让她心情有点变化', game: '你们玩了猜拳', soothed: '她被你哄好了', dip: '一个人待了一会儿，有点低落',
  relief: '你来了，她松了口气', 'chat-other': '聊天带来的变化', 'lift-other': '她自己的心情变化',
  'moment-back': '你回到电脑前，她有点开心', 'moment-wake': '她睡醒了，轻松了些', 'moment-dance': '跳完一段舞，心情好了些', 'moment-song': '听完一首喜欢的歌，心情好了些',
  'moment-special-day': '说起你的特别的日子，她很开心', 'moment-keepsake': '给你留了点东西，心里轻了些', 'moment-diary': '写完日记，心里轻了些',
  'moment-shy': '害羞了一下，心里暖暖的', 'moment-tailless': '回了你一句，心情跟着动了一点',
  'moment-music-lift': '歌起来了，她跟着来了劲', 'moment-music-settle': '歌慢下来，她跟着放松了', 'moment-music-enjoy': '听歌听得很投入，心情好了些',
  'moment-music-moved': '被一首慢歌打动了，有点感伤', 'moment-music-recognize': '又听到熟悉的歌，她有点开心', 'moment-music-ending': '和你一起听完了一首歌，觉得近了些',
  'moment-woken': '没睡够就被叫醒，有点迷糊', 'moment-sleep-soothed': '睡着时被你轻轻摸了摸，睡得更安稳了',
  'moment-stirred-back': '迷迷糊糊知道你回来了，睡得更踏实了',
  'moment-gave-taken': '你接住了她递的东西，她很开心',
  'moment-eye-contact': '和你对视了一会儿，觉得亲近了些',
  'moment-said-after-all': '你把话收了回去，后来还是开口了，觉得亲近了些',
  'moment-held-hands': '和你牵了手，心里安稳了些', 'moment-high-five': '和你击了掌，挺开心的',
  'moment-half-parting': '分开前你碰了碰她的手，她心里踏实', 'moment-half-return': '你一回来就接上了她的手，她很开心',
  'moment-spoke-answered': '她先开口，你接了她的话，她挺开心', 'moment-spoke-unanswered': '她先开口你没接，有点失落', 'moment-invite-declined': '邀你玩你说下次，有点失落',
  'moment-look-present': '她看了你一眼，你在，心里安稳了些', 'moment-look-smile': '她看了你一眼，你在笑，她也轻松了些',
  'moment-peek-answered': '她凑到镜头前看你，你回应了她，她挺开心',
  'moment-waved': '你朝她挥了挥手，她心里暖了一下',
  'moment-kiss': '她凑过来亲了你一下，心里甜甜的', 'moment-hug': '她凑过来抱了抱你，心里暖暖的', 'moment-forehead': '她和你额头抵着额头待了一会儿，心里静下来了',
  'moment-call-started': '你们打起了电话，她挺开心', 'moment-call-long': '你们在电话里聊了好一会儿，觉得更近了些',
  'moment-call-cut': '她说到一半你开口了，她一下子精神起来听你说', 'moment-call-dropped': '她还在说，电话挂了，有一点失落', 'moment-call-nod': '她说着你应了一声，知道你在听，心里踏实了些',
  'moment-body-spin': '她转了一圈给你看，挺开心', 'moment-body-point': '她指给你看了一处，觉得亲近了些', 'moment-body-missed': '她想动一下没做成，有点窘',
  'moment-body-praised': '她做给你看，你夸了她，心里甜甜的', 'moment-body-answered': '她做给你看，你接了话，她挺开心', 'moment-body-unanswered': '她做给你看，你没说什么，有一点点失落',
  'moment-secret-signal': '你对了你们的暗号，心里偷偷甜了一下', 'moment-secret-signal-care': '你用暗号告诉她你累了、不好受，她有点惦记你',
  'moment-heart-heavy': '她心里沉沉的，放不下', 'moment-heart-tight': '她的心一直提着，放不下来', 'moment-heart-lighter': '她心里松下来了', 'moment-heart-heavy-guest': '她心里有点沉',
  'moment-watch-lively': '看到热闹的地方，她跟着提起了劲', 'moment-watch-settle': '片子缓下来，她跟着松了口气', 'moment-watch-shared': '和你边看边聊，更近了一点',
  'moment-watched': '和你一起看了好一会儿，心里很满足', 'moment-own-humming': '自己哼了会儿歌，舒服了些', 'moment-own-daydream': '发了会儿呆，松快了些',
  'moment-own-thinking': '想了会儿事情，心里挺充实', 'moment-shaken': '被猛地甩了几下，吓了一跳',
  'moment-quiet-together': '你们安静地待在一起，她心里踏实了些',
  'moment-saw-new': '看到了新的东西，觉得有点意思',
};
