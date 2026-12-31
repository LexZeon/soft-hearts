/** The checkup page's "这个模型能做什么" rows: what the closed-eye row and the eye trials say while a shape is changing or a trial cannot play (T-705, T-707). */
export const ENGLISH_MODEL_CAPABILITY_UI_COPY: Readonly<Record<string, string>> = {
  '认不出她的头骨，所以摸头、捏脸和转头看你都用不了。模型里的头骨叫「頭」或「Head」就认得出。': 'Her head bone could not be recognized, so patting her head, pinching her cheeks and turning to look at you do not work. A head bone named "Head" is recognized.',
  '只有单眼眨眼，无法试演双眼一起闭上': 'Only wink shapes are available. The two-eye closure preview cannot play.',
  '修整也适用于单眼眨眼，试演需要双眼一起闭上': 'The adjustment also applies to winks. Preview requires a combined blink.',
  '正在换闭眼形状，载入后就能试了。': 'Updating the closed-eye shape. You can try it once it loads.',
  '尚未确认新的闭眼形状，请稍后重试。': 'The new closed-eye shape is still unconfirmed. Please try again later.',
  // 2026-12-15: the 能做手势 row, when the arm layer cannot carry a chat gesture on her right hand: each hand as the report says (Codex T-1159, T-1162).
  '。这里只说边说边比划的手势（挥手、手放脸边、比V）；聊天里的挥手动作和「试一下」另算，不看这里。': '. This line covers only the hand-shape gestures she makes while talking (wave, hand to cheek, V sign). The chat wave motion and Try it are counted separately and do not follow it.',
  '边说边比划时，右手能挥手，左手不能。聊天里的挥手动作和「试一下」另算。': 'While talking, she can wave with her right hand but not her left. The chat wave motion and Try it are separate.',
  '手放脸边': 'hand to cheek', '比V': 'V sign', '挥手': 'waving',
  '能{0}': 'can do {0}', '{0}都做不了': 'cannot do any of {0}',
  '左右手{0}': 'both hands {0}', '右手{0}，左手{1}': 'right hand {0}; left hand {1}',
  // Finger ownership round 4 (Codex T-1949): a word goes to her right hand, else her left, in both stages; the card says which go to the left.
  '做不了{0}（两只手都不行）。从骨骼看：{1}': 'Cannot do {0} with either hand. From the bones: {1}',
  '做不了{0}（两只手都不行），{1}改用左手。从骨骼看：{2}': 'Cannot do {0} with either hand; {1} goes to her left hand. From the bones: {2}',
  '边说边比划时，{0}改用左手（右手做不了）。从骨骼看：{1}': 'While talking, {0} goes to her left hand (her right cannot). From the bones: {1}',
  // 2026-12-20 (Codex T-1777, T-1782; round 3 of finger ownership, T-1916): the 能做手势 try, when the card finds no whole arm: which parts are missing.
  '试做挥手要至少一只手臂齐全，还没认出：{0}。': 'Trying the wave needs at least one whole arm. Not recognised yet: {0}.',
  '试做挥手要认出至少一侧的上臂、前臂和手腕。': 'Trying the wave needs the upper arm, forearm and wrist recognised on at least one side.',
  // Round 3 of finger ownership (Codex T-1916): the 能做手势 row when one arm is out and the other whole.
  '{0}有重名骨骼': 'The {0} shares its name with another bone', '{0}，右手照常': '{0}; the right hand works as usual', '{0}，左手照常': '{0}; the left hand works as usual',
  // 2026-12-22: why a hand stays down while she talks (src/stage/hand-missing-words.ts).
  '右手': 'Right hand', '左手': 'Left hand',
  '{0}没认全肩膀、手肘和手腕，所以她说话时这只手抬不起来。': '{0}: the shoulder, elbow and wrist were not all found, so she cannot raise this hand while talking.',
  '{0}没找到食指和小指的根部，所以她说话时这只手挥不了、比不了手势。': '{0}: the base of the index and little fingers was not found, so she cannot wave or make a sign with this hand while talking.',
  '{0}食指和小指的根部只找到一个，所以她说话时这只手挥不了、比不了手势。': '{0}: only one of the index and little finger bases was found, so she cannot wave or make a sign with this hand while talking.',
  '{0}有手指或手腕的名字分不清是哪一个，所以她说话时这只手挥不了、比不了手势。': '{0}: the model names a finger or the wrist in a way that could mean two parts, so she cannot wave or make a sign with this hand while talking.',
  '{0}手指一节一节的先后读不出来，所以她说话时这只手挥不了、比不了手势。': '{0}: the order of the finger joints cannot be read, so she cannot wave or make a sign with this hand while talking.',
  '{0}从胳膊到手指的接法和常见模型不一样，所以她说话时这只手挥不了、比不了手势。': '{0}: the arm and fingers are connected differently from usual models, so she cannot wave or make a sign with this hand while talking.',
  // I-318 guessed springs (src/stage/mmd-spring/guessed.ts)
  '裙摆和衣摆': 'skirt and hems', '斗篷': 'cape', '尾巴': 'tail', '带子': 'ribbons', '{0} {1} 串': '{0} ({1})',
  '这个模型没带物理，头发和衣服的摆动是软件猜的：{0}。认不准的没有动。': 'This model came without physics, so how her hair and clothes swing is the app\'s guess: {0}. What was not clear is left still.',
  '这个模型没带物理，软件猜出这几串可以摆：{0}。打开「头发物理」、强度大于 0，它们才会动。': 'This model came without physics. The app\'s guess is that these can swing: {0}. They only move once hair physics is on and its strength is above 0.',
  '模型没带物理，胸部不猜': 'the model came without physics, and the app does not guess the chest',
  // 关掉不等于删掉 (docs/claude/2026-12-25-kept-voice-sticker-models.md)
  '手调过开关的模型已经到上限了，这一个没有保存。以前调过的都原样留着。': 'The number of models with switches you set has reached the limit, so this one was not saved. The ones you set before are all kept as they were.',
  '手调过物理的模型已经到上限了，这一个没有保存。在某个用不上的模型上点「恢复原样」就能腾出位置。': 'The number of models with physics you tuned has reached the limit, so this one was not saved. Restore a model you no longer use to its original physics to make room.',
};
