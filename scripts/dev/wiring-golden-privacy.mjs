// The `privacy` part of the wiring golden (scripts/dev/wiring-golden.mjs): the order the stores are gone through when a character is deleted, when 「允许记录」
// goes off, when what was noted is deleted and when the diary is cleared, by running the real functions over registries built in another order.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import ts from 'typescript';

/**
 * Wiring rewrite step 4d (记忆, docs/claude/2026-11-16-wiring-step-4d.md): the order deleting a character with her memories and turning
 * 「允许记录」 off go through the stores. It comes from the data map (electron/foundation/data-map.ts), never from the order the parts
 * register their stores in; this runs the real order functions (transpiled, nothing else loaded) so a reordered row, a changed rule in
 * electron/memory/recycle/character.ts or a runner that walks the registry instead changes the golden. Absent in a repo without them.
 */
/** The data map's row files (electron/foundation/data-map.ts is the index that spreads them in this order). */
export const DATA_MAP_ROW_FILES = ['electron/foundation/data-map-rows-memory.ts', 'electron/foundation/data-map-rows-app.ts', 'electron/foundation/data-map-rows-edition.ts', 'electron/foundation/data-map-rows-character.ts']; // I-246 fifth batch: an edition block's own rows
export function privacyOrder(root) {
  const files = { map: 'electron/foundation/data-map.ts', rows: DATA_MAP_ROW_FILES, character: 'electron/memory/recycle/character.ts', privacy: 'electron/memory/privacy-wiring.ts' };
  if (![files.map, files.character, files.privacy, ...files.rows].every((f) => fs.existsSync(path.join(root, f)))) return null;
  const load = (file, deps) => {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
    const module = { exports: {} };
    new Function('exports', 'require', 'module', code)(module.exports, (spec) => {
      const hit = Object.entries(deps).find(([suffix]) => spec.endsWith(suffix));
      if (!hit) throw new Error(`wiring-golden: ${file} needs ${spec} at run time`);
      return hit[1];
    }, module);
    return module.exports;
  };
  // The table is split into row files (2026-11-18); the index imports them by relative path, so they load first.
  // I-246: the names come from the edition file; its loader and the identity module are plain ES modules, loaded as they are.
  const real = (file) => { try { return createRequire(import.meta.url)(path.join(root, file)); } catch { return {}; } };
  const named = { '/edition.mjs': real('shared/foundation/edition.mjs'), '/edition-features.mjs': real('shared/foundation/edition-features.mjs'), // I-246 step 3: the name swap
    '/app-identity.mjs': real('scripts/lib/app-identity.mjs') };
  const names = load('shared/foundation/assistant-name.ts', named); // I-217: the row texts are built from the name constants
  const map = load(files.map, { '/assistant-name': names, ...Object.fromEntries(files.rows.map((f) => ['/' + path.basename(f, '.ts'), load(f, { '/assistant-name': names, ...named })])) });
  const safeSteps = load('electron/memory/recycle/safe-steps.ts', { '/foundation/data-map': map }); // T-615: sameData lives there now
  const character = load(files.character, { '/foundation/data-map': map, '/safe-steps': safeSteps, '/one-step': {}, '/listen-taken': {} }); // C-517: one-step.ts moves files, listen-taken.ts looks through what an entry holds; the order functions never call either
  const privacy = load(files.privacy, { '/foundation/data-map': map });
  // 「允许记录」: run the real runners over a registry built in reverse table order; each must go in the table's order. Off (`off`) deletes nothing; `erase` is the user's own choice.
  const run = (what) => {
    const called = [];
    const registry = Object.fromEntries([...map.recordingOffIds()].reverse().map((id) => [id, { off: () => { called.push(`off:${id}`); }, erase: () => { called.push(`erase:${id}`); } }]));
    if (what === 'off') privacy.recordingWentOff(() => registry); else void privacy.eraseRecorded(registry);
    return called;
  };
  const cleared = [];
  const counts = (id) => ({ forget: () => { cleared.push(id); return true; } });
  privacy.diaryWasCleared(privacy.diaryClearedRegistry({ rps: counts('rps'), feeding: counts('feeding') }), { characterId: 'c', providerScope: 'p' });
  const ids = map.recycleIds();
  return {
    forgetCapture: ids,
    forgetRemove: character.removeOrder(ids),
    forgetRestore: character.restoreOrder(ids),
    cardOnlyRemove: character.removeOrder(character.CARD_ROWS),
    recordingOff: run('off'),
    recordedErased: run('erase'),
    diaryCleared: cleared,
  };
}
