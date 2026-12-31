// A long reply rests less, one click shows what has arrived (docs/claude/2026-12-21-long-reply-pace.md). The pace and the click in
// the paced readout, in the voice-following bubble, in the chat page and in the full-screen bubble hold.
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { ReplyPresentationState, type ReadoutClock } from '../src/brain/reply-presentation';
import { endsParagraph, pacedWaitMs, replyPaceFactor, PACE_FACTOR_MIN, PACE_PLAIN_CHARS } from '../shared/brain/reply-pace';
import { BubbleFollow } from '../shared/voice/bubble-follow';
import { IncrementalReplySegments } from '../shared/voice';
import { followChat, paintChatRow, plainClick, revealFromElsewhere, unmarkRows, replyStatusLine, revealReply, settleReadoutStatus, READOUT_STILL_SHOWING } from '../src/wiring/reply-reveal-wiring';
import { openedReadFrom } from '../electron/brain/reply-scroll';
import { wireReplyClick } from '../electron/brain/reply-click';

function fakeClock() {
  let now = 0, next = 0; const timers = new Map<number, { at: number; fn: () => void }>();
  const clock: ReadoutClock = { now: () => now, set: (fn, delay) => { const id = ++next; timers.set(id, { at: now + delay, fn }); return id as unknown as ReturnType<typeof setTimeout>; }, clear: id => { timers.delete(id as unknown as number); } };
  return { clock, get now() { return now; }, advance(ms: number) { const end = now + ms; for (;;) { const due = [...timers.entries()].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!due) break; timers.delete(due[0]); now = due[1].at; due[1].fn(); } now = end; } };
}

const LINES = ['很久很久以前，', '森林里住着一只小狐狸。', '它最喜欢在夜里数星星。', '有一天晚上，', '星星忽然少了一颗。', '小狐狸急得直转圈。', '“是谁拿走了它呢？”', '它决定出门去找一找。', '路上遇见了慢吞吞的老乌龟。', '老乌龟眯着眼睛笑了。'];
/** A story of exactly `length` code units, a paragraph every six sentences. */
function story(length: number): string {
  let out = '';
  for (let i = 0; out.length < length; i++) { out += LINES[i % LINES.length]; if (i % 6 === 5) out += '\n\n'; }
  return out.slice(0, length - 1) + '。';
}

interface Paint { at: number; text: string; told: string; ends: readonly number[] }
function readout() {
  const time = fakeClock(), s = new ReplyPresentationState(time.clock), paints: Paint[] = [];
  let finishedAt = -1;
  s.begin('r'); s.startReadout('r', (text, _raw, ends, told) => paints.push({ at: time.now, text, told, ends }));
  return { time, s, paints, last: () => paints.at(-1)!, finishedAt: () => finishedAt,
    give(raw: string, done = true) { s.readoutContent('r', raw); if (done) s.finishReadout('r', () => { finishedAt = time.now; }); } };
}
/** When each piece appeared, for a reply that arrived whole. */
function appear(raw: string) {
  const r = readout(); r.give(raw); r.time.advance(600_000);
  return r.paints.map(p => [p.at, p.text.length] as const);
}
/** R27's own schedule, written out: each piece held 250 ms + 70 ms a code unit, 0.65–4 s. */
function plainSchedule(raw: string) {
  const parser = new IncrementalReplySegments({ maxReplyChars: 100000, maxSegments: 100000 });
  const bounds = [...parser.push(raw), ...parser.finish()].map(p => p.end);
  const ends: number[] = [];
  let start = 0;
  for (const boundary of bounds) {
    if (boundary > start && ends.length && !raw.slice(start, boundary).trim()) { ends[ends.length - 1] = boundary; start = boundary; continue; }
    while (start > 0 && boundary - start > 48) { start += 48; ends.push(start); }
    if (boundary > start) { ends.push(boundary); start = boundary; }
  }
  let at = 0, from = 0;
  return ends.map(end => { const row = [at, end] as const; at += Math.max(650, Math.min(4000, 250 + (end - from) * 70)); from = end; return row; });
}

