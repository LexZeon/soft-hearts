/**
 * 心情换说法的试听素材（默认的方波逐字，八种心情）。两样：一页对照（同样四句，现在、第一版、第二版、第三版四列），和一套只有第三版、
 * 句子另编、文件名打乱的盲听素材，揭晓表单独放。第一、二版的代码已经改掉，它们的声音从上一页的 audio/ 里拷过来。
 * 只写文件，不开声音设备。用法：
 *   node node_modules/tsx/dist/cli.mjs scripts/dev/instrument-moods-audition.ts <上一页文件夹> <新对照页文件夹> <盲听文件夹> <揭晓表文件夹>
 */
import { randomInt } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MOODS, speak, toneFor } from '../../tests/helpers/instrument-say-measure';
import { wav } from './audio-files';

const [earlier, page, blind, key] = process.argv.slice(2);
if (!earlier || !page || !blind || !key) throw new Error('要四个文件夹：上一页、新对照页、盲听、揭晓表');
const NAMES: Readonly<Record<typeof MOODS[number], string>> = { calm: '平静', close: '亲近', longing: '想念', disappointed: '失望', sad: '难过', upset: '不高兴', happy: '开心', excited: '兴奋' };
/** The four sentences heard in both earlier rounds, for the side-by-side page. */
const PAGE_LINES = [
  { id: 'photo', name: '带逗号的长句', text: '你刚才发来的那张照片，我看了好几遍。' },
  { id: 'sea', name: '问句', text: '周末要不要一起去海边走走？' },
  { id: 'bread', name: '带数字的', text: '楼下面包店6点开门，我想买3个。' },
  { id: 'rain', name: '两句话', text: '外面起风了。阳台的衣服收了吗？' },
];
/** New sentences for the blind set, so nobody recognises a line. */
const BLIND_LINES = [
  { id: 'night', text: '晚安。' },
  { id: 'busy', text: '我先忙一会儿。' },
  { id: 'song', text: '刚才那首歌，我还在哼着呢。' },
  { id: 'early', text: '明天要不要早点起来？' },
  { id: 'parcel', text: '快递说下午3点到，有2个包裹。' },
  { id: 'dusk', text: '天快黑了。你吃饭了没有？' },
];
for (const dir of [page, blind, key, path.join(page, 'audio')]) mkdirSync(dir, { recursive: true });

const audio = path.join(page, 'audio');
for (const mood of MOODS) for (const line of PAGE_LINES) {
  for (const version of ['v1', 'v2']) {
    const from = path.join(earlier, 'audio', `${line.id}-${mood}-${version}.wav`);
    if (!existsSync(from)) throw new Error(`缺以前版本的声音：${from}`);
    copyFileSync(from, path.join(audio, `${line.id}-${mood}-${version}.wav`));
  }
  const now = speak(line.text, mood, true), next = speak(line.text, mood);
  writeFileSync(path.join(audio, `${line.id}-${mood}-old.wav`), wav(now.pcm, now.sampleRate));
  writeFileSync(path.join(audio, `${line.id}-${mood}-v3.wav`), wav(next.pcm, next.sampleRate));
}

const made = MOODS.flatMap(mood => BLIND_LINES.map(line => {
  const speech = speak(line.text, mood);
  return { mood, line, bytes: wav(speech.pcm, speech.sampleRate), seconds: speech.durationSec };
}));
const order = made.map((_item, i) => i);
for (let i = order.length - 1; i > 0; i--) { const k = randomInt(i + 1); [order[i], order[k]] = [order[k], order[i]]; }
const rows = order.map((at, n) => {
  const item = made[at], file = `U${String(n + 1).padStart(2, '0')}.wav`;
  writeFileSync(path.join(blind, file), item.bytes);
  return { file, mood: item.mood, moodName: NAMES[item.mood], version: 'v3', line: item.line.id, text: item.line.text, tone: toneFor(item.mood), seconds: Number(item.seconds.toFixed(3)) };
});
writeFileSync(path.join(key, 'key.json'), `${JSON.stringify(rows, null, 2)}\n`);
writeFileSync(path.join(blind, 'README.md'), `# 盲听：她的乐器声（第三批）\n\n${rows.length} 段，文件名打乱。每段听完记：像八种里的哪一种（${Object.values(NAMES).join('、')}）、把握、听见了什么、哪里怪、像不像逐字。句子是编的。揭晓表另放，记完再看。\n`);

const cell = (line: string, mood: string, version: string) => `<audio controls preload="none" src="audio/${line}-${mood}-${version}.wav"></audio>`;
writeFileSync(path.join(page, 'index.html'), `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><title>她的乐器声：心情四版对照</title>
<style>body{font:15px/1.6 system-ui,sans-serif;max-width:1120px;margin:24px auto;padding:0 16px;color:#222}table{border-collapse:collapse;width:100%;margin-bottom:28px}td,th{border-bottom:1px solid #ddd;padding:6px 6px;text-align:left}audio{width:230px;height:36px}h2{font-size:17px;margin:24px 0 6px}</style>
<h1>她的乐器声：同一句话，八种心情</h1>
<p>默认的方波「逐字」。四列：现在的、第一版、第二版、第三版。平静四列一样（它是基准）。句子是编的。</p>
${PAGE_LINES.map(line => `<h2>${line.name}：${line.text}</h2>
<table><tr><th>心情</th><th>现在</th><th>第一版</th><th>第二版</th><th>第三版</th></tr>
${MOODS.map(mood => `<tr><td>${NAMES[mood]}</td>${['old', 'v1', 'v2', 'v3'].map(version => `<td>${cell(line.id, mood, version)}</td>`).join('')}</tr>`).join('\n')}
</table>`).join('\n')}
<script>document.addEventListener('play',e=>{for(const a of document.querySelectorAll('audio'))if(a!==e.target)a.pause()},true)</script>
</html>
`);
console.log(`${made.length} 段第三版盲听：${blind}，对照页 ${page}，揭晓 ${key}`);
