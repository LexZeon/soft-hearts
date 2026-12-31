// The line under a Drama 3 voice id box when her card names none and her model's bound voice reads her (Codex T-1806, T-1807, T-1808).
// The reading comes from shared/voice/bound-voice-in-use.ts (the resolver's own answer); this file only words it and sets the placeholder to match.
// While a voice write is owed (T-1836 group 7 step 5, T-1839) the bound voice does not read her yet: the line says what plays now and what plays once the write lands.
import type { BoundVoiceReading } from '../../shared/foundation/bound-voice-reading';
import type { TtsProvider } from '../../shared/foundation/tts-config';
import { boundVoiceActions } from './bound-voice-actions';
import { currentUiLanguage, uiTemplate, uiText } from './ui-language';

const shortId = (id: string): string => (Array.from(id).length > 20 ? `${Array.from(id).slice(0, 20).join('')}…` : id);

/** What the page says when the bound voice reads her. */
export function boundVoiceNote(id: string): string {
  return uiTemplate`现在用的是这个模型绑定的声音（编号 ${shortId(id)}），卡上没填。这里留空保存，不会清掉它。`;
}
/** What the page says while the bound voice only takes over once a pending write lands: `nowId` is what plays until then (null: no Drama 3 voice). */
export function pendingBoundVoiceNote(id: string, nowId: string | null): string {
  return nowId
    ? uiTemplate`补写成功后会用这个模型绑定的声音（编号 ${shortId(id)}）；现在还在用卡上的声音（编号 ${shortId(nowId)}）。`
    : uiTemplate`补写成功后会用这个模型绑定的声音（编号 ${shortId(id)}）；现在还没有用 Drama 3 的声音。`;
}
/** What the page says when the bound voice is wanted but this month's Drama 3 limit is used up (the monthly line on the voice panel names the limit itself). */
export function budgetBoundVoiceNote(id: string, pending = false, noDramaNow = false): string {
  // DeepSeek c611 10: a write is owed and no Drama 3 voice plays now (her card's own voice does): the limit only decides what the write will bring, never what plays now.
  if (pending && noDramaNow) return uiTemplate`现在读她的不是 Drama 3 的声音；补写成功后会用这个模型绑定的声音（编号 ${shortId(id)}），但本月额度用完了，到时会先用她自己的乐器声；额度回来后才用它。`;
  if (pending) return uiTemplate`这个模型绑定的声音（编号 ${shortId(id)}）本月额度用完了，现在先用她自己的乐器声；额度回来后先按卡上现有的声音读，补写成功后才用它。`;
  return uiTemplate`这个模型绑定的声音（编号 ${shortId(id)}）本月额度用完了，现在先用她自己的乐器声；下个月或调高上限后会回到它。`;
}
/**
 * Codex T-1938/T-1940: a reading is under way and the limit moved in the middle of it, so this reading and the next one use different voices. The note says both and never
 * "the limit is used up" about a reading that is still going in the bound voice (or the reverse). `reading.budget` describes this reading; the next one is the other side.
 */
export function readingSplitNote(reading: BoundVoiceReading): string {
  const id = shortId(reading.id), now = reading.pending?.nowId ? shortId(reading.pending.nowId) : null;
  if (reading.thisId) { // DeepSeek c611 3: the binding changed in the middle of a reading; it carries on in the voice it started in
    const was = shortId(reading.thisId);
    if (reading.nextBudget) return uiTemplate`这次朗读继续用开始时的声音（编号 ${was}）；本月额度已经用完，下一次朗读会改用她自己的乐器声。`;
    return now
      ? uiTemplate`这次朗读继续用开始时的声音（编号 ${was}）；下一次朗读先用卡上的声音（编号 ${now}），补写成功后才用这个模型绑定的声音（编号 ${id}）。`
      : uiTemplate`这次朗读继续用开始时的声音（编号 ${was}）；下一次朗读会用这个模型绑定的声音（编号 ${id}）。`;
  }
  if (reading.thisOther) { // DeepSeek c612 3: this reading is on another voice the limit did not choose; name it, then say what the next one uses
    const head = reading.thisOther === 'instrument' ? uiText('这次朗读继续用她自己的乐器声；') : reading.thisOther === 'bailian' ? uiText('这次朗读继续用百炼的声音；') : uiText('这次朗读继续用系统声音；');
    if (reading.nextBudget) return head + uiText('本月额度已经用完，下一次朗读会改用她自己的乐器声。');
    return head + (now ? uiTemplate`下一次朗读先用卡上的声音（编号 ${now}），补写成功后才用这个模型绑定的声音（编号 ${id}）。` : uiTemplate`下一次朗读会用这个模型绑定的声音（编号 ${id}）。`);
  }
  if (reading.budget) return now
    ? uiTemplate`这次朗读继续用她自己的乐器声；按现在的额度，下一次朗读先用卡上的声音（编号 ${now}），补写成功后才用这个模型绑定的声音（编号 ${id}）。`
    : uiTemplate`这次朗读继续用她自己的乐器声；按现在的额度，下一次朗读会用这个模型绑定的声音（编号 ${id}）。`;
  return now
    ? uiTemplate`这次朗读继续用卡上的声音（编号 ${now}）；本月额度已经用完，下一次朗读会改用她自己的乐器声；额度回来且补写成功后才用这个模型绑定的声音（编号 ${id}）。`
    : uiTemplate`这次朗读继续用这个模型绑定的声音（编号 ${id}）；本月额度已经用完，下一次朗读会改用她自己的乐器声。`;
}
/** The placeholder of the id box: what leaving it empty will really do. */
export function emptyVoicePlaceholder(bound: BoundVoiceReading | undefined, fallback: string): string {
  if (!bound) return fallback;
  return bound.pending ? uiText('不填，补写成功后用这个模型绑定的声音') : uiText('不填就继续用这个模型绑定的声音');
}

