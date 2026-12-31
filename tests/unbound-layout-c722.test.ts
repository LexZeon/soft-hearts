// C722 / T-1991. Geometry only. No Electron, DOM, capture, device or model. All four stand at once, wired through one CardRoom as the
// app wires them (electron/unbound/card-room.ts); the four named cases and the three face cases were red before the room.
import assert from 'node:assert/strict';
import test from 'node:test';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { UnboundCardSurface, CARD_SIZE } from '../electron/unbound/card-surface';
import { placeHelpCard } from '../electron/unbound/help-card-surface';
import { UnboundTyping } from '../electron/unbound/typing';
import { placeBubbleClear } from '../shared/unbound/bubble-clear';
import { rectHitsHead, type HeadSpot } from '../shared/unbound/typing';
import { CardRoom, drawnPart, ROOM_MARGIN } from '../shared/unbound/card-room';
import type { Rect } from '../shared/unbound/world';

const seed = 0x7221991;
const rect = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height });
const area = (r: Rect) => r.width * r.height;
const box = (r: Rect) => [r.x, r.y, r.width, r.height].join('/');
const inset = (r: Rect, n: number) => rect(r.x + n, r.y + n, r.width - 2*n, r.height - 2*n);
function hit(a: Rect, b: Rect) {
  const width = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const height = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return width * height;
}
const outside = (r: Rect, bounds: Rect) => area(r) - hit(r, bounds);
// Approximate physical pixel edges by rounding each edge once. All production functions take DIP.
function pixels(r: Rect, scale: number) {
  const edge = (n: number) => Math.round(n * scale);
  return rect(edge(r.x), edge(r.y), edge(r.x + r.width) - edge(r.x), edge(r.y + r.height) - edge(r.y));
}
// Count physical pixel centres in both the rectangle and the circular head proxy.
function face(r: Rect, head: HeadSpot, scale: number) {
  if (!rectHitsHead(r, head)) return 0;
  const p = pixels(r, scale), x = head.x*scale, y = head.y*scale, radius = head.r*scale;
  let count = 0;
  for (let row = p.y; row < p.y + p.height; row++) {
    const square = radius**2 - (row + 0.5 - y)**2;
    if (square <= 0) continue;
    const dx = Math.sqrt(square);
    count += Math.max(0, Math.min(p.x + p.width, Math.ceil(x + dx - 0.5)) -
      Math.max(p.x, Math.floor(x - dx - 0.5) + 1));
  }
  return count;
}

type Sample = { w: number; h: number; scale: number; stand: number; x: number; settingH: number;
  panel: boolean; expanded: boolean; bubbleW: number; lines: number };
function sample(i: number): Sample {
  let s = (seed ^ Math.imul(i+1, 0x9e3779b1)) >>> 0;
  const pick = (n: number) => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return Math.floor(s / 2**32 * n); };
  const [w,h] = ([[1280,720],[1366,768],[1600,900],[1920,1080],[1920,1200],[2560,1440],[3840,2160]] as const)[pick(7)]!;
  const portrait = pick(2) === 1;
  return { w: portrait ? h : w, h: portrait ? w : h, scale: 1.25 + pick(4)/4, stand: 0.32 + pick(66)/100,
    x: 0.08 + pick(85)/100, settingH: 116 + pick(109), panel: !!pick(2), expanded: !!pick(2),
    bubbleW: 150 + pick(191), lines: 1 + pick(7) };
}

