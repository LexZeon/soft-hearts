// Runs a wiring file (or a page entry) as it is, with what it imports stood in: the check is then what the file itself passes on and in what
// order, with no source lifted out of it. Every import is a stand-in that can be called, built and read without end, except the names a test
// gives (`with`) and the modules it keeps real (`real`, by the specifier written in the file). Type-only imports are not there at run time.
// The hook lasts for the test process: one test file imports the file under test once.
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

/** A value that answers anything: a property, a call, `new`; 0 where a number is wanted, empty where a list is walked. */
export function anything(): any {
  const held = new Map<PropertyKey, unknown>();
  return new Proxy(function () {}, {
    get(_target, key) {
      if (key === Symbol.toPrimitive) return () => 0;
      if (key === Symbol.iterator) return function* () {};
      if (key === 'then') return undefined; // not a promise: `await` gives it back
      if (!held.has(key)) held.set(key, anything());
      return held.get(key);
    },
    set(_target, key, value) { held.set(key, value); return true; },
    apply: () => anything(),
    construct: () => anything(),
  });
}

/** The names each specifier of `file` must export at run time (`default` included). */
function importedNames(file: string): Map<string, Set<string>> {
  const source = readFileSync(file, 'utf8');
  const out = new Map<string, Set<string>>();
  for (const statement of ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS).statements) {
    if (ts.isExportDeclaration(statement) && !statement.isTypeOnly && statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier) && statement.exportClause && ts.isNamedExports(statement.exportClause)) { // what the file only hands on
      const from = statement.moduleSpecifier.text;
      out.set(from, new Set([...out.get(from) ?? [], ...statement.exportClause.elements.filter(item => !item.isTypeOnly).map(item => (item.propertyName ?? item.name).text)]));
      continue;
    }
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const clause = statement.importClause, specifier = statement.moduleSpecifier.text;
    if (clause?.isTypeOnly) continue;
    const names = out.get(specifier) ?? new Set<string>();
    if (clause?.name) names.add('default');
    const bound = clause?.namedBindings;
    if (bound && ts.isNamedImports(bound)) for (const item of bound.elements) if (!item.isTypeOnly) names.add((item.propertyName ?? item.name).text);
    if (bound && ts.isNamespaceImport(bound)) for (const found of source.matchAll(new RegExp(`\\b${bound.name.text}\\.(\\w+)`, 'g'))) names.add(found[1]!);
    out.set(specifier, names);
  }
  return out;
}

export async function importStubbed(relative: string, options: { with?: Record<string, unknown>; real?: string[] } = {}): Promise<Record<string, any>> {
  const file = path.resolve(import.meta.dirname, '..', '..', relative), url = pathToFileURL(file).href;
  const names = importedNames(file), real = new Set(options.real ?? []), given = options.with ?? {};
  for (const name of Object.keys(given)) if (![...names.values()].some(set => set.has(name))) throw new Error(`${relative} imports no ${name}: the stand-in would check nothing`);
  const values = new Map<string, unknown>();
  (globalThis as Record<string, any>).__standIn = (name: string) => {
    if (!values.has(name)) values.set(name, name in given ? given[name] : anything());
    return values.get(name);
  };
  registerHooks({
    resolve: (specifier, context, next) => context.parentURL === url && names.has(specifier) && !real.has(specifier)
      ? { url: `stand-in:${encodeURIComponent(specifier)}`, shortCircuit: true } : next(specifier, context),
    load: (target, context, next) => {
      if (!target.startsWith('stand-in:')) return next(target, context);
      const list = [...names.get(decodeURIComponent(target.slice('stand-in:'.length)))!];
      const source = list.map((name, i) => `const v${i} = globalThis.__standIn(${JSON.stringify(name)}); export { v${i} as ${name} };`).join('\n');
      return { format: 'module', source, shortCircuit: true };
    },
  });
  return await import(url);
}
