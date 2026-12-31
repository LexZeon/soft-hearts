// The glass fog of the press (press v2 B, src/unbound/press-fog-view.ts), read from a running full-screen page for scripts/dev/deform-press-look.mjs:
// the fog element's state, its opacity over time, the window as the user sees it (the fog is on the window, not in the canvas) and a side-by-side
// picture on a flat backdrop. Development only; reads and screenshots, writes nothing in the page but the fog's own `visibility` for a moment.

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

/** The fog element as the page has it right now: not drawn, or its opacity and box (px), and whether it would take a click (elementFromPoint skips pointer-events: none). */
export const fogNow = out => out.evaluate(() => {
  const n = document.querySelector('.unbound-press-fog');
  if (!n || n.hidden) return { on: 0 };
  const r = n.getBoundingClientRect(), mid = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  return { on: 1, opacity: Number(n.style.opacity), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), takesMouse: mid === n ? 1 : 0, pointerEvents: getComputedStyle(n).pointerEvents };
});

/** Samples the fog every ~120 ms from now until she has left (`phase().active` false) and four seconds more. `done()` gives the rise and the clearing in seconds. */
export function fogSeries(out, phase) {
  const list = [], t0 = Date.now(); let left = null, stopped = false;
  const loop = (async () => {
    while (!stopped) {
      const f = await fogNow(out).catch(() => ({ on: 0 })), p = await phase().catch(() => ({ active: false, phase: '?' }));
      if (!p.active && left === null) left = Date.now() - t0;
      list.push([Date.now() - t0, f.on ? f.opacity : 0, p.phase]);
      if (left !== null && Date.now() - t0 > left + 4200) break;
      await pause(120);
    }
  })();
  const summary = () => {
    const max = Math.max(0, ...list.map(r => r[1])), first = list.find(r => r[1] > 0.02)?.[0] ?? null, full = list.find(r => max > 0 && r[1] >= 0.95 * max)?.[0] ?? null;
    // The clearing is timed from the last moment the fog was at its fullest (she leaves a few seconds before the performance is "done").
    const lastFull = max > 0 ? [...list].reverse().find(r => r[1] >= 0.95 * max)?.[0] ?? null : null;
    const gone = lastFull === null ? null : list.filter(r => r[0] >= lastFull).find(r => r[1] < 0.01)?.[0] ?? null;
    const before = Math.max(0, ...list.filter(r => left === null || r[0] < left).map(r => r[1]));
    const s = v => v === null ? null : Math.round(v / 10) / 100;
    return { max: Math.round(max * 1000) / 1000, peakBeforeLeaving: Math.round(before * 1000) / 1000, appearsAtS: s(first), riseS: first !== null && full !== null ? s(full - first) : null, leftAtS: s(left), clearsAfterFullestS: gone !== null && lastFull !== null ? s(gone - lastFull) : null,
      samples: list.filter((_, i) => i % 4 === 0).map(([t, o, ph]) => [Math.round(t / 100) / 10, Math.round(o * 100) / 100, ph]) };
  };
  return { stop: () => { stopped = true; }, done: async () => { await loop; return summary(); } };
}

/** The window as the user sees it, cut to `clip` (CSS px): with the fog shown, and (`on`) the same moment with it hidden. `hits`: the fog takes no mouse. */
export async function windowShots(out, clip, on) {
  const size = await out.evaluate(() => [innerWidth, innerHeight]);
  const x = Math.max(0, Math.floor(clip.x)), y = Math.max(0, Math.floor(clip.y));
  const box = { x, y, width: Math.min(size[0] - x, Math.ceil(clip.width)), height: Math.min(size[1] - y, Math.ceil(clip.height)) };
  const set = hide => out.evaluate(h => { const n = document.querySelector('.unbound-press-fog'); if (n) n.style.visibility = h ? 'hidden' : ''; }, hide);
  const take = async () => (await out.screenshot({ omitBackground: true, clip: box, timeout: 30_000 })).toString('base64');
  const fog = await fogNow(out), shown = await take();
  let hidden = shown;
  if (on) { await set(true); await pause(150); hidden = await take(); await set(false); }
  return { shown, hidden, fog, hits: fog.on ? { takesMouse: fog.takesMouse, pointerEvents: fog.pointerEvents } : null };
}

/** The shots (base64 PNG, one size) side by side, each on a flat backdrop `solid`: a PNG buffer, drawn in `page`. */
export async function sideBySide(page, shots, solid) {
  const b64 = await page.evaluate(async ([list, bg]) => {
    const images = await Promise.all(list.map(data => new Promise(resolve => { const image = new Image(); image.onload = () => resolve(image); image.src = `data:image/png;base64,${data}`; })));
    const w = images[0].width, h = images[0].height, canvas = document.createElement('canvas'); canvas.width = w * images.length; canvas.height = h;
    const g = canvas.getContext('2d');
    images.forEach((image, i) => { g.fillStyle = bg; g.fillRect(i * w, 0, w, h); g.drawImage(image, i * w, 0); });
    return canvas.toDataURL('image/png').split(',')[1];
  }, [shots, solid]);
  return Buffer.from(b64, 'base64');
}
