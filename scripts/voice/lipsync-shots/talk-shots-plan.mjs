// I-286 step 5: the pure parts of the talking shots (scripts/voice/lipsync-shots/talk-shots.mjs): what she says, which word is heard at a
// moment of the recording, how the sheets are laid out, and the numbers read off the vowel weights. Tested in tests/i286-talk-shots.test.ts.
// Importing this module starts nothing.

/** The takes: what she says, in which system voice, with which mood held and which expression beat (⟦word⟧ in the reply, shared/behaviors/speech-beats) she says it with. `long`: a ~60 s reading (weights all the way, pictures in two windows). */
export const TAKES = Object.freeze([
  { id: 'zh-sea', voice: 'huihui', text: '你好呀，我们一起去看海吧。' },
  { id: 'zh-happy-words', voice: 'huihui', text: '今天天气真好，我好开心。' },
  { id: 'en-zira', voice: 'zira', text: 'Hello, how are you today? I really like this song.' },
  { id: 'en-david', voice: 'david', text: 'Hello, how are you today? I really like this song.' },
  { id: 'zh-smile', voice: 'huihui', mood: '开心', beat: 'smile-warm', text: '今天天气真好，我好开心。' },
  { id: 'zh-pout', voice: 'huihui', beat: 'pout', text: '你好呀，我们一起去看海吧。' },
]);

/** About a minute of Chinese (Huihui at rate 1 reads ~4.5 characters a second). */
export const LONG_TEXT = '今天早上起来的时候，窗外的阳光特别好。我泡了一杯热茶，坐在窗边慢慢喝。楼下有只小猫在晒太阳，一动也不动，好像睡着了。'
  + '后来我想起你说过想去海边走走，我就开始想象我们一起去的样子。我们可以早一点出发，路上买点吃的，到了海边先找个地方坐下来。'
  + '风吹过来的时候会有一点咸咸的味道，远处的船慢慢地开过去。等到傍晚，太阳落下去，天空会变成橘色和粉色。'
  + '那时候我们就不说话，只是看着海浪一层一层地涌上来，又退回去。你觉得这样好不好？要是你喜欢，我们下个周末就去吧。';
export const LONG_TAKE = Object.freeze({ id: 'zh-long', voice: 'huihui', text: LONG_TEXT, long: true });

/** The engine's voice names for the takes' voices (the browser lists OneCore voices: "Microsoft Huihui - Chinese (Simplified, PRC)"). */
export const VOICE_NAMES = Object.freeze({ huihui: /huihui/i, zira: /zira/i, david: /david/i });
export function pickVoice(voices, key) {
  const pattern = VOICE_NAMES[key];
  if (!pattern) return null;
  return voices.find(v => pattern.test(v.name) && !/online|natural|desktop/i.test(v.name)) ?? voices.find(v => pattern.test(v.name)) ?? null;
}

/**
 * The utterances of one recording on its own clock (ms from the recording's start): [{ text, start, end, words: [{ t, from, to, text }] }].
 * `log` is talk-shots-page.mjs speechSince(); `t0` the page time the recording started. An utterance without a start event is left out.
 */
export function utterances(log, t0) {
  const out = [];
  for (const entry of log ?? []) {
    const start = entry.events.find(e => e.type === 'start'), end = [...entry.events].reverse().find(e => e.type === 'end' || e.type === 'error');
    if (!start) continue;
    const marks = entry.events.filter(e => e.type === 'boundary' && Number.isFinite(e.charIndex) && (e.name === 'word' || e.name === null));
    const words = marks.map((mark, k) => {
      const from = mark.charIndex, to = k + 1 < marks.length ? Math.max(from, marks[k + 1].charIndex) : entry.text.length;
      return { t: mark.t - t0, from, to, text: entry.text.slice(from, to).trim() };
    }).filter(word => word.text.length > 0);
    out.push({ text: entry.text, voice: entry.voice, start: start.t - t0, end: end ? end.t - t0 : null, words });
  }
  return out;
}

/** What is being said at `t` (ms on the recording's clock): the word whose boundary came last, '' between utterances. */
export function wordAt(list, t) {
  for (const u of list) {
    const end = u.end ?? Infinity;
    if (t < u.start || t > end) continue;
    let word = null;
    for (const w of u.words) if (w.t <= t) word = w; else break;
    return word ? word.text : (u.words[0] ? `(${u.words[0].text})` : '…');
  }
  return '';
}

/** Cells for a contact sheet: `columns` across, `cell` px square pictures with a two-line label under each, a title row on top. */
export function sheetLayout({ count, columns = 10, cell = 160, labelH = 36, gap = 4, titleH = 30 }) {
  const rows = Math.max(1, Math.ceil(count / columns));
  const width = columns * (cell + gap) + gap, height = titleH + rows * (cell + labelH + gap) + gap;
  const cells = Array.from({ length: count }, (_, k) => ({ x: gap + (k % columns) * (cell + gap), y: titleH + Math.floor(k / columns) * (cell + labelH + gap) }));
  return { width, height, cell, labelH, titleH, cells };
}

