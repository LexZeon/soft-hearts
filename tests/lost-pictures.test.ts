// A model whose picture files are not all there (docs/claude/2026-12-29-lost-pictures.md): no part of her may vanish or go black for it. The
// real loader and real drawing, in a headless browser, on a made-up model of squares: each square that lost a picture must come out as the
// square that never named one.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { testBrowser } from './helpers/test-browser';
import { writePmx, type PmxWriteMaterial } from './helpers/pmx-write';
import { mmdOwnToon } from '../src/stage/lost-pictures';

const browser = await testBrowser();
after(() => browser?.close());
const skip = browser ? false : 'neither Edge nor Playwright Chromium could start on this machine';

const TEXTURES = ['gone.png', 'gone.sph', 'Toon03.bmp', 'gone.bmp', 'green.bmp', 'gone.tga', 'broken.png', 'broken.tga', 'toon01.bmp', 'tex\\TOON02.bmp'];
const SQUARES: Record<string, Omit<PmxWriteMaterial, 'name' | 'surfaces'>> = {
  none: {}, picture: { texture: 0 }, sphere: { sphere: 1 }, tga: { texture: 5 }, brokenPng: { texture: 6 }, brokenTga: { texture: 7 }, green: { texture: 4 },
  third: { toon: { shared: 2 } }, thirdByName: { toon: { texture: 2 } }, noToon: { toon: { texture: -1 } }, toon: { toon: { texture: 3 } },
  everything: { texture: 0, sphere: 1, toon: { texture: 3 } },
  // A colour picture or a sphere that only happens to carry a toon's name is the model's own file, and missing.
  pictureNamedToon: { texture: 8 }, sphereNamedToon: { sphere: 9 },
};
const names = Object.keys(SQUARES);

function model(expressions: boolean): Uint8Array {
  const positions = names.flatMap((_, k) => [k, 0, 0, k + 1, 0, 0, k + 1, 1, 0, k, 1, 0]);
  return writePmx({ positions, skin: names.flatMap(() => [0, 1, 2, 3].map(() => ({ deform: 0 as const, bones: [0], weights: [1] }))),
    faces: names.flatMap((_, k) => [0, 1, 2, 0, 2, 3].map(v => k * 4 + v)), textures: TEXTURES, materials: names.map(name => ({ name, ...SQUARES[name], surfaces: 6 })),
    bones: [{ name: 'センター', parent: -1, position: [0, 0, 0] }], morphs: expressions ? [{ name: 'あ', type: 1, indices: [0], deltas: [0, 0.01, 0] }] : [] });
}
/** Two by two, all green. */
function greenBmp(): Buffer {
  const b = Buffer.alloc(54 + 16); b.write('BM'); b.writeUInt32LE(b.length, 2); b.writeUInt32LE(54, 10); b.writeUInt32LE(40, 14); b.writeInt32LE(2, 18); b.writeInt32LE(2, 22);
  b.writeUInt16LE(1, 26); b.writeUInt16LE(24, 28); for (const at of [54, 57, 62, 65]) b[at + 1] = 200; return b;
}
const PAGE = `
import { DirectionalLight, OrthographicCamera, Scene, WebGLRenderer } from 'three';
import { loadModel, missingPictures } from '../src/unbound/model-load';
import { addStageLights } from '../src/stage/model-loading';
window.look = async (count, file) => {
  const { mesh, textures } = await loadModel('https://look.test/her/' + file); await textures;
  const renderer = new WebGLRenderer({ alpha: true, preserveDrawingBuffer: true }); renderer.setSize(count * 8, 8, false); renderer.setClearColor(0, 0);
  const scene = new Scene(), camera = new OrthographicCamera(0, count, 1, 0, 0.1, 10); camera.position.z = 5; addStageLights(scene); scene.add(mesh);
  const above = new DirectionalLight(0xffffff, 0.5); above.position.set(0, 10, 1); scene.add(above);
  renderer.render(scene, camera);
  const gl = renderer.getContext(), at = new Uint8Array(4), seen = [];
  for (let k = 0; k < count; k++) { gl.readPixels(k * 8 + 4, 4, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, at); seen.push([...at]); }
  return { seen, told: missingPictures(mesh), maps: mesh.material.map(m => !!m.map) };
};`;

/** A PMD of squares: each names a slot of the model's toon table (-1 none) and maybe a colour picture. */
const PMD_TOONS = ['toon01.bmp', 'toon02.bmp', 'toon03.bmp', 'toon04.bmp', 'toon05.bmp', 'Toon03.bmp'];
const PMD_SQUARES: Record<string, { toon: number; picture?: string }> = { third: { toon: 2 }, capital: { toon: 5 }, noToon: { toon: -1 }, pictureNamedToon: { toon: -1, picture: 'toon07.bmp' } };
function pmd(): Buffer {
  const out: Buffer[] = [], squares = Object.values(PMD_SQUARES);
  const bytes = (size: number, fill: (b: Buffer) => void = () => {}) => { const b = Buffer.alloc(size); fill(b); out.push(b); };
  bytes(283, b => { b.write('Pmd'); b.writeFloatLE(1, 3); });
  bytes(4, b => b.writeUInt32LE(squares.length * 4));
  squares.forEach((_, k) => [[k, 0], [k + 1, 0], [k + 1, 1], [k, 1]].forEach(([x, y]) => bytes(38, b => { [x, y, 0, 0, 0, 1, 0, 0].forEach((v, i) => b.writeFloatLE(v, i * 4)); b[36] = 100; })));
  bytes(4, b => b.writeUInt32LE(squares.length * 6));
  squares.forEach((_, k) => bytes(12, b => [0, 2, 1, 0, 3, 2].forEach((v, i) => b.writeUInt16LE(k * 4 + v, i * 2))));
  bytes(4, b => b.writeUInt32LE(squares.length));
  for (const square of squares) bytes(70, b => { [0.8, 0.8, 0.8, 1, 5, 0, 0, 0, 0.5, 0.5, 0.5].forEach((v, i) => b.writeFloatLE(v, i * 4)); b.writeInt8(square.toon, 44); b.writeUInt32LE(6, 46); b.write(square.picture ?? '', 50); });
  bytes(2, b => b.writeUInt16LE(1));
  bytes(39, b => { b.write('center'); b.writeUInt16LE(0xffff, 20); });
  bytes(2); bytes(2); bytes(1); bytes(1); bytes(4); bytes(1); // no IK, expressions, frames or English
  for (const toon of PMD_TOONS.concat(Array(10 - PMD_TOONS.length).fill(''))) bytes(100, b => { b.write(toon); });
  bytes(4); bytes(4); // no rigid bodies, no joints
  return Buffer.concat(out);
}

