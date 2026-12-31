/**
 * 给用户听的最后一页：她的乐器声按心情的"现在"和"新的"，外加一段"一字一声还是几个字并着说"让用户挑，和一个可以单独发的 first.wav
 * （最能听出差别的三对，先现在、后新的）。页面全用平常话。只写文件，不开声音设备。
 * 用法：node node_modules/tsx/dist/cli.mjs scripts/dev/instrument-moods-final-page.ts <页面文件夹>
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { INSTRUMENT_SAYING_JOIN } from '../../shared/behaviors/instrument-mood/knobs';
import { speak, type MoodName } from '../../tests/helpers/instrument-say-measure';
import { wav } from './audio-files';

const [page] = process.argv.slice(2);
if (!page) throw new Error('要一个页面文件夹');
mkdirSync(path.join(page, 'audio'), { recursive: true });

const MAIN: readonly [MoodName, string, string][] = [
  ['close', '亲近', '先长长叫你一声，后面轻轻接几下'],
  ['longing', '想念', '叫一声，等很久，再轻轻叫几下'],
  ['disappointed', '失望', '前半还有劲，停一下，后半一下子没声气了'],
  ['sad', '难过', '一个字一个字往下掉，越来越轻'],
  ['upset', '不高兴', '开头重一下，停一下低低一“哼”'],
  ['happy', '开心', '分两串往上蹦，像笑了两声'],
  ['excited', '兴奋', '和开心像，更快、更高一点'],
];
const MORE: readonly [MoodName, string][] = [
  ['relieved', '安心'], ['content', '满足'], ['comfort', '安慰你'], ['concerned', '担心'], ['tense-expectation', '期待'], ['afraid', '害怕'],
];
const LINES = ['今天过得怎么样？', '那我先去睡啦。', '外面下雨了，记得带伞。', '你什么时候回来呀？'];
/** The pairs that differ the most from today, and the line that shows it. */
const FIRST: readonly [MoodName, string, string][] = [
  ['sad', '难过', LINES[1]!], ['disappointed', '失望', LINES[2]!], ['longing', '想念', LINES[3]!],
];
const PICK = '你刚才发来的那张照片，我看了好几遍。';
const PICK_MOODS: readonly [MoodName, string][] = [['longing', '想念'], ['upset', '不高兴'], ['close', '亲近'], ['disappointed', '失望']];

const made = new Map<string, { pcm: Float32Array; sampleRate: number }>();
/** Writes one sound once and returns where the page finds it. */
function sound(name: string, text: string, mood: MoodName, old: boolean): string {
  const speech = speak(text, mood, old);
  writeFileSync(path.join(page!, 'audio', `${name}.wav`), wav(speech.pcm, speech.sampleRate));
  made.set(name, speech);
  return `audio/${name}.wav`;
}
const button = (src: string, label: string) => `<button type="button" data-src="${src}">${label}</button>`;

const firstRows = FIRST.map(([mood, name, line], i) => `<div class="row"><h3>${name}　<span>“${line}”</span></h3><div class="two">
<div><b>现在</b>${button(sound(`first-${i}-now`, line, mood, true), '点一下听')}</div>
<div><b>新的</b>${button(sound(`first-${i}-new`, line, mood, false), '点一下听')}</div></div></div>`).join('\n');

const moodRow = ([mood, name, what]: readonly [MoodName, string, string?]) => `<div class="row"><h3>${name}${what ? `　<span>${what}</span>` : ''}</h3><div class="two">
<div><b>现在</b>${LINES.map((line, i) => button(sound(`${mood}-${i}-now`, line, mood, true), line)).join('')}</div>
<div><b>新的</b>${LINES.map((line, i) => button(sound(`${mood}-${i}-new`, line, mood, false), line)).join('')}</div></div></div>`;
const mainRows = MAIN.map(moodRow).join('\n');
const moreRows = MORE.map(moodRow).join('\n');

