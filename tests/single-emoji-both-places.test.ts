// The standalone emoji in the small window and in full screen.
// Record: docs/claude/2026-11-30-emoji-both-places.md. The small window's surface itself: tests/single-emoji-window.test.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_EMOJI_SETTINGS, EMOJI_CATALOG, emojiDensity, type EmojiId } from '../shared/stage/single-emoji';
import { SingleEmojiCues, EMOJI_SHOW_MS, type SingleEmojiCue } from '../electron/stage/single-emoji-cues';
import { SingleEmojiOut } from '../electron/stage/single-emoji-out';
import { UnboundEmojiBridge } from '../electron/unbound/emoji-bridge';
import { UNBOUND_EMOJI_EVENT, parseUnboundEmoji, parseUnboundEmojiReport } from '../shared/unbound/emoji';
import { UNBOUND_REQUESTS } from '../shared/unbound/scene';
import { EMOJI_SIZE, emojiSize, headFromLips, placeEmoji } from '../shared/stage';
import { layoutEmoji, layoutSingleEmoji } from '../electron/stage/single-emoji-layout';
import { rectHitsHead } from '../shared/unbound/typing';
import { HerEmoji } from '../src/unbound/emoji';
import { HEAD_TELL_MS, HeadTeller } from '../src/stage/head-teller';

const settings = (selected: EmojiId[] = EMOJI_CATALOG.map(entry => entry.id), enabled = true) => ({ ...structuredClone(DEFAULT_EMOJI_SETTINGS), enabled, selected, playfulOnly: false });
const EMOJI_QUIET_MS = emojiDensity('sometimes')!.quietMs;
function cuesWith(options: { selected?: EmojiId[]; enabled?: boolean; available?: () => boolean; room?: () => boolean } = {}) {
  const shown: SingleEmojiCue[] = [], clock = { now: 100_000 };
  const cues = new SingleEmojiCues({ context: () => 'scope', settings: () => settings(options.selected, options.enabled ?? true), available: options.available ?? (() => true),
    show: cue => { if (options.room && !options.room()) return false; shown.push(cue); return true; }, hide: () => {} }, () => clock.now);
  return { cues, shown, clock };
}

test('a preview is your own press: it never waits for the quiet time, and the next one comes by itself only after it', async () => {
  const { cues, shown, clock } = cuesWith();
  for (const id of ['smile', 'laugh', 'heart'] as const) {
    const answer = cues.preview(id, 'scope');
    cues.answered(shown.at(-1)!.id, true);
    assert.equal(await answer, 'shown', `${id}: three previews in the same moment`);
  }
  assert.deepEqual(shown.map(cue => cue.catalogId), ['smile', 'laugh', 'heart']);
  assert.equal(shown.at(-1)!.replyId, null);
  clock.now += EMOJI_QUIET_MS - 1;
  assert.equal(cues.offerMood('reply-1', 'happy', 'scope'), false, 'by itself: still quiet');
  clock.now += 1;
  assert.equal(cues.offerMood('reply-2', 'happy', 'scope'), true);
  assert.equal(shown.at(-1)!.replyId, '2', 'the reply it came with, so that it goes to whoever said it');
  cues.dispose();
});

test('a preview says what really happened: shown, off, not on screen, did not come', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  assert.equal(await cuesWith({ enabled: false }).cues.preview('smile', 'scope'), 'off');
  assert.equal(await cuesWith({ selected: ['heart'] }).cues.preview('smile', 'scope'), 'off');
  assert.equal(await cuesWith({ available: () => false }).cues.preview('smile', 'scope'), 'hidden');
  assert.equal(await cuesWith({ room: () => false }).cues.preview('smile', 'scope'), 'missed');
  const { cues, shown } = cuesWith();
  const never = cues.preview('smile', 'scope');
  cues.answered('single-emoji-99', true); // not this one
  t.mock.timers.tick(EMOJI_SHOW_MS + 1);
  assert.equal(await never, 'missed', 'accepted, but the surface never put it on screen');
  const refused = cues.preview('laugh', 'scope');
  cues.answered(shown.at(-1)!.id, false);
  assert.equal(await refused, 'missed');
  const replaced = cues.preview('heart', 'scope'), next = cues.preview('sad', 'scope');
  assert.equal(await replaced, 'replaced', 'taken back by the next press');
  cues.answered(shown.at(-1)!.id, true);
  assert.equal(await next, 'shown');
  cues.dispose();
});

