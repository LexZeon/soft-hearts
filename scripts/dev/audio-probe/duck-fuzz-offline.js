const SR = 44100;
let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
async function run(events, len, lastProbe) {
  const ctx = new OfflineAudioContext(1, SR * len, SR);
  const bus = new OB.OutputBus();
  const node = bus.input(ctx);
  const throws = [];
  const g = node.gain;
  for (const m of ['cancelScheduledValues', 'setValueCurveAtTime', 'setValueAtTime']) { const o = g[m].bind(g); g[m] = (...a) => { try { return o(...a); } catch (e) { throws.push(m + ':' + e.name); throw e; } }; }
  const src = ctx.createConstantSource(); // 0.5: under the limiter's knee, so the limiter is the identity
   src.offset.value = 0.5; src.connect(node); src.start();
  const q = t => Math.round(t * SR / 128) * 128 / SR;
  const times = [...new Set(events.map(e => q(e[0])))].sort((a, b) => a - b);
  for (const t of times) ctx.suspend(t).then(() => { for (const e of events) if (q(e[0]) === t) bus.set(e[1], e[2]); ctx.resume(); });
  const buf = await ctx.startRendering();
  const d = buf.getChannelData(0);
  // max sample-to-sample jump, final value
  let maxJump = 0, at = 0;
  for (let i = Math.round(SR * 0.05); i < d.length; i++) { const j = Math.abs(d[i] - d[i - 1]) / 0.5; if (j > maxJump) { maxJump = j; at = i / SR; } }
  return { coarse: [0.05,0.3,0.6,1,1.5,2].map(x => +d[Math.min(d.length-1, Math.round(x*SR))].toFixed(3)), len: d.length, healed: bus.healed, final: +(d[d.length - 1] / 0.5).toFixed(4), book: bus.target, throws, maxJump: +maxJump.toFixed(4), at: +at.toFixed(3) };
}
const out = { bad: [], jumpy: [], n: 0, throwsAll: 0 };
for (let k = 0; k < 40; k++) {
  const n = 2 + Math.floor(rnd() * 5); const events = []; let t = 0.1;
  for (let i = 0; i < n; i++) { t += rnd() * 0.7; events.push([t, rnd() < 0.5 ? 0.25 : 1, rnd() < 0.5 ? 180 : 450]); }
  const r = await run(events, t + 1.5);
  out.n++;
  if (r.throws.length) out.throwsAll++;
  if (Math.abs(r.final - r.book) > 0.01) { const again = await run(events, t + 1.5); out.bad.push({ k, again: again.final, events: events.map(e => e.map(x => +x.toFixed(3))), r }); }
  if (r.maxJump > 0.02) out.jumpy.push({ events: events.map(e => e.map(x => +x.toFixed(3))), r });
}
out.jumpy = out.jumpy.slice(0, 3);
out.bad = out.bad.slice(0, 3);
return out;