test('up to 150 characters a reply appears exactly as before, moment for moment', () => {
  assert.equal(PACE_PLAIN_CHARS, 150, 'the approved bound');
  for (const length of [12, 40, 90, 120, 150]) assert.deepEqual(appear(story(length)), plainSchedule(story(length)), `${length}`);
  assert.equal(replyPaceFactor(150), 1);
  assert.equal(pacedWaitMs(1020, 'a\n\nb', 1), 1020, 'no paragraph rest is added to a short reply');
});

test('past 150 the waits shrink gradually: no jump, and a longer reply never finishes sooner', () => {
  let previous = replyPaceFactor(PACE_PLAIN_CHARS);
  for (let length = PACE_PLAIN_CHARS + 1; length <= 3000; length++) {
    const factor = replyPaceFactor(length);
    assert.ok(factor <= previous && previous - factor < 0.01, `no jump at ${length}`);
    assert.ok(factor >= PACE_FACTOR_MIN);
    previous = factor;
  }
  const total = (length: number) => appear(story(length)).at(-1)![0];
  const times = [150, 160, 300, 450, 600, 750, 900, 1200].map(total);
  assert.deepEqual(times, [...times].sort((a, b) => a - b));
  assert.ok(total(160) / total(150) < 1.12, '10 characters more never changes the whole pace at once');
});

test('the 885-character story is out in 35 to 46 s (it took 80), still sentence by sentence', () => {
  const raw = story(885), rows = appear(raw), whole = rows.at(-1)![0];
  assert.ok(plainSchedule(raw).at(-1)![0] > 75_000, 'the old schedule, as measured in the app');
  assert.ok(whole >= 35_000 && whole <= 46_000, `${whole}`);
  assert.equal(rows.length, plainSchedule(raw).length, 'the same pieces, none merged or skipped');
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i][0] - rows[i - 1][0] >= 450, 'never a flood');
  // Generated at 40 characters a second, as a real reply arrives: the early sentences keep the ordinary pace, the rest quickens.
  const r = readout();
  for (let at = 40; at < raw.length; at += 40) { r.give(raw.slice(0, at), false); r.time.advance(1000); }
  r.give(raw); r.time.advance(600_000);
  assert.ok(r.finishedAt() >= 35_000 && r.finishedAt() <= 52_000, `${r.finishedAt()}`);
});

test('the rest at the end of a paragraph stays longer than inside one', () => {
  const raw = story(885), rows = appear(raw);
  const inside: number[] = [], closing: number[] = [];
  for (let i = 1; i < rows.length - 1; i++) {
    const [at, end] = rows[i], wait = rows[i + 1][0] - at, chars = end - rows[i - 1][1];
    if (chars >= 10 && chars <= 16) (endsParagraph(raw, end) ? closing : inside).push(wait);
  }
  assert.ok(closing.length && inside.length);
  assert.ok(Math.min(...closing) > Math.max(...inside) + 300, `${Math.min(...closing)} > ${Math.max(...inside)}`);
  assert.equal(endsParagraph('一。\n\n二', 2), true);
  assert.equal(endsParagraph('一。\n\n二', 4), true);
  assert.equal(endsParagraph('一。二', 2), false);
  assert.equal(endsParagraph('一。\n\n', 2), false, 'nothing follows');
});