/** Who reads her, in the words the line before and after taking the bound voice off uses. */
const reader = (provider: TtsProvider): string => {
  const name = uiText(provider === 'instrument' ? '她自己的乐器声' : provider === 'system' ? '系统声音' : provider === 'bailian' ? '百炼的声音' : 'Drama 3 的声音');
  return currentUiLanguage() === 'en' ? name.replace(/^(Her|System)\b/, word => word.toLowerCase()) : name; // inside a sentence, not a list entry
};
/** What the page says beside the button: who she will sound like, and that a voice held on another model goes there too. */
export function unbindOfferNote(after: TtsProvider, borrowed: boolean): string {
  const line = uiTemplate`解除后，她改用${reader(after)}读。`;
  return borrowed ? `${line}${uiText('这个声音记在另一个模型上，解除后换回那个模型也不会再用。')}` : line;
}
/** What the page says once it is off. */
export const unboundNote = (after: TtsProvider): string => uiTemplate`已解除这个模型绑定的声音，现在用${reader(after)}读她。`;

const actionButton = (id: string, label: string, run: () => Promise<void>): HTMLButtonElement => {
  const button = document.createElement('button'); button.type = 'button'; button.className = `subtle ${id}`; button.textContent = label;
  button.onclick = () => { button.disabled = true; void run(); };
  return button;
};

/** The note and the placeholder of one id box; `update()` after the box's value or the saved state changes. `bound()` is the bound voice reading, or undefined. */
export function attachBoundVoiceNote(input: HTMLInputElement, bound: () => BoundVoiceReading | undefined, fallbackPlaceholder: string, shows: () => boolean = () => true,
  about: () => string | undefined = () => undefined): { root: HTMLParagraphElement; update(): void } {
  const root = document.createElement('p'); root.className = 'hint bound-voice-note'; root.hidden = true;
  const update = (): void => {
    const typed = input.value.trim(), wanted = shows() ? bound() : undefined;
    const reading = typed === '' ? wanted : undefined; // the placeholder is about leaving the box empty
    // Codex T-1938: while a write is owed the box still holds the voice that plays now; the note stays so the page says what plays now and after the write. Another id typed is a new choice: no note.
    const shown = reading ?? (wanted?.pending?.nowId && typed === wanted.pending.nowId ? wanted : undefined);
    root.hidden = !shown; root.textContent = !shown ? '' : shown.nextDiffers ? readingSplitNote(shown) : shown.budget ? budgetBoundVoiceNote(shown.id, !!shown.pending, shown.pending?.nowId === null) : shown.pending ? pendingBoundVoiceNote(shown.id, shown.pending.nowId) : boundVoiceNote(shown.id);
    input.placeholder = emptyVoicePlaceholder(reading, fallbackPlaceholder);
    // Taking it off, and back (2026-12-22): only with an empty box; while a write is owed the voice is not reading yet, so nothing is offered.
    const actions = typed === '' && shows() ? boundVoiceActions() : null;
    const offer = shown && !shown.pending ? actions?.offer(about()) : null, gone = shown ? null : actions?.undone(about());
    if (offer) root.append?.(currentUiLanguage() === 'en' ? ' ' : '', unbindOfferNote(offer.after, offer.borrowed), ' ', actionButton('bound-voice-unbind', uiText('解除这个模型绑定的声音'), () => actions!.remove()));
    if (gone) { root.hidden = false; root.textContent = unboundNote(gone.after); root.append?.(' ', actionButton('bound-voice-restore', uiText('撤回'), () => actions!.undo())); }
  };
  input.addEventListener?.('input', update); update(); // ?. : the page tests' element stand-ins have no listeners
  return { root, update };
}
