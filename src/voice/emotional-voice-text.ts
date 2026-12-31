// The words of the voice panel's two introductions (moved out of EmotionalVoice.ts to keep it small; still exported from there).
export const EMOTIONAL_VOICE_INTRO = "可选百炼情感语音：情感表达更丰富。需要你自己的百炼账号、同地域 API Key 与控制台真实 API Host，配置后可试听；系统语音仍可随时切换。";
/** I-070: what Drama 3 is and costs, in one place (prices as of 2026-11-10, Fish Audio's price page). */
export const FISH_VOICE_INTRO = "Drama 3 是 Fish Audio 的付费云端朗读，情绪最自然。按字节收费：11 月 30 日前每百万字节约 10 美元，之后约 50 美元；一个汉字约 3 字节。朗读的文字会发给 Fish Audio。Key 只存在这台电脑上，加密保存，不经过聊天和内部通道。";
/** Under the monthly limit: the reply that crosses it is read to its end (electron/voice/fish-voice-host.ts FishBudget.admit), so it can cost a little more. */
export const FISH_CAP_HINT = "到了上限，正在念的这条会念完，所以可能比上限多一点；这个月剩下的时间她会自动换成她自己的乐器声，提示你一次，话不会丢。";
/** I-070 step 2: what the acting style box is for (text only; the longer advice is in docs/voice-design-guide.md). */
export const FISH_ACTING_HINT = "这个角色怎么演：写一段话，中文、英文、日文都可以，最多 300 字。同一个声音配不同的表演提示，听感差别很大。例如：像萌系动画女主角那样演：可爱、表情丰富、句尾俏皮上扬。每句话的心情（开心、犯困等）会自动接在后面。更多写法见项目里的 docs/voice-design-guide.md。";
