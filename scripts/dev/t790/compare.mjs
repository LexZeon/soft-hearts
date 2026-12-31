// T-790 分级倾听: builds compare.html from what ./capture.mjs wrote (frames/, claude-curves.json, summary.json) in the same folder.
//   node scripts/dev/t790/compare.mjs [folder]   (default: this checkout's .local/prototypes/t790-graded; from a worktree, give the main checkout's)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const dir = path.resolve(process.argv[2] ?? path.join(root, '.local/prototypes/t790-graded'));
const curves = JSON.parse(fs.readFileSync(path.join(dir, 'claude-curves.json'), 'utf8')).variants;
const summary = JSON.parse(fs.readFileSync(path.join(dir, 'summary.json'), 'utf8'));
const MODELS = ['Gene', 'One', 'Mumi'];
const MAIN = [['off', '关（今天）'], ['absorbed', '开 · 投入'], ['calm', '开 · 闲着']];
const BRANCH = [['off', '关（今天）'], ['absorbed-cut', '开 · 投入 · 171 被接管'], ['calm-cut', '开 · 闲着 · 171 被接管']];
const CHECK = [22, 48, 72, 90, 98, 110, 120, 135, 158, 176, 197, 222, 247, 262, 286, 316, 340, 369, 396];
const CUT = [158, 171, 176, 197, 222, 286];
const BEAT = i => i < 30 ? '安静' : i < 51 ? '一声短声（0.5 s）' : i < 90 ? '短声过后' : i < 174 ? '明确在跟她说（1.5 s 起）' : i < 246 ? '她在回答（2.9 s 起）' : '说完了（4.1 s 起）';
const LEVEL = ['0 没在听', '1 瞥一眼', '2 放下手里的事', '3 说完还看着你'];
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const cell = (model, id, i, variant) => {
  const file = `frames/${model}-${id}-${i}.jpg`;
  if (!fs.existsSync(path.join(dir, file))) return '<td class="none">—</td>';
  const c = variant && curves[variant]?.[i];
  const note = c ? `${LEVEL[c.level]} · 动作速度 ${(c.rate * 100).toFixed(0)}% · 眼 ${c.look.toFixed(2)} · 上身 ${c.turn.toFixed(2)}` : '动作照常';
  return `<td><img src="${file}" loading="lazy"><div class="n">${esc(note)}</div></td>`;
};
const table = (ids, frames, branch) => `<table><thead><tr><th>帧 / 时间</th>${MODELS.map(m => ids.map(([, label]) => `<th>${m}<br>${esc(label)}</th>`).join('')).join('')}</tr></thead><tbody>
${frames.map(i => `<tr><th class="t">${i}<br>${(i / 60).toFixed(2)} s<br><span>${esc(BEAT(i))}</span></th>${MODELS.map(m => ids.map(([id]) => {
    const variant = id === 'off' ? null : id.replace('-cut', '') + (id.endsWith('-cut') ? '-branch' : '');
    const off = id === 'off' && branch ? cell(m, 'off', i, null) : cell(m, id, i, variant);
    return off;
  }).join('')).join('')}</tr>`).join('\n')}</tbody></table>`;
/** Over the frames where the activity's clock stands at 0: how far the right wrist moves from where it stood (mm): what the body carries. */
const heldDrift = (m, v) => {
  const file = path.join(dir, 'frames', `${m}-${v}.json`);
  if (!fs.existsSync(file)) return '—';
  const { frames, metadata } = JSON.parse(fs.readFileSync(file, 'utf8')), held = frames.filter(f => f.rate === 0);
  if (!held.length) return '—';
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * metadata.mmPerUnit;
  return `${Math.max(...held.map(f => d(f.wrist, held[0].wrist))).toFixed(1)}（${held[0].i}–${held.at(-1).i} 帧）`;
};
const drift = MODELS.map(m => { const s = summary.models[m] ?? {}; const g = k => s[`${m}-${k}`]?.wristDrift130to245mm ?? '—';
  return `<tr><th>${m}</th><td>${g('off')}</td><td>${g('absorbed')}</td><td>${g('calm')}</td><td>${g('absorbed-cut')}</td><td>${heldDrift(m, 'absorbed')}</td><td>${heldDrift(m, 'calm')}</td></tr>`; }).join('');
