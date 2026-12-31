// I-316: the tap on a card that closes several open ones (closing.ts), and what its receipt says. Every switch is asked at once and has its own time: one that
// hangs or fails keeps none of the others open, and is named. What the user had closed by hand before the tap is not said to be this tap's doing.
import { uiCopy } from '../../../shared/foundation/ui-language';
import type { ChatSettingCardState } from '../../../shared/brain/chat-settings';
import type { AgentCallResult } from '../../safety';
import type { SenseCardId } from '../../senses';
import { isSetting, list, nameOf, type ClosingId, type ClosingSetting } from './closing';

/** A switch that has not answered by then is said not to be off. */
export const CLOSE_WAIT_MS = 5_000;
/** The ones whose switch is not on her window: the page's own names (src/settings/panel-registry.ts, 声音与感知). */
const ON_PAGE: Readonly<Partial<Record<ClosingId, string>>> = { sense_face_check: '认出是不是你', window_places: '知道你别的程序的窗口在哪' };

const waited = async (work: Promise<AgentCallResult>, ms: number): Promise<AgentCallResult | null> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([work, new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), ms); })]); }
  catch { return null; } finally { clearTimeout(timer); }
};

function howToOpen(ids: readonly ClosingId[]): string {
  const page = ids.flatMap(id => ON_PAGE[id] ? [uiCopy(ON_PAGE[id])] : []);
  if (!page.length) return uiCopy('以后想开再跟她说，或者点桌宠上的开关。');
  return page.length === ids.length ? uiCopy('以后想开再跟她说，或者到控制窗口的「声音与感知 → {0}」里开。', list(page))
    : uiCopy('以后想开再跟她说，或者点桌宠上的开关；「{0}」在控制窗口的「声音与感知」里开。', list(page));
}

export async function closeAll(ids: readonly ClosingId[], setting: (id: ClosingSetting, value: false) => Promise<AgentCallResult>, sense: (id: SenseCardId, value: 'off') => Promise<AgentCallResult>,
  waitMs = CLOSE_WAIT_MS): Promise<{ state: ChatSettingCardState; message: string }> {
  const ends = await Promise.all(ids.map(async (id): Promise<'closed' | 'before' | 'open'> => {
    const result = await waited(isSetting(id) ? setting(id, false) : sense(id, 'off'), waitMs);
    if (!result?.ok) return 'open';
    const was = result.result as { before?: unknown; after?: unknown; previous?: unknown } | null;
    if (isSetting(id)) return was?.previous === false ? 'before' : 'closed';
    return was?.after !== true ? 'open' : was.before === true ? 'before' : 'closed';
  }));
  const of = (end: string) => ids.filter((_, at) => ends[at] === end), closed = of('closed'), before = of('before'), open = of('open'), names = (some: readonly ClosingId[]) => list(some.map(nameOf));
  const said = [closed.length ? uiCopy('已关掉{0}。', names(closed)) : '', before.length ? uiCopy('{0}本来就已经关着。', names(before)) : '',
    open.length ? uiCopy('没有关掉{0}，请到设置里关。', names(open)) : closed.length ? howToOpen(closed) : ''].filter(Boolean);
  return { state: open.length ? 'failed' : closed.length ? 'applied' : 'unchanged', message: said.reduce((all, line) => uiCopy('{0}{1}', all, line)) };
}