const pickRows = PICK_MOODS.map(([mood, name]) => {
  INSTRUMENT_SAYING_JOIN.oneSoundPerCharacter = true;
  const each = sound(`pick-${mood}-each`, PICK, mood, false);
  INSTRUMENT_SAYING_JOIN.oneSoundPerCharacter = false;
  const joined = sound(`pick-${mood}-joined`, PICK, mood, false);
  return `<div class="row"><h3>${name}</h3><div class="two"><div><b>一字一声</b>${button(each, '点一下听')}</div><div><b>几个字并着说</b>${button(joined, '点一下听')}</div></div></div>`;
}).join('\n');

// first.wav: today's, a beat, the new one; a longer rest between pairs
const rate = made.get('first-0-now')!.sampleRate;
const rest = (seconds: number) => new Float32Array(Math.round(rate * seconds));
const parts = FIRST.flatMap((_pair, i) => [made.get(`first-${i}-now`)!.pcm, rest(0.6), made.get(`first-${i}-new`)!.pcm, rest(i + 1 < FIRST.length ? 1.6 : 0.2)]);
const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
parts.reduce((at, p) => { all.set(p, at); return at + p.length; }, 0);
writeFileSync(path.join(page, 'first.wav'), wav(all, rate));

writeFileSync(path.join(page, 'index.html'), `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>她的声音：听得出心情吗</title>
<style>
body{font:16px/1.7 system-ui,"Microsoft YaHei",sans-serif;max-width:760px;margin:0 auto;padding:16px;color:#222;background:#fff}
h1{font-size:22px;margin:8px 0}h2{font-size:18px;margin:28px 0 8px}h3{font-size:16px;margin:14px 0 6px}h3 span{font-weight:400;color:#555;font-size:14px}
.two{display:grid;grid-template-columns:1fr 1fr;gap:10px}.two>div{display:flex;flex-direction:column;gap:6px}b{font-size:14px;color:#555;font-weight:600}
button{font-family:inherit;font-size:15px;line-height:1.4;text-align:left;padding:9px 10px;border:1px solid #ccc;border-radius:8px;background:#f7f7f7;color:#222;cursor:pointer;min-height:40px}
button.on{background:#ffe3ea;border-color:#e07b95}.row{border-bottom:1px solid #eee;padding-bottom:12px}summary{cursor:pointer;margin:24px 0 8px;font-size:16px}p{margin:8px 0}
</style>
<h1>她用自己的声音说话，现在能听出心情吗</h1>
<p>她默认那种“嘀嘀嘀”的声音，以前想你和对你失望听起来几乎一样。这页把“现在”和“新的”放在一起。点一下就响，再点别的会换过去。平静的时候两边完全一样，所以没有列。</p>
<p>只想快点决定的话，听最上面这三对就够了。</p>
<h2>最能听出差别的三对</h2>
${firstRows}
<h2>每种心情</h2>
${mainRows}
<h2>要你挑的一件事：一个字一声，还是几个字并着说</h2>
<p>新的里面，想念、不高兴、亲近、失望遇到长句时，不再是一个字响一下，而是几个字并成一声。文字一个不少，她的嘴跟着声音动。你喜欢哪种？挑一种告诉我就行。</p>
<p>同一句话：“${PICK}”</p>
${pickRows}
<details><summary>另外几种心情（这几种还没请任何人听过）</summary>
${moreRows}
</details>
<h2>还要知道的</h2>
<p>请来比过的听者是模型，不是真人。真人里，只有你会听到。</p>
<p>很短的话（两三个字）开心和兴奋大概分不清；长一点的话里，开心和兴奋也很像，主要差在快慢。</p>
<script>
const player = new Audio(); let on = null;
const off = () => { if (on) on.classList.remove('on'); on = null; };
player.addEventListener('ended', off);
document.addEventListener('click', event => {
  const button = event.target.closest('button[data-src]'); if (!button) return;
  off(); on = button; button.classList.add('on'); player.src = button.dataset.src; player.play();
});
</script>
</html>
`);
console.log(`页面 ${path.join(page, 'index.html')}，first.wav ${(all.length / rate).toFixed(1)} 秒，声音 ${made.size} 段`);
