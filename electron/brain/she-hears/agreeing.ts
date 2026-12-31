// I-316: the one way a part that opens something of the user's (microphone, call, screen, busyness, windows) may be offered without its name in this
// line: the user only agrees, and one line before they named it, or she herself proposed it to them (chat-settings.ts `userAsked`, `replied`). Read
// strictly: a yes missed costs the user one more word, a yes read into something else lets another's words speak for them.

const YES = '(?:(?:嗯+|好{1,3}|行{1,3}|可以|要|没问题|沒問題|当然(?:可以|好|要)?|當然(?:可以|好|要)?)(?:的|呀|啊|呗|嘛|哒|滴|嘞|咧|吧)?|那(?:好|行)[吧呀啊]|来吧|來吧)';
const OPEN = '(?:那就|那|就)?(?:请|請)?(?:你)?(?:帮我|幫我|给我|給我)?(?:把它)?(?:打开|打開|开启|開啟|开|開|试试|試試|试|試)(?:一下)?(?:吧|呀|啊|呗|嘛)?';
const ENGLISH = "(?:(?:yes|yeah|yep|yup|ok|okay|sure|please do|please|go ahead|do it|let['’]?s do it|open it|turn it on|enable it|try it)(?![a-z]))";
const THANKS = '(?:谢谢你?|謝謝你?|(?:thanks|thank you)(?![a-z]))';
const GAP = '[\\s，。！、,.!~～]*';
// slow-ok: agrees() below reads 24 characters at the most
const AGREES = new RegExp(`^(?:${THANKS}${GAP})*(?:${YES}|${OPEN}|${ENGLISH})(?:${GAP}(?:${YES}|${OPEN}|${ENGLISH}|${THANKS}))*${GAP}$`, 'iu');

/**
 * The whole line only agrees ("好，打开吧", "ok, turn it on"): every piece of it is a yes, "open it", or a thank-you beside one. What only takes note or
 * moves on ("那就好", "好了", "行了", "对了", "哦", "谢谢") is no yes.
 */
export const agrees = (typed: string): boolean => { const line = typed.trim(); return line.length <= 24 && AGREES.test(line); };

const OFFER = /要不要|想不想|需不需要|需要我|要我|好不好|好吗|好嗎|行吗|行不行|可以吗|可不可以|\b(?:shall|should) (?:i|we)\b|\bwant (?:me )?to\b|\bwould you like\b|\bhow about\b/iu;
/** Somebody else's question, or one she tells about: a page's, a file's, a quotation's. */
const NOT_HERS = /[「」『』《》“”"`]|文章|网页|網頁|页面|頁面|文件|字幕|上面|里面|裡面|这[段句篇页里]|那[段句篇页里]|步骤|教程|[他她它]|有人|对方|意思|\b(?:it|he|she|they|page|text|article|says?|asks?)\b/iu;
/** An offer to close it, or not to open it. */
const NOT_OPEN = /关|關|停|别|別|取消|(?<!要)不(?:要|用|再|会|能|打开|打開|开|開)|\b(?:off|close|stop|mute|not|disable)\b|n['’]t\b/iu;
const PAIRS = [['「', '」'], ['『', '』'], ['“', '”']] as const;

/** `at` stands inside a quotation that began before it. */
const quoted = (text: string, at: number): boolean => {
  const before = text.slice(0, at), count = (mark: string) => before.split(mark).length - 1;
  return PAIRS.some(([open, close]) => count(open) > count(close)) || count('"') % 2 === 1;
};

/**
 * The one sentence of her reply in which she proposes something herself: her last question, asked as an offer. '' for anything else she says: a page or a
 * paste read out, what somebody else asks, "I will not", an offer to close or not to open. Unsure: ''.
 */
export function proposed(reply: string): string {
  let last = '', at = 0;
  for (const match of reply.matchAll(/[^。！!？?；;\n…]+[。！!？?；;\n…]?/gu)) if (/[？?]$/u.test(match[0])) { last = match[0]; at = match.index; }
  return OFFER.test(last) && !NOT_HERS.test(last) && !NOT_OPEN.test(last) && !quoted(reply, at) ? last : '';
}
