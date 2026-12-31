// I-169 (docs/claude/2026-11-21-i169-gaze-debug.md): developer mode's gaze label and the chooser's reasons it shows
// (shared/behaviors/gaze-attention/choose.ts; shared/foundation/she-chooses.ts for the no-lean line).
export const ENGLISH_GAZE_DEBUG_UI_COPY: Readonly<Record<string, string>> = {
  // 「测试：偷看我一眼」 (electron/safety/test-commands/entries-idle.ts)
  '偷看我一眼': 'Steal a look at me',
  '她马上偷看你一次（头不动、眼睛挪过来，十来秒）；这时把鼠标停到她脸上，就是抓到她了': 'She steals a look at you now (her head stays, her eyes come over, ten seconds or so); stop your cursor on her face then and you have caught her',
  '（测试：“她偷看你，被你抓到”没有开，她不会偷看。）': '(Test: “She steals a look and you catch her” is off; she will not.)',
  '（测试：她空下来就偷看你一次：先做几秒自己的事，再把眼睛挪过来。那时把鼠标停到她脸上试试；她在说话、睡着、委屈或你正碰着她时不会。）':
    '(Test: she steals a look at you once she is free: a few seconds of her own things, then her eyes come over. Try stopping your cursor on her face then; not while she is speaking, asleep, hurt or being touched.)',
  '在看：{0}': 'Looking at: {0}',
  '鼠标': 'mouse',
  '别处': 'elsewhere',
  '眼 {0}° · 头 {1}°': 'eyes {0}° · head {1}°',
  '刚换的原因：{0}': 'why she just switched: {0}',
  '没开「跟着鼠标看」': '"Follow the mouse" is off',
  '你来了，先看你一眼': 'you came, a first look at you',
  '你不在或转开了，回到以前的样子': 'you left or turned away, back to how she was',
  '你刚说了暖心的话，看着你': 'you just said something warm, looking at you',
  '和你对上眼，害羞地躲开一下': 'eyes met, a shy look away',
  '躲开一下又看回来': 'looked away a moment, now back',
  '亲近、想你': 'close, missing you',
  '这会儿没那么黏你': 'not as clingy just now',
  '有点紧张，看看你在不在': 'a little tense, checking you are there',
  '你在动': 'you are moving',
  '她在跟你说话': 'she is talking to you',
  '好奇、有点无聊': 'curious, a little bored',
  '鼠标在动': 'the mouse is moving',
  '困了': 'sleepy',
  '刚看过你，先移开一下': 'just looked at you, looking away for a moment',
  '屏幕上正精彩': 'something exciting on screen',
  '屏幕上在放东西': 'something playing on screen',
  '你在打字': 'you are typing',
  '屏幕上没什么': 'not much on screen',
  // I-107 (src/unbound/her/real-looking.ts)
  '你说的地方': 'the place you named', '刚弹出来的窗口': 'a window that just opened', '你在用的窗口': 'the window you work in', '你切过去的窗口': 'the window you went over to', '身边的人': 'whoever stands beside her', '鼠标从她面前飞过': 'the mouse flew past her',
  '偷看你一眼': 'stealing a look at you', '看完，回头看你': 'seen it, back to you', '偷看被你发现，躲开一下': 'you caught her looking: she looks aside',
  '这会儿没有特别偏向哪个（随性挑的）': 'no particular lean (picked on a whim)',
};
