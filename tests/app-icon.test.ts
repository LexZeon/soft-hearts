// The app icon (I-253): the files in assets/icons are what shared/foundation/app-icon.mjs draws, and the packages use them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { appIconPixels, appIconSvg, appIconWeight } from '../shared/foundation/app-icon.mjs';
import { ICON_FILES, ICO_SIZES, checkIconFiles, icoEntries, readRgbaPng } from '../scripts/make-app-icon.mjs';

const root = path.join(import.meta.dirname, '..');

test('app icon: the .ico, .png and .svg on disk match the drawing (rerun node scripts/make-app-icon.mjs after changing it)', () => {
  assert.deepEqual(checkIconFiles(), []);
});

test('app icon: every package points at an icon file that exists; Windows gets the .ico with a 256 px entry', () => {
  const build = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).build;
  assert.equal(build.win.icon, 'assets/icons/soft-hearts.ico');
  assert.equal(build.mac.icon, 'assets/icons/soft-hearts.png');
  assert.equal(build.linux.icon, 'assets/icons/soft-hearts.png');
  for (const file of [build.win.icon, build.mac.icon, build.linux.icon]) assert.ok(existsSync(path.join(root, file)), file);
  const sizes = icoEntries(readFileSync(ICON_FILES.ico)).map((entry) => entry.size);
  assert.deepEqual(sizes, [...ICO_SIZES]);
  assert.ok(sizes.includes(256));
});

test('app icon: a light rounded square with the ink heart, transparent corners; not the old black placeholder', () => {
  const entry = icoEntries(readFileSync(ICON_FILES.ico)).find((e) => e.size === 256)!;
  const { rgba } = readRgbaPng(Buffer.from(entry.bytes));
  const px = (x: number, y: number) => Array.from(rgba.subarray((y * 256 + x) * 4, (y * 256 + x) * 4 + 4));
  assert.equal(px(0, 0)[3], 0, 'corner transparent');
  assert.deepEqual(px(128, 200), [0xf8, 0xf1, 0xee, 255], 'tile below the smile');
  // the outline crosses the middle row near x = 36 (14.16 of 100) and x = 220
  const row = 101, inked = (x: number) => { const [r, g] = px(x, row); return r - g > 100; };
  assert.ok([35, 36, 37].some(inked) && [218, 219, 220].some(inked), 'outline on both sides of the middle row');
  assert.ok(!inked(128), 'inside of the heart is not filled');
});

test('app icon: thick lines below 48 px, thin from 48 px; the svg is the thin drawing', () => {
  assert.equal(appIconWeight(16), 'thick');
  assert.equal(appIconWeight(40), 'thick');
  assert.equal(appIconWeight(48), 'thin');
  assert.match(appIconSvg(), /stroke-width="3.4"/);
  assert.match(appIconSvg('thick'), /stroke-width="7"/);
  assert.throws(() => appIconPixels(16, 'bold' as never));
});
