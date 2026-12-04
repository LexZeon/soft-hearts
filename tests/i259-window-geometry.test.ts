// no-pet-ok-file: names the existing element ids of the small window and its click-through classifier
// I-259 (plan section 6, W1 / W1b): the new bars move the controls, not the click-through rule. With a fake layout (the strip at the top
// right, the talk bar at the bottom, the 「更多」 panel, each shown or not) the real classifier (src/stage/pointer-passthrough.ts classifyPetPoint)
// must say 'ui' only where something is drawn and can be pressed, and 'stage' (her pixels decide, or the click goes through) everywhere else.
// The states of each layer in a scenario are what window-controls.css makes them (opacity 0 while the bar is not near, pointer-events none for
// the small icons, display none for a closed panel and for everything while folded); tests/i259-window-controls.test.ts checks those rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyPetPoint, type HitDocument } from '../src/stage/pointer-passthrough';

interface Layer { id: string; tag: string; left: number; top: number; width: number; height: number; shown: boolean; events: boolean; paints: boolean }
const W = 400, H = 560;
const rect = (id: string, tag: string, left: number, top: number, width: number, height: number, state: Partial<Layer> = {}): Layer => ({ id, tag, left, top, width, height, shown: true, events: true, paints: true, ...state });

/** The window's layers, bottom first. `near` says which bar the pointer has reached. */
function layers(state: { top?: boolean; bottom?: boolean; more?: boolean; stopOnly?: boolean; folded?: boolean; dotsOn?: boolean; panel?: boolean; hint?: boolean; narrow?: boolean; sharing?: boolean }): Layer[] {
  if (state.folded) return []; // every part is display:none: nothing can be hit but the stage
  const top = state.top === true, bottom = state.bottom === true;
  const list: Layer[] = [];
  // The talk bar: the container paints nothing; the pill, the phone, the talk box and send are its painted parts.
  list.push(rect('pet-chat', 'DIV', 12, 440, 376, 108, { paints: false, events: bottom, shown: true }));
  list.push(rect('ub-bar-pill', 'DIV', 12, 500, 376, 48, { shown: bottom, events: bottom }));
  list.push(rect('voice-call-button', 'BUTTON', 18, 509, 30, 30, { shown: bottom, events: bottom }));
  list.push(rect('chat-input', 'TEXTAREA', 56, 504, 270, 40, { shown: bottom, events: bottom }));
  list.push(rect('send-chat', 'BUTTON', 340, 509, 30, 30, { shown: bottom && !state.stopOnly, events: bottom && !state.stopOnly }));
  list.push(rect('stop-chat', 'BUTTON', 340, 509, 30, 30, { shown: bottom || state.stopOnly === true, events: bottom || state.stopOnly === true }));
  if (state.stopOnly !== true && !bottom) list.pop(); // she is not speaking: no stop key at all
  // The strip inside the toolbar (the toolbar paints a background; fades with the pointer).
  list.push(rect('pet-toolbar', 'DIV', state.narrow ? 290 : 200, 7, state.narrow ? 102 : 192, 42, { shown: top, events: top }));
  list.push(rect('pet-camera-sharing', 'BUTTON', state.narrow ? 298 : 208, 13, 29, 29, { shown: top, events: top }));
  // The small icons of what is on: shown, but pointer-events none.
  if (state.dotsOn) list.push(rect('ub-sense-dots', 'DIV', 340, 9, 50, 16, { shown: !top, events: false }));
  // The 「更多」 panel is hidden (display none) until opened.
  if (state.more) list.push(rect('ub-more-panel', 'SECTION', 12, 330, 376, 120));
  // Step 4: a slim panel (the camera panel; the others are the same shape) rises from above the bar, at most a third of the window (186 of 560); the screen-sharing options are one of them and sit on no strip.
  if (state.panel) list.push(rect('pet-camera-panel', 'SECTION', 12, 310, 376, 186));
  if (state.sharing) list.push(rect('pet-sharing-options', 'DIV', 12, 340, 376, 156));
  // Step 5: the call hint sits right above the bar and does not fade with it: whenever it is there it is a control (solid background, buttons).
  if (state.hint) list.push(rect('voice-call-devices', 'DIV', 12, 452, 376, 44));
  return list;
}

