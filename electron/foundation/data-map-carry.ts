// I-255 (the development build is where they live, stable is the fallback): which rows of the data map go one way from the development
// profile to stable when stable is upgraded to the same build (scripts/experience/carry-her-over.mjs; record
// docs/claude/2026-11-28-i255-carry-her-over.md). The rows say it themselves (DataStoreRow.carry); this file only turns that into
//   - the rules file the maintainer script reads (scripts/experience/carry-her-over-rules.json: the script runs under plain node and cannot
//     import TypeScript; tests/experience-carry-her-over.test.mjs fails when the file and the rows differ; another edition keeps its own
//     in scripts/editions/<id>/, carry-her-over-plan.mjs rulesFileFor), and
//   - the Chinese section of docs/data-map.md (tests/data-map.test.ts keeps the page in step).
// No Electron import; nothing here reads or writes a file.
import { DATA_MAP } from './data-map';
import type { CarryPolicy, DataStoreRow } from './data-map-types';

export interface CarryRuleRow { readonly id: string; readonly label: string; readonly paths: readonly string[] }
export interface CarryRules {
  readonly version: 1;
  /** Carried: every file under the development profile matching one of these (and none of `app` / `bound`) replaces stable's. */
  readonly hers: readonly CarryRuleRow[];
  /** Never carried, never touched in stable: the app's own. */
  readonly app: readonly CarryRuleRow[];
  /** Never carried, never touched in stable: encrypted with the profile's own key. */
  readonly bound: readonly CarryRuleRow[];
}

/** Why each kind stays where it is (Chinese, for the report and the page). */
export const CARRY_WHY: Readonly<Record<CarryPolicy, string>> = Object.freeze({
  hers: '她的：角色卡、聊天记忆、日记和画像、熟悉度、她的笔记、心情、她自己的时间和给你留的东西，从开发版整份带到稳定版。',
  app: '应用自己的：设置、窗口位置、开关、通道、缓存、日志和感知状态，两边各留各的，不带。',
  bound: '用这个配置自己的钥匙加密的（系统安全存储）：带过去也解不开，声纹和认脸登记又是最敏感的东西，一律不带，稳定版保留它自己的。',
});

const ruleRow = (row: DataStoreRow): CarryRuleRow => ({ id: row.id, label: row.label, paths: [...row.paths] });

/** The rules file's content, from the rows (outside-profile rows are never under a profile, so they are listed with the app's own). */
export function carryRules(rows: readonly DataStoreRow[] = DATA_MAP): CarryRules {
  const pick = (carry: CarryPolicy) => rows.filter(row => row.carry === carry && row.scope !== 'outside-profile').map(ruleRow);
  return { version: 1, hers: pick('hers'), app: [...pick('app'), ...rows.filter(row => row.scope === 'outside-profile').map(ruleRow)], bound: pick('bound') };
}

/** The section docs/data-map.md shows under 「带到稳定版」. */
export function renderCarryMarkdown(rows: readonly DataStoreRow[] = DATA_MAP): string {
  const rules = carryRules(rows);
  const line = (kind: CarryPolicy, title: string) => `- **${title}**（${rules[kind].length} 项）：${rules[kind].map(row => row.label).join('、')}。${CARRY_WHY[kind]}`;
  return [line('hers', '带'), line('app', '不带（应用自己的）'), line('bound', '不带（加密、绑在配置上）')].join('\n');
}
