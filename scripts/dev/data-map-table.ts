// Prints the 数据地图 table (electron/foundation/data-map.ts) as the Chinese Markdown table docs/data-map.md shows.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/data-map-table.ts            the table
//   node node_modules/tsx/dist/cli.mjs scripts/dev/data-map-table.ts --carry    the 「带到稳定版」 section (I-255, electron/foundation/data-map-carry.ts)
//   node node_modules/tsx/dist/cli.mjs scripts/dev/data-map-table.ts --rules    the carry rules file's content (I-255)
//   node node_modules/tsx/dist/cli.mjs scripts/dev/data-map-table.ts --write-rules   writes it where this edition keeps it
//       (scripts/experience/carry-her-over-rules.json on the Claude edition, scripts/editions/<id>/ on another: scripts/lib/carry-rules-file.mjs)
// tests/data-map.test.ts fails when the docs page and the table differ (tests/experience-carry-her-over.test.mjs: the rules file).
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { renderDataMapMarkdown } from '../../electron/foundation/data-map';
import { carryRules, renderCarryMarkdown } from '../../electron/foundation/data-map-carry';
import { rulesFileFor } from '../lib/carry-rules-file.mjs';

const mode = process.argv[2];
if (mode === '--write-rules') {
  const file = rulesFileFor();
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(carryRules(), null, 1) + '\n');
  console.log(file);
} else console.log(mode === '--carry' ? renderCarryMarkdown() : mode === '--rules' ? JSON.stringify(carryRules(), null, 1) : renderDataMapMarkdown());