function classifier(list: Layer[]) {
  const canvas = { id: '', tagName: 'CANVAS' } as unknown as Element;
  const html = { id: '' } as Element, body = { id: '' } as Element;
  const stageRoot = { id: 'stage', contains: (node: unknown) => node === canvas || node === stageRoot } as unknown as Element;
  const made = new Map<Layer, Element>();
  const toElement = (layer: Layer) => made.get(layer) ?? (made.set(layer, { id: layer.id, tagName: layer.tag, parentElement: null, checkVisibility: () => layer.shown } as unknown as Element), made.get(layer)!);
  const style = (element: Element) => { const layer = [...made].find(([, el]) => el === element)?.[0]; const paints = layer?.paints === true;
    return { backgroundColor: paints ? 'rgba(21, 34, 44, 0.95)' : 'rgba(0, 0, 0, 0)', backgroundImage: 'none', boxShadow: 'none', borderTopWidth: '0px', borderTopStyle: 'none', borderLeftWidth: '0px', borderLeftStyle: 'none', borderBottomWidth: '0px', borderBottomStyle: 'none', borderRightWidth: '0px', borderRightStyle: 'none' }; };
  const doc: HitDocument = {
    documentElement: html, body, defaultView: { innerWidth: W, innerHeight: H, getComputedStyle: style } as never,
    elementFromPoint: (x, y) => {
      for (const layer of [...list].reverse()) { // topmost first
        if (!layer.events) continue; // pointer-events: none (or display: none: not in the list at all)
        if (x >= layer.left && y >= layer.top && x < layer.left + layer.width && y < layer.top + layer.height) return toElement(layer);
      }
      return x >= 0 && y >= 0 && x < W && y < H ? canvas : null;
    },
  };
  return (x: number, y: number) => classifyPetPoint(doc, x, y, stageRoot);
}

type Point = readonly [number, number];
const CAMERA: Point = [220, 27], TOOLBAR_GAP: Point = [300, 27], DOT: Point = [360, 17];
const CALL: Point = [30, 524], TALK_BOX: Point = [150, 524], SEND: Point = [355, 524], PILL_GAP: Point = [51, 524], ABOVE_PILL: Point = [200, 470], HER: Point = [200, 300];
const named = (points: Record<string, Point>) => Object.entries(points);

test('nothing near: only her pixels are hit; the faded bars and the small icons let the click through to her or past her', () => {
  const at = classifier(layers({ dotsOn: true }));
  for (const [name, point] of named({ CAMERA, TOOLBAR_GAP, CALL, TALK_BOX, SEND, PILL_GAP, ABOVE_PILL, HER, DOT })) assert.equal(at(...point), 'stage', `${name} while nothing is near`);
  assert.equal(at(-1, 10), 'outside');
});

test('the pointer reaches the top right: the strip and the gaps in it are controls, beside it is not', () => {
  const at = classifier(layers({ top: true }));
  assert.equal(at(...CAMERA), 'ui');
  assert.equal(at(...TOOLBAR_GAP), 'ui', 'a gap between two buttons is the strip\'s own painted background: no hole to click through');
  assert.equal(at(150, 27), 'stage', 'left of the strip is her / the desktop');
  assert.equal(at(...CALL), 'stage', 'the talk bar is still faded');
});

test('the pointer reaches the bottom: phone, talk box, send and the gaps between them are controls; the empty rows above are not', () => {
  const at = classifier(layers({ bottom: true }));
  for (const [name, point] of named({ CALL, TALK_BOX, SEND, PILL_GAP })) assert.equal(at(...point), 'ui', name);
  assert.equal(at(...ABOVE_PILL), 'stage', 'the transparent container above the pill paints nothing (hint and attachment rows are empty): the click is her\'s or goes through');
  assert.equal(at(...CAMERA), 'stage', 'the strip is faded');
});

