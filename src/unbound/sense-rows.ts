/**
 * 2026-12-21: one sense's row in the full-screen panel (src/unbound/input-senses.ts): its name, whether it is on, its switch, its source
 * list button, and under it the one line saying why it is not open or what is missing. Draws the host's answer only; before there is one the
 * switch cannot be clicked and the state says so.
 */
import { uiText } from '../foundation/ui-language';
import { SENSE_LABELS } from '../../shared/unbound/senses';
import { SENSE_WHY_LINES, type SenseRow, type SenseSwitchLook } from '../../shared/unbound/sense-switches';

export const ROW_TEXT = Object.freeze({
  on: '开着', off: '关着', byYou: '你关掉了', opening: '正在打开…', closing: '正在关掉…', unknown: '读不到', slow: '还没有回应，等一下再看。',
  sources: '选来源',
});
/** A click the host has not answered yet: where it is going. */
export type RowBusy = { on: boolean } | null;
type Make = (tag: string, className: string, text?: string) => HTMLElement;

export function senseRow(make: Make, row: SenseRow, look: SenseSwitchLook | null, busy: RowBusy, slow: boolean, expanded: boolean,
  acts: { toggle(on: boolean): void; sources(): void }): { row: HTMLElement; line: HTMLElement | null } {
  const root = make('div', 'senses-row'), name = uiText(SENSE_LABELS[row]);
  root.dataset.sense = row;
  const word = busy ? (busy.on ? ROW_TEXT.opening : ROW_TEXT.closing) : !look ? ROW_TEXT.unknown : look.on ? (look.opening ? ROW_TEXT.opening : ROW_TEXT.on) : look.byYou ? ROW_TEXT.byYou : ROW_TEXT.off;
  const state = make('span', `senses-state ${!busy && look?.on && !look.opening ? 'on' : 'off'}`, uiText(word));
  const toggle = make('button', 'senses-switch') as HTMLButtonElement;
  toggle.type = 'button';
  toggle.dataset.key = `switch:${row}`;
  toggle.setAttribute('role', 'switch');
  toggle.setAttribute('aria-checked', String(look?.on === true)); // what the host said, never where the click is going
  toggle.setAttribute('aria-label', name);
  toggle.setAttribute('aria-busy', String(!!busy));
  toggle.setAttribute('aria-disabled', String(!look || !!busy)); // still focusable: a disabled button would drop the keyboard's place
  const hint = uiText(look?.on ? '关掉{0}' : '打开{0}', name);
  toggle.title = hint;
  toggle.addEventListener('click', () => { if (look) acts.toggle(!look.on); }); // while one is on its way the panel ignores it (switchSense)
  const pick = make('button', 'senses-pick', `${uiText(ROW_TEXT.sources)} ▾`) as HTMLButtonElement;
  pick.type = 'button';
  pick.dataset.key = `sources:${row}`;
  pick.setAttribute('aria-expanded', String(expanded));
  pick.setAttribute('aria-label', `${name} · ${uiText(ROW_TEXT.sources)}`);
  pick.addEventListener('click', () => acts.sources());
  root.append(make('span', 'senses-name', name), state, toggle, pick);
  const said = slow ? ROW_TEXT.slow : look?.why ? SENSE_WHY_LINES[row][look.why] : undefined;
  if (!said || busy) return { row: root, line: null };
  const line = make('p', `senses-reason sense-why${look?.on ? '' : ' not-heard'}`, uiText(said));
  line.setAttribute('role', 'status');
  line.id = `why-${row}`;
  toggle.setAttribute('aria-describedby', line.id);
  return { row: root, line };
}
