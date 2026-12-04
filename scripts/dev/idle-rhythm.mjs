// How she moves when she stands still, as numbers and curves (docs/claude/2026-12-01-idle-rhythm.md).
//
//   node scripts/dev/idle-rhythm.mjs capture [--models gene,mumi,one] [--runs DIR] [--level off|low|mid|high] [--variants default,hair,follow]
//                                                                                    run the real engine in node (heavy: goes through the gate)
//   node scripts/dev/idle-rhythm.mjs box [--runs DIR] [--skip S]                 the soft layer's box: the lag it shows, from runs captured with --variants box
//   node scripts/dev/idle-rhythm.mjs report [--runs DIR] [--out DIR] [--skip S]                 read the runs, print the tables, write report.json and the curves
//
// capture: scripts/dev/idle-rhythm-capture.ts per model (Gene, Mumi, One; 3 seeds; idle and chat; the cursor step; hair and follow-through variants).
// report: the numbers come from scripts/lib/idle-rhythm-metrics.mjs (tested on signals whose answer is known). Everything lands in
// .local/idle-rhythm/ by default (not committed). The pixel columns turn degrees on the model into pixels on the screen for the user's
// small window, where her face is about 200 px across: see PX below for the assumptions (they are guesses within a factor of two).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { across, blinks, crossLag, describe, stepResponse } from '../lib/idle-rhythm-metrics.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const args = process.argv.slice(2), command = args[0];
const option = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
const RUNS = path.resolve(ROOT, option('--runs', '.local/idle-rhythm/runs')), OUT = path.resolve(ROOT, option('--out', '.local/idle-rhythm'));
/** Handed on to the capture as they are; --skip (report): the seconds at the start that are not read (default 4; 16 with the head's rhythm on: she lets go of the cursor after 8). */
const PASS = ['--level', '--variants', '--seconds', '--seeds', '--only'];
const MODELS = ['gene', 'mumi', 'one'], FPS = 60, SKIP_S = Number(option('--skip', '4'));

/**
 * Pixels on the screen per degree (or per %H) in the user's small window: face about 200 px across, 0.15 m wide, so 1333 px/m.
 * A head turn moves the face's front about 0.09 m from the neck's axis (2.1 px/deg); the shoulders sit about 0.18 m from the spine's
 * axis (4.2 px/deg); an eyeball moves its iris about 0.012 m (0.28 px/deg); the pelvis about 0.15 m (3.5 px/deg); a position in %H of
 * her height is height x 1333 / 100 px (21 px per %H for a 1.6 m model).
 */
export const PX = Object.freeze({ head: 2.09, body: 4.2, eye: 0.28, pelvis: 3.5, perM: 1333 });
/** Seen with the eye: under 1.5 px over the whole range is invisible; 1.5-4 px is a hint; over 4 px is plain. */
export const visible = px => px < 1.5 ? '看不出' : px < 4 ? '隐约' : '看得出';

