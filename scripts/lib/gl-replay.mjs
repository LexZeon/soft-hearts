// Development only: one frame of a page's WebGL2 canvas, drawn again with other uniform values (the same pose, textures and state), so "off" and
// "on" of something in a vertex shader line up to the pixel, and the cost of drawing exactly that frame can be measured with the GPU waited for.
// It records the context's calls between two animation frames and replays them; nothing of the page's code is touched.
//   await installGlReplay(page)                                   (a Playwright page)
//   window.__glReplay(selector, [valuesA, valuesB])  → { images: canvases, clientWidth }   values: { uniformName: [x, y, z] } set in every program that has it
//   window.__glReplayCost(selector, times)           → { median, p95, draws }
// A frame that makes or deletes GL objects is skipped and the next one taken.

export async function installGlReplay(page) { await page.evaluate(install); }

function install() {
  if (window.__glReplay) return;
  const contexts = new WeakMap();
  /** The calls of one frame that draws (arrays copied), or null when ten frames in a row made objects or drew nothing. */
  async function record(gl) {
    const names = Object.getOwnPropertyNames(WebGL2RenderingContext.prototype).filter(name => { try { return typeof gl[name] === 'function'; } catch { return false; } });
    const MAKES = /^(create|delete|compile|link|attachShader|detachShader|shaderSource|bindAttribLocation)/, READS = /^(get|is|check|read|finish|flush|fenceSync|clientWaitSync)/;
    for (let attempt = 0; attempt < 30; attempt++) {
      const calls = []; let made = false, draws = 0;
      await new Promise(resolve => requestAnimationFrame(resolve)); // ours runs after the page's own of this frame, so the page's next one is already asked for
      for (const name of names) {
        if (READS.test(name)) continue;
        gl[name] = (...args) => {
          if (MAKES.test(name)) made = true;
          if (/^draw(Elements|Arrays)/.test(name)) draws++;
          calls.push([name, args.map(a => ArrayBuffer.isView(a) && !(a instanceof DataView) ? a.slice() : a)]);
          return WebGL2RenderingContext.prototype[name].apply(gl, args);
        };
      }
      await new Promise(resolve => requestAnimationFrame(resolve));
      for (const name of names) if (Object.hasOwn(gl, name)) delete gl[name];
      if (!made && draws > 2) return { calls, draws };
    }
    return null;
  }
  /** Every program that has one of the named uniforms, with its locations and what they were. */
  function programs(gl, calls, values) {
    const out = new Map();
    for (const [name, args] of calls) if (name === 'useProgram' && args[0] && !out.has(args[0])) {
      const entry = [];
      for (const key of Object.keys(values)) { const at = gl.getUniformLocation(args[0], key); if (at) entry.push({ at, value: values[key], was: gl.getUniform(args[0], at).slice() }); }
      out.set(args[0], entry);
    }
    return out;
  }
  function replay(gl, calls, values) {
    const known = programs(gl, calls, values);
    let current = gl.getParameter(gl.CURRENT_PROGRAM);
    for (const [name, args] of calls) {
      if (name === 'useProgram') current = args[0];
      if (/^draw(Elements|Arrays)/.test(name)) for (const u of known.get(current) ?? []) gl.uniform3f(u.at, ...u.value);
      gl[name](...args);
    }
    const used = gl.getParameter(gl.CURRENT_PROGRAM);
    for (const [program, list] of known) if (list.length) { gl.useProgram(program); for (const u of list) gl.uniform3f(u.at, ...u.was); }
    gl.useProgram(used);
  }
  const contextOf = selector => { const canvas = document.querySelector(selector); let gl = contexts.get(canvas); if (!gl) contexts.set(canvas, gl = canvas.getContext('webgl2')); return [canvas, gl]; };
  window.__glReplay = async (selector, sets) => {
    const [canvas, gl] = contextOf(selector), frame = await record(gl);
    if (!frame) throw new Error('no plain frame to replay');
    const images = sets.map(values => {
      replay(gl, frame.calls, values);
      const to = document.createElement('canvas'); to.width = canvas.width; to.height = canvas.height; to.getContext('2d').drawImage(canvas, 0, 0);
      return to;
    });
    return { images, clientWidth: canvas.clientWidth, draws: frame.draws };
  };
  window.__glReplayCost = async (selector, times) => {
    const [, gl] = contextOf(selector), frame = await record(gl);
    if (!frame) throw new Error('no plain frame to replay');
    const ms = []; // a pixel read back: the GPU really is waited for; eight at once: the clock is coarse
    for (let i = 0; i < times; i++) { const pixel = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); const start = performance.now(); for (let k = 0; k < 8; k++) replay(gl, frame.calls, {}); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); ms.push((performance.now() - start) / 8); if (i % 15 === 14) await new Promise(resolve => requestAnimationFrame(resolve)); }
    ms.sort((a, b) => a - b);
    return { median: Math.round(ms[Math.floor(ms.length / 2)] * 100) / 100, p95: Math.round(ms[Math.floor(ms.length * 0.95)] * 100) / 100, draws: frame.draws };
  };
}
