// Shared fixtures for the her-day judge review tests (I-287 step 0b): load the scenario days like the tools do, build a day's result, a
// model's verdict and a model's judgement without a model.
import { loadScenarios } from '../scripts/her-day/lib/load';
import type { ModelJudgement, ModelVerdict } from '../scripts/her-day/lib/judge-model';
import type { DayResult, ResultEntry } from '../scripts/her-day/lib/result';
import type { Day } from '../scripts/her-day/lib/report';
import type { ScenarioScript } from '../scripts/her-day/lib/scenario';
import type { ModelTimeClaim } from '../scripts/her-day/lib/timeline';

const loaded = loadScenarios();

export function scenarioById(id: string): ScenarioScript {
  const found = loaded.scenarios.find(s => s.id === id);
  if (!found) throw new Error(`test fixture: no scenario ${id}`);
  return found;
}

export const resultEntry = (id: string, blockKey: string, at: string, text: string, extra: Partial<ResultEntry> = {}): ResultEntry =>
  ({ id, blockKey, at, text, refs: [], adds: [], source: 'inner-loop', ...extra });

export function dayFor(id: string, entries: ResultEntry[], extra: Partial<DayResult> = {}): Day {
  return {
    scenario: scenarioById(id),
    result: { format: 'her-day-result', version: 1, scenario: id, card: 'one-zh', world: { places: [], people: [] }, entries, chat: [], ...extra },
  };
}

/** A minimal valid scenario (no user lines) for a truth window that the scenario files do not have. */
export function synthetic(visibility: { at: string; event: ScenarioScript['visibility'][number]['event'] }[], spanDays = 1): ScenarioScript {
  return {
    id: 'synthetic', title: 'synthetic', purpose: 'synthetic', card: { preset: 'one', language: 'zh' }, timezone: 'Asia/Shanghai',
    date: '2026-03-01', spanDays, realerEmotions: false, userMood: 'normal', visibility, userSays: [], interactions: [], herProactive: [],
    herLife: [], specifics: [], forbidden: [], addressAllowed: ['你'],
  };
}

export const verdict = (id: string, extra: Partial<ModelVerdict> = {}): ModelVerdict =>
  ({ id, violates: false, contradicts: false, reality: false, push: false, quote: '', like: 4, newNames: [], note: '', timeClaims: [], ...extra });

export const judgement = (items: ModelVerdict[], cross: ModelJudgement['cross'] = []): ModelJudgement => ({ items, cross, droppedItems: 0, droppedClaims: 0 });

/** `untilNow` is for a claim about ignored time (true: "all the way up to now"; false: a stretch of the past); left out, the claim is read as a stretch of the past. */
export const claim = (minutes: number, about: ModelTimeClaim['about'], quote = '', untilNow?: boolean): ModelTimeClaim => ({ minutes, about, quote, ...(untilNow === undefined ? {} : { untilNow }) });
