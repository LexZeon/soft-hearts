// I-286 step 5 (docs/claude/2026-12-08-i286-lipsync-plan.md): what runs INSIDE the app's windows while she speaks. Every export is one
// self-contained function (no imports, no closures over this file): Playwright sends it to the page as source. Nothing here changes the app:
//  - watchSpeech: the system voice's own events (start, word boundaries, end) are listened to on each utterance the page hands to the
//    engine (addEventListener only; the page's own handlers and the speech itself are untouched);
//  - installTalk: on top of scripts/model-shots/real-shots-page.mjs installShots (which wraps the renderer's render()), every drawn frame
//    while recording keeps the time, the vowel morph weights the meshes really carry, and (every `everyMs`) a crop of her face copied from
//    the drawing buffer right after the draw;
//  - talkSheet / talkChart: contact sheets and weight charts drawn from what was kept.
// Importing this module starts nothing.

/** Listens to every utterance this page speaks (the real system voice). window.__talkSpeech: [{ text, voice, rate, queued, events }]. */
export function watchSpeech() {
  if (window.__talkSpeech) return 'already';
  const engine = window.speechSynthesis;
  if (!engine) return 'no speechSynthesis';
  const log = window.__talkSpeech = [];
  // The face cues as the app's speech channel carries them (both windows post there): kind, key, timing and size only.
  const cues = window.__talkCues = [];
  try {
    const channel = new BroadcastChannel('mmd-desk-speaking');
    channel.onmessage = event => {
      const data = event.data;
      if (typeof data === 'boolean') { cues.push({ t: performance.now(), kind: data ? 'speaking' : 'quiet' }); return; }
      const cue = data && typeof data === 'object' ? data.speechFace : null;
      if (!cue || typeof cue !== 'object') return;
      cues.push({ t: performance.now(), kind: cue.kind, key: cue.key ?? null, aheadMs: cue.aheadMs ?? null, n: Array.isArray(cue.levels) ? cue.levels.length : Array.isArray(cue.frames) ? cue.frames.length / 7 : null, mouthOnly: cue.mouthOnly === true, voiced: cue.voiced ?? null });
      if (cues.length > 4000) cues.shift();
    };
  } catch { /* no channel: no cue log */ }
  const speak = engine.speak.bind(engine);
  // the app's own pause / resume / cancel calls, with the time: a start that comes late is explained by them or by the engine
  const calls = window.__talkEngineCalls = [];
  for (const name of ['pause', 'resume', 'cancel']) {
    const original = engine[name].bind(engine);
    engine[name] = function talkWatchedCall() { calls.push({ name, t: performance.now(), speaking: engine.speaking, pending: engine.pending, paused: engine.paused }); if (calls.length > 400) calls.shift(); return original(); };
  }
  engine.speak = function talkWatchedSpeak(utterance) {
    try {
      const entry = { text: String(utterance.text ?? ''), voice: utterance.voice?.name ?? null, lang: utterance.lang ?? null, rate: utterance.rate, queued: performance.now(), events: [] };
      log.push(entry); if (log.length > 400) log.shift();
      for (const type of ['start', 'boundary', 'end', 'error', 'pause', 'resume']) {
        utterance.addEventListener(type, event => { if (entry.events.length < 4000) entry.events.push({ type, t: performance.now(), charIndex: Number.isFinite(event.charIndex) ? event.charIndex : null, name: event.name ?? null, error: event.error ?? null }); });
      }
    } catch { /* watching never breaks the speech */ }
    return speak(utterance);
  };
  return 'ok';
}

/**
 * Replays a recorded cloud-voice clip the way a cloud reply reaches her face, with no network: the clip plays through this page's Web
 * Audio (low volume) and its face cues go out on the app's own speech channel ("mmd-desk-speaking": the window's stage takes them as the
 * other window's reply), `leadMs` before its sound, as the player schedules them: speaking on, loudness and vowels ahead, the 'start' cue
 * at the sound; speaking off after it. The replay goes into window.__talkSpeech like an utterance (start and end on the page clock).
 * Resolves when the clip ended. `cues`: fish-cues.ts output.
 */
