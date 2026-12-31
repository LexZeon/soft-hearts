// Which entries of a stored profile a message is given (moved out of user-profile-context.ts, 2026-12-25: a turn said to someone else on stage chooses the
// same way, from her own profile: beside-profile.ts). Pure.
import type { UserProfileEntry } from './user-profile';

const communication = /回答|回复|说话|语气|称呼|叫我|简短|详细|交流|\b(?:repl(?:y|ies)|response|speak|tone|concise|detailed|call me)\b/iu;
const common = new Set(['喜欢', '希望', '想要', '你好', '用户', '我的', '可以', 'the', 'and', 'you', 'like', 'prefer', 'please']);
function terms(value: string): Set<string> {
  const normalized = value.normalize('NFKC').toLowerCase().slice(0, 4000);
  const result = new Set<string>();
  for (const word of normalized.match(/[a-z0-9]{3,40}|[\p{Script=Han}]{2,}/gu) ?? []) {
    if (/^[a-z0-9]/.test(word)) { if (!common.has(word)) result.add(word); }
    else for (let at = 0; at + 1 < word.length && result.size < 256; at++) {
      const pair = word.slice(at, at + 2); if (!common.has(pair)) result.add(pair);
    }
    if (result.size >= 256) break;
  }
  return result;
}

/** Bounded literal relevance only, not a new semantic search or personality score. */
export function selectProfileEntries(entries: readonly UserProfileEntry[], query: string): string[] {
  const queryTerms = terms(query);
  return entries.filter(entry => entry.kind !== 'pending_inference').map(entry => {
    const baseline = communication.test(entry.text) ? 1 : 0;
    const overlap = [...terms(entry.text)].filter(term => queryTerms.has(term)).length;
    return { entry, score: baseline * 2 + Math.min(overlap, 8) };
  }).filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score || Number(b.entry.manual) - Number(a.entry.manual) || b.entry.updatedAt - a.entry.updatedAt)
    .slice(0, 4).map(item => item.entry.id);
}