test('of the emoji that fit her mood, the one not seen for longest comes next; each ticked one with a mood gets its turn', () => {
  const { cues, shown, clock } = cuesWith();
  const turn = (mood: string) => { clock.now += EMOJI_QUIET_MS; assert.equal(cues.offerMood(`reply-${clock.now}`, mood, 'scope'), true, mood); return shown.at(-1)!.catalogId; };
  assert.deepEqual([turn('happy'), turn('happy'), turn('happy')], ['smile', 'laugh', 'smile']);
  for (const mood of ['calm', 'close', 'content', 'excited', 'concerned', 'disappointed', 'upset', 'longing', 'sad', 'relieved', 'tense-expectation', 'afraid']) for (let i = 0; i < 4; i++) turn(mood);
  const never = EMOJI_CATALOG.map(entry => entry.id).filter(id => !shown.some(cue => cue.catalogId === id));
  assert.deepEqual(never, ['sleepy'], 'only the preview shows 困倦 (no mood label says it)');
  cues.dispose();
});

test('full screen: the cue goes to her page while she is out, with the character\'s own picture when there is one; a late picture is dropped', async () => {
  let out = true; const sent: unknown[] = []; let cleared = 0; const pictures = new Map<EmojiId, Promise<string | null>>();
  const surface = new SingleEmojiOut({ out: () => out, show: (value, replyId) => { sent.push([value, replyId]); return true; }, clear: () => { cleared++; } },
    id => pictures.get(id) ?? Promise.resolve(null), () => 1_000);
  const cue = (id: string, catalogId: EmojiId = 'heart', replyId: string | null = null): SingleEmojiCue => ({ id, catalogId, context: 'scope', expiresAt: 3_600, replyId });
  assert.equal(surface.show(cue('single-emoji-1', 'heart', 'r1')), true);
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(sent, [[{ token: 'single-emoji-1', catalogId: 'heart', png: null, ms: 2_600 }, 'r1']]);
  surface.clear(); assert.equal(cleared, 1); surface.clear(); assert.equal(cleared, 1, 'nothing left to take away');
  let give!: (value: string | null) => void;
  pictures.set('smile', new Promise(resolve => { give = resolve; }));
  surface.show(cue('single-emoji-2', 'smile')); surface.clear(); give('data:image/png;base64,AAAA');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sent.length, 1, 'taken back before its picture came');
  pictures.set('sad', Promise.reject(new Error('unreadable')));
  surface.show(cue('single-emoji-3', 'sad')); await new Promise(resolve => setImmediate(resolve));
  assert.equal(sent.length, 2, 'an unreadable picture falls back to the glyph');
  out = false;
  assert.equal(surface.show(cue('single-emoji-4')), 'hidden');
});

test('full screen, the host: only the window she is shown in, only the last token, only the closed shape', () => {
  const win = { id: 1 }, other = { id: 2 }; let shown: typeof win | null = win;
  const sent: [string, any, string | null][] = [], told: [string, boolean][] = [];
  const handlers = new Map<string, (from: typeof win, value: unknown) => unknown>();
  const bridge = new UnboundEmojiBridge<typeof win>({ shown: () => shown, send: (channel, value, replyId) => { sent.push([channel, value, replyId]); } });
  bridge.register((channel, operation) => { handlers.set(channel, operation as never); });
  bridge.answered = (token, ok) => { told.push([token, ok]); };
  const answer = (from: typeof win, value: unknown) => handlers.get(UNBOUND_REQUESTS.emojiShown)!(from, value);
  const emoji = { token: 'single-emoji-7', catalogId: 'heart' as const, png: null, ms: 2_600 };
  assert.equal(bridge.show(emoji, 'r9'), true);
  assert.deepEqual(sent, [[UNBOUND_EMOJI_EVENT, emoji, 'r9']]);
  answer(other, { token: 'single-emoji-7', shown: true }); answer(win, { token: 'single-emoji-6', shown: true }); answer(win, { token: 'single-emoji-7', shown: 'yes' }); answer(win, null);
  assert.deepEqual(told, []);
  answer(win, { token: 'single-emoji-7', shown: true });
  assert.deepEqual(told, [['single-emoji-7', true]]);
  bridge.clear(); assert.deepEqual(sent.at(-1), [UNBOUND_EMOJI_EVENT, null, 'r9'], 'taken away where it went');
  answer(win, { token: 'single-emoji-7', shown: false }); assert.equal(told.length, 1, 'taken back: no longer the last one');
  assert.equal(bridge.show({ ...emoji, catalogId: 'file:///x' } as never, null), false);
  shown = null;
  assert.equal(bridge.show(emoji, null), false, 'she is not out');
  const before = sent.length; bridge.clear(); assert.equal(sent.length, before);
});

