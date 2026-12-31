// I-287 step 0: reads every scenario day and reports what is wrong. Exits 1 when anything is.
//   node node_modules/tsx/dist/cli.mjs scripts/her-day/validate-scenarios.ts [folder]
import { deriveBlocks } from './lib/scenario';
import { loadScenarios, SCENARIO_DIR } from './lib/load';

const { scenarios, errors } = loadScenarios(process.argv[2] ?? SCENARIO_DIR);
for (const s of scenarios) {
  const blocks = deriveBlocks(s);
  const crosses = blocks.some(b => b.dayIndex > 0);
  console.log(`${s.id.padEnd(30)} ${s.date} ${String(s.spanDays).padStart(1)}天 块${String(blocks.length).padStart(2)}${crosses ? ' 跨午夜' : '       '} 用户说${s.userSays.length}句 `
    + `${'preset' in s.card ? `${s.card.preset}/${s.card.language}` : '文件卡'}${s.series ? ` 连续${s.series.day}` : ''}${s.realerEmotions ? ' 更真实' : ''}`);
}
if (errors.length) { console.error(`\n${errors.length} 个问题：\n- ${errors.join('\n- ')}`); process.exit(1); }
console.log(`\n${scenarios.length} 个剧本日，全部通过。`);
