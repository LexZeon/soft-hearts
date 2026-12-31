// 取值 in words, for the handbook the user's Claude reads (capability-handbook.ts). A list of things that are each switched on or off (「早开的新功能」:
// `<id>:on` / `<id>:off`) names each thing once: written choice by choice it said every name twice and grew by two lines with every new feature, until the
// privacy class no longer fitted in one answer (2026-12-29).
import { capabilitySetting, type CapabilityEntry } from './capabilities';

const PAIR = /^([a-z0-9-]+):(on|off)$/u;

/** The setting's own choices, or the entry's text. */
export function capabilityValues(entry: CapabilityEntry): string {
  const spec = capabilitySetting(entry);
  if (!spec) return entry.values;
  if (spec.kind === 'number') return `${spec.min}～${spec.max}（${spec.unit}）`;
  return switchedOneByOne(spec.choices) ?? spec.choices.map(choice => `${JSON.stringify(choice.value)}（${choice.label}）`).join(' / ');
}

function switchedOneByOne(choices: readonly { readonly value: unknown; readonly label: string }[]): string | null {
  const things = new Map<string, { name: string; ways: Set<string> }>();
  for (const { value, label } of choices) {
    const [, id, way] = PAIR.exec(String(value)) ?? [];
    if (!id) return null;
    const thing = things.get(id) ?? { name: label.replace(/^(?:打开|关掉)/u, ''), ways: new Set<string>() };
    thing.ways.add(way!); things.set(id, thing);
  }
  if (!things.size) return null;
  const named = (ways: string): string => [...things].filter(([, thing]) => [...thing.ways].sort().join() === ways).map(([id, thing]) => `${id}${thing.name}`).join('、');
  const both = named('off,on'), off = named('off'), on = named('on');
  return ['一次一项，值是 "编号:on"（打开）或 "编号:off"（关掉）', ...(both ? [`编号：${both}`] : []), ...(off ? [`只能 :off 的：${off}`] : []), ...(on ? [`只能 :on 的：${on}`] : [])].join('。');
}
