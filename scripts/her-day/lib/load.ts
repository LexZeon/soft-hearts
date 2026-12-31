// I-287 step 0: reads the scenario folder and checks it as a set. Used by validate-scenarios.ts, judge.ts and measure-baseline.ts.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { checkSet, deriveBlocks, readScenario, tilesWindow, type ScenarioScript } from './scenario';

export const SCENARIO_DIR = path.resolve(import.meta.dirname, '..', 'scenarios');

export interface LoadedScenarios { scenarios: ScenarioScript[]; errors: string[] }

/** Every *.json in the folder, each read and checked on its own, then as a set (ids, series, blocks tiling their window). */
export function loadScenarios(directory: string = SCENARIO_DIR): LoadedScenarios {
  const scenarios: ScenarioScript[] = [], errors: string[] = [];
  for (const name of readdirSync(directory).filter(file => file.endsWith('.json')).sort()) {
    let raw: unknown;
    try { raw = JSON.parse(readFileSync(path.join(directory, name), 'utf8')); } catch { errors.push(`${name}：不是合法的 JSON。`); continue; }
    const { scenario, errors: own } = readScenario(raw);
    errors.push(...own.map(message => `${name}：${message}`));
    if (!scenario) continue;
    if (name !== `${scenario.id}.json`) errors.push(`${name}：文件名要和 id（${scenario.id}）一致。`);
    if (!tilesWindow(deriveBlocks(scenario), scenario.spanDays)) errors.push(`${name}：看得见和看不见的时间段没有铺满整个窗口。`);
    scenarios.push(scenario);
  }
  errors.push(...checkSet(scenarios));
  return { scenarios, errors };
}

export function scenarioById(scenarios: readonly ScenarioScript[], id: string): ScenarioScript | undefined {
  return scenarios.find(scenario => scenario.id === id);
}
