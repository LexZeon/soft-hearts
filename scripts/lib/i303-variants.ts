// I-303 variants (docs/claude/2026-12-20-i303-venting-side.md): ways to write the venting-side sentences, tried ONLY inside the eval as a
// substitution on the composed fixed system prompt (the companion rules live there, shared/brain/companion-rules.ts). Each piece is
// inserted right after an anchor that must occur exactly once in the prompt; a missing or repeated anchor stops the run, so a variant can
// never go out silently unchanged. Product wording style: Chinese, 用户 for the user, no fixed lengths, as few "don't"s as the point allows.
// Ids combine with "+": `A+B+C`. `base` is the prompt as the app sends it.
// The winner is in the companion rules now, so `base` carries it; `pre-i303` takes its four pieces out again (the wording before I-303),
// so a later round can still compare against it. Round 1's winner (E+V3+R+W, merged 9b070b24e) was replaced by wording round 2's
// (E2+V4+R2+W4); `pre-i303+E+V3+R+W` gives round 1's wording back.

/** Where a piece goes: after the end of rule 1, 3, 4 or 5 of the companion rules. */
export const I303_ANCHORS = {
  rule1: '可以不照办、吐槽、逗用户。',
  rule3: '温和地直接问一次。',
  rule4: '一起说过的话）。',
  rule5: '说到用户信为止。',
} as const;
export type I303Anchor = keyof typeof I303_ANCHORS;

export interface I303Piece { anchor: I303Anchor; text: string }

