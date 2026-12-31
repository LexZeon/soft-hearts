// I-301 (docs/claude/2026-12-15-i301-blink-rhythm.md): the compare page for scripts/dev/blink-look.ts recordings. Two labels side by side
// (default old, new) for each model and scene: the clips (restarted together), a timeline of the blink morph's closure with her voice's
// phrases and pauses under it, and the counts (closes a minute, how many began within ±0.25 s of a pause's start).
//   node scripts/dev/blink-look-page.mjs [old] [new]   → .local/blink-look/compare-<old>-<new>.html (open it in a browser)
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = path.join(root, '.local', 'blink-look');
const [a = 'old', b = 'new'] = process.argv.slice(2);

/** Closes (up through 0.9, then down through 0.1) and onsets (over 0.05 after under 0.01), as times. */
function marks(rows) {
  const closes = [], onsets = []; let at = -1, low = true;
  for (const r of rows) {
    if (at < 0 && r.closure >= 0.9) at = r.t;
    if (at >= 0 && r.closure <= 0.1) { closes.push(at); at = -1; }
    if (low && r.closure >= 0.05) { onsets.push(r.t); low = false; }
    if (r.closure < 0.01) low = true;
  }
  return { closes, onsets };
}
function stats(clip) {
  const { closes, onsets } = marks(clip.rows), near = onsets.filter(t => clip.pauses.some(p => Math.abs(t - p.from) <= 0.25)).length;
  return { perMin: closes.length / (clip.seconds / 60), closes: closes.length, onsets: onsets.length, near, pauses: clip.pauses.length };
}
function timeline(clip, color) {
  const W = 900, H = 70, x = t => (t / clip.seconds) * W, y = v => H - 8 - v * (H - 16);
  const step = Math.max(1, Math.round(clip.rows.length / 1800));
  const d = clip.rows.filter((_, i) => i % step === 0).map((r, i) => `${i ? 'L' : 'M'}${x(r.t).toFixed(1)},${y(r.closure).toFixed(1)}`).join('');
  const phrases = clip.phrases.map(p => `<rect x="${x(p.from).toFixed(1)}" y="${H - 6}" width="${(x(p.to) - x(p.from)).toFixed(1)}" height="4" fill="#9ab"/>`).join('');
  const pauses = clip.pauses.map(p => `<line x1="${x(p.from).toFixed(1)}" x2="${x(p.from).toFixed(1)}" y1="2" y2="${H - 6}" stroke="#e9a" stroke-dasharray="2 3"/>`).join('');
  const ticks = Array.from({ length: Math.floor(clip.seconds) + 1 }, (_, s) => s % 5 ? '' : `<text x="${x(s) + 2}" y="10" font-size="9" fill="#999">${s}s</text>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}">${ticks}${phrases}${pauses}<path d="${d}" fill="none" stroke="${color}" stroke-width="1.4"/></svg>`;
}

const clips = existsSync(path.join(dir, b)) ? readdirSync(path.join(dir, b)).filter(f => f.endsWith('.json')).map(f => f.replace(/\.json$/u, '')) : [];
if (!clips.length) { console.error(`no clips in .local/blink-look/${b}`); process.exit(1); }
const sections = clips.sort().map(name => {
  const load = label => { const f = path.join(dir, label, `${name}.json`); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; };
  const before = load(a), after = load(b);
  const cell = (label, clip, color) => clip ? `<div class="cell"><div class="head">${label}: ${stats(clip).perMin.toFixed(1)} closes/min · ${stats(clip).near}/${stats(clip).onsets} began within ±0.25 s of a pause (${stats(clip).pauses} pauses)</div>
    <img class="clip" data-src="${label}/${name}.png" src="${label}/${name}.png" alt="${label} ${name}">${timeline(clip, color)}</div>` : `<div class="cell">${label}: none</div>`;
  return `<section><h2>${name}</h2><div class="pair">${cell(a, before, '#c55')}${cell(b, after, '#36c')}</div></section>`;
}).join('\n');
const html = `<!doctype html><meta charset="utf-8"><title>I-301 blinks: ${a} vs ${b}</title>
<style>body{font:13px system-ui,sans-serif;margin:16px;background:#f6f6f4;color:#222}h1{font-size:16px}h2{font-size:14px;margin:18px 0 6px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px}.cell{background:#fff;border-radius:8px;padding:8px}.head{margin-bottom:6px;color:#555}
.clip{width:240px;height:200px;image-rendering:auto;display:block;margin-bottom:4px}button{font:inherit;padding:4px 10px}</style>
<h1>I-301 her blinks, ${a} (red) vs ${b} (blue)</h1>
<p>The companion window's real frame loop, calm mood, 20 s each, 30 fps. Grey bars: her voice's phrases (neutral, no words); pink dashes: each pause's start.
<button id="sync">restart all together</button></p>
${sections}
<script>document.getElementById('sync').onclick=()=>{for(const img of document.querySelectorAll('img.clip')){const s=img.dataset.src;img.src='';img.src=s+'?'+Date.now();}};</script>`;
const out = path.join(dir, `compare-${a}-${b}.html`);
writeFileSync(out, html);
console.log(out);
