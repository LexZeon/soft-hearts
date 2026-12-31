/**
 * I-318 (docs/claude/2026-12-29-springs-for-mmd.md): what a bone's name says about whether it hangs loose, in Japanese, Chinese and
 * English, for an MMD model that came with no physics. Conservative: a name that says nothing is null, and what is hard (a hair clip, a
 * hat, an earring, ears) is 'hard', her body, face, chest and helper bones are 'body'. Each word is read one way only (tests/slow-patterns.test.ts).
 */
export type SwingKind = 'hair' | 'skirt' | 'cape' | 'tail' | 'ribbon';

/** Decorations and what must not swing: before any other word ("髪飾り" is an ornament, not hair). */
const HARD = /飾|饰|髪留|髪止|ヘアピン|发夹|髮夾|发卡|发簪|発簪|簪|カチューシャ|ヘッドドレス|ヘッドホン|ヘッドフォン|耳|角|帽|メガネ|眼鏡|眼镜|葉|叶|冠|イヤリング|ピアス|ネックレス|项链|フード|hair[_ ]?(?:pin|clip|band|orna|acc)|head(?:band|dress|phone)|earring|necklace|glasses|hood(?!_?string)|(?:^|[^a-z])(?:ears?|horns?|hats?|cap|pin|clip|leaf|crown)(?:$|[^a-z])/iu;
/** Her body, face, chest, sleeves and the bones that only help another (IK, twist). */
const BODY = /目|眼|眉|口|舌|顎|歯|睫|指|腕|肩|肘|ひじ|手|足|脚|膝|ひざ|捩|胸|乳|袖|センター|グルーブ|の親|eye|brow(?!n)|mouth|jaw|tongue|teeth|lash|finger|thumb|breast|bust|boob|oppai|おっぱい|sleeve|twist/iu;
const IK = /IK/u;
const HAIR = /髪|髮|头发|前发|后发|侧发|长发|发尾|发梢|发束|发丝|发辫|刘海|劉海|辫|辮|马尾|馬尾|アホ毛|あほ毛|くせ毛|前毛|後毛|もみあげ|おさげ|ツインテ|ポニテ|ポニーテ|三つ編|みつあみ|hair|bangs?(?:$|[^a-z])|ponytail|pigtail|twin_?tail|braid/iu;
const SKIRT = /スカート|裾|すそ|裙|下摆|下擺|袴|ペチコート|ワンピース|ドレス|skirt|petticoat|(?:^|[^a-z])(?:hem|dress)(?:$|[^a-z])/iu;
const CAPE = /クローク|マント|ケープ|披风|披風|斗篷|cloak|mantle|(?:^|[^a-z])cape(?:$|[^a-z])/iu;
const TAIL = /尾|しっぽ|シッポ|(?:^|[^a-z])tail(?:$|[^a-z])/iu;
const RIBBON = /リボン|ネクタイ|マフラー|スカーフ|飘带|飄帶|丝带|絲帶|缎带|緞帶|围巾|圍巾|领带|領帶|ribbon|necktie|muffler|scarf|hood_?string/iu;

/** The name's own word: a kind; 'hard' (nothing on it swings either); 'body' (not this one; a cloak hung on it may); null (it says nothing: "End", "002"). */
export function swingWord(name: string): SwingKind | 'hard' | 'body' | null {
  const text = name.normalize('NFKC'); // half-width ｽｶｰﾄ, full-width ＩＫ
  if (HARD.test(text) || IK.test(text)) return 'hard';
  if (HAIR.test(text)) return 'hair';
  if (SKIRT.test(text)) return 'skirt';
  if (CAPE.test(text)) return 'cape';
  if (RIBBON.test(text)) return 'ribbon';
  if (TAIL.test(text)) return 'tail';
  return BODY.test(text) ? 'body' : null;
}
/** A drawn material's word (hair or skirt only): the second witness for a chain whose bones say nothing. */
export function materialWord(name: string): 'hair' | 'skirt' | null {
  const word = swingWord(name);
  return word === 'hair' || word === 'skirt' ? word : null;
}
