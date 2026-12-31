const sleep = ms => new Promise(r => setTimeout(r, ms));
let seed = 777; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const ctx = new AudioContext();
await ctx.resume();
const info = { state: ctx.state, rate: ctx.sampleRate };
const bus = new OB.OutputBus();
const node = bus.input(ctx);
const src = ctx.createConstantSource(); src.offset.value = 1; src.connect(node); src.start();
const an = ctx.createAnalyser(); an.fftSize = 256; node.connect(an);
const buf = new Float32Array(256);
const level = () => { an.getFloatTimeDomainData(buf); return +buf[255].toFixed(3); };
const throws = []; const g = node.gain;
for (const m of ['cancelScheduledValues', 'setValueCurveAtTime', 'setValueAtTime']) { const o = g[m].bind(g); g[m] = (...a) => { try { return o(...a); } catch (e) { throws.push(m + ':' + e.name); throw e; } }; }
const bad = [];
let jumps = 0, maxJ = 0;
for (let k = 0; k < 25; k++) {
  const n = 2 + Math.floor(rnd() * 4);
  for (let i = 0; i < n; i++) { bus.set(rnd() < 0.5 ? 0.25 : 1, rnd() < 0.5 ? 180 : 450); await sleep(Math.floor(rnd() * 600)); }
  bus.set(1, 450); // finally up
  // sample jumpiness during the last ramp
  let prev = level(); const t0 = performance.now();
  while (performance.now() - t0 < 900) { await sleep(8); const v = level(); const j = Math.abs(v - prev); if (j > maxJ) maxJ = j; prev = v; }
  const fin = level();
  if (Math.abs(fin - 1) > 0.01) bad.push({ k, fin, book: bus.target });
}
return { info, bad, healed: bus.healed, nthrows: throws.length, maxStepIn8ms: maxJ };