test('the wire shapes are closed', () => {
  const good = { token: 'single-emoji-1', catalogId: 'smile', png: 'data:image/png;base64,AAAA', ms: 10 };
  assert.deepEqual(parseUnboundEmoji({ ...good, extra: 1 }), good);
  for (const bad of [null, [], 'x', { ...good, token: 'x' }, { ...good, catalogId: 'nope' }, { ...good, png: 'https://x/y.png' }, { ...good, png: undefined }, { ...good, ms: 0 }, { ...good, ms: 60_000 }, { ...good, ms: NaN }])
    assert.equal(parseUnboundEmoji(bad), null, JSON.stringify(bad));
  for (const bad of [null, { token: 'single-emoji-1' }, { token: 1, shown: true }, { token: 'single-emoji-1', shown: 1 }]) assert.equal(parseUnboundEmojiReport(bad), null);
});

test('where it goes: beside the upper part of her head, inside the area, never over her head or what is there; kept while free; no place: null', () => {
  const area = { x: 0, y: 0, width: 1536, height: 864 }, head = { x: 1200, y: 400, r: 90 };
  const rect = (spot: { x: number; y: number; size: number }) => ({ x: spot.x, y: spot.y, width: spot.size, height: spot.size });
  const first = placeEmoji(head, area, [])!;
  assert.equal(first.place, 'right-up');
  assert.equal(rectHitsHead(rect(first), head), false);
  assert.equal(first.size, emojiSize(head));
  const bubbleAbove = { x: 1030, y: 200, width: 340, height: 100 }, boxRight = { x: 1304, y: 361, width: 320, height: 78 };
  const beside = placeEmoji(head, area, [bubbleAbove, boxRight])!;
  for (const taken of [bubbleAbove, boxRight]) assert.equal(beside.x < taken.x + taken.width && beside.x + beside.size > taken.x && beside.y < taken.y + taken.height && beside.y + beside.size > taken.y, false);
  assert.equal(placeEmoji(head, area, [], 'left-up')!.place, 'left-up', 'it does not jump while its place is free');
  assert.equal(placeEmoji(head, area, [{ x: 0, y: 0, width: 1130, height: 864 }], 'left-up')!.place, 'right-up', 'taken: the next one');
  const atEdge = placeEmoji({ x: 1490, y: 400, r: 90 }, area, [])!;
  assert.ok(atEdge.x >= 0 && atEdge.x + atEdge.size <= area.width); assert.equal(atEdge.place, 'left-up');
  assert.equal(placeEmoji(head, area, [area]), null);
  assert.equal(placeEmoji({ ...head, r: NaN }, area, []), null);
  // a display left of the main one: screen coordinates are negative there
  const second = placeEmoji({ x: -300, y: 400, r: 90 }, { x: -1536, y: 0, width: 1536, height: 864 }, [])!;
  assert.ok(second.x > -1536 && second.x + second.size <= -EDGE_OF_SCREEN);
});
const EDGE_OF_SCREEN = 8;

