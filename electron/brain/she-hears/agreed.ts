// What a tap on her setting card agrees to is what the card said, up to the moment it is written (I-316, 2026-12-29). Things move under an open card: she gets
// another voice, reading aloud is switched off, someone leaves the stage. At the tap, and again in the write's own turn (a save of the user's own may
// have been ahead of it), the card's terms are read anew; where it no longer says all of it, nothing is written and the card says it as it is now. Each
// such telling has choices of its own: a tap that was on its way from the other window (the copy beside her) is for the old one and agrees to nothing.
import type { AgentSettingId, AgentSettingSpec, AgentSettingValue } from '../../../shared/safety';
import type { ChatSettingCardState, ChatSettingCardView } from '../../../shared/brain/chat-settings';
import { uiCopy } from '../../../shared/foundation/ui-language';
import { AGENT_SETTINGS } from '../../../shared/safety';
import { AgentToolError, type AgentCallResult } from '../../safety';
import type { SenseCardSpec } from '../../senses';
import type { ChatSettingApplier } from '../chat-setting-applier';
import { currentValueLabel, settingValueLabel } from '../chat-setting-words';
import type { ClosingId } from './closing';
import type { CardTerms, InForce } from './in-force';

export interface ActiveCard {
  card: ChatSettingCardView;
  owner: number;
  spec: AgentSettingSpec | null;
  /** I-137: a sense card (spec is null then). */
  sense?: SenseCardSpec;
  /** Several open senses to close (./closing.ts): which of them each choice closes. `values` is empty then. */
  closes?: Map<string, readonly ClosingId[]>;
  values: Map<string, AgentSettingValue>;
  /** What the card says the tap does: the switches it turns on first, what it costs, whose voice it is (./in-force.ts). */
  terms?: CardTerms;
  /** Switches a tap on it has turned on already, where what it was for was then held back or failed (carryOut). They stay on: every last word of the card says so (cardEnd). */
  opened?: Set<AgentSettingId>;
  /** How often it has been told anew. */
  told?: number;
  /** Whose card it changes, when not the desktop companion's. */
  whose?: string;
  expiresAt: number;
}
/** What of the open card's keeper is needed here (electron/brain/chat-settings.ts). */
export interface CardDesk {
  inForce: Pick<InForce, 'terms'>;
  current(id: AgentSettingId): AgentSettingValue | null;
  detail(spec: AgentSettingSpec, value: AgentSettingValue, terms: CardTerms): string | undefined;
  publish(active: ActiveCard, state: ChatSettingCardState, message: string): ChatSettingCardView;
  expiry(): number;
  /** It takes no more taps. */
  drop(active: ActiveCard): void;
}

/** The card's last words where what it was for is not changed. The first is said when nothing at all is, the second beside a switch the tap has turned on. */
const ENDS = {
  again: ['刚才有东西变了，上面写的已经更新，设置还没有改。要改就再点一次。', '刚才有东西变了，上面写的已经更新，「{0}」还没有改。要改就再点一次。'],
  idle: ['现在改这一项看不出、也听不出变化了，设置没有改。', '现在改这一项看不出、也听不出变化了，「{0}」没有改。'],
  expired: ['这张卡片已过期，设置没有改。', '这张卡片已过期，「{0}」没有改。'],
  cancelled: ['已取消，设置没有改。', '已取消，「{0}」没有改。'],
  denied: ['你没有在确认框里允许，设置没有改。', '你没有在确认框里允许，「{0}」没有改。'],
} as const;
/** `end`: one of these, or a line of its own (why it failed). A switch the user has turned off again since is not named. */
export function cardEnd(active: ActiveCard, end: keyof typeof ENDS | { line: string }, current: CardDesk['current']): string {
  const on = [...active.opened ?? []].filter(id => current(id) === true).map(id => uiCopy(AGENT_SETTINGS.find(item => item.id === id)?.label ?? id));
  const line = typeof end === 'object' ? end.line : on.length ? uiCopy(ENDS[end][1], active.card.label) : uiCopy(ENDS[end][0]);
  return on.reduce((all, label) => uiCopy('{0}{1}', all, uiCopy('「{0}」刚才已经打开了，还开着。', label)), line);
}