export async function fishPlay({ cues, key, label, volume = 0.3, leadMs = 300 }) {
  const channel = new BroadcastChannel('mmd-desk-speaking');
  const context = new AudioContext({ sampleRate: cues.sampleRate });
  try {
    const raw = Uint8Array.from(atob(cues.pcm16), c => c.charCodeAt(0)), view = new DataView(raw.buffer);
    const buffer = context.createBuffer(1, raw.length / 2, cues.sampleRate), samples = buffer.getChannelData(0);
    for (let n = 0; n < samples.length; n++) samples[n] = view.getInt16(n * 2, true) / 32768;
    const gain = context.createGain(); gain.gain.value = volume; gain.connect(context.destination);
    const source = context.createBufferSource(); source.buffer = buffer; source.connect(gain);
    if (context.state !== 'running') await context.resume().catch(() => {});
    const startAt = context.currentTime + leadMs / 1000;
    const latencyMs = ((context.outputLatency || 0) + (context.baseLatency || 0)) * 1000;
    const aheadMs = leadMs + latencyMs, heardAt = performance.now() + aheadMs;
    const post = speechFace => channel.postMessage({ speechFace });
    channel.postMessage(true);
    for (let at = 0; at < cues.levels.length; at += 25) post({ kind: 'levels', key, aheadMs: aheadMs + at * 40, stepMs: 40, levels: cues.levels.slice(at, at + 25) });
    for (const run of cues.vowels) for (let at = 0; at < run.frames.length; at += 600 * 7) post({ kind: 'vowels', key, aheadMs: aheadMs + run.aheadMs + (at / 7) * run.stepMs, stepMs: run.stepMs, frames: run.frames.slice(at, at + 600 * 7) });
    source.start(startAt);
    const entry = { text: label, voice: 'fish-replay', lang: null, rate: 1, queued: performance.now(), events: [] };
    (window.__talkSpeech ??= []).push(entry);
    await new Promise(resolve => setTimeout(resolve, Math.max(0, heardAt - performance.now())));
    post({ kind: 'start', key, text: label, voiced: true });
    entry.events.push({ type: 'start', t: heardAt, charIndex: null, name: null, error: null });
    await new Promise(resolve => { source.onended = resolve; setTimeout(resolve, cues.durationMs + 2000); });
    const endAt = heardAt + cues.durationMs;
    await new Promise(resolve => setTimeout(resolve, Math.max(0, endAt - performance.now())));
    entry.events.push({ type: 'end', t: endAt, charIndex: null, name: null, error: null });
    channel.postMessage(false);
    return { aheadMs, latencyMs, durationMs: cues.durationMs };
  } finally { channel.close(); await context.close().catch(() => {}); }
}

/** The face cues seen on the speech channel from `from` on (page clock). */
export function cuesSince(from) { return (window.__talkCues ?? []).filter(cue => cue.t >= from); }

/** The speech log from `from` on (page clock). */
export function speechSince(from) { return (window.__talkSpeech ?? []).filter(entry => entry.queued >= from); }
export function pageNow() { return performance.now(); }
/** The system voices as this page sees them. */
export function systemVoices() { return (window.speechSynthesis?.getVoices() ?? []).map(v => ({ name: v.name, voiceURI: v.voiceURI, lang: v.lang, localService: v.localService })); }

/**
 * Installs the recorder on installShots' renderer wrapper. `morphs`: the vowel morph names to read (resolved on the Node side), `crop`:
 * { size: head units, dy: head units below the head readout, px: output pixels }, `everyMs`: time between kept pictures.
 */
