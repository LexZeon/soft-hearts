// One rule for every whole-settings save (docs/claude/2026-12-24-audit-c637-638-settings.md, c638-7): what is saved is what was CHANGED in the
// sender's copy, never the sender's old copy of everything else. The sender hands over its draft and the settings it had made the draft from
// (`seen`); whoever holds the latest settings puts only the differences on top of them. Both sides use this one function: the host for a save
// (electron/settings/save-form.ts) and the window for its own draft when the host's settings arrive (src/settings/settings-merge.ts).
// A field added later needs nothing here. No I/O, no DOM.

import { equalValue, isPlain, ownField as own } from '../foundation/equal-value';
export { equalValue };

type Plain = Record<string, unknown>;

/** A list whose entries are one character on one model each (tts.styleBindings): merged entry by entry, never as one block. null: not such a list. */
function entries(value: unknown): Map<string, unknown> | null {
  if (!Array.isArray(value)) return null;
  const map = new Map<string, unknown>();
  for (const item of value) {
    if (!isPlain(item) || typeof item.characterId !== 'string' || typeof item.modelPath !== 'string') return null;
    map.set(JSON.stringify([item.characterId, item.modelPath]), item);
  }
  return map.size === value.length ? map : null;
}

/** A picked file (AssetRef) is one value: its path, address and name never come from two different picks. */
const isAsset = (value: unknown): boolean => isPlain(value) && typeof value.path === 'string' && typeof value.url === 'string';

/** `latest` with what differs between `seen` and `draft` put on top. The values given are not changed. */
export function mergeChanges<T>(seen: T, draft: T, latest: T): T {
  if (equalValue(seen, draft)) return structuredClone(latest);
  if (isPlain(seen) && isPlain(draft) && isPlain(latest) && !isAsset(draft)) {
    const result: Plain = {};
    for (const key of new Set([...Object.keys(latest), ...Object.keys(draft)])) {
      if (key === '__proto__') continue;
      const value = mergeChanges(own(seen, key), own(draft, key), own(latest, key));
      if (value !== undefined) result[key] = value;
    }
    return result as T;
  }
  const was = entries(seen), now = entries(draft), held = entries(latest);
  if (was && now && held) {
    const result: unknown[] = [];
    for (const id of new Set([...held.keys(), ...now.keys()])) {
      const value = mergeChanges(was.get(id), now.get(id), held.get(id));
      if (value !== undefined) result.push(value);
    }
    return result as T;
  }
  return structuredClone(draft);
}
