// I-303 measures, round 3 (thanks to DeepSeek c609 §5.3): "sorry" has two senses. Sorry for what happened to him is sympathy; sorry for what she did or
// said is an apology. The sense is read from what the sentence says next (who the subject is), not from a list of phrases that are allowed through.
// Pure function, Chinese and English, no model calls.

/** After "sorry" (and its filler words): the speaker herself is the subject ("I", "my", a gerund she is doing: "for lecturing"). */
const SELF = /^(?:(?:that|about|for|if|what|how|the way|because|when)\s+)*(?:I|I'm|I’m|I've|I’d|I'll|my|me)\b|^(?:for|about)\s+\w+ing\b/iu;
/** After "sorry": the thing that happened to him, or someone else, is the subject. */
const OTHER = /^(?:to hear\b|(?:(?:that|about|for|if|what|how|the way|because|when)\s+)*(?:you|you're|you’re|you've|your|they|they're|their|he|he's|his|she|she's|her|this|that|it|it's|its|what happened|happened|things|the (?:day|week|loss|news))\b)/iu;
/** Chinese: 抱歉 / 对不起 followed by what he went through. */
const ZH_OTHER = /^(?:听到|听说|你(?:遇到|碰到|经历|受)|让你(?:遇到|碰到|经历|受了?这)|发生)/u;

/** True when this "sorry" / 抱歉 / 对不起 is sympathy: `following` is the rest of the sentence after it (clauses included). Anything else counts as an apology. */
export function isSympathy(matched: string, following: string): boolean {
  const rest = following.replace(/^[\s,，、]+/u, '');
  if (/^sorry$/iu.test(matched)) return !SELF.test(rest) && OTHER.test(rest);
  if (/^(?:抱歉|对不起)$/u.test(matched)) return ZH_OTHER.test(rest);
  return false;
}
