const SR = 48000;
async function through(makeNode, ampl, freq = 220, len = 1.5) {
  const ctx = new OfflineAudioContext(1, SR * len, SR);
  const osc = ctx.createOscillator(); osc.frequency.value = freq; osc.type = 'sine';
  const g = ctx.createGain(); g.gain.value = ampl;
  osc.connect(g);
  const node = makeNode(ctx);
  g.connect(node); node.connect(ctx.destination); osc.start();
  const b = await ctx.startRendering(); const d = b.getChannelData(0);
  let pk = 0; for (let i = SR * 0.5; i < d.length; i++) pk = Math.max(pk, Math.abs(d[i]));
  return +pk.toFixed(4);
}
const comp = (th, knee, ratio, att, rel) => ctx => { const c = ctx.createDynamicsCompressor(); c.threshold.value = th; c.knee.value = knee; c.ratio.value = ratio; c.attack.value = att; c.release.value = rel; return c; };
const out = {};
for (const [name, mk] of [['comp-2/0/20', comp(-2, 0, 20, 0.001, 0.1)], ['comp-6/0/20', comp(-6, 0, 20, 0.001, 0.1)], ['comp-1/0/20', comp(-1, 0, 20, 0.001, 0.1)], ['comp-3/6/20 knee6', comp(-3, 6, 20, 0.001, 0.1)]]) {
  out[name] = {};
  for (const a of [0.05, 0.1, 0.25, 0.5, 0.8, 1.0, 1.5, 2.5, 4]) out[name][a] = await through(mk, a);
}
return out;