const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>T-790 分级倾听 · 同机位对照（Claude 版）</title><style>
body{font:14px/1.6 system-ui,-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;margin:24px;color:#222;background:#fafaf8}
h1{font-size:20px}h2{font-size:16px;margin-top:32px}table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:4px;vertical-align:top;text-align:center}
img{width:180px;height:180px;display:block}.n{font-size:11px;color:#555;width:180px}th.t{font-weight:normal;font-size:12px;width:110px}th.t span{color:#777}
.none{color:#aaa}p{max-width:900px}</style></head><body>
<h1>T-790 分级倾听 · 同机位对照（Claude 版）</h1>
<p>用 Codex 的共同场景（scenario.js：60 帧/秒，0–397 帧；0.5 s 一声短声，1.5 s 明确在跟她说，2.9 s 她回答，4.1 s 说完；第 171 帧起外面的动作接管）。同一机位、同一手上小动作，只换倾听的曲线。曲线来自真实实现（WindowListening，不是手写），见 claude-curves.json。</p>
<p><b>先看</b>：72 帧（短声：只有眼睛过来，手照常）、98 帧（已明确在跟她说：投入时手还在动，闲着时已经慢下来）、197 帧（停住、上身转来、略前倾）、286 帧（说完还看着你，手还停着）、369–396 帧（从停住的地方慢慢接着做）。</p>
<p><b>怎么画的</b>：无头浏览器里按小窗的方式载入随包模型，逐帧给姿势目标，再按倾听曲线叠上去：动作时钟 × 速度、眼睛看镜头、上身把这个动作自己的转身按"上身"权重收回、上身前倾（上身 +lean×0.05 弧度，头回 0.7 倍）。这是把应用里的叠加规则搬到场景的姿势目标上，不是整机应用截图；应用里真实帧循环的数字在测试里（tests/graded-listening-frames.test.ts）。"投入"按场景的 absorbed:true 读成最投入（1.0，和跟着音乐跳一样）；"闲着"是同一段对话、她只是待机小晃（0）。</p>
<h2>主时间线</h2>${table(MAIN, CHECK, false)}
<h2>第 171 帧被外面的动作接管</h2><p>接管后倾听在 0.3 秒内松开（不当帧归零），之后 174 帧的回答也不再让她停下。</p>${table(BRANCH, CUT, true)}
<h2>右手腕在 130–245 帧里离第 130 帧最远多少（毫米）</h2><p>和 Codex 的"原地版仍有 29–33 毫米"同一个量法（三维距离，模型 1 单位 = 80 毫米）。130–245 这一段里"投入"版前 1.5 秒手还在动（投入时晚 0.9 秒才放下、停得也慢），所以和"关"差不多；右边两列只算动作时钟真正为 0 的那段：身体转过来、前倾、呼吸带着手腕走了多少。闲着版在上身转过来之前就停了手，转身把手臂带走得更多。</p>
<table><thead><tr><th>模型</th><th>关（继续做）</th><th>开 · 投入</th><th>开 · 闲着</th><th>开 · 投入 · 171 接管</th><th>只算停住的那段 · 投入</th><th>只算停住的那段 · 闲着</th></tr></thead><tbody>${drift}</tbody></table>
<p>Gene © 2023 Nagoya Institute of Technology, Moonshot R&amp;D Goal 1 Avatar Symbiotic Society（CC BY 4.0）；One、Mumi 为 soft hearts 项目作者作品。</p>
</body></html>`;
fs.writeFileSync(path.join(dir, 'compare.html'), html);
console.log(path.join(dir, 'compare.html'));
