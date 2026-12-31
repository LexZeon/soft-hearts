/**
 * The longest frames of a page after something is asked of it, and what they were spent on (I-308): her canvas's frames, one by one, with the time the
 * page's own work took, the time inside the graphics calls that make things (programs, textures, buffers), and, from the browser's own sampling, the
 * functions that ran. For "she stops for a moment when she sets off to bed".
 */
type Frame = { at: number; gap: number; work: number; gl: Record<string, number> };

/** Runs in the page: keeps every animation frame from now on. */
function listen(): void {
  const w = window as any; if (w.__stall) { w.__stall.frames.length = 0; return; }
  const frames: Frame[] = [], own = w.requestAnimationFrame.bind(w); w.__stall = { frames };
  let now: Frame | null = null, stamp = -1, last = 0;
  w.requestAnimationFrame = (run: (t: number) => void) => own((t: number) => {
    if (t !== stamp) { stamp = t; const at = performance.now(); now = { at, gap: last ? t - last : 0, work: 0, gl: {} }; last = t; frames.push(now); if (frames.length > 4000) frames.shift(); }
    const from = performance.now(); try { run(t); } finally { now!.work += performance.now() - from; }
  });
  const proto = WebGL2RenderingContext.prototype as any;
  // Which program it was: three writes a material's name into its shader.
  const source = proto.shaderSource, link = proto.linkProgram; let named = '', vertex = ''; w.__stall.made = [];
  proto.shaderSource = function (shader: unknown, text: string) { const parts = [...new Set([...text.matchAll(/\b(?:uniform|varying|attribute)\s+\w+\s+(sh[A-Z]\w*|limbA)/g)].map(m => m[1]))].join(' '); named = `${/#define SHADER_NAME (.*)/.exec(text)?.[1] ?? '?'} [${parts}] ${[...text.matchAll(/#define (USE_\w+|NUM_\w+|OPAQUE|FLIP_SIDED|DOUBLE_SIDED)\b/g)].map(m => m[1]).join(' ')} ${text.length}`; if (/gl_Position/.test(text)) vertex = `${[...new Set([...text.matchAll(/\b(?:uniform|attribute)\s+\w+\s+(sh[A-Z]\w*)/g)].map(m => m[1]).filter(n => !/Blush|Tears/.test(n)))].join(' ')} ${text.length}`; return source.call(this, shader, text); };
  proto.linkProgram = function (program: unknown) { w.__stall.made.push({ at: performance.now(), named: `${named} VERTEX ${vertex} BY ${String(new Error().stack).split('\n').slice(2, 30).map(l => l.trim().replace(/https?:\/\/[^/]*|file:\/\/\/.*\/dist/, '')).filter(l => !/three\.module/.test(l)).join(' < ')}` }); return link.call(this, program); };
  const gone = proto.deleteProgram; proto.deleteProgram = function (program: unknown) { w.__stall.made.push({ at: performance.now(), named: `let go: ${String(new Error().stack).split('\n').slice(2, 12).map(l => l.trim().replace(/https?:\/\/[^/]*|file:\/\/\/.*\/dist/, '')).join(' < ')}` }); return gone.call(this, program); };
  for (const name of Object.getOwnPropertyNames(proto)) {
    const it = Object.getOwnPropertyDescriptor(proto, name); if (!it || typeof it.value !== 'function') continue;
    if (!/^(compileShader|linkProgram|getProgram|getShader|getActive|getUniformLocation|tex|bufferData|bufferSubData|draw|readPixels|generateMipmap)/.test(name)) continue;
    proto[name] = function (...args: unknown[]) { const from = performance.now(); try { return it.value.apply(this, args); } finally { if (now) { const key = name.replace(/^(tex|buffer|draw).*/, '$1'); now.gl[key] = (now.gl[key] ?? 0) + performance.now() - from; if (name === 'linkProgram') now.gl.programs = (now.gl.programs ?? 0) + 1; } } };
  }
}