export const CHANNELS = [
  ['头 偏航', 'head.yaw', 'head'], ['头 俯仰', 'head.pitch', 'head'], ['头 滚转', 'head.roll', 'head'],
  ['颈 偏航', 'neck.yaw', 'head'], ['颈 俯仰', 'neck.pitch', 'head'],
  ['上半身 偏航', 'torso.yaw', 'body'], ['上半身 俯仰', 'torso.pitch', 'body'], ['上半身 滚转', 'torso.roll', 'body'],
  ['胸(上半身2) 偏航', 'chest.yaw', 'body'], ['胸 俯仰', 'chest.pitch', 'body'], ['胸 滚转', 'chest.roll', 'body'],
  ['眼球 偏航', 'eyeBone.yaw', 'eye'], ['眼球 俯仰', 'eyeBone.pitch', 'eye'],
  ['骨盆 偏航', 'pelvis.yaw', 'pelvis'], ['骨盆 滚转', 'pelvis.roll', 'pelvis'],
  ['重心 横移', 'center.x', 'pos'], ['重心 前后', 'center.z', 'pos'], ['重心 上下', 'center.y', 'pos'],
  ['左肩 滚转', 'shoulderL.roll', 'body'],
  ['发梢相对头 x', 'hair.rel.x', 'pos'], ['发梢相对头 y', 'hair.rel.y', 'pos'], ['发梢相对头 z', 'hair.rel.z', 'pos'], ['发梢在世界 x', 'hair.world.x', 'pos'],
  ['发梢骨 局部滚转', 'hair.roll', 'body'],
];
export const PAIRS = [
  ['眼球→头 偏航', 'eyeBone.yaw', 'head.yaw'], ['头→颈 偏航', 'head.yaw', 'neck.yaw'], ['头→上半身 偏航', 'head.yaw', 'torso.yaw'],
  ['上半身→骨盆 偏航', 'torso.yaw', 'pelvis.yaw'], ['重心横移→头 偏航', 'center.x', 'head.yaw'], ['眼球→头 俯仰', 'eyeBone.pitch', 'head.pitch'],
  ['头→上半身 俯仰', 'head.pitch', 'torso.pitch'], ['头→发梢世界x', 'head.yaw', 'hair.world.x'],
];
export const STEPS = [['眼球', 'eyeBone.yaw'], ['头', 'head.yaw'], ['颈', 'neck.yaw'], ['上半身', 'torso.yaw'], ['胸', 'chest.yaw'], ['骨盆', 'pelvis.yaw']];

function loadRuns() {
  if (!existsSync(RUNS)) throw new Error(`no runs in ${RUNS}: run capture first`);
  return readdirSync(RUNS).filter(name => name.endsWith('.json')).map(name => JSON.parse(readFileSync(path.join(RUNS, name), 'utf8')));
}
const find = (runs, model, variant, state, step) => runs.filter(r => r.meta.model === model && r.meta.variant === variant && r.meta.state === state && (r.meta.step ? (r.meta.amount === 0.7 ? 'wide' : true) : false) === step)
  .sort((a, b) => a.meta.seed - b.meta.seed);
const column = (run, name, fromS = SKIP_S) => { const c = run.names.indexOf(name); if (c < 0) throw new Error(`no channel ${name}`); return run.rows.slice(Math.round(fromS * FPS)).map(row => row[c]); };
const med = values => across(values)?.median ?? null;

function pixelsOf(kind, amplitude, heightM) {
  if (kind === 'pos') return amplitude / 100 * heightM * PX.perM;
  return amplitude * PX[kind];
}

/** One model + state + variant: every channel's motion, medians across seeds. */
export function channelTable(runs, model, variant, state) {
  const set = find(runs, model, variant, state, false);
  return set.length ? CHANNELS.map(([label, name, kind]) => {
    const each = set.map(run => ({ ...describe(column(run, name), FPS), heightM: run.meta.heightM }));
    const amp = med(each.map(m => m.p95p05)), speed = med(each.map(m => m.speedRms)), heightM = each[0].heightM;
    const px = pixelsOf(kind, amp, heightM), speedPx = pixelsOf(kind, speed, heightM);
    return { label, name, kind, seeds: set.length, p95p05: amp, p95p05Range: across(each.map(m => m.p95p05)), speedRms: speed, speedPx,
      peakHz: med(each.map(m => m.peakHz)), peakHzRange: across(each.map(m => m.peakHz)), share: ['slow', 'mid', 'fast'].map(band => med(each.map(m => m.share?.[band] ?? null))),
      px, look: visible(px) };
  }) : [];
}

export function leadTable(runs, model, state) {
  const set = find(runs, model, 'default', state, false);
  return PAIRS.map(([label, a, b]) => {
    const raw = set.map(run => crossLag(column(run, a), column(run, b), FPS, { maxMs: 2000 })).filter(Boolean);
    const quick = set.map(run => crossLag(column(run, a), column(run, b), FPS, { maxMs: 1000, highpassS: 2 })).filter(Boolean);
    return { label, rawLagMs: med(raw.map(r => r.lagMs)), rawCorr: med(raw.map(r => r.corr)), quickLagMs: med(quick.map(r => r.lagMs)), quickCorr: med(quick.map(r => r.corr)), n: raw.length };
  });
}