//
const box = (spot: { x: number; y: number; size: number }) => ({ x: spot.x, y: spot.y, width: spot.size, height: spot.size });
const over = (a: { x: number; y: number; width: number; height: number }, b: typeof a) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
test('its usual places are taken: it finds one itself, near her head and as big as it fits, and that place goes along with her', () => {
  // her head near the right edge of the screen and near its top; her bubble to the left of her face (the user's window is as tall as the screen)
  const area = { x: 0, y: 0, width: 1536, height: 912 }, head = { x: 1300, y: 300, r: 163 }, bubble = { x: 780, y: 150, width: 303, height: 300 };
  const spot = placeEmoji(head, area, [bubble])!;
  assert.match(spot.place, /^found:/); assert.equal(spot.size, emojiSize(head), 'there is room for all of it under her bubble: not smaller than it has to be');
  assert.equal(over(box(spot), bubble), false); assert.equal(rectHitsHead(box(spot), head), false);
  assert.ok(Math.hypot(spot.x + spot.size / 2 - head.x, spot.y + spot.size / 2 - head.y) < head.r * 2.6, 'beside her, not at the far end of the screen');
  const moved = placeEmoji({ ...head, x: head.x - 20, y: head.y + 10 }, area, [], spot.place)!;
  assert.equal(moved.place, spot.place); assert.ok(Math.abs(moved.x - (spot.x - 20)) <= 1 && Math.abs(moved.y - (spot.y + 10)) <= 1, 'it goes along');
  const taken = placeEmoji(head, area, [bubble, box(spot)], spot.place)!;
  assert.notEqual(taken.place, spot.place); assert.equal(over(box(taken), box(spot)), false, 'that one is taken now: another');
  for (const odd of ['found:', 'found:x,1,1', 'found:1,1', 'here']) assert.deepEqual(placeEmoji(head, area, [bubble], odd), spot, odd);
  // her head small on the screen, boxed in: smaller than usual, and it grows with her
  const small = { x: 700, y: 400, r: 60 }, near = placeEmoji(small, area, [{ x: 0, y: 0, width: 1536, height: 320 }, { x: 775, y: 300, width: 761, height: 612 }, { x: 0, y: 300, width: 560, height: 612 }])!;
  assert.match(near.place, /^found:/);
  assert.ok(placeEmoji({ ...small, r: 90, x: 720 }, area, [], near.place)!.size >= near.size, 'it grows with her');
});

test('it slides along the edge of the screen instead of jumping to the other side of her', () => {
  const area = { x: 0, y: 0, width: 1536, height: 864 }, r = 90, size = emojiSize({ x: 0, y: 0, r });
  const atEdge = placeEmoji({ x: 1536 - 8 - size - r - 4, y: 400, r }, area, [], 'right-up')!;
  assert.deepEqual([atEdge.place, atEdge.x], ['right-up', 1536 - 8 - size], 'six pixels nearer to her, the same place');
  assert.notEqual(placeEmoji({ x: 1500, y: 400, r }, area, [], 'right-up')!.place, 'right-up', 'never over her head');
});

test('only her face on the screen: in a corner, big enough to be read; she is not on the screen: none', () => {
  const area = { x: 0, y: 0, width: 1536, height: 864 };
  const close = placeEmoji({ x: 768, y: 432, r: 900 }, area, [])!;
  assert.match(close.place, /^over:/); assert.ok(close.size >= 60);
  assert.ok(Math.hypot(close.x + close.size / 2 - 768, close.y + close.size / 2 - 432) > 650, 'in a corner');
  assert.equal(placeEmoji({ x: 768, y: 440, r: 900 }, area, [], close.place)!.place, close.place, 'it stays there while she sways');
  assert.equal(placeEmoji({ x: -400, y: 432, r: 90 }, area, []), null);
  assert.ok(placeEmoji({ x: -60, y: 432, r: 90 }, area, []), 'half of her head: beside it');
});

