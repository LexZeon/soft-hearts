// C6 (2026-12-26): when one of her alarms fires, as the English profile page words it. The Chinese one is describeTrigger (prompt.ts), which
// is also what her prompt reads; this is only ever shown to the user. Pure.
import type { AlarmEvent, AlarmView } from './interface';
import { cleanAlarmWords } from './parse';
import { ALARM_KNOBS } from './knobs';

const EVENTS: Readonly<Record<AlarmEvent, string>> = {
  back: 'you are back at your seat', 'first-today': 'you first meet today', 'fullscreen-back': 'you come out of a full-screen program',
  'user-sleep': 'you say you are going to sleep', 'video-end': 'the video ends', sitting: 'you have been sitting for a long time',
  'screen-error': 'an error shows on the screen', 'game-over': 'the game is lost', win: 'the game is won', 'download-done': 'a download finishes',
  kiss: 'you kiss', hug: 'you hug', 'late-night': 'you are still at the computer late at night',
};

function time(at: number, now?: number): string {
  const d = new Date(at), hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (now !== undefined && d.toDateString() === new Date(now).toDateString()) return `today ${hm}`;
  return `${d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}, ${hm}`;
}

export function englishPageTrigger(alarm: Pick<AlarmView, 'at' | 'on' | 'talk'>, now?: number): string {
  const when = alarm.at === null ? '' : time(alarm.at, now);
  const waits = alarm.on ? EVENTS[alarm.on] ?? 'that happens' : alarm.talk ? `you say "${cleanAlarmWords(alarm.talk, ALARM_KNOBS.talkChars)}"` : '';
  if (!waits) return when.charAt(0).toUpperCase() + when.slice(1);
  return when ? `After ${when}, when ${waits}` : `When ${waits}`;
}
