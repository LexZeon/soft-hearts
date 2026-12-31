// I-308: what is on her legs is laid there in the shader (src/stage/sleep-ground.ts SETTLE) and worked out once more on this side, for a hand that lies
// on it (src/stage/sleep-cloth-top.ts settle). This runs both on the graphics card and here, on random legs and points: they agree to a rounding.
// Changed the shader? Change settle() too, run this, then the pin in tests/going-to-bed-lap.test.ts. No app, no model, no profile.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/i308-bed/settle-check.ts
import { chromium } from 'playwright'; import { Vector3, Vector4 } from 'three';
import { injectSettled } from '../../../src/stage/sleep-ground'; import { settle } from '../../../src/stage/sleep-cloth-top';
const src = injectSettled('#include <common>\nvoid main() { vec3 transformed = position; vec4 mvPosition = vec4(position, 1.0); gl_Position = vec4(0.0);\n#include <project_vertex>\nvOut = transformed; }')!
 .replace('#include <common>', '').replace('#include <project_vertex>', '').replace(/attribute /g, 'in ');
const vs = '#version 300 es\nprecision highp float; in vec3 position; uniform mat4 modelMatrix, projectionMatrix; out vec3 vOut;\n' + src;
let s = 5; const r = (a = 0, b = 1) => { s = (s * 16807) % 2147483647; return a + (b - a) * s / 2147483647; };
let worst = 0, n = 0, moved = 0;
(async () => { const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' }); const page = await browser.newPage(); await page.addInitScript('globalThis.__name = f => f'); await page.goto('about:blank'); await page.evaluate('globalThis.__name = f => f');
for (let c = 0; c < 40; c++) {
  const hip = [new Vector3(-.09, .35, 0), new Vector3(.09, .35, 0)], A: number[][] = [[-.05, .35, 0, .12]], B: number[][] = [[.05, .35, 0, 1.3]];
  for (const h of hip) { const k = h.clone().add(new Vector3(r(-.1, .1), r(-.25, .05), r(.1, .4))), f = k.clone().add(new Vector3(r(-.1, .1), r(-.2, .1), r(-.4, .1))); A.push([h.x, h.y, h.z, .07], [k.x, k.y, k.z, .05]); B.push([k.x, k.y, k.z, r(1.1, 1.6)], [f.x, f.y, f.z, r(1.1, 1.6)]); }
  const lie = [0.02, r() < .2 ? 1 : r(), 1.6 * .0025, r()]; const pos: number[] = [], hem: number[] = [];
  for (let i = 0; i < 400; i++) { pos.push(r(-.3, .3), r(-.05, .6), r(-.4, .6)); const kind = i % 4; hem.push(...kind === 0 ? [r(), -1, 0, -r()] : kind === 1 ? [r(), 0, 0, 0] : kind === 2 ? [r(0, .2), r(0, .3), 0, r()] : [0, -1, 0, 0]); }
  const out: number[] = await page.evaluate(({ vs, A, B, lie, pos, hem }) => {
    const gl = document.createElement('canvas').getContext('webgl2')!, sh = (t: number, x: string) => { const o = gl.createShader(t)!; gl.shaderSource(o, x); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)!); return o; };
    const p = gl.createProgram()!; gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, '#version 300 es\nvoid main() {}')); gl.transformFeedbackVaryings(p, ['vOut'], gl.SEPARATE_ATTRIBS); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)!); gl.useProgram(p);
    const u = (k: string) => gl.getUniformLocation(p, k), I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; gl.uniformMatrix4fv(u('modelMatrix'), false, I); gl.uniformMatrix4fv(u('projectionMatrix'), false, I); gl.uniform4fv(u('shLie'), lie); gl.uniform4fv(u('shLegA'), A.flat()); gl.uniform4fv(u('shLegB'), B.flat());
    const attr = (k: string, d: number[], size: number) => { const l = gl.getAttribLocation(p, k); if (l < 0) return; gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, 0, 0); };
    attr('position', pos, 3); const n = pos.length / 3, texels = new Float32Array(1024 * 4 * 4); for (let i = 0; i < n; i++) texels.set(hem.slice(i * 4, i * 4 + 4), i * 8);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 1024, 4, 0, gl.RGBA, gl.FLOAT, texels); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); gl.uniform1i(u('shCloth'), 0); gl.uniform1i(u('shClothFrom'), 0); const tf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, null); gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, tf); gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, n * 12, gl.STATIC_READ); gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, tf);
    gl.enable(gl.RASTERIZER_DISCARD); gl.beginTransformFeedback(gl.POINTS); gl.drawArrays(gl.POINTS, 0, n); gl.endTransformFeedback(); const o = new Float32Array(n * 3); gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, o); return [...o];
  }, { vs, A, B, lie, pos, hem });
  const v = (a: number[]) => new Vector4(...a as [number, number, number, number]), S = { lie: v(lie), a: A.map(v), b: B.map(v) }, p = new Vector3();
  for (let i = 0; i < 400; i++) { p.fromArray(pos, i * 3); settle(p, hem[i * 4], hem[i * 4 + 1], hem[i * 4 + 3], S); const d = p.distanceTo(new Vector3().fromArray(out, i * 3)); worst = Math.max(worst, d); n++; if (p.distanceTo(new Vector3().fromArray(pos, i * 3)) > .001) moved++; }
}
if (worst > 1e-5) process.exitCode = 1;
console.log('points', n, 'moved', moved, 'worst difference (m)', worst); await browser.close(); process.exit(); })();
