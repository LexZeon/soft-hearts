/** English copy for the falling-asleep test commands (I-078 step 4, electron/safety/test-commands/entries-asleep.ts). Fixed application copy only. */
export const ENGLISH_ASLEEP_UI_COPY: Readonly<Record<string, string>> = {
  '慢慢睡着': 'Drift off to sleep', '叫她一声': 'Call her softly',
  '让她从现在起慢慢睡过去：坐下点头、躺好挪一挪、看你一眼、合眼、呼吸变长（只是样子；叫她一声会迷糊一下，“醒醒”叫醒；15 分钟后自己恢复）':
    'Let her drift off from now: she sits and nods, settles, looks at you, closes her eyes, and her breath grows long (only the look; a soft call stirs her, “wake up” wakes her; she recovers by herself in 15 minutes)',
  '她睡着时轻轻叫她一声的样子：迷糊一下，认出你，看你一会儿，又睡回去（只是样子；15 分钟后自己恢复）':
    'How she is when you call her softly in her sleep: groggy for a moment, she knows you, looks at you for a while and goes back to sleep (only the look; she recovers by herself in 15 minutes)',
  '（测试：她开始犯困了，大约半分钟睡着。跟她说句话她会迷糊一下，“醒醒”叫醒，或打“测试：恢复心情”。）':
    '(Test: she is getting sleepy and will be asleep in about half a minute. Say something and she stirs; “wake up” wakes her, or type “Test: restore mood”.)',
  '（测试：她被你叫得迷糊了一下，十来秒后又睡回去，或打“测试：恢复心情”。）':
    '(Test: you called and she stirred; in about ten seconds she goes back to sleep, or type “Test: restore mood”.)',
  '（测试：“慢慢睡过去”还没打开，先到设置里“实验功能”打开它，再重开一次。）':
    '(Test: “Drifting off to sleep” is not on yet. Turn it on in Settings under “Experimental features”, then restart.)',
  '（测试：现在没有正在陪你的角色，或者不在开发者模式。）': '(Test: no character is with you now, or developer mode is off.)',
};
