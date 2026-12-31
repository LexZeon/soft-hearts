// No part of a model disappears because of what we add to it (docs/claude/2026-12-28-whole-model.md), asked of the graphics card itself, in a headless
// Edge: everything of ours on one material at once, as the app has it, a PMX's and a VRM's; then more than the card can take, with and without
// wholeRenderer. Run it when a layer gets a vertex attribute or a new layer comes. No app, no profile, no model file.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/whole-model-check.ts
import { build } from 'esbuild'; import { chromium } from 'playwright'; import path from 'node:path'; import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), out = await build({ stdin: { resolveDir: here, loader: 'ts', contents: `
import { Mesh, OrthographicCamera, Scene, WebGLRenderer } from 'three';
import { wholeRenderer } from '../../src/stage/deform/draw-whole';
import { addMaterialStage } from '../../src/stage/deform/material-hook';
import { FILE_KINDS, layered } from '../../tests/helpers/layered-mesh';
import { JellyMaterialPatch, createJellyUniforms } from '../../src/stage/jelly/soft-shader';
const lines = []; for (const k of ['warn', 'error']) { const own = console[k].bind(console); console[k] = (...a) => { lines.push(a.map(String).join(' ').replace(/\\s+/g, ' ').slice(0, 220)); own(...a); }; }
const rows = [];
/** What goes on over several frames: 1 = parts that share a shader the card refuses; 3 = a glTF material's jelly comes and goes; 4 = drawn with its second UV set only, the first lies idle: the card counts it. */
function sequences() {
  const out = [], stage = () => { const made = new WebGLRenderer({ preserveDrawingBuffer: true }), renderer = wholeRenderer(made); renderer.setSize(8, 8, false); renderer.setClearColor(0x0000ff, 1); const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 10); camera.position.z = 5; return { made, renderer, camera, gl: renderer.getContext() }; };
  const at = (gl, x) => { const p = new Uint8Array(4); gl.readPixels(x, 4, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, p); return [...p]; }, done = s => { s.made.dispose(); s.made.forceContextLoss(); };
  const much = one => addMaterialStage(one.material, { order: 99, key: p => function () { return p.call(this) + ':more'; }, hook: p => function (shader, r) { p.call(this, shader, r); if (!window.isPlain(this)) shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\\n' + Array.from({ length: 8 }, (_, i) => 'attribute vec4 shMore' + i + ';').join('\\n')).replace('#include <project_vertex>', Array.from({ length: 8 }, (_, i) => 'transformed += shMore' + i + '.xyz * 1e-9;').join('\\n') + '\\n#include <project_vertex>'); } });
  { const s = stage(), all = [-0.75, 0, 0.75].map(x => { const one = layered('pmx', true); much(one); one.mesh.scale.setScalar(0.24); one.mesh.position.x = x; one.mesh.updateMatrixWorld(true); return one; }), scene = new Scene(); all.forEach(o => scene.add(o.mesh)); s.renderer.render(scene, s.camera);
    const n = [1, 4, 6].filter(x => at(s.gl, x)[0] > 0).length; out.push({ kind: 'pmx', part: 'three locks', case: 'one shader for all, too much', drawn: n === 3, slots: n + ' of 3 drawn', of: 16, said: [] }); done(s); }
  { const s = stage(), one = layered('vrm, every extra', false, { jelly: false }), scene = new Scene().add(one.mesh), jelly = new JellyMaterialPatch(createJellyUniforms(), 'parts'), draw = () => s.renderer.render(scene, s.camera), values = () => s.renderer.properties.get(one.material).uniforms; one.mesh.updateMatrixWorld(true);
    draw(); const first = values().shDeformCap; jelly.ensure(one.material); draw(); const without = !('shDeformTest0' in names(s, one)); jelly.unpatch(); draw(); const back = 'shDeformTest0' in names(s, one) && values().shDeformCap === first;
    const still = at(s.gl, 0)[0] > 0; one.push.value.set(0.9, 0, 0); draw(); const moved = at(s.gl, 0)[0] === 0;
    out.push({ kind: 'vrm, every extra', part: 'skin', case: 'the jelly comes and goes: the soft layer moves it again', drawn: without && back && still && moved, slots: JSON.stringify({ without, back, still, moved }), of: 16, said: [] }); done(s); }
  { const s = stage(), one = layered('vrm, every extra', false); lines.length = 0; for (const k of ['map', 'normalMap', 'emissiveMap']) one.material[k].channel = 1; one.mesh.updateMatrixWorld(true); s.renderer.render(new Scene().add(one.mesh), s.camera); const n = names(s, one), said = lines.splice(0).filter(l => l.includes('refused') || l.includes('no room'));
    out.push({ kind: 'vrm, every extra', part: 'skin', case: 'the second UV set only: what fits is known beforehand', drawn: 'shJellyPart' in n && at(s.gl, 4)[0] > 0 && !said.some(l => l.includes('refused')), slots: Object.keys(n).length, of: 16, said }); done(s); }
  return out;
}
const names = (s, one) => { const p = s.renderer.properties.get(one.material).currentProgram.program, all = {}; for (let i = 0; i < s.gl.getProgramParameter(p, s.gl.ACTIVE_ATTRIBUTES); i++) all[s.gl.getActiveAttrib(p, i).name] = true; return all; };
for (const kind of FILE_KINDS) for (const hair of [true, false]) for (const more of ['as it is', 'too much, kept whole', 'too much, nothing keeps it whole']) {
  lines.length = 0; const bare = more.endsWith('nothing keeps it whole'), made = new WebGLRenderer({ preserveDrawingBuffer: true }), renderer = bare ? made : wholeRenderer(made); renderer.setSize(8, 8, false); renderer.setClearColor(0x0000ff, 1);
  const one = layered(kind, hair), camera = new OrthographicCamera(-1, 1, 1, -1, 0, 10); camera.position.z = 5; one.mesh.updateMatrixWorld(true);
  if (more !== 'as it is') addMaterialStage(one.material, { order: 99, key: p => function () { return p.call(this) + ':more'; }, hook: p => function (shader, r) { p.call(this, shader, r); if (bare || !window.isPlain(this)) shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\\n' + Array.from({ length: 8 }, (_, i) => 'attribute vec4 shMore' + i + ';').join('\\n')).replace('#include <project_vertex>', Array.from({ length: 8 }, (_, i) => 'transformed += shMore' + i + '.xyz * 1e-9;').join('\\n') + '\\n#include <project_vertex>'); } });
  renderer.render(new Scene().add(one.mesh), camera);
  const gl = renderer.getContext(), pixel = new Uint8Array(4); gl.readPixels(4, 4, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  const drawn = !(pixel[0] === 0 && pixel[1] === 0 && pixel[2] === 255), program = renderer.properties.get(one.material).currentProgram?.program;
  rows.push({ kind, part: hair ? 'hair' : 'skin', case: more, drawn, slots: gl.getProgramParameter(program, gl.LINK_STATUS) ? gl.getProgramParameter(program, gl.ACTIVE_ATTRIBUTES) : 'refused', of: gl.getParameter(gl.MAX_VERTEX_ATTRIBS), said: lines.filter(l => /draw|Shader Error/.test(l)).map(l => l.slice(0, 150)) });
  one.off(); made.dispose(); made.forceContextLoss();
}
rows.push(...sequences()); window.rows = rows;
`.replace("import { Mesh,", "import { isPlain } from '../../src/stage/deform/attribute-room'; window.isPlain = isPlain;\nimport { Mesh,") }, bundle: true, write: false, format: 'iife', target: 'es2022', logLevel: 'error', loader: { '.vmd': 'empty', '.png': 'empty' } });
const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const page = await browser.newPage(); page.on('pageerror', e => console.log('page error', e.message)); await page.goto('about:blank'); await page.addScriptTag({ content: out.outputFiles[0].text });
const rows = await page.evaluate('window.rows') as { kind: string; part: string; case: string; drawn: boolean; slots: number | string; of: number; said: string[] }[];
let wrong = 0;
for (const r of rows ?? []) { const right = r.drawn === !r.case.endsWith('nothing keeps it whole'); if (!right) wrong++; console.log(right ? 'ok   ' : 'WRONG', r.kind, '|', r.part, '|', r.case, '|', r.drawn ? 'drawn' : 'NOT drawn', '|', r.slots, 'of', r.of, r.said.length ? '| ' + r.said.join(' // ') : ''); }
await browser.close(); process.exitCode = wrong || !rows?.length ? 1 : 0; process.exit();