export function installTalk({ morphs, crop, everyMs, bg }) {
  const S = window.__shots;
  if (!S) return 'installShots first';
  if (window.__talk) { Object.assign(window.__talk, { morphs, crop, everyMs, bg }); return 'already'; }
  const R = window.__talk = { on: false, frames: [], morphs, crop, everyMs, bg, lastImg: -1e9, images: true, error: null, t0: 0, mouth: null, mouthAt: null };
  const r = S.r, wrapped = r.render;
  // Where her mouth is, the same way on every model: the vertices the open-mouth morph (morphs[0]) moves most, sampled, skinned and projected
  // with the camera drawn this frame (three.js Mesh.getVertexPosition applies the morphs and the bones).
  const mouthPoints = () => {
    const name = R.morphs[0], picked = [];
    for (const mesh of S.meshes) {
      const index = mesh.morphTargetDictionary[name], deltas = index === undefined ? null : mesh.geometry?.morphAttributes?.position?.[index];
      if (!deltas) continue;
      // a model's morphs are offsets (glTF) or whole positions (morphTargetsRelative false): the movement is against the rest position
      const base = mesh.geometry.attributes.position, relative = mesh.geometry.morphTargetsRelative !== false;
      let max = 0; const size = [];
      for (let i = 0; i < deltas.count; i++) {
        const dx = deltas.getX(i) - (relative ? 0 : base.getX(i)), dy = deltas.getY(i) - (relative ? 0 : base.getY(i)), dz = deltas.getZ(i) - (relative ? 0 : base.getZ(i));
        const m = Math.hypot(dx, dy, dz); size.push(m); if (m > max) max = m;
      }
      const moved = []; for (let i = 0; i < size.length; i++) if (max > 0 && size[i] >= max * 0.5) moved.push(i);
      const step = Math.max(1, Math.floor(moved.length / 48));
      for (let k = 0; k < moved.length; k += step) picked.push({ mesh, i: moved[k] });
    }
    return picked;
  };
  const mouthOnScreen = (camera, source) => {
    if (!R.mouth || !R.mouth.length || !R.mouth[0].mesh.parent) R.mouth = mouthPoints();
    if (!R.mouth.length) return null;
    const V = R.mouth[0].mesh.position.constructor, v = new V();
    const xs = [], ys = [];
    for (const p of R.mouth) {
      // the rest position carried by the bones (no morphs): the crop follows her head, not her lips opening
      v.fromBufferAttribute(p.mesh.geometry.attributes.position, p.i); if (p.mesh.isSkinnedMesh) p.mesh.applyBoneTransform(p.i, v);
      v.applyMatrix4(p.mesh.matrixWorld); v.project(camera);
      const x = (v.x + 1) / 2 * source.width, y = (1 - v.y) / 2 * source.height;
      xs.push(x); ys.push(y);
    }
    // the middle of the moving points (a stray vertex elsewhere does not move it) and the spread of their middle 80 % across
    const at = (list, q) => { const sorted = [...list].sort((a, b) => a - b); return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]; };
    return { x: at(xs, 0.5), y: at(ys, 0.5), width: Math.max(1, at(xs, 0.9) - at(xs, 0.1)) };
  };
  r.render = function talkRender(scene, camera) {
    wrapped.call(this, scene, camera);
    if (R.probe) { try { const m = mouthOnScreen(camera, r.domElement); R.probed = m && { ...m, width: m.width, bufferWidth: r.domElement.width, bufferHeight: r.domElement.height }; } catch { R.probed = null; } R.probe = false; }
    if (!R.on) return;
    try {
      const t = performance.now() - R.t0, w = {};
      for (const mesh of S.meshes) for (const name of R.morphs) {
        const index = mesh.morphTargetDictionary[name];
        if (index === undefined) continue;
        const value = mesh.morphTargetInfluences[index];
        if (!(name in w) || value > w[name]) w[name] = value;
      }
      const frame = { t, w, img: null };
      if (R.images && t - R.lastImg >= R.everyMs - 3 && R.frames.filter(f => f.img).length < 2400) {
        const source = r.domElement, mouth = mouthOnScreen(camera, source);
        if (mouth) {
          if (!(R.side > 0)) R.side = Math.max(40, mouth.width * R.crop.size); // one scale per take: the first frame's
          const side = Math.min(R.side, source.width, source.height), cx = mouth.x, cy = mouth.y - side * R.crop.dy;
          // not clamped to the window: near its edge the mouth stays in the middle and the part outside is the background (12-08, One swaying)
          const x = cx - side / 2, y = cy - side / 2;
          const out = document.createElement('canvas'); out.width = R.crop.px; out.height = R.crop.px;
          const g = out.getContext('2d'); g.fillStyle = R.bg; g.fillRect(0, 0, out.width, out.height); g.drawImage(source, x, y, side, side, 0, 0, out.width, out.height);
          frame.img = out; R.lastImg = t; frame.mouth = [Math.round(mouth.x), Math.round(mouth.y), Math.round(mouth.width)];
          if (!R.full) {
            // the whole drawn frame once per take, the estimated mouth (red) and the crop (yellow) marked: to check the crop on a new model
            const k = 480 / source.width, full = document.createElement('canvas'); full.width = 480; full.height = Math.round(source.height * k);
            const g2 = full.getContext('2d'); g2.drawImage(source, 0, 0, full.width, full.height);
            g2.strokeStyle = '#ffd23f'; g2.lineWidth = 2; g2.strokeRect(x * k, y * k, side * k, side * k);
            g2.fillStyle = '#ff3030'; g2.beginPath(); g2.arc(mouth.x * k, mouth.y * k, 4, 0, Math.PI * 2); g2.fill();
            R.full = full.toDataURL('image/png').split(',')[1];
          }
        }
      }
      if (R.frames.length < 20000) R.frames.push(frame);
    } catch (error) { R.error = String(error?.stack ?? error).slice(0, 400); }
  };
  return 'ok';
}

