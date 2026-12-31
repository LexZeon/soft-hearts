const SR = 48000;
async function run(ampl, level, freq = 220) {
  const ctx = new OfflineAudioContext(1, SR * 1.2, SR);
  const bus = new OB.OutputBus();
  const node = bus.input(ctx);
  if (level !== 1) bus.set(level, 0);
  const osc = ctx.createOscillator(); osc.frequency.value = freq;
  const g = ctx.createGain(); g.gain.value = ampl; osc.connect(g); g.connect(node); osc.start();
  const b = await ctx.startRendering(); const d = b.getChannelData(0);
  let pk = 0; for (let i = SR * 0.5; i < d.length; i++) pk = Math.max(pk, Math.abs(d[i]));
  return +pk.toFixed(4);
}
const out = { limited: null, sweep: {}, duck: {}, hf: {} };
{ const ctx = new OfflineAudioContext(1, 128, SR); const bus = new OB.OutputBus(); bus.input(ctx); out.limited = bus.limited; }
for (const a of [0.05, 0.3, 0.6, 0.7, 0.8, 1, 1.5, 2, 3, 6]) out.sweep[a] = await run(a, 1);
for (const a of [0.8, 2]) out.duck[a] = await run(a, 0.25);
for (const f of [220, 3000, 10000]) out.hf[f] = await run(0.5, 1, f);
return out;