/** The frames with a picture, cut into sheets of `perSheet` (in time order). */
export function sheetsOf(frames, perSheet = 60, span = null) {
  // span { from, to } (ms): only the pictures around the speech; the wait before a reply is not 10 sheets of a closed mouth
  const shot = frames.filter(f => f.img && (!span || (f.t >= span.from && f.t <= span.to))), out = [];
  for (let k = 0; k < shot.length; k += perSheet) out.push(shot.slice(k, k + perSheet));
  return out;
}

/** The five vowel weights of a frame, in the order a i u e o, by the resolved morph names ({ aa: name|null, ... }). */
export function vowelsOf(frame, names) {
  return ['aa', 'ih', 'ou', 'ee', 'oh'].map(role => names[role] ? (frame.w?.[names[role]] ?? 0) : 0);
}

/**
 * Numbers read off the weights she really showed (frames on the recording's clock, `list` the utterances):
 *  - openMean / openMax: the five vowel weights added up, while she speaks;
 *  - bigSteps: frames per second (while speaking) whose opening changed more than `stepAt` from the frame before (a one-frame jump);
 *  - flaps: swings of the opening per second (a rise then a fall of at least `swing`), the pace the eye reads as "talking";
 *  - shapeChanges: changes of the widest vowel per second, counted only while open more than 0.08 and held at least `holdMs`;
 *  - pauseOpen: the mean opening in the middle third of every gap longer than `gapMs` between words or utterances (should be near 0);
 *  - tailOpen: the opening `tailMs` after the last utterance ended.
 */
export function mouthNumbers(frames, names, list, { stepAt = 0.12, swing = 0.1, holdMs = 50, gapMs = 220, tailMs = 400 } = {}) {
  const rows = frames.map(f => { const v = vowelsOf(f, names); return { t: f.t, v, open: v.reduce((a, b) => a + b, 0) }; });
  const speaking = t => list.some(u => t >= u.start && t <= (u.end ?? Infinity));
  const live = rows.filter(r => speaking(r.t));
  const seconds = live.length > 1 ? (live[live.length - 1].t - live[0].t) / 1000 : 0;
  let big = 0, maxStep = 0;
  for (let k = 1; k < rows.length; k++) { if (!speaking(rows[k].t)) continue; const d = Math.abs(rows[k].open - rows[k - 1].open); maxStep = Math.max(maxStep, d); if (d > stepAt) big++; }
  let flaps = 0, low = Infinity, high = -Infinity, rising = true;
  for (const r of live) {
    if (rising) { high = Math.max(high, r.open); if (high - r.open >= swing) { flaps++; rising = false; low = r.open; } }
    else { low = Math.min(low, r.open); if (r.open - low >= swing) { rising = true; high = r.open; } }
  }
  let shape = -1, since = 0, changes = 0;
  for (const r of live) {
    if (r.open < 0.08) continue;
    const widest = r.v.indexOf(Math.max(...r.v));
    if (widest !== shape) { if (shape >= 0 && r.t - since >= holdMs) changes++; shape = widest; since = r.t; }
  }
  const gaps = [];
  for (const u of list) for (let k = 1; k < u.words.length; k++) if (u.words[k].t - u.words[k - 1].t > gapMs * 2.5) gaps.push({ from: u.words[k].t - gapMs, to: u.words[k].t - 40 });
  for (let k = 1; k < list.length; k++) if (list[k - 1].end !== null && list[k].start - list[k - 1].end > gapMs) gaps.push({ from: list[k - 1].end, to: list[k].start });
  const middle = gaps.map(g => { const a = g.from + (g.to - g.from) / 3, b = g.to - (g.to - g.from) / 3; const inside = rows.filter(r => r.t >= a && r.t <= b); return inside.length ? inside.reduce((s, r) => s + r.open, 0) / inside.length : null; }).filter(x => x !== null);
  const last = list.length ? list[list.length - 1].end : null, tail = last === null ? null : rows.find(r => r.t >= last + tailMs);
  const round = x => x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 1000) / 1000;
  return {
    seconds: round(seconds), openMean: round(live.length ? live.reduce((s, r) => s + r.open, 0) / live.length : null), openMax: round(Math.max(0, ...live.map(r => r.open))),
    bigSteps: round(seconds ? big / seconds : null), maxStep: round(maxStep), flaps: round(seconds ? flaps / seconds : null), shapeChanges: round(seconds ? changes / seconds : null),
    pauseOpen: round(middle.length ? middle.reduce((a, b) => a + b, 0) / middle.length : null), pauses: middle.length, tailOpen: round(tail ? tail.open : null),
    shares: round(live.length ? 1 : null) && ['a', 'i', 'u', 'e', 'o'].reduce((o, name, k) => ({ ...o, [name]: round(live.filter(r => r.open >= 0.08 && r.v.indexOf(Math.max(...r.v)) === k).length / Math.max(1, live.filter(r => r.open >= 0.08).length)) }), {}),
  };
}

/** Time label of a cell: "+1.234 s". */
export const timeLabel = ms => `${ms >= 0 ? '+' : ''}${(ms / 1000).toFixed(3)} s`;
