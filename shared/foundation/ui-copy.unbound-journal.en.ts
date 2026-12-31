/** Unbound's journal lines (step 4: what she noticed of you while out, the waved moment; I-184: her kiss and hug). Split from ui-copy.journal.en.ts (size check, 2026-11-22). Authored copy only. */
export const ENGLISH_UNBOUND_JOURNAL_UI_COPY: Readonly<Record<string, string>> = {
  // Unbound step 4: what she noticed of you while out (the 'noticed' row), the waved moment
  '她在外面，注意到你走开了': 'Out on the screen, she noticed you left', '她在外面，注意到你回来了': 'Out on the screen, she noticed you came back',
  '她在外面，注意到你看着她': 'Out on the screen, she noticed you looking at her', '她在外面，注意到你挥手': 'Out on the screen, she noticed you wave',
  '她在外面，注意到你伸懒腰': 'Out on the screen, she noticed you stretch', '她在外面，注意到你往后靠着': 'Out on the screen, she noticed you lean back',
  '她在外面，注意到你在和别人说话': 'Out on the screen, she noticed you talking with someone', '她走近你，你理了她': 'She came closer and you answered her',
  '她在外面，被你拉着走了一段': 'Out on the screen, you pulled her along for a bit',
  '她想说句话': 'she wanted to say something', '她想说话，没轮到': 'she wanted to say something but it was not her turn', '好像；{0}': 'maybe; {0}',
  '你朝她挥了挥手，她心里暖了一下': 'You waved to her and it warmed her a little', '你朝她挥了挥手': 'you waved to her',
  '她凑过来亲了你一下，心里甜甜的': 'She came close and kissed you, and felt sweet inside', '她凑过来亲了你一下': 'she came close and kissed you',
  '她凑过来抱了抱你，心里暖暖的': 'She came close and hugged you, and felt warm inside', '她凑过来抱了抱你': 'she came close and hugged you',
  '她和你额头抵着额头待了一会儿，心里静下来了': 'She rested her forehead against yours for a while, and felt calm', '她和你额头抵着额头待了一会儿': 'she rested her forehead against yours for a while',
  // What a voice call does to her mood (2026-12-22, shared/foundation/mood-moments.ts)
  '你们打起了电话，她挺开心': 'You two got on a call, and she was happy about it', '你们打起了电话': 'you two got on a call',
  '你们在电话里聊了好一会儿，觉得更近了些': 'You two talked for a good while on a call, and she felt closer', '你们在电话里聊了好一会儿': 'you two talked for a good while on a call',
  '她说到一半你开口了，她一下子精神起来听你说': 'You spoke up while she was talking, and she perked up to listen', '她说到一半，你开口了': 'you spoke up while she was talking',
  '她还在说，电话挂了，有一点失落': 'The call ended while she was still talking, and she was a little let down', '她还在说，电话挂了': 'the call ended while she was still talking',
  // I-128: her body words
  '她转了一圈给你看，挺开心': 'She turned round once for you, quite happy', '她转了一圈给你看': 'she turned round once for you',
  '她指给你看了一处，觉得亲近了些': 'She pointed something out to you and felt a little closer', '她指给你看了一处': 'she pointed something out to you',
  '她想动一下没做成，有点窘': 'She wanted to move and could not, a little embarrassed', '她想动一下，没做成': 'she wanted to move and could not',
  '她做给你看，你夸了她，心里甜甜的': 'She did something for you to see, you praised her, and she felt sweet inside', '她做给你看，你夸了她': 'she did something for you to see and you praised her',
  '她做给你看，你接了话，她挺开心': 'She did something for you to see, you answered, and she was quite happy', '她做给你看，你接了话': 'she did something for you to see and you answered',
  '她做给你看，你没说什么，有一点点失落': 'She did something for you to see, you said nothing, and she was a tiny bit let down', '她做给你看，你没说什么': 'she did something for you to see and you said nothing',
  // I-209 step 4: three on stage, one chime-in decision or line (shared/brain/journal-entries.ts 'chime-in').
  '三人同框：她判断要不要接话（一次 haiku）': 'Three on stage: she decided whether to answer (one haiku call)', '三人同框：她接话（一次聊天模型）': 'Three on stage: she answered (one chat-model call)',
  '想接': 'wanted to', '不接': 'did not', '没等到结果（别人先接了，或有了新的话）': 'dropped (someone answered first, or a newer line came)', '没判断成': 'could not decide',
  '说了': 'said it', '最后没说': 'said nothing in the end', '没送到': 'not delivered', '{0}：{1}（{2} 秒）': '{0}: {1} ({2} s)',
  // Stage voice (docs/claude/2026-11-24-i209-stage-voice.md): how her line ended.
  '有了新的话，这句作废了': 'a newer line came, so this one was dropped', '没写成（调用失败）': 'not written (the call failed)', '写回来的不是一句话': 'what came back was not one line',
  '台上一直没空，等太久了': 'the stage never came free in time', '没能放进她的气泡（或她已经回去了）': 'could not go into her bubble (or she had gone back)',
};