test('a click shows all that has arrived at once, and what arrives later at once; her telling keeps its own pace', () => {
  const raw = story(600), plain = readout(), clicked = readout();
  plain.give(raw.slice(0, 500), false); clicked.give(raw.slice(0, 500), false);
  plain.time.advance(5000); clicked.time.advance(5000);
  assert.equal(clicked.s.unshown, 'r');
  assert.equal(clicked.s.reveal('other'), null);
  assert.equal(clicked.s.reveal(), 'r');
  assert.equal(clicked.last().text, raw.slice(0, 500));
  assert.equal(clicked.last().ends.at(-1)! <= 500, true);
  assert.ok(clicked.last().ends.length > 30, 'every finished sentence keeps its own bubble');
  assert.ok(clicked.last().told.length < 200, 'told is where she is, not what is on screen');
  assert.equal(clicked.s.unshown, null);
  assert.equal(clicked.s.reveal(), null, 'a second click changes nothing');
  clicked.give(raw); plain.give(raw);
  assert.equal(clicked.last().text, raw, 'the rest shows as it arrives');
  plain.time.advance(600_000); clicked.time.advance(600_000);
  // Her face and beats follow `told`: the very same schedule as without a click, so none is skipped and none fires early.
  const telling = (paints: Paint[]) => paints.filter((p, i) => i === 0 || p.told.length > paints[i - 1].told.length).map(p => [p.told.length, p.at]);
  assert.deepEqual(telling(clicked.paints), telling(plain.paints));
  assert.ok(clicked.paints.slice(-20).every(p => p.text === raw), 'the screen never goes back');
  assert.equal(clicked.finishedAt(), plain.finishedAt());
});

test('a click while her reading is paused (feeding) still shows the text; a send after a click cuts nothing', () => {
  const raw = story(400), r = readout();
  r.give(raw.slice(0, 200), false); r.time.advance(1000); r.s.pause();
  assert.equal(r.s.reveal(), 'r');
  r.give(raw.slice(0, 300), false);
  assert.equal(r.last().text, raw.slice(0, 300));
  r.s.resume(); r.give(raw);
  assert.equal(r.s.interrupt(), null, 'you saw all of it');
  const unclicked = readout(); unclicked.give(raw); unclicked.time.advance(1000);
  assert.ok(unclicked.s.interrupt()!.shown < raw.length);
});

test('read aloud: the click releases the held words and nothing else; the status says complete only when all shows', () => {
  const raw = story(300), r = readout();
  r.give(raw);
  const follow = new BubbleFollow(); follow.begin('r', 0, 'sentence');
  const released: string[] = [];
  const view = { get holding() { return follow.holding(follow.replyId) ? follow.replyId : null; }, over(id: string, why: 'click') { released.push(why); follow.release(id, why); } };
  assert.equal(revealReply(r.s, view), 'r');
  assert.deepEqual(released, ['click']);
  assert.equal(follow.cap('r', 10), null);
  assert.equal(r.last().text, raw);
  assert.equal(revealReply(r.s, view), null);
  // The readout had already drained while her voice still held the bubble: the click still releases it.
  follow.begin('q', 0, 'sentence');
  assert.equal(revealReply(r.s, view), 'q');
  // Another reply's click releases nothing.
  follow.begin('z', 0, 'sentence');
  assert.equal(revealReply(r.s, view, 'r'), null);
  assert.equal(follow.holding('z'), true);

  assert.equal(replyStatusLine('done', true, true), READOUT_STILL_SHOWING);
  assert.equal(replyStatusLine('done', false, true), '回复完成');
  assert.equal(replyStatusLine('done', false, false), '本次未返回回复正文');
  assert.equal(replyStatusLine('error', true, true), '这句她没接上');
  const line = { textContent: READOUT_STILL_SHOWING as string | null };
  settleReadoutStatus(line); assert.equal(line.textContent, '回复完成');
  line.textContent = '正在回复…'; settleReadoutStatus(line); assert.equal(line.textContent, '正在回复…');
});

test('the chat page takes a plain click only: not a selection, a drag, another button or a control', () => {
  const click = { button: 0, clientX: 10, clientY: 10, target: { closest: () => null } };
  assert.equal(plainClick(click, { x: 10, y: 10 }, ''), true);
  assert.equal(plainClick(click, { x: 40, y: 10 }, ''), false);
  assert.equal(plainClick(click, { x: 10, y: 10 }, '几个字'), false);
  assert.equal(plainClick({ ...click, button: 2 }, null, ''), false);
  assert.equal(plainClick({ ...click, target: { closest: () => ({}) } }, null, ''), false);
});