test('she is speaking and the bar is not near: the stop key alone is a control', () => {
  const at = classifier(layers({ stopOnly: true }));
  assert.equal(at(...SEND), 'ui', 'the stop key takes the send key\'s place');
  assert.equal(at(...TALK_BOX), 'stage'); assert.equal(at(...CALL), 'stage'); assert.equal(at(...PILL_GAP), 'stage');
});

test('the 「更多」 panel: all of it is a control while open, none of it once closed', () => {
  const open = classifier(layers({ more: true }));
  assert.equal(open(200, 390), 'ui'); assert.equal(open(13, 331), 'ui');
  const closed = classifier(layers({}));
  assert.equal(closed(200, 390), 'stage');
});

test('folded: there is nothing to hit but her, anywhere in the window', () => {
  const at = classifier(layers({ folded: true }));
  for (const point of [CAMERA, TOOLBAR_GAP, CALL, TALK_BOX, SEND, PILL_GAP, ABOVE_PILL, DOT, [200, 390] as Point, HER]) assert.equal(at(...point), 'stage');
  assert.equal(at(W, 10), 'outside');
});

// Round 2, steps 4 to 6.
test('a slim panel: all of it is a control, and above it, below it and her face are not; closed, none of it is', () => {
  const open = classifier(layers({ panel: true }));
  assert.equal(open(200, 400), 'ui'); assert.equal(open(13, 311), 'ui'); assert.equal(open(386, 494), 'ui');
  assert.equal(open(200, 300), 'stage', 'just above the panel is her / the desktop');
  assert.equal(open(200, 498), 'stage', 'the four pixels between the panel and the talk bar are nothing');
  assert.equal(open(200, 100), 'stage', 'her face is not covered: the panel is at most a third of the window and sits above the bar');
  assert.ok(310 >= H - 64 - Math.ceil(H / 3), 'the panel\'s top: the bar\'s top minus a third of the window');
  assert.equal(classifier(layers({}))(200, 400), 'stage');
});

test('the screen-sharing options are a panel of their own now: with the strip out, the area below the strip is no longer a control', () => {
  const at = classifier(layers({ top: true, sharing: true }));
  assert.equal(at(...CAMERA), 'ui');
  assert.equal(at(200, 60), 'stage', 'the options no longer stretch the strip downwards (before they sat inside it)');
  assert.equal(at(200, 400), 'ui', 'they are a control where they are drawn, above the bar');
});

test('the call hint: a control while it shows, even with the bar not near; the rest of the bar stays faded', () => {
  const at = classifier(layers({ hint: true }));
  assert.equal(at(200, 470), 'ui'); assert.equal(at(13, 453), 'ui');
  assert.equal(at(...TALK_BOX), 'stage', 'the bar itself is still faded'); assert.equal(at(...CALL), 'stage');
  assert.equal(at(200, 440), 'stage', 'above the hint is nothing');
  const near = classifier(layers({ hint: true, bottom: true }));
  assert.equal(near(200, 470), 'ui'); assert.equal(near(...TALK_BOX), 'ui');
});

test('a narrow strip: only the keys that are left are a control; the space the folded keys left is not', () => {
  const at = classifier(layers({ top: true, narrow: true }));
  assert.equal(at(300, 27), 'ui'); assert.equal(at(340, 27), 'ui', 'the gap inside the narrower strip is its painted background');
  assert.equal(at(250, 27), 'stage', 'where the folded keys used to be');
});

test('folded away: the panels, the hint and the narrow strip are gone with the rest', () => {
  const at = classifier(layers({ folded: true, panel: true, hint: true, sharing: true, narrow: true, top: true }));
  for (const point of [[200, 400], [200, 470], [200, 60], [300, 27]] as Point[]) assert.equal(at(...point), 'stage');
});
