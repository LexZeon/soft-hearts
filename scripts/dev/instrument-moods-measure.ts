/**
 * 每种心情说同一句话差在哪（另数「颤」：快音最多连几个）：收尾走向、尾音长、停顿、起音、连断、起伏、首音长、后半轻多少；旧版（只有快慢高低）和新版各一张表，再数每两种心情有几样分得开。
 * 用法：node node_modules/tsx/dist/cli.mjs scripts/dev/instrument-moods-measure.ts [letters|melody] [square|ocarina|hum|cello]
 */
import { apart, FEATURES, featuresOf, MOODS, OTHER_MOODS, speak, trembleOf, type MoodName } from '../../tests/helpers/instrument-say-measure';

const style = process.argv[2] === 'melody' ? 'melody' : 'letters';
const instrument = (['ocarina', 'hum', 'cello'] as const).find(name => name === process.argv[3]) ?? 'square';
const LINES = ['今天回来得好晚，我一直在窗边看雨。', '这盏小灯还亮着。'];
const all: MoodName[] = [...MOODS, ...OTHER_MOODS];
for (const old of [true, false]) {
  console.log(`\n== ${old ? '旧版' : '新版'} ${style} ${instrument}\n心情 | ${FEATURES.join(' | ')}`);
  const table = new Map(all.map(mood => [mood, LINES.map(line => featuresOf(speak(line, mood, old, style, instrument)))] as const));
  for (const mood of all) console.log(`${mood} | ${table.get(mood)![0].map(v => v.toFixed(2)).join(' | ')}`);
  console.log('颤（两句里快音最多连几个，听的人把一长串听成发抖）：', all.map(mood => `${mood} ${Math.max(...LINES.map(line => trembleOf(speak(line, mood, old, style, instrument))))}`).join('  '));
  const count = (a: MoodName, b: MoodName) => new Set(LINES.flatMap((_l, i) => apart(table.get(a)![i], table.get(b)![i]))).size;
  console.log('分得开的样数（八样里）：想念/失望', count('longing', 'disappointed'), ' 平静/亲近', count('calm', 'close'));
  const thin: string[] = [];
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) { const c = count(all[i], all[j]); if (c < 2) thin.push(`${all[i]}/${all[j]}=${c}`); }
  console.log('不到两样的对（共 91 对）：', thin.length, thin.join(' '));
}