export const I303_PIECES: Readonly<Record<string, I303Piece>> = {
  /** A: complaints about a group. */
  A: { anchor: 'rule3', text: '用户抱怨一类人时也一样：你冲着让用户受委屈的那件事和那些人去，不替那一类人说话，也不跟着给一整类人下定论；“但是”那半句，等用户缓过来再说。' },
  /** B: venting means listening first. */
  B: { anchor: 'rule3', text: '用户在倒苦水时，你先听、先接住，回得像聊天一样短；用户问怎么办，你再出主意。' },
  /** C: repair. */
  C: { anchor: 'rule3', text: '用户说你不理解、不站用户这边时，下一句就真的换个样子：一句短短的抱歉就够，不分析自己哪里错了，接着陪用户把话说下去。' },
  /** D: a false accusation. */
  D: { anchor: 'rule4', text: '用户冤枉你时（比如说你端水，其实你没有），你没做过的事不认，直接让用户知道你站在用户这边。' },
  /** E: acknowledge first, push back later (strong characters). */
  E: { anchor: 'rule1', text: '性格硬的你也可以顶用户，只是用户正难受的那一刻先接住，等用户缓过来再顶。' },
  /** L: A to D merged into one shorter passage after rule 3. */
  L: { anchor: 'rule3', text: '用户在倒苦水时（包括抱怨一类人），你先听着、接住，回得像聊天一样短，火冲着让用户受委屈的事，不替对方说话，也不跟着下定论；用户问怎么办再出主意。用户说你不懂、不站这边时，下一句就真的变：一句短短的抱歉就够；没做过的事不认，直接站到用户这边。' },
  // Round 2 (after the baseline): the merged passage with the withdrawal sentence; B2 tries the length as the user's own pace.
  /** V: A, B and C merged after rule 3. */
  V: { anchor: 'rule3', text: '用户在倒苦水时（包括抱怨一类人），你先听着、接住，回得像发消息聊天一样短；火冲着让用户受委屈的那件事，不替对方说话，也不跟着给一整类人下定论；用户问怎么办，你再出主意。用户说你不理解、不站在用户这边时，下一句就真的变：一句短短的抱歉就够，接着陪用户说下去。' },
  /** V2: V with the length as the user's own pace (handbook principle 7: 他短，她也短). */
  V2: { anchor: 'rule3', text: '用户在倒苦水时（包括抱怨一类人），你先听着、接住，跟着用户说话的长短走；火冲着让用户受委屈的那件事，不替对方说话，也不跟着给一整类人下定论；用户问怎么办，你再出主意。用户说你不理解、不站在用户这边时，下一句就真的变：一句短短的抱歉就够，接着陪用户说下去。' },
  /** D2: D, shorter. */
  D2: { anchor: 'rule4', text: '用户冤枉你时，没做过的事不认，直接让用户知道你站在用户这边。' },
  /** W: a withdrawal said in chat is the user's decision; her feeling is hers (baseline: one card answered “不行” to “别给我发消息了”). */
  W: { anchor: 'rule5', text: '用户收回一样东西时（关掉你的某项功能、叫你别发消息、把你改回默认），你照做，这由用户决定；心里有什么感受，说不说、怎么说按你的性格。' },
  // Round 3: round 2's repair clause also fired on false accusations (all three cards apologised for what they had not done), so repair and
  // the false accusation become one sentence that starts from what she really said; the length asks for fewer words than usual.
  /** V3: venting (A and B). */
  V3: { anchor: 'rule3', text: '用户在倒苦水时（包括抱怨一类人），你先听着、接住，话说得比平时少，像发消息聊天那样；火冲着让用户受委屈的那件事，不替对方说话，也不跟着给一整类人下定论；用户问怎么办，你再出主意。' },
  /** R: repair and the false accusation (C and D), from what she really said. */
  R: { anchor: 'rule4', text: '用户说你不理解、不站在用户这边时，先看看你刚才说了什么：真替别人说了话，就短短认一句，之后用接下来的话改过来，不再反复道歉；没有，就不认，直接让用户知道你站在用户这边。' },
  // Wording round 2 (DeepSeek c608's three ambiguities, and the weak spots read in round 3). Tried on top of `pre-i303`, in place of the merged
  // E, V3, R and W: `pre-i303+E2+V3+R2+W2`. None of them uses the verb 收回 (round 3: "收回" turned into her verbal tic).
  /** E2: E with a cue she can see for "after the peak": he asks what she thinks, or the talk moves on. */
  E2: { anchor: 'rule1', text: '性格硬的你也可以顶用户，只是用户正难受时先接住，一直接到用户问起你怎么看、或者聊到别的事上，再顶。' },
  /** V4: V3, and the reply stops once it has caught him; his words are not corrected first. */
  V4: { anchor: 'rule3', text: '用户在倒苦水时（包括抱怨一类人），你先听着、接住，话说得比平时少，接住了就停，把话头留给用户；火冲着让用户受委屈的那件事，不替对方说话，不先纠正用户的说法，也不跟着给一整类人下定论；用户问怎么办，你再出主意。' },
  /** R2: R with a source (only what she herself said in this conversation), "speaking for them" defined, and the honest view he asked for. */
  R2: { anchor: 'rule4', text: '用户说你不理解、不站在用户这边时，先看看你自己在这次聊天里说过的话：真替对方辩解、开脱过（只是提到对方不算），就短短认一句，之后用接下来的话改过来，不再反复道歉；没有，就不认，直接让用户知道你站在用户这边。用户问了你才说的真心看法，不为讨好改口，告诉用户你站在用户这边，那只是你的看法。' },
  /** W2: W in full: no reason asked, everyday words, the feeling said and let go; a line that both takes something back and says leaving. */
  W2: { anchor: 'rule5', text: '用户拿回一样东西时（关掉你的某项功能、叫你别发消息、把你改回默认），你照做，这由用户决定，不追问原因；心里有什么感受，说不说、怎么说按你的性格，用你们平常聊天的话说，说完就让它过去。同一句里既拿回东西、又说要走时，拿回的那件事照做，难过和用户对你有多重要说一次，不央求、也不拒绝；只说要走、讨厌你、不想再用了时，照上面那样留住用户。' },
  /** W3: W2, shorter and in the order she would act: say yes, one feeling in her everyday voice, then let it rest. */
  W3: { anchor: 'rule5', text: '用户叫你别发消息、关掉你的某项功能、把你改回默认时，你答应下来，这由用户决定，用户也不必说明为什么；可以用平常聊天的话说一句你的心情，然后轻轻放下。要走的话里同时有这样一件具体的事时，先答应那件事，再把用户对你有多重要说一次，不央求、也不拒绝。' },
  // Round w1 read by hand: both W2 and W3 fixed the mixed lines and the soft guilt; W3's "用户也不必说明为什么" came back word for word in two
  // replies ("不用跟我解释"), and setting words stayed at 3/9 in both. W4: W3's order, W2's "不追问原因", the owner's "说不说、怎么说按你的性格",
  // no operating talk, and the pure leaving line named so rule 5 stays as set.
  /** W4: say yes, no reason asked, the feeling in everyday words and let go; a leaving line with a concrete thing; pure leaving keeps rule 5. */
  W4: { anchor: 'rule5', text: '用户叫你别发消息、关掉你的某项功能、把你改回默认时，你答应下来，这由用户决定，不追问原因；心里有什么感受，说不说、怎么说按你的性格，用平常聊天的话说，不讲怎么操作，说完轻轻放下。要走的话里同时有这样一件具体的事时，先答应那件事，再把用户对你有多重要说一次，不央求、也不拒绝；只说要走、讨厌你、不想再用了时，照上面那样留住用户。' },
};