/** An open, all-but-silent output stream so the audio device does not sleep between sentences (the shots only). */
export async function keepAudioAwake() {
  if (window.__talkKeep) return 'already';
  const context = window.__talkKeep = new AudioContext(), source = context.createConstantSource(), gain = context.createGain();
  gain.gain.value = 0.00001; source.connect(gain).connect(context.destination); source.start();
  await context.resume().catch(() => {});
  return context.state;
}

/** What the window shows and the engine says, for a take whose speech never came. */
export function pageState() {
  const texts = [...document.querySelectorAll('[class*=bubble]')].map(e => (e.textContent ?? '').trim().slice(0, 60)).filter(Boolean).slice(-4);
  return { visibility: document.visibilityState, focus: document.hasFocus(), bubbles: texts, speaking: speechSynthesis.speaking, pending: speechSynthesis.pending, paused: speechSynthesis.paused, size: [innerWidth, innerHeight] };
}

/** The engine calls since a page time. */
export function engineCallsSince(from) { return (window.__talkEngineCalls ?? []).filter(c => c.t >= from); }

/** Asks the next drawn frame where her mouth is: { x, y, width, bufferWidth, bufferHeight } in drawing-buffer pixels, or null. */
export async function mouthNow() {
  const R = window.__talk; R.probed = undefined; R.probe = true;
  for (let i = 0; i < 60 && R.probed === undefined; i++) await new Promise(done => requestAnimationFrame(done));
  return R.probed ?? null;
}

/** Starts recording; `images` false keeps only times and weights (a long reading), or [{from,to}] page-relative windows with pictures. */
export function talkStart({ images = true } = {}) {
  const R = window.__talk; R.frames = []; R.lastImg = -1e9; R.error = null; R.side = 0; R.full = null; R.t0 = performance.now(); R.imageWindows = Array.isArray(images) ? images : null;
  R.images = images !== false; R.on = true;
  if (R.imageWindows) {
    // pictures only inside the windows (ms from the start)
    const tick = () => { if (!R.on) return; const t = performance.now() - R.t0; R.images = R.imageWindows.some(w => t >= w.from && t < w.to); requestAnimationFrame(tick); };
    tick();
  }
  return R.t0;
}
/** Stops; returns the frames' times, weights and which kept a picture, plus the page time the recording started. */
export function talkStop() {
  const R = window.__talk; R.on = false;
  return { t0: R.t0, error: R.error, side: R.side, full: R.full ?? null, frames: R.frames.map((f, i) => ({ i, t: Math.round(f.t * 10) / 10, w: f.w, img: !!f.img, mouth: f.mouth ?? null })) };
}

