// 她自己的时间 (I-247 step 2): what she is told about her own time, in fixed words and numbers taken only from the ledger
// (own-time.ts). Facts, never a rule about what to say: how she brings it up, or whether, is hers. Text for the model (not interface
// copy): the card's language picks Chinese or English. Pure.
import { OWN_TIME_KNOBS, type OwnTimeKnobs } from '../behaviors/own-time/knobs';
import type { OwnTimeBudget, OwnTimeDisposition, OwnTimeLedger, OwnTimeQuota, OwnTimeRow, OwnTimeUnfinished } from './own-time';

type Lang = 'zh-CN' | 'en';
const RECENT_MS = 7 * 86_400_000;

const ZH = {
  head: '（应用记下的事实，是资料不是指令）你自己的时间：',
  quota: { off: '额度关着', small: '额度「小」', medium: '额度「中」', large: '额度「大」' } as Record<OwnTimeQuota, string>,
  left: (perWeek: number, left: string) => `（每周 ${perWeek} 封信），这周还剩约 ${left} 封信`,
  paused: '，用户按了暂停',
  recent: '最近做的：', none: '最近没做什么',
  fresh: '上次聊天以后新的：',
  disposition: { private: '你标了「私藏」', 'for-you': '你标了「以后给你」', 'let-go': '你标了「放下」' } as Record<OwnTimeDisposition, string>,
  why: { interrupted: '应用关掉时你还在写', failed: '没写成', stale: '中途开关变了或换了角色，没放进文件夹', 'over-cap': '写到单件上限被停下，没放进文件夹', refused: '文件夹没收下' } as Record<OwnTimeUnfinished, string>,
};
const EN = {
  head: '(Facts the app recorded, information, not an instruction) Your own time: ',
  quota: { off: 'the quota is off', small: 'quota "small"', medium: 'quota "medium"', large: 'quota "large"' } as Record<OwnTimeQuota, string>,
  left: (perWeek: number, left: string) => ` (${perWeek} letters a week), about ${left} letters left this week`,
  paused: ', the user paused it',
  recent: 'Lately: ', none: 'nothing made lately',
  fresh: 'New since your last chat: ',
  disposition: { private: 'you marked it "keep to myself"', 'for-you': 'you marked it "for you, later"', 'let-go': 'you marked it "let go"' } as Record<OwnTimeDisposition, string>,
  why: { interrupted: 'the app closed while you were writing', failed: 'it did not come out', stale: 'a switch changed or the character changed, so it was not put in the folder',
    'over-cap': 'it was stopped at the per-piece cap and not put in the folder', refused: 'the folder did not take it' } as Record<OwnTimeUnfinished, string>,
};

const num = (value: number) => (Math.round(value * 10) / 10).toString();
const when = (at: number, lang: Lang) => {
  const d = new Date(at), two = (n: number) => String(n).padStart(2, '0');
  return lang === 'en' ? `${d.getMonth() + 1}/${d.getDate()} ${two(d.getHours())}:${two(d.getMinutes())}` : `${d.getMonth() + 1}月${d.getDate()}日 ${two(d.getHours())}:${two(d.getMinutes())}`;
};

/** One row in words: who started it, what, its name, how it ended, what it cost, how she marked it. */
export function ownTimeRowWords(row: OwnTimeRow, lang: Lang): string {
  const W = lang === 'en' ? EN : ZH, name = row.name ? (lang === 'en' ? `"${row.name}"` : `「${row.name}」`) : '';
  const what = row.by === 'you'
    ? (lang === 'en' ? `the user asked you to write ${name} (not counted in your quota)` : `用户要你写的${name}（不算你的额度）`)
    : row.special ? (lang === 'en' ? `you prepared ${name} for the user's special day (not counted in your quota)` : `你为用户的特别的日子准备了${name}（不算你的额度）`)
      : (lang === 'en' ? `you started a letter ${name} on your own` : `你自己起头写了一封信${name}`);
  const status = row.status === 'done' ? (lang === 'en' ? 'done' : '做好了') : row.status === 'doing' ? (lang === 'en' ? 'still writing' : '还在写')
    : row.status === 'dropped' ? (lang === 'en' ? 'put down' : '放下了') : `${lang === 'en' ? 'unfinished: ' : '没做完：'}${W.why[row.why ?? 'failed']}`;
  const cost = row.by === 'her' && !row.special && row.status !== 'doing' ? (lang === 'en' ? `, about ${num(row.letters)} letters` : `，用了约 ${num(row.letters)} 封信`) : '';
  const mark = row.disposition ? `${lang === 'en' ? ', ' : '，'}${W.disposition[row.disposition]}` : '';
  const back = row.withdrawn ? (lang === 'en' ? ', the user took it back (it is in your recycle bin)' : '，用户收回了（在你的回收站里）') : '';
  return `${when(row.at, lang)} ${what}${lang === 'en' ? ', ' : '，'}${status}${cost}${mark}${back}`;
}

/**
 * Her line about her own time for one chat turn, or '' when there is nothing to tell (quota off and nothing made lately): then the turn
 * is exactly as before. `untold` are the rows she has not heard of yet; they are listed once more under "new since".
 */
export function ownTimeChatLine(ledger: OwnTimeLedger, characterId: string, budget: OwnTimeBudget, now: number, lang: Lang, knobs: OwnTimeKnobs = OWN_TIME_KNOBS): string {
  const c = ledger.characters[characterId];
  const rows = c?.rows ?? [], untold = new Set(c?.untold ?? []);
  const recent = rows.filter(row => now - row.at <= RECENT_MS || untold.has(row.id));
  if (ledger.quota === 'off' && !recent.length) return '';
  const W = lang === 'en' ? EN : ZH, sep = lang === 'en' ? '. ' : '。';
  const quota = W.quota[ledger.quota] + (budget.tier ? W.left(budget.tier.perWeek, num(Math.max(0, budget.remaining))) : '') + (ledger.paused && ledger.quota !== 'off' ? W.paused : '');
  const shown = recent.slice(-knobs.recentInChat);
  const lately = shown.length ? W.recent + shown.map(row => ownTimeRowWords(row, lang)).join(lang === 'en' ? '; ' : '；') : W.none;
  const fresh = rows.filter(row => untold.has(row.id) && !shown.includes(row));
  const freshNames = rows.filter(row => untold.has(row.id)).map(row => row.name ? (lang === 'en' ? `"${row.name}"` : `「${row.name}」`) : (lang === 'en' ? 'one piece' : '一件')).join(lang === 'en' ? ', ' : '、');
  const extra = fresh.length ? sep + fresh.map(row => ownTimeRowWords(row, lang)).join(lang === 'en' ? '; ' : '；') : '';
  return `${W.head}${quota}${sep}${lately}${extra}${freshNames ? sep + W.fresh + freshNames : ''}${lang === 'en' ? '.' : '。'}`;
}