test('the bubble page asks for the click only on the bubble itself, only while there is something to give', () => {
  const sent: [string, unknown][] = [], handlers = new Map<string, (event: unknown) => void>(), classes = new Set<string>();
  const root = { classList: { toggle(name: string, on: boolean) { if (on) classes.add(name); else classes.delete(name); }, remove(name: string) { classes.delete(name); } } };
  const click = wireReplyClick({
    document: { documentElement: root, getElementById: () => ({ getBoundingClientRect: () => ({ left: 10, right: 110, top: 50, bottom: 90, width: 100, height: 40 }) }) } as unknown as Document,
    window: { addEventListener: (type: string, fn: (event: unknown) => void) => handlers.set(type, fn) } as unknown as Window,
    over: on => sent.push(['over', on]), open: () => sent.push(['open', undefined]),
  });
  const at = (type: string, x: number, y: number, more: object = {}) => handlers.get(type)!({ clientX: x, clientY: y, button: 0, ...more });
  at('mousemove', 50, 60); at('click', 50, 60);
  assert.deepEqual(sent, [], 'nothing to show: the bubble takes no notice');
  click.set(true);
  at('mousemove', 50, 20); assert.deepEqual(sent, [], 'the empty room above the bubble stays click-through');
  at('click', 50, 20); assert.deepEqual(sent, []);
  at('mousemove', 50, 60); at('mousemove', 51, 60);
  assert.deepEqual(sent, [['over', true]]);
  assert.ok(classes.has('reply-over'));
  at('click', 50, 60, { button: 2 }); at('click', 50, 60);
  assert.deepEqual(sent.slice(1), [['open', undefined]]);
  at('mouseout', 0, 0, { relatedTarget: null });
  assert.deepEqual(sent.at(-1), ['over', false]);
  assert.equal(openedReadFrom({ scrollTop: 0, clientHeight: 165, scrollHeight: 148 }), 100);
  assert.equal(openedReadFrom({ scrollTop: 0, clientHeight: 44, scrollHeight: 20 }), 0);
});

/** A reply of exactly `length` code units in one writing style, a paragraph every four sentences. */
function styled(sentence: string, length: number): string {
  let out = '';
  for (let i = 1; out.length < length; i++) { out += sentence; if (i % 4 === 0) out += '\n\n'; }
  return out.slice(0, length);
}
const LONG_STYLES = {
  zh: '小狐狸在山坡上醒来了，她先伸了一个很长很长的懒腰，然后看了看天。',
  en: 'The little fox woke up on the hillside and took a very long, slow stretch before she looked around. ',
};

test('long sentences and English are not raced: 885 characters still take 35 to 50 s, short replies stay exact', () => {
  for (const [name, sentence] of Object.entries(LONG_STYLES)) {
    assert.deepEqual(appear(styled(sentence, 150)), plainSchedule(styled(sentence, 150)), name);
    const whole = appear(styled(sentence, 885)).at(-1)![0];
    assert.ok(whole >= 35_000 && whole <= 50_000, `${name} ${whole}`);
    // Whole sentences only: a cut-off last one would leave its wait out of the total.
    const totals = Array.from({ length: 60 }, (_, i) => appear(styled(sentence, 9000).match(/[^。.]+[。.]\s*/g)!.slice(0, i + 1).join('')).at(-1)![0]);
    assert.deepEqual(totals, [...totals].sort((a, b) => a - b), `${name}: a longer reply never finishes sooner`);
  }
});

test('a readout that is cancelled or replaced says so, so its old row stops offering a click', () => {
  let gone = 0;
  const s = new ReplyPresentationState(fakeClock().clock, undefined, { dropped: () => gone++ });
  s.begin('one'); s.startReadout('one', () => {}); s.readoutContent('one', story(300));
  s.begin('two'); s.startReadout('two', () => {});
  assert.equal(gone, 1);
  s.readoutContent('two', story(300)); s.interrupt();
  assert.equal(gone, 2);
  const marked = new Set(['message-unshown']);
  unmarkRows({ querySelectorAll: () => [{ classList: { remove: (name: string) => marked.delete(name) } } as unknown as Element] });
  assert.equal(marked.size, 0);
});

