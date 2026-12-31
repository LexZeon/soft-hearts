// I-067 host side: read a card file's text the same way the importer does, then run the pure lint. A file that cannot be
// read gets no reminders here (the import itself says why); a lint problem never stops an import or an update.
import { cardLintNotice, lintCharacterCard } from '../../shared/cards/character-card-lint';
import { t } from '../../shared/foundation/ui-language';
import { readCharacterCardFile } from './character-card-update';
import { unusedCardFields } from './character-card-text';

const UNUSED_NAMES: Readonly<Record<string, string>> = { creator_notes: '作者备注', alternate_greetings: '备用开场白', post_history_instructions: '历史后指令' };
/** One line naming what the file had that she does not use, or nothing. */
function unusedNote(text: string): string | undefined {
  const names = unusedCardFields(text).map(key => t('{0}（{1}）', { 0: t(UNUSED_NAMES[key]!), 1: key }));
  return names.length ? t('这些内容没有用上：{0}。', { 0: names.join(t('、')) }) : undefined;
}

export function lintCardFileText(text: string, existingNames?: readonly string[]): string[] {
  try { return lintCharacterCard(readCharacterCardFile(text).draft, existingNames ? { existingNames } : {}); } catch { return []; }
}
/** The notice to show after an import/update: the card's own notice (if any) plus the reminders. */
export function withCardLint<T extends { notice?: string }>(result: T, text: string, existingNames?: readonly string[]): T {
  const unused = unusedNote(text), lint = cardLintNotice(lintCardFileText(text, existingNames), result.notice);
  const notice = [lint, unused].filter(Boolean).join(' ') || undefined;
  return notice === undefined || notice === result.notice ? result : { ...result, notice };
}
