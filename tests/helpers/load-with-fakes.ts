// Loads one TypeScript module of the project in this process with stand-ins for what it imports, so a wiring module can be judged by
// what it does without the window, the stage or Electron behind it. Every relative import that is not named in `fakes` is a do-nothing stand-in.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';

const ROOT = path.resolve(import.meta.dirname, '../..');

/** Callable, constructible, any property: for what a test does not care about. Never a thenable. */
function idle(): any {
  return new Proxy(function () {} as any, {
    get: (target, key) => key === 'then' ? undefined : key === '__esModule' ? true : key in target ? target[key] : idle(),
    apply: () => undefined,
    construct: () => idle(),
  });
}
/** A stand-in module with these exports; every other export does nothing. */
export function standIn(exports: Record<string, unknown> = {}): any {
  return new Proxy(exports, { get: (target, key) => key === '__esModule' ? true : key in target ? target[key as string] : idle() });
}
/** `file` is from the repository root; `fakes` are keyed by the exact specifier in the module's imports. */
export function loadWithFakes(file: string, fakes: Record<string, unknown> = {}): any {
  const full = path.join(ROOT, file), module = { exports: {} as Record<string, unknown> }, outer = createRequire(full);
  const code = ts.transpileModule(fs.readFileSync(full, 'utf8'), { fileName: full, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
  const load = (name: string): unknown => Object.hasOwn(fakes, name) ? fakes[name] : name.startsWith('.') ? standIn() : outer(name);
  new Function('require', 'module', 'exports', '__filename', '__dirname', code)(load, module, module.exports, full, path.dirname(full));
  return module.exports;
}
