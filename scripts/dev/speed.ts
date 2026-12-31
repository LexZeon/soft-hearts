// 量快慢（2026-12-24）：原来写在测试里的毫秒上限挪到这里。只打印数字，不判过不过——快慢受机器忙不忙影响，由人看、改前改后对着比。
// 用法：node scripts/dev/heavy.mjs --label speed -- node node_modules/tsx/dist/cli.mjs scripts/dev/speed.ts
import { matchListenAsk } from '../../shared/senses/listen-ask';
import { scanLookRequest, withheldLook } from '../../shared/senses/look-request';
import { KeywordIndex } from '../../shared/memory/memory-keywords/keyword-index';
import { VowelReader } from '../../shared/voice/vowel-reader';

/** One line: the median and the worst of 7 rounds, per call. */
function time(name: string, calls: number, work: () => void): void {
  const runs: number[] = [];
  for (let round = 0; round < 7; round++) {
    const started = performance.now();
    work();
    runs.push((performance.now() - started) / calls);
  }
  runs.sort((a, b) => a - b);
  console.log(`${name}: 中位 ${runs[3]!.toFixed(3)} ms / 次，最慢 ${runs[6]!.toFixed(3)} ms`);
}

// 最坏的长输入：回溯没完没了的那类毛病在这里看得出（测试只管它算得完）。
const worst = ['不' + '需要'.repeat(1999), '不要' + '帮我'.repeat(1999), '同事' + '跟你'.repeat(1990) + '说，你看看这个报错', '我说了说'.repeat(1000)];
const lines = ['刚才那句台词是什么意思', '今天是星期几？', '别看我屏幕', '你看看这个报错', '我今天去KTV唱了一首歌'];
const many = (match: (text: string) => unknown) => () => { for (let i = 0; i < 2_000; i++) match(lines[i % lines.length]!); };
time('问她听到了什么 matchListenAsk，平常话', 2_000, many(matchListenAsk));
time('叫她看 scanLookRequest，平常话', 2_000, many(scanLookRequest));
time('别看 withheldLook，平常话', 2_000, many(withheldLook));
time('问她听到了什么，最长的话', worst.length, () => { for (const text of worst) matchListenAsk(text.slice(0, 500)); });
time('叫她看，最长的话', worst.length, () => { for (const text of worst) scanLookRequest(text); });
time('别看，最长的话', worst.length, () => { for (const text of worst) withheldLook(text); });

const index = new KeywordIndex();
for (let i = 0; i < 1_000; i++) {
  index.set(`n${i}`, 'chat', Date.UTC(2026, 0, 1) - i * 3_600_000, [{ term: `词语${i}号`, kind: 'topic', weight: 0.5, aliases: [] },
    { term: `人物${i}`, kind: 'person', weight: 0.9, aliases: [] }]);
}
time('关键词召回，一千条笔记', 20, () => { for (let i = 0; i < 20; i++) index.match(['还记得人物77和词语88号吗', '昨天', '好的'], Date.UTC(2026, 0, 2)); });

// 元音读口型：24 kHz 的 40 ms 一块（测试里原来的上限是 1 ms）。
const audio = Float32Array.from({ length: 24_000 * 4 }, (_, i) => 0.3 * Math.sin(i * 0.031) + 0.2 * Math.sin(i * 0.27));
const reader = new VowelReader(24_000), chunks = Math.floor(audio.length / 960);
time('元音读口型，40 ms 一块', chunks, () => { for (let s = 0; s + 960 <= audio.length; s += 960) reader.push(audio.subarray(s, s + 960)); reader.flush(); });