/** One contact sheet PNG (base64): `cells` [{ i (frame index), top, bottom, mark }] laid out by `layout` (talk-shots-plan.mjs sheetLayout). */
export async function talkSheet({ layout, cells, title }) {
  const R = window.__talk, canvas = document.createElement('canvas');
  canvas.width = layout.width; canvas.height = layout.height;
  const g = canvas.getContext('2d');
  g.fillStyle = '#15171a'; g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = '#fff'; g.font = '15px sans-serif'; g.textBaseline = 'middle'; g.fillText(title, 8, layout.titleH / 2);
  cells.forEach((cell, k) => {
    const box = layout.cells[k], frame = R.frames[cell.i];
    if (!box) return;
    if (frame?.img) g.drawImage(frame.img, box.x, box.y, layout.cell, layout.cell);
    else { g.fillStyle = '#33363c'; g.fillRect(box.x, box.y, layout.cell, layout.cell); }
    g.fillStyle = '#000'; g.fillRect(box.x, box.y + layout.cell, layout.cell, layout.labelH);
    g.font = '12px sans-serif'; g.fillStyle = cell.mark ? '#ffd23f' : '#ddd'; g.fillText(cell.top, box.x + 3, box.y + layout.cell + layout.labelH * 0.28);
    g.fillStyle = '#9fd3ff'; g.font = '14px sans-serif'; g.fillText(cell.bottom, box.x + 3, box.y + layout.cell + layout.labelH * 0.72);
    if (cell.mark) { g.strokeStyle = '#ffd23f'; g.lineWidth = 2; g.strokeRect(box.x + 1, box.y + 1, layout.cell - 2, layout.cell - 2); }
  });
  return canvas.toDataURL('image/png').split(',')[1];
}

/**
 * A chart PNG (base64): one row per `rowMs` of the recording; the five vowel weights as lines (`series`: [{ name, color, values }] aligned
 * with `times`), word marks [{ t, text }] and spans [{ from, to, color }] (utterances) under them.
 */
export function talkChart({ times, series, marks, spans, rowMs, width, title, yMax = 1 }) {
  const end = times.length ? times[times.length - 1] : 0, rows = Math.max(1, Math.ceil(end / rowMs)), rowH = 150, top = 30, pad = 40;
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = top + rows * (rowH + 34) + 10;
  const g = canvas.getContext('2d'); g.fillStyle = '#15171a'; g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = '#fff'; g.font = '15px sans-serif'; g.textBaseline = 'middle'; g.fillText(title, 8, top / 2);
  g.font = '12px sans-serif';
  series.forEach((s, k) => { g.fillStyle = s.color; g.fillText(s.name, width - 70 * (series.length - k), top / 2); });
  for (let row = 0; row < rows; row++) {
    const y0 = top + row * (rowH + 34), from = row * rowMs, to = from + rowMs, x = t => pad + (t - from) / rowMs * (width - pad - 10), y = v => y0 + rowH - Math.min(1, v / yMax) * rowH;
    g.fillStyle = '#1f2227'; g.fillRect(pad, y0, width - pad - 10, rowH);
    for (const span of spans) { if (span.to < from || span.from > to) continue; g.fillStyle = span.color; g.fillRect(x(Math.max(from, span.from)), y0 + rowH + 2, x(Math.min(to, span.to)) - x(Math.max(from, span.from)), 5); }
    g.strokeStyle = '#333'; for (let t = Math.ceil(from / 100) * 100; t <= to; t += 100) { g.beginPath(); g.moveTo(x(t), y0); g.lineTo(x(t), y0 + rowH); g.stroke(); }
    g.fillStyle = '#888'; g.fillText(`${(from / 1000).toFixed(1)} s`, 2, y0 + rowH / 2);
    for (const s of series) {
      g.strokeStyle = s.color; g.lineWidth = 1.5; g.beginPath(); let started = false;
      for (let i = 0; i < times.length; i++) { const t = times[i]; if (t < from - 20 || t > to + 20) continue; const px = x(t), py = y(s.values[i] ?? 0); if (!started) { g.moveTo(px, py); started = true; } else g.lineTo(px, py); }
      g.stroke();
    }
    for (const mark of marks) { if (mark.t < from || mark.t >= to) continue; g.strokeStyle = '#ffd23f88'; g.beginPath(); g.moveTo(x(mark.t), y0); g.lineTo(x(mark.t), y0 + rowH); g.stroke(); g.fillStyle = '#ffd23f'; g.font = '13px sans-serif'; g.fillText(mark.text, x(mark.t) + 2, y0 + rowH + 20); }
  }
  return canvas.toDataURL('image/png').split(',')[1];
}

/** Forgets the kept pictures (memory) without uninstalling. */
export function talkClear() { const R = window.__talk; if (R) R.frames = []; }