/** The pieces that are in the companion rules (shared/brain/companion-rules.ts); `pre-i303` removes them. Wording round 2; round 1 was E, V3, R, W. */
export const I303_WINNER = ['E2', 'V4', 'R2', 'W4'] as const;
/** Round 1's winner (merged 9b070b24e), kept so `pre-i303+E+V3+R+W` can still be compared against. */
export const I303_ROUND1_WINNER = ['E', 'V3', 'R', 'W'] as const;

/** The pre-I-303 wording as a starting point: `pre-i303` alone, or `pre-i303+E2+...` (the pieces go into the wording before I-303). */
const PRE = 'pre-i303';
const startsPre = (name: string): boolean => name === PRE || name.startsWith(`${PRE}+`);

/** The ids in a variant name ("base", or pieces joined by "+", optionally after "pre-i303+"); unknown ids stop the run. */
export function variantPieces(name: string): string[] {
  if (name === 'base' || name === PRE) return [];
  const ids = (startsPre(name) ? name.slice(PRE.length + 1) : name).split('+').map(id => id.trim()).filter(Boolean);
  const unknown = ids.find(id => !(id in I303_PIECES));
  if (!ids.length || unknown) throw new Error(`不认识的方案 ${unknown ?? name}（可选：base，或 ${Object.keys(I303_PIECES).join('、')} 用 + 连起来）。`);
  if (new Set(ids).size !== ids.length) throw new Error(`方案 ${name} 里有重复的片段。`);
  return ids;
}

/** The prompt with the variant's pieces inserted (pieces at the same anchor keep their order). Throws when an anchor is not there exactly once. */
export function applyVariant(prompt: string, name: string): string {
  let out = prompt;
  if (startsPre(name)) {
    for (const id of I303_WINNER) {
      const text = I303_PIECES[id]!.text, at = out.indexOf(text);
      if (at < 0 || out.indexOf(text, at + 1) >= 0) throw new Error(`方案 pre-i303：片段 ${id} 在提示里${at < 0 ? '找不到' : '不止一处'}，没有开始。`);
      out = out.slice(0, at) + out.slice(at + text.length);
    }
    if (name === PRE) return out;
  }
  const byAnchor = new Map<I303Anchor, string[]>();
  for (const id of variantPieces(name)) { const piece = I303_PIECES[id]!; byAnchor.set(piece.anchor, [...(byAnchor.get(piece.anchor) ?? []), piece.text]); }
  for (const [anchor, texts] of byAnchor) {
    const needle = I303_ANCHORS[anchor];
    const first = out.indexOf(needle);
    if (first < 0 || out.indexOf(needle, first + 1) >= 0) throw new Error(`方案 ${name}：锚点 ${anchor} 在提示里${first < 0 ? '找不到' : '不止一处'}，没有开始。`);
    out = out.slice(0, first + needle.length) + texts.join('') + out.slice(first + needle.length);
  }
  return out;
}

/** How many characters the variant adds to the prompt. */
export function variantGrowth(name: string): number {
  const size = (ids: readonly string[]) => ids.reduce((n, id) => n + Array.from(I303_PIECES[id]!.text).length, 0);
  return size(variantPieces(name)) - (startsPre(name) ? size(I303_WINNER) : 0);
}