/** `ask` is sent once the page has been watched for `before` seconds; the frames of the `seconds` after it. `sample`: with the functions of the longest one. */
export async function stall(page: any, ask: () => Promise<unknown>, { before = 2, seconds = 4, sample = false } = {}): Promise<unknown> {
  await page.evaluate(listen); await new Promise(r => setTimeout(r, before * 1000));
  const cdp = sample ? await page.context().newCDPSession(page) : null;
  if (cdp) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 250 }); await cdp.send('Profiler.start'); }
  const mark = await page.evaluate(() => { performance.mark('stall'); return performance.now(); }) as number, started = await page.evaluate(() => performance.now()) as number;
  await ask(); await new Promise(r => setTimeout(r, seconds * 1000));
  const profile = cdp ? (await cdp.send('Profiler.stop')).profile : null, all = await page.evaluate(() => (window as any).__stall.frames) as Frame[];
  const quiet = all.filter(f => f.at < mark), after = all.filter(f => f.at >= mark), sorted = (list: number[]) => [...list].sort((a, b) => a - b), mid = (list: number[]) => sorted(list)[list.length >> 1] ?? 0, round = (n: number) => +n.toFixed(1);
  const longest = [...after].sort((a, b) => b.work - a.work).slice(0, 5).map(f => ({ after: round((f.at - mark) / 1000 * 10) / 10, work: round(f.work), next: round(after[after.indexOf(f) + 1]?.gap ?? 0), gl: Object.fromEntries(Object.entries(f.gl).filter(([, v]) => v > 0.5).map(([k, v]) => [k, round(v)])) }));
  const result: Record<string, unknown> = { quiet: { work: round(mid(quiet.map(f => f.work))), gap: round(mid(quiet.map(f => f.gap))), worst: round(Math.max(0, ...quiet.map(f => f.gap))) }, gap: round(Math.max(0, ...after.map(f => f.gap))), work: longest[0]?.work, longest, made: (await page.evaluate((from: number) => (window as any).__stall.made.filter((m: any) => m.at >= from - 20000).map((m: any) => `${((m.at - from) / 1000).toFixed(2)} s ${m.named}`), mark)) };
  if (profile) {
    // The sampler's clock is its own: the longest unbroken run of samples that are not idle is the longest frame.
    const nodes = new Map<number, any>(profile.nodes.map((n: any) => [n.id, n])), parent = new Map<number, number>(); for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
    const name = (id: number) => { const f = nodes.get(id).callFrame; return `${f.functionName || '(anonymous)'}@${String(f.url).split('/').pop()}:${f.lineNumber + 1}:${f.columnNumber}`; };
    const steps = profile.samples.map((id: number, i: number) => ({ id, ms: Math.max(0, profile.timeDeltas[i + 1] ?? 0) / 1000 })); let best = { from: 0, to: 0, ms: 0 }, from = 0, ms = 0;
    steps.forEach((s: any, i: number) => { if (nodes.get(s.id).callFrame.functionName === '(idle)') { if (ms > best.ms) best = { from, to: i, ms }; from = i + 1; ms = 0; } else ms += s.ms; }); if (ms > best.ms) best = { from, to: steps.length, ms };
    const total = new Map<string, number>(), self = new Map<string, number>();
    for (const s of steps.slice(best.from, best.to)) { self.set(name(s.id), (self.get(name(s.id)) ?? 0) + s.ms); const seen = new Set<string>(); for (let id: number | undefined = s.id; id !== undefined; id = parent.get(id)) { const key = name(id); if (!seen.has(key)) { seen.add(key); total.set(key, (total.get(key) ?? 0) + s.ms); } } }
    const top = (m: Map<string, number>, n: number) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${round(v)} ${k}`); result.sampled = { ms: round(best.ms), total: top(total, 60), self: top(self, 25) };
  }
  void started; return result;
}
