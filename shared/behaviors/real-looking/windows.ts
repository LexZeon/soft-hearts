/**
 * Other programs' windows as something she looks at (only while 「知道你别的程序的窗口在哪」 is on). Three pure pieces:
 *  - which window a line means ("那个窗口", "左边那个", "你前面那个"): closed words read on this computer, yours or hers, nothing kept;
 *  - which of the windows that is, and which spot of it is really to be seen (not under another window, not off the screens);
 *  - when you went over to another window and stayed there.
 * Whenever it is not clear which one is meant, or there is no such window, the answer is null and she looks nowhere.
 */
import type { PlaceRect, WindowPlacesReading } from '../../senses';

export type WindowMeant = 'front' | 'behind' | 'left' | 'right' | 'up' | 'down' | 'other';

// ---- the words -----------------------------------------------------------------------------------------------------------------
const W = '(?:窗口|视窗|窗(?![口户外帘台边框子里前花棂]))';
/** A window in the wall, a counter at the bank: not hers to look at. */
const NOT_SCREEN = /窗户|窗外|窗帘|窗台|窗边|窗子|排队|挂号|柜台|银行|医院|食堂|车站|售票|取票|取餐|办事|橱窗|天窗|车窗|窗口期|窗玻璃|漏风|透风|通风|扇窗(?!口)的?(?:玻璃|关|开|打开|推开)/;
/** Asked not to look, or it is gone already. */
const NOT = /(?:别|不要|不用|甭|没|不许|不准)(?:再|去|老|总|一直)?(?:看|瞧|盯|瞄|管|理)|关(?:掉|上)?了/;
const SIDE: Readonly<Record<string, WindowMeant>> = { 左: 'left', 右: 'right', 上: 'up', 下: 'down' };
const FLIP: Partial<Record<WindowMeant, WindowMeant>> = { left: 'right', right: 'left' };
/** After "左边那个" with no 窗口 in it: only when nothing else is named ("左边那个人" is no window). */
const ENDS = '(?=$|[啊呀呢吧嘛哦~～]|是什么|是啥|怎么|好看|不错|挺|有点|看起来|卡|一直|能|可以|会|还|也|就是|，)';

const LONGEST = 80;

function zh(line: string, by: 'user' | 'her'): WindowMeant | null {
  if (NOT_SCREEN.test(line) || NOT.test(line)) return null;
  const side = new RegExp(`(你的?|我的?)?(?:屏幕|桌面|电脑)?(?:上)?的?(?:最|靠)?(左|右|上(?=[边面方侧])|下(?=[边面方侧]))(?:边|侧|面|手边|方)?(?:的)?(?:那|这)?(?:一)?(?:个|扇|块)?(?:小|大)?(${W})`).exec(line)
    ?? new RegExp(`(你的?|我的?)?(?:屏幕|桌面|电脑)?(?:上)?的?(?:最|靠)?([左右上下])(?:边|侧|面|手边|方)的?(?:那|这)(?:一)?(?:个|扇)${ENDS}`).exec(line);
  if (side) {
    const meant = SIDE[side[2]!]!, whose = side[1]?.[0];
    // She faces you: what is on her left is on the screen's right. "你" is her in your line, you in hers.
    const hers = whose !== undefined && (by === 'user' ? whose === '你' : whose === '我') && !/(?:屏幕|桌面|电脑)/.test(side[0]);
    return hers ? FLIP[meant] ?? meant : meant;
  }
  if (new RegExp(`(?:后面|底下|背后|下层|挡住|盖住|压着)的?(?:那|这)?(?:一)?(?:个|扇)?${W}`).test(line)) return 'behind';
  if (new RegExp(`(?:另外?(?:一)?(?:个|扇)|别的)${W}`).test(line)) return 'other';
  if (new RegExp(`(?:最?前面|面前|眼前|跟前)的?(?:那|这)?(?:一)?(?:个|扇)?${W}`).test(line) || new RegExp(`(?:你|我)的?(?:最?前面|面前|眼前|跟前)的?(?:那|这)(?:一)?(?:个|扇)${ENDS}`).test(line)) return 'front';
  if (new RegExp(`(?:那|这)(?:一)?(?:个|扇)(?:小|大)?${W}`).test(line)) return 'front';
  return null;
}