export function stepTable(runs, model, state, kind = true) {
  const steps = find(runs, model, 'default', state, kind), bases = find(runs, model, 'default', state, false);
  return STEPS.map(([label, name]) => {
    const each = steps.map(run => {
      const base = bases.find(b => b.meta.seed === run.meta.seed);
      const a = column(run, name, 0), b = column(base, name, 0).slice(0, a.length);
      const quietBefore = Math.max(...a.slice(0, 8 * FPS).map((v, i) => Math.abs(v - b[i])));
      return { ...stepResponse(a.map((v, i) => v - b[i]), FPS), quietBefore };
    });
    return { label, name, quietBefore: Math.max(...each.map(r => r.quietBefore)), plateau: med(each.map(r => r.plateau)), peakAbs: med(each.map(r => r.peakAbs)),
      peakMs: med(each.map(r => r.peakMs ?? null)), t50PeakMs: med(each.map(r => r.t50PeakMs ?? null)), onsetMs: med(each.map(r => r.onsetMs ?? null)), t50Ms: med(each.map(r => r.t50Ms ?? null)), overshootPct: med(each.map(r => r.overshootPct ?? null)),
      returnMs: med(each.map(r => r.returnMs ?? null)), pulses: each.filter(r => r.pulse).length, none: each.filter(r => r.none).length, n: each.length };
  });
}

export function blinkTable(runs, model, state) {
  const set = find(runs, model, 'default', state, false).map(run => blinks(column(run, 'blink.natural'), FPS));
  return { perMinute: across(set.map(b => b.perMinute)), gapS: across(set.map(b => b.medianGapS)), closedS: across(set.map(b => b.medianClosedS)) };
}

// ---- curves ---------------------------------------------------------------------------------------------------------------------------

const COLORS = ['#2563eb', '#dc2626', '#059669', '#d97706'];
function polyline(values, x0, y0, w, h, lo, hi, stroke, dash = '') {
  const pts = values.map((v, i) => `${(x0 + w * i / (values.length - 1)).toFixed(1)},${(y0 + h - h * (v - lo) / (hi - lo || 1)).toFixed(1)}`).join(' ');
  return `<polyline fill="none" stroke="${stroke}" stroke-width="1.4" ${dash ? `stroke-dasharray="${dash}"` : ''} points="${pts}"/>`;
}

/** Twenty seconds of one model (seed 1): head yaw and pitch, the eyeballs, the hair tip against the head, idle (solid) and chat (dashed). */
export function curvesSvg(runs, model) {
  const idle = find(runs, model, 'default', 'idle', false)[0], chat = find(runs, model, 'default', 'chat', false)[0];
  const hair = find(runs, model, 'hair', 'idle', false)[0];
  if (!idle) return null;
  const from = 4 * FPS, to = from + 20 * FPS, slice = (run, name) => run.rows.slice(from, to).map(row => row[run.names.indexOf(name)]);
  const panels = [
    { title: `${model}  头偏航 (度)`, series: [[idle, 'head.yaw', '-'], [chat, 'head.yaw', '6 4']] },
    { title: '头俯仰 (度)', series: [[idle, 'head.pitch', '-'], [chat, 'head.pitch', '6 4']] },
    { title: '眼球 偏航(蓝) 俯仰(红) (度)', series: [[idle, 'eyeBone.yaw', '-', 0], [idle, 'eyeBone.pitch', '-', 1], [chat, 'eyeBone.yaw', '6 4', 0], [chat, 'eyeBone.pitch', '6 4', 1]] },
    { title: '眼皮 (0 开 1 闭)', series: [[idle, 'blink.natural', '-'], [chat, 'blink.natural', '6 4']] },
    { title: '发梢相对头 x (%H，减去平均)：头发物理关(蓝)  开(红)', center: true, series: [[idle, 'hair.rel.x', '-', 0], ...(hair ? [[hair, 'hair.rel.x', '-', 1]] : [])] },
    { title: '发梢在世界 x (%H)', series: [[idle, 'hair.world.x', '-'], [chat, 'hair.world.x', '6 4']] },
  ];
  const W = 900, H = 130, left = 60, width = W - left - 20, rows = [];
  panels.forEach((panel, p) => {
    const y0 = 28 + p * H, series = panel.series.filter(([run]) => run).map(([run, name, dash, color = 0]) => {
      const values = slice(run, name), centre = panel.center ? values.reduce((a, b) => a + b, 0) / values.length : 0;
      return { values: values.map(v => v - centre), dash: dash === '-' ? '' : dash, color: COLORS[color] };
    });
    const all = series.flatMap(s => s.values), lo = Math.min(...all), hi = Math.max(...all), pad = (hi - lo) * 0.08 || 0.5;
    rows.push(`<text x="${left}" y="${y0 - 8}" font-size="13" fill="#111">${panel.title}</text>`,
      `<rect x="${left}" y="${y0}" width="${width}" height="${H - 36}" fill="none" stroke="#999"/>`,
      `<text x="${left - 4}" y="${y0 + 10}" font-size="10" text-anchor="end" fill="#444">${(hi + pad).toFixed(2)}</text>`,
      `<text x="${left - 4}" y="${y0 + H - 36}" font-size="10" text-anchor="end" fill="#444">${(lo - pad).toFixed(2)}</text>`,
      ...series.map(s => polyline(s.values, left, y0, width, H - 36, lo - pad, hi + pad, s.color, s.dash)));
  });
  const total = 28 + panels.length * H + 10;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${total}" viewBox="0 0 ${W} ${total}" font-family="sans-serif"><rect width="100%" height="100%" fill="#fff"/>`
    + `<text x="${left}" y="16" font-size="12" fill="#444">20 秒 (第 4 到 24 秒)，种子 1，60 帧；实线：没人理；虚线：聊天状态；${model}</text>${rows.join('')}</svg>\n`;
}

