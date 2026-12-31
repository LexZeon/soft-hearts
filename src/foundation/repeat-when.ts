// I-317: "每天 08:00" / "每周五 20:00" in the window's language (用户画像's list, and the line under her reply).
import { registerUiMessages } from '../../shared/foundation/ui-language';
import { uiTemplate, uiText } from './ui-language';

registerUiMessages({
  en: {
    '每天 {0}': 'Every day {0}',
    '工作日 {0}': 'Weekdays {0}',
    '周末 {0}': 'Weekends {0}',
    '每周{0} {1}': 'Every {0} {1}',
    '周日': 'Sun', '周一': 'Mon', '周二': 'Tue', '周三': 'Wed', '周四': 'Thu', '周五': 'Fri', '周六': 'Sat',
  },
  'zh-CN': {},
});

export function repeatWhen(days: readonly number[], hour: number, minute: number): string {
  const clock = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`, set = [...days].sort((a, b) => (a || 7) - (b || 7)), is = set.join();
  if (set.length === 7) return uiTemplate`每天 ${clock}`;
  if (is === '1,2,3,4,5') return uiTemplate`工作日 ${clock}`;
  if (is === '6,0') return uiTemplate`周末 ${clock}`;
  const names = set.map(day => uiText(['周日', '周一', '周二', '周三', '周四', '周五', '周六'][day]!));
  // Chinese names the days once: "每周一、三".
  const chinese = names.every(name => name.startsWith('周')); // ui-zh-ok: tells the two languages' day names apart
  return uiText('每周{0} {1}', chinese ? names.map(name => name.slice(1)).join('、') : names.join(', '), clock); // ui-zh-ok: the Chinese list separator, used for Chinese day names only
}
