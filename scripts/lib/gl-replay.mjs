// Development only: one frame of a page's WebGL2 canvas, drawn again with other uniform values (the same pose, textures and state), so "off" and
// "on" of something in a vertex shader line up to the pixel, and the cost of drawing exactly that frame can be measured with the GPU waited for.
// It records the context's calls between two animation frames and replays them; nothing of the page's code is touched.
//   await installGlReplay(page)                                   (a Playwright page)
//   window.__glReplay(selector, [valuesA, valuesB])  → { images: canvases, clientWidth }   values: { uniformName: [x, y, z] } (1 to 4 numbers) set in every program that has it
//   window.__glReplayCost(selector, times)           → { median, p95, draws }
// A frame that makes or deletes GL objects is skipped and the next one taken.

export async function installGlReplay(page) { await page.evaluate(install); }

function install() {
  if (window.__glReplay) return;
  const contexts = new WeakMap();
  /** The calls of one frame that draws (arrays copied). When thirty frames in a row made objects or drew nothing: { why }, which says how many of each
   *  and which calls made the objects (12-04: the full-screen scenes sometimes found no such frame and the message did not say what was in the way). */
  async function record(gl) {
    const names = Object.getOwnPropertyNames(WebGL2RenderingContext.prototype).filter(name => { try { return typeof gl[name] === 'function'; } catch { return false; } });
    const MAKES = /^(create|delete|compile|link|attachShader|detachShader|shaderSource|bindAttribLocation)/, READS = /^(get|is|check|read|finish|flush|fenceSync|clientWaitSync)/;
    const seen = { made: 0, idle: 0, makers: {} };
    for (let attempt = 0; attempt < 30; attempt++) {
      const calls = []; let made = false, draws = 0;
      await new Promise(resolve => requestAnimationFrame(resolve)); // ours runs after the page's own of this frame, so the page's next one is already asked for
      for (const name of names) {
        if (READS.test(name)) continue;
        gl[name] = (...args) => {
          if (MAKES.test(name)) { made = true; seen.makers[name] = (seen.makers[name] ?? 0) + 1; }
          if (/^draw(Elements|Arrays)/.test(name)) draws++;
          calls.push([name, args.map(a => ArrayBuffer.isView(a) && !(a instanceof DataView) ? a.slice() : a)]);
          return WebGL2RenderingContext.prototype[name].apply(gl, args);
        };
      }
      await new Promise(resolve => requestAnimationFrame(resolve));
      for (const name of names) if (Object.hasOwn(gl, name)) delete gl[name];
      if (!made && draws > 2) return { calls, draws };
      if (made) seen.made++; else seen.idle++;
      // An attempt takes two animation frames. A page that draws every second one (full screen at 30 a second: its low tier, or its quiet rate
      // while nothing moves) could be listened to on the other one thirty times in a row: one frame more after every second miss changes step.
      if (attempt % 2) await new Promise(resolve => requestAnimationFrame(resolve));
    }
    const makers = Object.entries(seen.makers).map(([name, count]) => `${name} x${count}`).join(', ');
    return { why: `in 30 frames, ${seen.made} made GL objects${makers ? ` (${makers})` : ''} and ${seen.idle} drew two things or fewer` };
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
  /** A float uniform of 1 to 4 numbers (a vec3 as before; the press's vec4). */
  const set = (gl, at, value) => { const v = Array.from(value); gl[`uniform${v.length}fv`](at, v); };
  function replay(gl, calls, values) {
    const known = programs(gl, calls, values);
    let current = gl.getParameter(gl.CURRENT_PROGRAM);
    for (const [name, args] of calls) {
      if (name === 'useProgram') current = args[0];
      if (/^draw(Elements|Arrays)/.test(name)) for (const u of known.get(current) ?? []) set(gl, u.at, u.value);
      gl[name](...args);
    }
    const used = gl.getParameter(gl.CURRENT_PROGRAM);
    for (const [program, list] of known) if (list.length) { gl.useProgram(program); for (const u of list) set(gl, u.at, u.was); }
    gl.useProgram(used);
  }
  const contextOf = selector => { const canvas = document.querySelector(selector); let gl = contexts.get(canvas); if (!gl) contexts.set(canvas, gl = canvas.getContext('webgl2')); return [canvas, gl]; };
  window.__glReplay = async (selector, sets) => {
    const [canvas, gl] = contextOf(selector), frame = await record(gl);
    if (!frame.calls) throw new Error(`no plain frame to replay: ${frame.why}`);
    const images = sets.map(values => {
      replay(gl, frame.calls, values);
      const to = document.createElement('canvas'); to.width = canvas.width; to.height = canvas.height; to.getContext('2d').drawImage(canvas, 0, 0);
      return to;
    });
    return { images, clientWidth: canvas.clientWidth, draws: frame.draws };
  };
  window.__glReplayCost = async (selector, times) => {
    const [, gl] = contextOf(selector), frame = await record(gl);
    if (!frame.calls) throw new Error(`no plain frame to replay: ${frame.why}`);
    const ms = []; // a pixel read back: the GPU really is waited for; eight at once: the clock is coarse
    for (let i = 0; i < times; i++) { const pixel = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); const start = performance.now(); for (let k = 0; k < 8; k++) replay(gl, frame.calls, {}); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); ms.push((performance.now() - start) / 8); if (i % 15 === 14) await new Promise(resolve => requestAnimationFrame(resolve)); }
    ms.sort((a, b) => a - b);
    return { median: Math.round(ms[Math.floor(ms.length / 2)] * 100) / 100, p95: Math.round(ms[Math.floor(ms.length * 0.95)] * 100) / 100, draws: frame.draws };
  };
}

