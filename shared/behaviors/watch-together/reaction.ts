// "嗯……", "啊？！", "哈哈哈": a sound someone makes at what was just said on the screen. Beside you she heard that line too, so for such a message she has
// it in mind (only that one: scene.ts). The whole message must be such sounds; anything with something to say in it is read as before.
const SOUND = /^(?:[嗯唔啊哦噢喔诶欸哎唉呃额呜哇嗷嘶嘿哼呵哈嘻喂咦呀哟噗]+|天[哪呐啊]|我的天|妈呀|我去|好家伙|救命|绝了|笑死(?:我了?)?|不是吧|不会吧|真的假的|什么|怎么会|太(?:惨|美|好哭|好笑|离谱|可怜)了|好(?:惨|美|可怜|好笑|难过)|(?:h+m+|u+h+|a+h+|o+h+|w+o+w+|(?:ha)+h*|lol|lmao|omg|aw+|oof|whoa|no+|what|no way|oh no|oh my god))$/iu;

export function isReaction(text: string): boolean {
  if (typeof text !== 'string' || text.length > 24) return false;
  const bare = text.replace(/[\s。．.…，,！!？?～~、—-]+/gu, ' ').trim();
  if (!bare) return /[？?！!…]/u.test(text);
  // Said twice or with a pause in it ("唉，天哪"): each piece is one of them.
  return SOUND.test(bare) || bare.split(' ').every(piece => SOUND.test(piece));
}