/** The card's buttons and what each stands for. `told`: a card told anew has ids no earlier one had. */
export function choicesOf(spec: AgentSettingSpec, options: readonly AgentSettingValue[], proposed: AgentSettingValue, current: AgentSettingValue | null, told = 0): Pick<ActiveCard, 'values'> & Pick<ChatSettingCardView, 'choices'> {
  const ids = options.map((_value, index) => told ? `c${index}-${told}` : `c${index}`);
  return { values: new Map(options.map((value, index) => [ids[index]!, value])),
    choices: options.map((value, index) => ({ choiceId: ids[index]!, label: settingValueLabel(spec, value), proposed: value === proposed, current: value === current })) };
}

/** What the card said is no longer so (carryOut `moved`): it says it as it is now, with the choices that still do something, and waits for another tap. */
export function toldAnew(active: ActiveCard, spec: AgentSettingSpec, value: AgentSettingValue, desk: CardDesk): ChatSettingCardView {
  const terms = desk.inForce.terms(spec, [...active.values.values()]), current = desk.current(spec.id);
  if (!terms.options.length) {
    desk.drop(active);
    return desk.publish(active, 'expired', cardEnd(active, 'idle', desk.current));
  }
  const meant = [...active.values].find(([id]) => active.card.choices.some(choice => choice.proposed && choice.choiceId === id))?.[1];
  const proposed = meant !== undefined && terms.options.includes(meant) ? meant : terms.options.includes(value) ? value : terms.options[0]!;
  const { values, choices } = choicesOf(spec, terms.options, proposed, current, active.told = (active.told ?? 0) + 1), { detail: _old, ...card } = active.card, detail = desk.detail(spec, proposed, terms);
  Object.assign(active, { terms, values, expiresAt: desk.expiry() });
  active.card = { ...card, label: terms.label, current: currentValueLabel(spec, current), proposed: settingValueLabel(spec, proposed), choices, ...(detail ? { detail } : {}) };
  return desk.publish(active, 'open', cardEnd(active, 'again', desk.current));
}

/** Nothing about this value is so now that the card did not say: whose it is, a switch still to be turned on, a payment. Less of it is no other agreement (a switch is on by now, a voice has become free). */
const stillSaid = (said: CardTerms, now: CardTerms, value: AgentSettingValue): boolean =>
  now.options.includes(value) && now.label === said.label && now.gates.every(gate => said.gates.includes(gate)) && now.pays.every(what => said.pays.includes(what));

/** Writes it: the switches the card turns on with it, then the value. `moved`: something changed before a write had its turn, and that write was not made. */
export async function carryOut(active: ActiveCard, spec: AgentSettingSpec, value: AgentSettingValue, desk: CardDesk, apply: ChatSettingApplier): Promise<{ result: AgentCallResult; moved: boolean }> {
  let moved = false, result: AgentCallResult = { ok: true, result: null };
  const still = () => {
    if (active.terms && stillSaid(active.terms, desk.inForce.terms(spec, [value]), value)) return;
    moved = true;
    throw new AgentToolError('unavailable', '卡片上写的已经变了，这次什么都没改。');
  };
  try {
    still(); // now, before anything is asked or written, and again in each write's own turn
    for (const gate of active.terms?.gates ?? []) if (result.ok && desk.current(gate) !== true) {
      result = await apply(gate, true, undefined, still);
      if (result.ok) (active.opened ??= new Set()).add(gate);
    }
    if (result.ok) result = await apply(spec.id, value, active.whose, still);
  } catch { result = { ok: false, error: { code: 'failed', message: '操作失败。' } }; }
  return { result, moved: moved && !result.ok };
}