// Arm before trySoft. A single view needs no replay: the window writes data-soft-layer
// synchronously after render; its mutation callback can copy that same WebGL buffer before presentation.
export function armGlBurst(tool) {
  const canvas = document.querySelector('#stage canvas');
  if (!canvas || !canvas.getContext('webgl2')) throw Error('No stage WebGL2 canvas.');
  const size = [canvas.width, canvas.height, canvas.clientWidth, canvas.clientHeight];
  const [width, height, cssWidth, cssHeight] = size;
  const region = JSON.parse(canvas.dataset.interactionRegion || 'null');
  if (!region || ![region.x, region.y, region.referenceWidth, region.mouthY, ...size].every(Number.isFinite)
      || Math.min(...size, region.referenceWidth) <= 0) throw Error('Missing head region or canvas size.');

  // Crop around scalp and chin once, in drawing-buffer pixels; never follow the head between cells.
  const scaleX = width / cssWidth, scaleY = height / cssHeight, ref = region.referenceWidth;
  const x = Math.max(0, Math.floor((region.x - 0.82 * ref) * scaleX));
  const y = Math.max(0, Math.floor((region.y - 0.68 * ref) * scaleY));
  const w = Math.min(width, Math.ceil((region.x + 0.82 * ref) * scaleX)) - x;
  const h = Math.min(height, Math.ceil(Math.max(region.y + 0.65 * ref, region.mouthY + 0.4 * ref) * scaleY)) - y;
  if (Math.min(w, h) < 2) throw Error('Head is outside the canvas.');
  const cellW = Math.max(245, w), labelH = 47, cellH = h + labelH;
  const sheet = document.createElement('canvas');
  sheet.width = cellW * 4; sheet.height = cellH * 3;
  const g = sheet.getContext('2d');
  if (!g) throw Error('Cannot allocate the burst sheet.');
  const read = () => JSON.parse(canvas.dataset.softLayer || 'null')?.tools?.[tool];
  const active = s => !!s && (tool === 'press' ? s.trial === 1 : Number.isFinite(s.trial) && s.trial >= 0);
  const baseline = read();
  if (!baseline || active(baseline)) throw Error('Tool is unavailable or its previous trial is still running.');
  const rows = Array(12).fill(null), binMs = 2000 / rows.length;
  let origin;
  const result = new Promise((resolve, reject) => {
    const observer = new MutationObserver(() => {
      try {
        const now = performance.now(), state = read();
        if (origin === undefined && !active(state)) return;
        origin ??= now;
        const ms = now - origin;
        if (ms >= 2000) {
          const missing = rows.flatMap((row, i) => row ? [] : [i + 1]);
          if (missing.length) throw Error('No rendered frames for cell(s) ' + missing.join(', '));
          for (const [i, row] of rows.entries()) {
            const left = i % 4 * cellW, top = Math.floor(i / 4) * cellH;
            const imageLeft = left + Math.floor((cellW - w) / 2);
            const pixels = g.getImageData(imageLeft, top, w, h).data;
            if (!pixels.some((v, i) => i % 4 === 3 && v > 0)) throw Error('Empty WebGL crop at cell ' + (i + 1));
            g.fillStyle = '#20242a'; g.fillRect(left, top + h, cellW, labelH);
            g.fillStyle = 'white'; g.font = '14px sans-serif';
            g.fillText('+' + (row.ms / 1000).toFixed(3) + ' s', left + 6, top + h + 17);
            g.fillText(row.label, left + 6, top + h + 37);
          }
          const png = sheet.toDataURL('image/png');
          if (!png.startsWith('data:image/png;base64,')) throw Error('PNG export failed.');
          clearTimeout(timer); observer.disconnect();
          resolve({ png, rows, crop: { x, y, w, h }, canvas: size, cell: { width: cellW, height: cellH, labelH } });
          return;
        }
        if (!active(state)) throw Error('Trial ended before two seconds.');
        if ([canvas.width, canvas.height, canvas.clientWidth, canvas.clientHeight].some((n, i) => n !== size[i]))
          throw Error('Canvas geometry changed while capturing.');
        const i = Math.floor(ms / binMs), targetMs = (i + 0.5) * binMs;
        if (rows[i] && Math.abs(ms - targetMs) >= Math.abs(rows[i].ms - targetMs)) return;
        const fields = tool === 'sway' ? ['moved'] : tool === 'press' ? ['depth'] : ['lag', 'shiver'];
        if (!fields.every(key => Number.isFinite(state[key]))) throw Error('Tool did not report ' + fields.join(', '));
        const percent = n => (100 * n).toFixed(3) + '% HW';
        const label = tool === 'sway' ? 'moved ' + percent(state.moved) : tool === 'press' ? 'depth ' + percent(state.depth)
          : 'lag ' + state.lag.toFixed(4) + ' rad / shiver ' + percent(state.shiver);
        const left = i % 4 * cellW, top = Math.floor(i / 4) * cellH;
        g.clearRect(left, top, cellW, h);
        g.drawImage(canvas, x, y, w, h, left + Math.floor((cellW - w) / 2), top, w, h);
        rows[i] = { targetMs, ms, trialSeconds: tool === 'press' ? null : state.trial,
          values: Object.fromEntries(fields.map(key => [key, state[key]])), label };
      } catch (error) { clearTimeout(timer); observer.disconnect(); reject(error); }
    });
    const timer = setTimeout(() => { observer.disconnect(); reject(Error('Timed out waiting for the trial and 12 drawn frames.')); }, 15_000);
    observer.observe(canvas, { attributes: true, attributeFilter: ['data-soft-layer'] });
  });
  // Node retrieves the outcome after the remote try has returned. Handle an early rejection here too.
  window.__deformBurst = result.then(value => ({ value }), error => ({ error: error.message }));
}