test('the control window: not over it while there is a place beside her, over it rather than far from her', () => {
  const area = { x: 0, y: 0, width: 1536, height: 912 }, head = { x: 700, y: 400, r: 90 };
  const onRight = { x: 780, y: 100, width: 756, height: 800 };
  assert.equal(placeEmoji(head, area, [], null, [onRight])!.place, 'left-up');
  const behind = { x: 100, y: 20, width: 1300, height: 880 };
  const infront = placeEmoji(head, area, [], null, [behind])!;
  assert.ok(Math.hypot(infront.x + infront.size / 2 - head.x, infront.y + infront.size / 2 - head.y) < head.r * 2.5, 'she is in front of the control window: beside her all the same');
  const half = { x: 700, y: 0, width: 836, height: 912 }, blocked = { x: 0, y: 0, width: 590, height: 912 };
  const left = placeEmoji(head, area, [blocked], null, [half])!;
  assert.equal(over(box(left), half), false, 'a little farther or smaller, off the control window');
  assert.equal(placeEmoji(head, area, [], 'right-up', [onRight])!.place, 'right-up', 'one already there does not jump');
  assert.equal(layoutEmoji({ x: 500, y: 300, width: 400, height: 560 }, area, [], head, null, [onRight])!.slot, 'left-up');
});

test('thousands of heads and bubbles: it always finds a place on the screen, never over the bubble, nor over her head', () => {
  let seed = 7; const rnd = (a: number, b: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return a + seed / 0x7fffffff * (b - a); };
  const area = { x: 0, y: 0, width: 1536, height: 912 };
  for (let i = 0; i < 3000; i++) {
    const head = { x: rnd(40, 1500), y: rnd(40, 860), r: rnd(30, 320) }, side = rnd(0, 1) < 0.5 ? head.x + head.r + 16 : head.x - head.r - 16 - 303;
    const bubble = { x: Math.min(Math.max(side, 0), area.width - 303), y: Math.min(Math.max(rnd(head.y - 250, head.y + 100), 0), area.height - 260), width: 303, height: 260 };
    const spot = placeEmoji(head, area, [bubble]);
    assert.ok(spot, JSON.stringify({ head, bubble }));
    assert.ok(spot.x >= 8 && spot.y >= 8 && spot.x + spot.size <= area.width - 8 && spot.y + spot.size <= area.height - 8, JSON.stringify({ head, bubble, spot }));
    assert.equal(over(box(spot), bubble), false, JSON.stringify({ head, bubble, spot }));
    assert.equal(rectHitsHead(box(spot), { ...head, r: head.r - 1 }), false, JSON.stringify({ head, bubble, spot }));
  }
});

test('as big as her head asks for: it grows and shrinks with her, within bounds', () => {
  const sizes = [20, 60, 90, 180, 400].map(r => emojiSize({ x: 0, y: 0, r }));
  assert.deepEqual(sizes, [EMOJI_SIZE.min, 84, 126, 252, EMOJI_SIZE.max]);
});

test('the small window: the same head the full screen page measures, from where the bubble says her lips are', () => {
  // her head bone at 500 px, 1000 px tall: lips 10 px under it with a radius of 90; the middle of her head 55 px over it with a radius of 75
  const head = headFromLips({ x: 200, y: 510, radius: 90 });
  assert.deepEqual([head.x, Math.round(head.y), Math.round(head.r)], [200, 445, 75]);
});

test('the small window: beside her head while it is in sight, over her window too; else beside her window; it stays put while she only sways', () => {
  const owner = { x: 1100, y: 280, width: 400, height: 560 }, area = { x: 0, y: 0, width: 1536, height: 864 }, head = { x: 1300, y: 400, r: 80 };
  const spot = layoutEmoji(owner, area, [], head)!;
  assert.equal(spot.slot, 'right-up'); assert.deepEqual([spot.bounds.width, spot.bounds.height], [112, 112]);
  assert.ok(spot.bounds.x > owner.x && spot.bounds.x < owner.x + owner.width, 'over the see-through part of her window');
  assert.equal(rectHitsHead(spot.bounds, head), false);
  const bubble = { x: 1390, y: 300, width: 140, height: 120 };
  assert.equal(layoutEmoji(owner, area, [bubble], head)!.slot, 'left-up', 'her bubble is on the right');
  assert.deepEqual(layoutEmoji(owner, area, [], { ...head, x: 1306, y: 396 }, spot), spot, 'a sway: it does not move');
  assert.notDeepEqual(layoutEmoji(owner, area, [], { ...head, x: 1260 }, spot)!.bounds, spot.bounds, 'she moved: it goes along');
  assert.notDeepEqual(layoutEmoji(owner, area, [], { ...head, x: 1320 }, spot)!.bounds, spot.bounds, 'her head would be under it');
  assert.equal(layoutEmoji(owner, area, [], { ...head, r: 120 }, spot)!.bounds.width, 168, 'she came nearer: it grew');
  assert.deepEqual(layoutEmoji(owner, area, [], null), layoutSingleEmoji(owner, area, []), 'her head is not in sight: beside her window as before');
  assert.ok(layoutEmoji(area, area, [], { x: 768, y: 300, r: 120 }), 'her window fills the screen: there is room beside her head');
  const top = layoutEmoji(area, area, [], null)!;
  assert.ok(top.bounds.y < 200 && top.bounds.x > 0 && top.bounds.x + top.bounds.width < area.width, 'her head is above the top of a window that fills the screen: where it would be');
  assert.equal(layoutEmoji(area, area, [area], null), null);
  assert.equal(layoutEmoji({ ...owner, width: NaN }, area, [], head), null);
  assert.equal(layoutEmoji(owner, area, [{ ...bubble, x: Infinity }], head), null);
});