// ---- command line ---------------------------------------------------------------------------------------------------------------------

const fmt = (value, digits = 2) => value === null || value === undefined || !Number.isFinite(value) ? '-' : value.toFixed(digits);

if (import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`).href) {
  if (command === 'capture') {
    const models = option('--models', MODELS.join(',')).split(',');
    for (const model of models) {
      const result = spawnSync(process.execPath, ['scripts/dev/heavy.mjs', '--label', `idle-rhythm-${model}`, '--', process.execPath, '--max-old-space-size=4096',
        'node_modules/tsx/dist/cli.mjs', 'scripts/dev/idle-rhythm-capture.ts', '--model', model, '--out', RUNS, ...PASS.flatMap(name => option(name, '') ? [name, option(name, '')] : [])], { cwd: ROOT, stdio: 'inherit' });
      if (result.status !== 0) process.exit(result.status ?? 1);
    }
  } else if (command === 'report') {
    const runs = loadRuns(), report = { channels: {}, lead: {}, steps: {}, blinks: {}, wide: {} };
    mkdirSync(OUT, { recursive: true });
    const lines = [];
    for (const model of MODELS) for (const state of ['idle', 'chat']) {
      const key = `${model}/${state}`;
      report.channels[key] = { default: channelTable(runs, model, 'default', state), hair: channelTable(runs, model, 'hair', state), follow: channelTable(runs, model, 'follow', state) };
      report.lead[key] = leadTable(runs, model, state);
      report.steps[key] = stepTable(runs, model, state);
      report.wide[key] = stepTable(runs, model, state, 'wide');
      report.blinks[key] = blinkTable(runs, model, state);
      lines.push(`\n## ${key}  (seeds ${find(runs, model, 'default', state, false).length})`);
      lines.push('| 通道 | 主频 Hz | P95-P05 | 速度 rms /s | 慢/中/快 能量 | 屏幕像素 | |');
      for (const row of report.channels[key].default) lines.push(`| ${row.label} | ${fmt(row.peakHz, 3)} | ${fmt(row.p95p05)} | ${fmt(row.speedRms)} | ${row.share.map(v => fmt(v, 2)).join('/')} | ${fmt(row.px, 1)} | ${row.look} |`);
      for (const variant of ['hair', 'follow']) {
        const rows = report.channels[key][variant].filter(row => /^(head|neck|torso|chest)\./.test(row.name) || row.name.startsWith('hair'));
        if (rows.length) lines.push(`${variant}: ` + rows.map(row => `${row.name} ${fmt(row.p95p05)}@${fmt(row.peakHz, 2)}Hz`).join('  '));
      }
      lines.push('谁先：' + report.lead[key].map(row => `${row.label} ${fmt(row.rawLagMs, 0)}ms(r${fmt(row.rawCorr)}) / 快 ${fmt(row.quickLagMs, 0)}ms(r${fmt(row.quickCorr)})`).join('；'));
      lines.push('阶跃：' + report.steps[key].map(row => `${row.label} 平台${fmt(row.plateau)} 峰${fmt(row.peakAbs)}@${fmt(row.peakMs, 0)} 到峰一半${fmt(row.t50PeakMs, 0)} 起${fmt(row.onsetMs, 0)} 到平台一半${fmt(row.t50Ms, 0)} 过冲${fmt(row.overshootPct, 1)}% 回${fmt(row.returnMs, 0)} (脉冲${row.pulses}/${row.n}，阶跃前差${fmt(row.quietBefore, 3)})`).join('；'));
      lines.push('宽阶跃(+0.7)：' + report.wide[key].map(row => `${row.label} 平台${fmt(row.plateau)} 峰${fmt(row.peakAbs)}@${fmt(row.peakMs, 0)} 到峰一半${fmt(row.t50PeakMs, 0)} 起${fmt(row.onsetMs, 0)} 过冲${fmt(row.overshootPct, 1)}% 回${fmt(row.returnMs, 0)}`).join('；'));
      const b = report.blinks[key];
      lines.push(`眨眼：${fmt(b.perMinute?.median, 1)} 次/分 (${fmt(b.perMinute?.min, 1)}-${fmt(b.perMinute?.max, 1)})，间隔中位 ${fmt(b.gapS?.median)} s，闭合 ${fmt(b.closedS?.median, 3)} s`);
    }
    for (const model of MODELS) { const svg = curvesSvg(runs, model); if (svg) writeFileSync(path.join(OUT, `curves-${model}.svg`), svg); }
    writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
    writeFileSync(path.join(OUT, 'report.md'), lines.join('\n') + '\n');
    console.log(lines.join('\n'));
  } else if (command === 'box') {
    // The soft layer's box (docs/claude/2026-12-01-deform-box.md): how big the lag it shows is, from runs captured with --variants box.
    const runs = loadRuns().filter(run => run.meta.variant === 'box'), q = (list, p) => { const s = [...list].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.round(p * (s.length - 1)))]; };
    console.log('| model | state | seed | head lag deg: median / p95 / max | its rim px (200 px face): median / p95 / max | share of the time over 1 px | body lag deg p95 | shoulder px p95 | breath on the chest, % of her head p-p |');
    for (const run of runs.sort((a, b) => a.meta.model.localeCompare(b.meta.model) || a.meta.state.localeCompare(b.meta.state) || a.meta.seed - b.meta.seed)) {
      const c = name => column(run, name), size = (a, b, d) => a.map((v, i) => Math.hypot(v, b[i], d[i])), turn = size(c('box.turnX'), c('box.turnY'), c('box.turnZ')), twist = size(c('box.twistX'), c('box.twistY'), c('box.twistZ'));
      const px = turn.map(deg => deg * Math.PI / 180 * 0.8 * 200), shoulder = twist.map(deg => deg * Math.PI / 180 * 1.0 * 200), chest = c('box.chest'); // the rim is about 0.8 head widths from the pivot, the shoulders 1
      console.log(`| ${run.meta.model} | ${run.meta.state} | ${run.meta.seed} | ${[0.5, 0.95, 1].map(p => q(turn, p).toFixed(2)).join(' / ')} | ${[0.5, 0.95, 1].map(p => q(px, p).toFixed(1)).join(' / ')} | ${(100 * px.filter(v => v > 1).length / px.length).toFixed(0)}% | ${q(twist, 0.95).toFixed(2)} | ${q(shoulder, 0.95).toFixed(1)} | ${(Math.max(...chest) - Math.min(...chest)).toFixed(2)} |`);
    }
  } else {
    console.log('node scripts/dev/idle-rhythm.mjs capture|report  (see the top of the file)');
    process.exit(command ? 2 : 0);
  }
}