/** The chat page's row and list: what was written to them, and how. */
function chatRow() {
  const writes: string[] = [];
  let data = '';
  const node = { nodeType: 3, get data() { return data; }, appendData(more: string) { writes.push('append'); data += more; } };
  const body = { get textContent() { return data; }, set textContent(v: string | null) { writes.push('replace'); data = v ?? ''; }, get firstChild() { return data ? node : null; }, get lastChild() { return data ? node : null; } };
  return { body: body as unknown as HTMLElement, writes };
}

test('after a click the chat page stays where you read and keeps your selection', () => {
  const row = chatRow(), box = { scrollTop: 400, scrollHeight: 2650 };
  paintChatRow(row.body, box, '第一句。', false);
  assert.equal(box.scrollTop, 2650, 'before a click the page follows her, as before');
  box.scrollTop = 0; row.writes.length = 0;
  paintChatRow(row.body, box, '第一句。', true);
  assert.deepEqual([box.scrollTop, row.writes], [0, []], 'the same words: nothing is written, so a selection stays');
  paintChatRow(row.body, box, '第一句。第二句。', true);
  assert.deepEqual([box.scrollTop, row.writes], [0, ['append']], 'more words are added after what you may have selected');
  followChat(box, true); assert.equal(box.scrollTop, 0);
  followChat(box, false); assert.equal(box.scrollTop, 2650);
  const r = readout(); r.give(story(300));
  assert.equal(r.s.revealed('r'), false); r.s.reveal(); assert.equal(r.s.revealed('r'), true); assert.equal(r.s.revealed('x'), false);
});

test('a click in the other window opens this bubble before the words arrive', () => {
  const r = readout(); r.give(story(300));
  const order: string[] = [];
  const s = { reveal: (id?: string) => { order.push('paint'); return r.s.reveal(id); }, get unshown() { return r.s.unshown; } };
  revealFromElsewhere(s, { holding: null, over() {} }, { openAnswer: id => order.push(`open ${id}`) }, 'r');
  assert.deepEqual(order, ['open r', 'paint']);
});

test('a long reply never rests longer anywhere than a short one would (c616: a two-character line closing a paragraph did)', () => {
  const plain = (chars: number) => Math.max(650, Math.min(4000, 250 + chars * 70));
  for (const length of [160, 244, 600, 885, 3000]) for (const chars of [1, 2, 5, 9, 15, 30, 60]) for (const gap of ['\n\n', '\n', '']) {
    const piece = '一'.repeat(chars - 1) + '。', lead = '二'.repeat(20), raw = lead + piece + gap + '三'.repeat(length), end = lead.length + chars;
    assert.ok(pacedWaitMs(plain(chars), raw, end, chars) <= plain(chars), `${chars} characters${gap ? ' closing a paragraph' : ''} in ${length}`);
  }
  // Its paragraph still rests longer than its sentences do.
  const raw = '一'.repeat(140) + '嗯。\n\n' + '二'.repeat(100);
  assert.equal(pacedWaitMs(650, raw, 142, 2), 650);
  assert.ok(pacedWaitMs(650, raw.replace('\n\n', ''), 142, 2) < 650);
});

test('a reply replaced by the next one stays where it was: how far you saw is told to her, the rest is not put on screen (2026-12-21, I-177)', () => {
  const raw = story(600), r = readout();
  r.give(raw); r.time.advance(3000);
  const shown = r.last().text.length;
  assert.ok(shown > 0 && shown < raw.length);
  const cut = r.s.interrupt(); // the send, before the new reply begins
  assert.deepEqual(cut, { id: 'r', shown });
  r.s.begin('next'); r.s.startReadout('next', () => {}); r.time.advance(600_000);
  assert.equal(r.last().text.length, shown);
});
