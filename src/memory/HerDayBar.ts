// 「她的一天」: today's bar (I-287 step 1; docs/claude/2026-12-11-i287-step1-her-day-page.md). One whole day from midnight to midnight, so the part still to come reads as empty:
// with you, on the desktop, nobody saw her (and why), and the time that was not written down (hatched: a blank). Under it, the same in words, so nothing depends on colour.
// Not a chart to be studied: a quick look says how her day went. Pieces get their time on hover; the numbers are in the words under the bar.
import type { HerDayPageBar } from '../../shared/memory/her-day/page-view';
import type { UnseenReason } from '../../shared/memory/her-day/types';
import { uiText } from '../foundation/ui-language';
import { barSegments, barTotals, clockWords, durationWords, unseenWords, visibleSpan, type BarKind } from './her-day-words';

const KIND_WORDS: Record<BarKind, string> = { 'with-you': '和你在一起', seen: '她在桌面上', unseen: '没人看见她', hole: '这段时间没记下来' };
const ORDER: BarKind[] = ['with-you', 'seen', 'unseen', 'hole'];
/** The thinnest a piece is drawn (percent of the day, about 5 px on the narrowest window): the legend still says the real time. */
const MIN_PIECE = 0.9;
const REASONS: UnseenReason[] = ['closed', 'hidden', 'locked', 'sleep'];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};

export function renderBar(bar: HerDayPageBar): HTMLElement {
  const box = el('div', 'her-day-bar-box');
  const segments = barSegments(bar);
  const track = el('div', 'her-day-bar'); track.setAttribute('role', 'img');
  const totals = barTotals(segments);
  const summary = ORDER.filter(kind => totals.kinds[kind] > 0).map(kind => `${uiText(KIND_WORDS[kind])} ${durationWords(totals.kinds[kind])}`);
  track.setAttribute('aria-label', summary.length ? summary.join(uiText('；')) : uiText('今天还没有记下什么。'));
  for (const segment of segments) {
    const piece = el('span', `her-day-seg her-day-seg-${segment.kind}`);
    const seen = visibleSpan(segment.left, segment.width, MIN_PIECE);
    piece.style.left = `${seen.left}%`; piece.style.width = `${seen.width}%`;
    const why = segment.reason ? uiText('（{0}）', unseenWords(segment.reason)) : '';
    piece.title = `${clockWords(segment.from)}–${clockWords(segment.to)} · ${uiText(KIND_WORDS[segment.kind])}${why}`;
    track.append(piece);
  }
  const axis = el('div', 'her-day-axis');
  for (const hour of [0, 6, 12, 18, 24]) { const tick = el('span', '', `${hour}:00`); tick.style.left = `${hour / 24 * 100}%`; axis.append(tick); }
  box.append(track, axis);

  if (!segments.length) { box.append(el('p', 'hint', uiText('今天还没有记下什么。'))); return box; }
  const legend = el('ul', 'her-day-legend');
  for (const kind of ORDER) {
    if (!totals.kinds[kind] && !(kind === 'hole' && segments.some(s => s.kind === 'hole'))) continue;
    const item = el('li'); item.append(el('span', `her-day-swatch her-day-seg-${kind}`), document.createTextNode(`${uiText(KIND_WORDS[kind])} ${durationWords(totals.kinds[kind])}`));
    legend.append(item);
  }
  box.append(legend);
  const why = REASONS.filter(reason => totals.reasons[reason]).map(reason => uiText('{0}：{1}', unseenWords(reason), durationWords(totals.reasons[reason]!)));
  if (why.length) box.append(el('p', 'hint', uiText('没人看见她的时候，{0}', why.join(uiText('；')))));
  if (segments.some(s => s.kind === 'hole')) { const holes = el('p', 'hint', uiText('「没记下来」是不知道那段时间发生了什么，也不会补写。')); holes.append(el('span', 'her-day-then', uiText('原因可能是她的一天关着，或者当时没能记。'))); box.append(holes); }
  return box;
}