async function layout(c: Sample, alone = false) {
  const { w, h, scale, panel, expanded } = c;
  const work = rect(0, 0, Math.round(w/scale), Math.round(h/scale)-48);
  const physical = rect(0, 0, w, h), desk = pixels(work, scale);
  const body = Math.round((work.height-12)*c.stand);
  const head = { x: Math.round(work.width*c.x), y: Math.round(work.height-12-0.92*body), r: Math.max(12, Math.round(body*0.075)) };
  head.x = Math.max(head.r, Math.min(work.width - head.r, head.x));
  const helpWindow = placeHelpCard(work, head, expanded ? 780 : 324);
  const H = inset(helpWindow, 10); // help window margin
  const room = alone ? undefined : new CardRoom(); // alone: one surface on the screen
  room?.stands('help', drawnPart(helpWindow, ROOM_MARGIN.help));
  let I!: Rect;
  const typing = new UnboundTyping({
    state: () => 'unbound', window: () => work, askHead: async () => head, clock: () => 0,
    room, input: { open(r) { I = inset(rect(Math.round(r.x), Math.round(r.y), r.width, r.height), 8); room?.stands('box', I); }, close() {}, destroy() {} },
    touch: () => false, say: () => 'sent', said() {}, shortcut: { register: () => false, unregister() {} },
  });
  if (panel) typing.click({ part: 'head', side: null, head, menu: true });
  else await typing.openFromShortcut();
  let S!: Rect;
  const setting = new UnboundCardSurface({
    state: () => 'unbound', window: () => work, askHead: async () => head,
    choose: async () => null, tellCard(r) { if (r) S = r; }, room,
    view: { show() {}, hide() {}, push() {}, destroy() {}, shape() {}, move() {} },
    timers: { set: () => 0, clear() {} },
  });
  await setting.offer({ kind: 'chat-setting-card', version: 1, proposalId: 'p', replyId: 'r', settingId: 'sense_screen',
    label: '屏幕', current: '关', proposed: '开', reason: '', confirm: false, state: 'open',
    choices: [{ choiceId: 'c', label: '开', proposed: true, current: false }] });
  setting.drawn({ rects: [rect(8, 8, CARD_SIZE.width - 16, c.settingH)] });
  assert.ok(S && I);
  const size = { width: c.bubbleW, height: Math.round(Math.min(work.height*0.46, 18 + c.lines*15*1.55)) };
  const bubble = (help: Rect | null, beside: Rect | null, box: Rect | null = null) => {
    const spot = placeBubbleClear(head, size, work, help, beside, box);
    // Squeezed height is an envelope; a real page may reflow into less of this room.
    const width = Math.min(size.width, Math.floor(spot.room?.width ?? size.width));
    const height = spot.room ? Math.min(Math.floor(work.height*0.46), Math.floor(spot.room.height)) : size.height;
    return rect(Math.round(spot.x), Math.round(spot.y), width, height);
  };
  const B = bubble(null, null), BH = bubble(helpWindow, null), BS = bubble(null, S), both = bubble(helpWindow, S, I);
  const ph = (a: Rect) => pixels(a,scale);
  const over = (a: Rect, b: Rect) => hit(ph(a),ph(b));
  // Approximate button positions, not a hit-test. Panel X is 26x24, right aligned, below
  // the row and hint. Test a larger envelope as well, allowing for the scroll bar and text.
  const X = rect(I.x + I.width - 39, I.y + 65, 26, 24);
  const envelope = rect(X.x-20, X.y-12, 54, 52);
  const close = rect(H.x + H.width-65, H.y + H.height-41, 50, 28);
  const cancel = rect(S.x+118, S.y+S.height-37, 44, 26);
  const facePx = (a: Rect, unfolded = false) => unfolded && w < h ? null : face(a, head, scale);
  const result = {
    screen: w+'x'+h, scale, work: box(work), body, head: [head.x,head.y,head.r].join('/'), panel: +panel, expanded: +expanded,
    H: box(H), S: box(S), I: box(I), B: box(B), BH: box(BH), BS: box(BS), both: box(both),
    HX: box(close), IX: panel ? box(X) : '-', cancel: box(cancel),
    HI: over(H,I), SI: over(S,I), BI: over(B,I), HB: over(H,BH), SB: over(S,BS), HS: over(H,S),
    bothH: over(H,both), bothS: over(S,both), bothI: over(I,both),
    helpOverPanelX: panel ? over(H,X) : 0, fullX: +(panel && over(H,envelope) === area(ph(envelope))),
    inputOverCancel: over(I,cancel), fullCancel: +(over(I,cancel) === area(ph(cancel))),
    helpOverCancel: over(H,cancel), helpCloseOut: outside(ph(close),physical), panelCloseOut: panel ? outside(ph(X),physical) : 0,
    settingCancelOut: outside(ph(cancel),physical),
    faceH: facePx(H,expanded), faceI: facePx(I,panel), faceS: facePx(S), faceB: facePx(B),
    faceBH: facePx(BH), faceBS: facePx(BS), faceBoth: facePx(both),
    outH: outside(ph(H),physical), outI: outside(ph(I),physical), outS: outside(ph(S),physical),
    outB: outside(ph(B),physical), outBH: outside(ph(BH),physical), outBS: outside(ph(BS),physical),
    outBoth: outside(ph(both),physical), workOutI: outside(ph(I),desk),
  };
  return { result, H, S, I, B, both, work, head };
}

