/** The small choice settings' rows (src/settings/layout.ts): 「她主动找你说话」 (2026-11-07; moved here from ui-copy.en.ts to keep it under its size pin) and I-298 「通话多久没人说话就挂断」 (shared/foundation/call-hang-up.ts). Authored copy only. */
export const ENGLISH_CHOICE_SETTINGS_UI_COPY: Readonly<Record<string, string>> = {
  // 她主动找你说话 (2026-11-07)
  '她主动找你说话': 'How often she starts talking', '频繁程度': 'How often', '少一点': 'Less', '适中（默认）': 'Medium (default)', '多一点': 'More',
  '她自己开口、自己动一动的频繁程度。少一点：明显更安静；多一点：更勤快些。她两次说话至少隔多久、一小时最多说几次、深夜的安静，都不会因此放宽。你也可以直接对她说“话少一点”，或让你的 Claude 帮你改。':
    'How often she speaks up or moves on her own. Less: clearly quieter. More: a bit more lively. The minimum time between two things she says, the most she says in an hour and the quiet at night are never loosened by this. You can also just tell her to talk less, or ask your Claude to change it.',
  // I-298 通话多久没人说话就挂断
  '通话多久没人说话就挂断': 'Hang up a call after nobody speaks for',
  '永不（默认）': 'Never (default)', '2 分钟': '2 minutes', '5 分钟': '5 minutes', '15 分钟': '15 minutes', '30 分钟': '30 minutes',
  '默认通话不会因为没人说话而挂断，直到你挂断、关掉语音输入、把她的窗口藏起来、她睡着了或关掉软件。选了时间后，你和她都没出声满这么久，通话就自己挂断（你一开口或她一出声就重新算）；改了对正在打的通话也马上生效。换角色不会挂断。你也可以直接对她说“通话别自动挂”来改。':
    'By default a call never hangs up because nobody is speaking: it ends when you hang up, turn voice input off, hide her window, she falls asleep, or you quit. Pick a time and the call hangs up by itself once neither of you has made a sound for that long (the clock restarts when you speak or she starts to sound); a change also reaches a call that is already on. Switching character does not hang up. You can also change it by telling her "don\'t hang up by yourself".',
  // I-257 打电话时先想好
  '打电话时先想好': 'Think ahead during a call',
  '你一停顿，她就先想你刚说的那半句，等你真说完才出声，开口能快一点；她不会因此抢话。声音照样只在这台电脑上转成文字（要用本机语音识别）。你接着说的话，那次就白想了：不念、不显示、不记下来，也不影响她的心情，但会多用一些你的 {0} 用量；一通电话里老是猜早，她就先停下不猜。共享屏幕或摄像头时不做。默认关。':
    'When you pause, she already starts thinking about what you have said so far, and still speaks only once you have really finished, so her voice comes a little sooner; she does not talk over you because of it. Your voice is still turned into text on this computer only (it needs local speech recognition). If you go on talking, that thought is thrown away: it is not read out, shown or saved, and does not affect her mood, but it uses some more of your {0} quota; if she keeps guessing too early in a call she stops guessing. Not done while the screen or the camera is shared. Off by default.',
};
