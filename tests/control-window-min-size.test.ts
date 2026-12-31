// The control window at its smallest size (960x680, electron/stage/companion-place.ts controlWindowSize): three layout faults seen on 2026-12-21 (docs/claude/2026-12-21-trial-c.md)
// and measured again in the real app with the rules below. Geometry from the CSS numbers, so a rule that is dropped or widened fails here.
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

const read = (file: string) => readFileSync(file, 'utf8').replaceAll('\r', '').replace(/\/\*[\s\S]*?\*\//g, '');
const home = read('src/settings/home.css');
const style = read('src/settings/style.css');

/** The content width of the smallest window: 960 minus the frame, as measured in the app. */
const VIEW = 948;
const narrowSidebar = Number(/@media \(max-width: 1100px\) \{\s*\.sidebar \{\s*width: (\d+)px/.exec(style)![1]) - 1; // the border is drawn inside
const [, padding, gap] = /@media \(max-width: 1100px\) \{[\s\S]*?\.workspace \{\s*padding: 0 (\d+)px;\s*gap: (\d+)px;/.exec(style)!;
const workspace = VIEW - narrowSidebar - 2 * Number(padding) - Number(gap);
const smallBlock = /@media \(max-width: 1100px\) \{\s*\.workspace\[data-preview="full"\]([\s\S]*?)\n\}/.exec(home)?.[0] ?? '';

/** The full preview's column width from its `minmax(a px, x fr) minmax(b px, y fr)`. */
function fullPreview(): number {
  const rule = /\.workspace\[data-preview="full"\] \{ grid-template-columns: minmax\((\d+)px, ([\d.]+)fr\) minmax\((\d+)px, ([\d.]+)fr\)/.exec(smallBlock);
  assert.ok(rule, 'the full preview gives up width at the smallest window');
  const [, a, x, , y] = rule.map(Number);
  return Math.max(a, workspace * x / (x + y));
}
const narrowRule = /data-preview="narrow"\] \{ grid-template-columns: minmax\((\d+)px, ([\d.]+)fr\)/.exec(smallBlock);
const narrowPreview = () => Math.max(Number(narrowRule![1]), workspace * Number(narrowRule![2]) / (1 + Number(narrowRule![2])));
const listWidth = () => Number(/\.content-card\.strip-side > \.panel-sections \{ width: (\d+)px; \}/.exec(smallBlock)?.[1] ?? /\.panel-sections \{ width: (\d+)px/.exec(home)![1]);

test('the content beside the list of sections keeps room for the widest page (280px)', () => {
  assert.ok(workspace - fullPreview() - listWidth() >= 300, `only ${Math.round(workspace - fullPreview() - listWidth())}px left beside the list`);
});

test('the pages about other things give a select box the room of the longest choice (a system voice name, 314px)', () => {
  assert.ok(narrowRule, 'the preview gives up width beside those pages too');
  const gutters = Number(/\.settings-section, body:not\(\.pet-mode\) \.codex-tasks > :not\(\.panel-heading\) \{ margin-left: (\d+)px/.exec(smallBlock)![1]); // no-pet-ok: the page's existing class name
  const inner = workspace - narrowPreview() - listWidth() - 2 * gutters - 12; // the scroll bar and the card's border
  assert.ok(inner >= 314, 'only ' + Math.round(inner) + 'px');
});

test('the profile drawer does not cover the list of sections', () => {
  const rule = /body:not\(\.pet-mode\) \.user-profile-panel \{[^}]*right: (\d+)px;[^}]*width: min\((\d+)px, max\((\d+)px, calc\(100vw - (\d+)px\)\)\)/.exec(home); // no-pet-ok: the page's existing class name
  assert.ok(rule, 'the drawer has a width that follows the window');
  const [, right, most, least, rest] = rule.map(Number);
  const drawerLeft = VIEW - right - Math.min(most, Math.max(least, VIEW - rest));
  for (const preview of [fullPreview(), narrowPreview()]) {
    const listRight = narrowSidebar + Number(padding) + preview + Number(gap) + listWidth();
    assert.ok(drawerLeft >= listRight, `drawer starts at ${Math.round(drawerLeft)}, the list ends at ${Math.round(listRight)}`);
  }
});

test('the full preview wraps its try-out buttons instead of cutting the model name', () => {
  assert.match(home, /\.workspace\[data-preview="full"\] \.preview-lower \.preview-bottom \{ flex-wrap: wrap; \}/);
  assert.match(home, /\.workspace\[data-preview="full"\] \.preview-bottom > div:first-child \{ flex: 1 1 \d+px; \}/);
});

test('no choice is cut at the smallest window: each row that held one has its own rule (2026-12-22)', () => {
  const rules: [string, RegExp][] = [
    ['.field.horizontal', /\.field\.horizontal \{ flex-wrap: wrap;/], ['.field.horizontal select', /\.field\.horizontal select \{[^}]*max-width: 100%/],
    ['the motion filters', /\.motion-filters \{ grid-template-columns: minmax\(0, 1fr\); \}/], ['the filter clear button', /\.motion-filter-clear \{ justify-self: start; \}/],
    ['the coverage buttons', /\.motion-track-coverage button \{[^}]*white-space: normal/], ['the coverage select', /\.motion-track-coverage select \{ width: 100%;/],
    ['the card selects', /#character-cards select \{ font-size:/], ['the posture buttons', /\.pose-advanced \.action-line \{ flex-wrap: wrap; \}/],
  ];
  for (const [name, rule] of rules) assert.match(smallBlock, rule, name);
});