const typical: Sample = { w: 1920, h: 1080, scale: 1.5, x: 0.48, stand: 0.70, panel: false,
  expanded: false, settingH: 144, bubbleW: 236, lines: 4 };
const anchors: Sample[] = [
  { ...typical, panel: true }, { ...typical, x: 0.30 }, { ...typical, x: 0.32, stand: 0.95 },
  { ...typical, w: 1366, h: 768, scale: 2, panel: true },
];
const names = ['help-panel','setting-box','bubble-box','low-height'];
test('C722: seeded layouts, independent pairs versus the hypothetical four-way stack', async t => {
  const rows = [];
  for (let i = 0; i < 512; i++) rows.push({ id: String(i), ...(await layout(sample(i))).result });
  const keys = Object.keys(rows[0]!) as (keyof typeof rows[number])[];
  const stats: Record<string, string> = {};
  for (const k of keys.slice(keys.indexOf('HI'))) {
    const values = rows.map(row => row[k]).filter((v): v is number => typeof v === 'number');
    stats[k] = values.filter(v => v > 0).length + '/' + values.length + ' max=' + Math.max(...values);
  }
  t.diagnostic(JSON.stringify({ seed, portrait: rows.filter(row => Number(row.screen.split('x')[0]) < Number(row.screen.split('x')[1])).length,
    panels: rows.filter(row => row.panel).length, stats }));
  const fixed = [];
  for (const [i,c] of anchors.entries()) fixed.push({ id: names[i]!, ...(await layout(c)).result });
  if (process.argv.includes('--table')) {
    writeFileSync(join(tmpdir(), 'layout.tsv'), [keys.join('\t'), ...[...fixed, ...rows].map(r => keys.map(k => r[k] ?? 'excluded').join('\t'))].join('\n')+'\n', { flag: 'wx' });
  }
  // Simple pair guarantees. Face exclusions are represented by null; a four-way composition is diagnostic only.
  assert.equal(rows.filter(r => r.outH || r.outS || r.outB || r.helpCloseOut || r.panelCloseOut || r.settingCancelOut).length, 0);
});

for (const [i,c] of anchors.entries()) test('C722 ' + names[i], async t => {
  const { result:r, H, S, I, both, work, head } = await layout(c);
  t.diagnostic(JSON.stringify({ id:names[i], work:r.work, head:r.head, H:r.H, S:r.S, I:r.I, B:r.B, IX:r.IX,
    HI:r.HI, SI:r.SI, BI:r.BI, helpOverPanelX:r.helpOverPanelX, fullX:r.fullX, inputOverCancel:r.inputOverCancel, outI:r.outI }));
  if (i === 3) {
    assert.equal(r.outI, 0, 'expanded input extends past the physical screen');
    return;
  }
  const other = [H,S,both][i]!;
  // There is enough space: the same box fits in the other half without covering the face.
  const alternative = { ...I, x: 16 };
  if (i !== 2) assert.equal(outside(alternative,work) + hit(alternative,other), 0); // the bubble is last: it is the one that moved
  assert.equal(rectHitsHead(alternative,head), false);
  assert.equal(hit(I,other), 0, 'overlap in DIP² despite a clear alternative');
});

// Each is a single visible surface. There is no expanded help card or input panel in these scenes.
for (const [index, kind] of [[125, 'compact help'], [243, 'bubble alone'], [254, 'standard setting']] as const) {
  test('C722 ' + kind + ' covers the head when clear space exists, seed row ' + index, async t => {
    const c = sample(index);
    const { H, B, S, head, work } = await layout({ ...c, panel: false, expanded: false }, true);
    const shown = index === 125 ? H : index === 243 ? B : S;
    const clear = { ...shown, y: index === 254 ? 16 : work.height - shown.height - 36 };
    assert.equal(outside(clear, work), 0);
    assert.equal(rectHitsHead(clear, head), false);
    t.diagnostic(JSON.stringify({ index, kind, at: box(shown), clear: box(clear), facePixels: face(shown, head, c.scale) }));
    assert.equal(rectHitsHead(shown, head), false);
  });
}
