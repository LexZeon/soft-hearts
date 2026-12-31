/**
 * The line under 「我在这里。」 on an empty chat page (docs/claude/2026-12-30-first-day.md). It starts as the neutral one (src/settings/layout.ts),
 * true in every case; it says "first" only when the host says she never talked with the user, and names what is hidden only when there is a
 * talk the page is not showing.
 */
import type { RecentChat } from '../../shared/memory';

export const WELCOME_NEUTRAL = '想说什么，就说吧。';
const WELCOME_FIRST = '开始你们的第一段对话吧。';
const WELCOME_HIDDEN = '上次聊的这会儿没有显示在这里（「允许记录」开着时才显示）。接着说就好。';

export function welcomeLine(recent: RecentChat | null | undefined, requestedFor: string | null, activeNow: string | null): string {
  if (!recent || !requestedFor || recent.characterId !== requestedFor || activeNow !== requestedFor) return WELCOME_NEUTRAL;
  if (recent.opened === false) return WELCOME_FIRST;
  return recent.hidden === true ? WELCOME_HIDDEN : WELCOME_NEUTRAL;
}