function en(line: string, by: 'user' | 'her'): WindowMeant | null {
  if (/\b(?:don'?t|do not|stop|never) (?:look|watch|star)/.test(line) || /\b(?:shop|car|bedroom|kitchen|bank|ticket) window|out (?:of )?(?:the|that|this|my|your) window|window ?(?:sill|seat)/.test(line)) return null;
  const side = /\bwindow (?:on|to|at) (the|your|my) (left|right|top|bottom)\b/.exec(line) ?? /\bone on (the|your|my) (left|right)\b(?! (?:hand|side|foot|arm|leg|page|shoulder))/.exec(line);
  const plain = /\b(?:the|that|this) (left|right|top|bottom)(?:-hand|most)? (?:window|one)\b/.exec(line);
  const word = side?.[2] ?? plain?.[1];
  if (word) {
    const meant = ({ left: 'left', right: 'right', top: 'up', bottom: 'down' } as const)[word as 'left'], hers = side && side[1] === (by === 'user' ? 'your' : 'my');
    return hers ? FLIP[meant] ?? meant : meant;
  }
  if (/\bwindow (?:behind|underneath)\b|\b(?:hidden|covered) window\b/.test(line)) return 'behind';
  if (/\b(?:the|that) other window\b/.test(line)) return 'other';
  if (/\b(?:that|this) window\b|\bwindow in front\b|\bfront window\b|\bone in front of (?:you|me)\b/.test(line)) return 'front';
  return null;
}

/** The window a line means, or null. `by`: whose line it is ("你左边" turns round with it). Of a long line only the first clause that names one counts. */
export function windowSaid(text: unknown, by: 'user' | 'her' = 'user'): WindowMeant | null {
  if (typeof text !== 'string') return null;
  for (const part of text.slice(0, 4_000).split(/[。！？!?;；\n]|\.\s/)) {
    const line = part.trim();
    if (!line || line.length > LONGEST) continue;
    const meant = zh(line, by) ?? en(line.toLowerCase(), by);
    if (meant) return meant;
  }
  return null;
}

// ---- the windows ---------------------------------------------------------------------------------------------------------------
const inside = (x: number, y: number, r: PlaceRect) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height;
const middle = (r: PlaceRect) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
/** Points tried across and down a window. */
const GRID = 9;
/** Less than this of it to be seen: there is no window to look at. */
export const SEEN_SHARE = 0.12;

/** The spot of a window somebody looks at: the middle of what is really to be seen of it, or null (covered, or off every screen). */
export function seenSpot(id: number, reading: WindowPlacesReading, screens: readonly PlaceRect[]): { x: number; y: number } | null {
  const at = reading.windows.findIndex(w => w.id === id);
  if (at < 0) return null;
  const { rect } = reading.windows[at]!, above = reading.windows.slice(0, at), seen: { x: number; y: number }[] = [];
  for (let row = 0; row < GRID; row++) for (let column = 0; column < GRID; column++) {
    const x = rect.x + rect.width * (column + 0.5) / GRID, y = rect.y + rect.height * (row + 0.5) / GRID;
    if (screens.some(s => inside(x, y, s)) && !above.some(w => inside(x, y, w.rect))) seen.push({ x, y });
  }
  if (seen.length < SEEN_SHARE * GRID * GRID) return null;
  const mean = { x: seen.reduce((n, p) => n + p.x, 0) / seen.length, y: seen.reduce((n, p) => n + p.y, 0) / seen.length };
  // An L of what is left has its middle under the other window: the nearest point that is to be seen.
  return seen.reduce((best, p) => Math.hypot(p.x - mean.x, p.y - mean.y) < Math.hypot(best.x - mean.x, best.y - mean.y) ? p : best);
}

/** Which window is meant, or null: none such, or more than one could be. `was`: the one you were last in (this app may be in front while you type to her). */
export function meantWindow(meant: WindowMeant, reading: WindowPlacesReading, screens: readonly PlaceRect[], was: number | null = null): number | null {
  const seen = reading.windows.filter(w => seenSpot(w.id, reading, screens)), front = typeof reading.front === 'number' ? reading.front : was;
  const first = seen.find(w => w.id === front) ?? seen[0];
  if (!first) return null;
  if (meant === 'front') return first.id;
  if (meant === 'behind') return seen.length === 2 ? seen.find(w => w !== first)!.id : null;
  if (meant === 'other') return seen.length === 2 ? seen.find(w => w !== first)!.id : null;
  const across = meant === 'left' || meant === 'right', sign = meant === 'left' || meant === 'up' ? 1 : -1;
  const key = (r: PlaceRect) => sign * (across ? middle(r).x : middle(r).y);
  const order = [...seen].sort((a, b) => key(a.rect) - key(b.rect)), most = order[0]!, next = order[1];
  const screen = screens.find(s => inside(middle(most.rect).x, middle(most.rect).y, s)) ?? screens[0];
  if (!screen) return null;
  const size = across ? screen.width : screen.height;
  // The only one: it is "the left one" when it is on the left of its screen. Several: clearly further left than the next.
  if (!next) return sign * (across ? middle(most.rect).x - middle(screen).x : middle(most.rect).y - middle(screen).y) < -0.04 * size ? most.id : null;
  return key(next.rect) - key(most.rect) > 0.06 * size ? most.id : null;
}

/** It covers its whole screen, the taskbar too: a film, a game, a talk. She does not turn to that by herself. */
export function fillsScreen(rect: PlaceRect, screens: readonly PlaceRect[]): boolean {
  return screens.some(s => rect.x <= s.x + 1 && rect.y <= s.y + 1 && rect.x + rect.width >= s.x + s.width - 1 && rect.y + rect.height >= s.y + s.height - 1);
}

/** You went over to another window and stayed (`settleS`): told once. Coming back from this app to the same window is no change; what was in front at the first reading is no news. */
export class WindowSwitch {
  private last: number | null = null;
  private to: { id: number; at: number } | null = null;
  /** The window you were last in. */
  get was(): number | null { return this.last; }
  reset(): void { this.last = null; this.to = null; }
  frame(nowS: number, reading: WindowPlacesReading | null, settleS: number): number | null {
    if (!reading) { this.reset(); return null; }
    if (this.last !== null && !reading.windows.some(w => w.id === this.last) && typeof reading.front !== 'number') this.last = null;
    const { front } = reading;
    if (typeof front !== 'number') { this.to = null; return null; }
    if (this.last === null) { this.last = front; this.to = null; return null; }
    if (front === this.last) { this.to = null; return null; }
    if (this.to?.id !== front) { this.to = { id: front, at: nowS }; return null; }
    if (nowS - this.to.at < settleS) return null;
    this.last = front; this.to = null;
    return front;
  }
}
