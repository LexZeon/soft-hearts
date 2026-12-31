// I-317: the small line under her reply: what the app did with a sentence the small model read, and 「撤销」. textContent only (the words come from the
// user's sentence by way of a model). The chat page only; the companion window and a call have no such line, she is told with the next turn.
import { registerUiMessages } from '../../shared/foundation/ui-language';
import type { EarNote, EarView } from '../../shared/foundation/reminder-ear-view';
import { uiTemplate, uiText } from '../foundation/ui-language';
import { repeatWhen } from '../foundation/repeat-when';

registerUiMessages({
  en: {
    '记下了：{0}': 'Noted: {0}',
    '早就记着了：{0}': 'Already noted: {0}',
    '只跳过今天：{0}': 'Skipped today only: {0}',
    '停掉了：{0}': 'Stopped: {0}',
    '改成了：{0}': 'Changed to: {0}',
    '没改动：{0}': 'Nothing changed: {0}',
    '{0}（{1}）': '{0} ({1})',
    '没记下：{0}': 'Not noted: {0}',
    '没记下：应用这次没读成这句': 'Not noted: the app could not read this one',
    '读完了：没有记下，也没有改动': 'Read: nothing was noted or changed',
    '只记了这一次，不会重复': 'This once only; it will not repeat',
    '没记下：这像是转来的内容，要记请直接说一句': 'Not noted: this looks forwarded; say it yourself to have it noted',
    '后来又改过，撤不了': 'Changed again since: not undone',
    '照原来的：刚才那一步撤回了': 'As before: the last step was taken back',
    '其余已撤销；{0} 撤不了（响过或改过）': 'The rest is undone; {0} rang or changed since and stays',
    '那一条已经变了': 'that one has changed',
    '它今天本来就不响': 'it was not due today',
    '那个时间已经过了': 'that time has passed',
    '记着的太多，或者记录读不了': 'too many kept, or the list cannot be read',
    '应用没做成': 'the app could not do it',
    '撤销': 'Undo',
    '已撤销': 'Undone',
    '撤销不了': 'Could not undo',
    '今天 {0}': 'today {0}',
    '只跳过这一次：{0}': 'Skipped just this once: {0}',
    '只跳过这几次：{0}': 'Skipped just these times: {0}',
    '这一次照常响：{0}': 'This one rings after all: {0}',
    '这几次照常响：{0}': 'These ring after all: {0}',
    '{0}、{1}': '{0}, {1}',
    '那一天它本来就照响': 'It rings that day anyway',
    '那一天它本来就不响': 'It does not ring that day anyway',
    '{0}月{1}日 {2}': '{0}/{1} {2}',
  },
  'zh-CN': {},
});

const REASONS = { gone: '那一条已经变了', 'not-today': '它今天本来就不响', 'not-that-day': '那一天它本来就不响', 'not-skipped': '那一天它本来就照响', past: '那个时间已经过了', full: '记着的太多，或者记录读不了', unread: '应用没做成' } as const;
const HEADS = { noted: '记下了：{0}', had: '早就记着了：{0}', skipped: '只跳过今天：{0}', stopped: '停掉了：{0}', changed: '改成了：{0}', restored: '这一次照常响：{0}' } as const;

/** One of several days. A skip of today is kept with the moment it was said: its hour is the reminder's own. */
function oneDay(item: EarView, day: number, now: number): string {
  const at = new Date(day);
  if (at.toDateString() === new Date(now).toDateString() && item.hour !== undefined) at.setHours(item.hour, item.minute ?? 0);
  return when({ ...item, ons: undefined, on: at.getTime() }, now);
}

function when(item: EarView, now: number): string {
  if (item.ons) return [...item.ons].sort((a, b) => a - b).map(day => oneDay(item, day, now)).reduce((all, day) => uiText('{0}、{1}', all, day));
  if (item.on !== undefined) return when({ ...item, on: undefined, days: undefined, dueAt: item.on }, now);
  if (item.days) return repeatWhen(item.days, item.hour!, item.minute!);
  if (item.dueAt === undefined) return '';
  const at = new Date(item.dueAt), clock = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  return at.toDateString() === new Date(now).toDateString() ? uiTemplate`今天 ${clock}` : uiTemplate`${at.getMonth() + 1}月${at.getDate()}日 ${clock}`;
}

/** The lines as shown, one for each thing. */
export function earLines(note: EarNote, now: number): string[] {
  const lines = note.items.map(item => {
    const what = [when(item, now), item.what].filter(Boolean).join(' ');
    return item.action === 'none' ? uiText('没改动：{0}', uiText('{0}（{1}）', item.what, uiText(REASONS[item.reason ?? 'unread']))) : uiText(item.action === 'skipped' && item.ons ? '只跳过这几次：{0}' : item.action === 'restored' && item.ons ? '这几次照常响：{0}' : item.action === 'skipped' && item.on !== undefined ? '只跳过这一次：{0}' : HEADS[item.action], what);
  });
  if (note.items.some(item => item.once)) lines.push(uiText('只记了这一次，不会重复'));
  if (note.reverted) lines.push(uiText('照原来的：刚才那一步撤回了'));
  if (note.quoted) lines.push(uiText('没记下：这像是转来的内容，要记请直接说一句'));
  if (note.ask) lines.push(uiText('没记下：{0}', note.ask));
  if (note.failed) lines.push(uiText('没记下：应用这次没读成这句'));
  if (note.nothing) lines.push(uiText('读完了：没有记下，也没有改动'));
  return lines;
}

export type EarUndo = (token: string) => Promise<{ earUndone?: boolean; earChanged?: boolean; earKept?: readonly string[] }>;

export function renderEarNote(note: EarNote, doc: Pick<Document, 'createElement'>, undo: EarUndo, now = Date.now()): HTMLElement {
  const root = doc.createElement('div');
  root.className = 'message-note message-ear-note';
  const words = doc.createElement('span');
  words.textContent = earLines(note, now).join('\n');
  root.append(words);
  const token = note.undo;
  if (token) {
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'message-note__undo';
    button.textContent = uiText('撤销');
    button.onclick = () => {
      if (button.disabled) return;
      button.disabled = true;
      void undo(token).then(result => { button.textContent = result.earUndone && result.earKept?.length ? uiText('其余已撤销；{0} 撤不了（响过或改过）', result.earKept.join(' / ')) : uiText(result.earUndone ? '已撤销' : result.earChanged ? '后来又改过，撤不了' : '撤销不了'); }, () => { button.textContent = uiText('撤销不了'); });
    };
    root.append(button);
  }
  return root;
}