test('the small window tells the host where her head is while no bubble does: when it moved, at most twice a second, the point only', () => {
  let now = 1_000; const told: unknown[] = [];
  const teller = new HeadTeller(anchor => { told.push(anchor); }, () => now);
  const point = { x: 200, y: 160, visible: true, radius: 60, raisedHand: { x: 1, y: 1 } };
  teller.tell(point, true); assert.equal(told.length, 0, 'a bubble is on screen: its own updates carry it');
  teller.tell(point, false); assert.deepEqual(told, [{ x: 200, y: 160, visible: true, radius: 60 }], 'nothing but the point');
  now += HEAD_TELL_MS; teller.tell({ ...point, x: 202 }, false); assert.equal(told.length, 1, 'a breath');
  now += 1; teller.tell({ ...point, x: 240 }, false); assert.equal(told.length, 2);
  now += HEAD_TELL_MS - 1; teller.tell({ ...point, x: 300 }, false); assert.equal(told.length, 2, 'not yet');
  now += 1; teller.tell({ ...point, x: 300 }, false); assert.equal(told.length, 3);
  now += HEAD_TELL_MS; teller.tell({ ...point, x: 300, visible: false }, false); assert.equal(told.length, 4, 'out of sight');
  teller.tell(point, true); teller.tell(point, false); assert.equal(told.length, 5, 'after a bubble it says it again at once');
});

class Node {
  hidden = false; offsetWidth = 0; className = ''; textContent = ''; alt = ''; src = ''; onload: (() => void) | null = null; onerror: (() => void) | null = null;
  style: Record<string, string> = {}; children: unknown[] = []; list = new Set<string>();
  classList = { add: (name: string) => { this.list.add(name); }, remove: (name: string) => { this.list.delete(name); } };
  append(child: unknown) { this.children.push(child); }
  replaceChildren(...children: unknown[]) { this.children = children; this.textContent = ''; }
  get ownerDocument() { return { createElement: () => { const node = new Node(); made.push(node); return node; } }; }
}
let made: Node[] = [];
function page(obstacles: { where(): { x: number; y: number; width: number; height: number } | null }[] = []) {
  made = [];
  const reports: { token: string; shown: boolean }[] = [];
  const clock = { now: 0 };
  const emoji = new HerEmoji(new Node() as never, value => { reports.push(value); }, obstacles, () => clock.now);
  return { emoji, reports, node: made[0], clock };
}
const HEAD = { x: 700, y: 400, r: 90 }, WIN = { width: 1536, height: 864 };
const one = (token = 'single-emoji-1', png: string | null = null) => ({ token, catalogId: 'heart', png, ms: 2_600 });