async function look(expressions = true, file = 'model.pmx') {
  const names = Object.keys(file === 'model.pmx' ? SQUARES : PMD_SQUARES);
  const js = (await build({ stdin: { contents: PAGE, resolveDir: fileURLToPath(new URL('.', import.meta.url)), loader: 'ts' }, bundle: true, write: false, format: 'iife', platform: 'browser',
    logLevel: 'silent', loader: { '.wasm': 'empty' }, external: ['fs', 'path'] })).outputFiles[0].text;
  const page = await browser!.newPage();
  try {
    await page.route('https://look.test/**', route => {
      const file = new URL(route.request().url()).pathname;
      if (file === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' });
      if (file.endsWith('model.pmx')) return route.fulfill({ body: Buffer.from(model(expressions)) });
      if (file.endsWith('model.pmd')) return route.fulfill({ body: pmd() });
      if (file.endsWith('green.bmp')) return route.fulfill({ contentType: 'image/bmp', body: greenBmp() });
      if (/broken/u.test(file)) return route.fulfill({ body: Buffer.from('not a picture at all, only words') });
      return route.fulfill({ status: 404, body: '' });
    });
    await page.goto('https://look.test/'); await page.addScriptTag({ content: js });
    const got = await page.evaluate(`window.look(${names.length}, '${file}')`) as { seen: number[][]; told: { count: number; names: string[] } | null; maps: boolean[] };
    return { of: (name: string) => got.seen[names.indexOf(name)], told: got.told, map: (name: string) => got.maps[names.indexOf(name)] };
  } finally { await page.close(); }
}

test('no part vanishes or goes black when a picture file is not there: it is drawn as one that never named it', { skip }, async () => {
  const { of, told, map } = await look();
  assert.equal(of('none')[3], 255); assert.ok(Math.min(...of('none').slice(0, 3)) > 100, `the plain square is light: ${of('none')}`);
  for (const lost of ['picture', 'sphere', 'tga', 'brokenPng', 'brokenTga']) assert.deepEqual(of(lost), of('none'), lost);
  assert.deepEqual(of('toon'), of('noToon'), 'a toon of the model\'s own that is not there');
  assert.deepEqual(of('everything'), of('noToon'), 'all three at once');
  // A picture that did come stays.
  assert.equal(map('green'), true); const [r, g, b, a] = of('green'); assert.ok(a === 255 && g > r + 60 && g > b + 60, `green: ${of('green')}`);
  // MikuMikuDance brings toon01 to toon10 itself: the model is not missing a file, and gets that toon.
  assert.deepEqual(of('thirdByName'), of('third')); assert.notDeepEqual(of('third'), of('noToon'), 'the two toons can be told apart here');
  assert.deepEqual(of('pictureNamedToon'), of('none')); assert.deepEqual(of('sphereNamedToon'), of('none'));
  assert.equal(told?.count, 7, `toon01.bmp, TOON02.bmp, gone.png, gone.sph, gone.bmp, gone.tga and broken.png are told: ${JSON.stringify(told)}`);
});

test('a PMD whose toon table writes a toon of MikuMikuDance in other letters gets that toon, and only its own missing picture is told', { skip }, async () => {
  const { of, told } = await look(true, 'model.pmd');
  assert.notDeepEqual(of('third'), of('noToon'), `the two toons can be told apart here: ${of('third')}`);
  assert.deepEqual(of('capital'), of('third'));
  assert.deepEqual(of('pictureNamedToon'), of('noToon'));
  assert.deepEqual(told, { count: 1, names: ['toon07.bmp'] });
});

test('a model without a single expression is drawn', { skip }, async () => {
  const { of } = await look(false);
  assert.equal(of('none')[3], 255); assert.ok(Math.min(...of('none').slice(0, 3)) > 100, `${of('none')}`);
});

test('only the ten toons MikuMikuDance brings along count as its own', () => {
  assert.equal(mmdOwnToon('tex\\Toon03.BMP'), 'toon03.bmp'); assert.equal(mmdOwnToon('toon10.bmp'), 'toon10.bmp');
  for (const other of ['toon11.bmp', 'toon00.bmp', 'mytoon03.bmp', 'toon03.png', 'toon3.bmp', '']) assert.equal(mmdOwnToon(other), null, other);
});
