// scripts/model-shots/real-shots-plan.d.mts must say what real-shots-plan.mjs really exports. tsc never reads the .mjs (scripts/ is not in
// tsconfig) and sees the declarations only through the names tests import, so nothing else fails when the two drift. This compares the
// declared value exports with the module's own, and each function's required arguments. From DeepSeek's C-487 review.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import * as runtime from '../scripts/model-shots/real-shots-plan.mjs';

const declarationText = fs.readFileSync(new URL('../scripts/model-shots/real-shots-plan.d.mts', import.meta.url), 'utf8');

/** A declaration's value exports: name -> required parameter count (null for a constant). Type-only exports are skipped. */
function declaredValueExports(text) {
  const file = ts.createSourceFile('real-shots-plan.d.mts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const values = new Map();
  for (const statement of file.statements) {
    const modifiers = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) : undefined;
    if (!modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) if (ts.isIdentifier(declaration.name)) values.set(declaration.name.text, null);
    } else if (ts.isFunctionDeclaration(statement) && statement.name) {
      values.set(statement.name.text, statement.parameters.filter(parameter => !parameter.questionToken && !parameter.initializer && !parameter.dotDotDotToken).length);
    }
  }
  return values;
}

/** Every disagreement between a declaration text and a module namespace (empty: they agree). */
function declarationProblems(text, module) {
  const declared = declaredValueExports(text), problems = [];
  for (const [name, required] of declared) {
    if (!(name in module)) { problems.push(`${name}: declared but not exported`); continue; }
    if (required === null) continue;
    if (typeof module[name] !== 'function') problems.push(`${name}: declared as a function, is ${typeof module[name]}`);
    else if (module[name].length !== required) problems.push(`${name}: declared with ${required} required arguments, takes ${module[name].length}`);
  }
  for (const name of Object.keys(module)) if (!declared.has(name)) problems.push(`${name}: exported but not declared`);
  return problems;
}

test('the .d.mts declares exactly the .mjs exports, with the same required arguments', () => {
  assert.deepEqual(declarationProblems(declarationText, runtime), []);
});

test('the check itself fails on a removed declaration, one with no export, and an extra required argument', () => {
  const removed = declarationText.replace(/export const ARM_BONES[^\n]*\n/, '');
  assert.ok(declarationProblems(removed, runtime).some(problem => problem.startsWith('ARM_BONES:')));
  assert.ok(declarationProblems(`${declarationText}\nexport function notThere(): void;\n`, runtime).some(problem => problem.startsWith('notThere:')));
  const wider = declarationText.replace('export function shotList(): Shot[];', 'export function shotList(unit: string): Shot[];');
  assert.notEqual(wider, declarationText);
  assert.ok(declarationProblems(wider, runtime).some(problem => problem.startsWith('shotList:')));
});