test('her page: shown beside her head on the next frame and said so once; it leaves by itself, and the host can take it away', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { emoji, reports, node } = page();
  emoji.receive(one()); assert.equal(node.hidden, true, 'not before it is placed'); assert.equal(emoji.shown, true);
  emoji.place(HEAD, WIN, true); emoji.place({ ...HEAD, x: 720 }, WIN, true);
  assert.equal(node.hidden, false); assert.equal(node.textContent, '❤️'); assert.deepEqual(reports, [{ token: 'single-emoji-1', shown: true }]);
  assert.equal(node.list.has('away'), false, 'it eased in');
  t.mock.timers.tick(2_340); assert.ok(node.list.has('away'), 'it eases out'); assert.equal(node.hidden, false);
  t.mock.timers.tick(260); assert.equal(node.hidden, true); assert.equal(emoji.shown, false);
  assert.equal(reports.length, 1, 'shown once: nothing more to say');
  emoji.receive(one('single-emoji-2')); emoji.place(HEAD, WIN, true); assert.equal(node.list.has('away'), false, 'the next one is not faded');
  emoji.receive(null); assert.equal(node.hidden, true); assert.equal(emoji.shown, false);
  t.mock.timers.tick(10_000); assert.equal(reports.length, 2);
});

test('her page: no room or not on the window is skipped and said so, never shown late; a malformed one shows nothing', () => {
  const full = page([{ where: () => ({ x: 0, y: 0, width: 1536, height: 864 }) }]);
  full.emoji.receive(one()); full.emoji.place(HEAD, WIN, true);
  assert.deepEqual(full.reports, [{ token: 'single-emoji-1', shown: false }]); assert.equal(full.node.hidden, true);
  const away = page();
  away.emoji.receive(one()); away.emoji.place(HEAD, WIN, false); away.emoji.place(HEAD, WIN, true);
  assert.deepEqual(away.reports, [{ token: 'single-emoji-1', shown: false }]); assert.equal(away.node.hidden, true);
  const odd = page();
  odd.emoji.receive({ ...one(), catalogId: 'nope' }); odd.emoji.place(HEAD, WIN, true);
  assert.deepEqual(odd.reports, []); assert.equal(odd.node.hidden, true);
});

test('her page: a picture is shown once it has loaded; one that cannot load: the glyph all the same', () => {
  const { emoji, reports, node } = page();
  emoji.receive(one('single-emoji-1', 'data:image/png;base64,AAAA'));
  emoji.place(HEAD, WIN, true); assert.equal(node.hidden, true, 'still loading');
  made[1].onload!(); emoji.place(HEAD, WIN, true);
  assert.equal(node.hidden, false); assert.deepEqual(node.children, [made[1]]); assert.equal(reports[0].shown, true);
  emoji.receive(one('single-emoji-2', 'data:image/png;base64,AAAA')); made[2].onerror!(); emoji.place(HEAD, WIN, true);
  assert.deepEqual(reports.at(-1), { token: 'single-emoji-2', shown: true }); assert.equal(node.hidden, false); assert.equal(node.textContent, '❤️');
});

//
test('her page: it starts from nothing and eases in, then keeps its place and size until it is gone, whatever she or her bubble does', () => {
  let taken: { x: number; y: number; width: number; height: number } | null = null;
  const { emoji, node, clock } = page([{ where: () => taken }]);
  const steps: string[] = [];
  const { add, remove } = node.classList;
  node.classList = { add: name => { steps.push('+' + name); add(name); }, remove: name => { steps.push('-' + name); remove(name); } };
  const x = () => Number(/translate\(([-\d.]+)px/.exec(node.style.transform)![1]);
  emoji.receive(one()); emoji.place(HEAD, WIN, true);
  assert.deepEqual(steps, ['+away', '-away'], 'drawn away once, then in');
  const start = x(), size = node.style.width;
  for (let i = 0; i < 60; i++) { clock.now += 16; emoji.place({ ...HEAD, x: HEAD.x + 60, r: HEAD.r * 1.5 }, WIN, true); }
  assert.equal(x(), start, 'she moved: it did not'); assert.equal(node.style.width, size, 'she came nearer: the same size');
  steps.length = 0; taken = { x: HEAD.x, y: 0, width: 836, height: 864 };
  clock.now += 16; emoji.place({ ...HEAD, x: HEAD.x + 60 }, WIN, true); emoji.place(HEAD, WIN, false);
  assert.deepEqual(steps, []); assert.equal(x(), start, 'its place taken, or she off the window: it stays'); assert.equal(node.hidden, false);
});
