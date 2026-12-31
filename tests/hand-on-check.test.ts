// A property that only passes a call on to the function of the same name must pass everything its callers give (scripts/dev/hand-on-check.mjs).
// Real case asked to keep her words on the page, the hand-on in electron/main.ts dropped the request, and her greeting
// was wiped a moment after it appeared; every part's own test had passed, because each was handed the function itself.
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
// @ts-expect-error a plain script without types
import { appProgram, lostArguments } from '../scripts/dev/hand-on-check.mjs';

const root = path.resolve(import.meta.dirname, '..');

function programOf(text: string): ts.Program {
  const file = path.join(root, 'electron', 'made-up.ts').replaceAll('\\', '/'), options: ts.CompilerOptions = { noLib: true, strict: true, target: ts.ScriptTarget.ES2022 };
  const host = ts.createCompilerHost(options), read = host.getSourceFile.bind(host);
  host.getSourceFile = (name, target) => name.replaceAll('\\', '/') === file ? ts.createSourceFile(name, text, target, true) : read(name, target);
  return ts.createProgram([file], options, host);
}
const lines = (text: string): string[] => lostArguments(programOf(text), root).lost.map((one: { name: string; dropped: string[] }) => `${one.name}: ${one.dropped.join(', ')}`);
const HEAD = `interface Array<T> { length: number; [n: number]: T }
interface Needs { clearLook(keepReply?: boolean, keepTalk?: boolean): void }
declare let clearLook: Needs['clearLook'];
declare function wire(needs: Needs): void;\n`;

test('a hand-on that loses what its callers give is found, with the names of what is lost', () => {
  assert.deepEqual(lines(`${HEAD}wire({ clearLook: () => clearLook() });`), ['clearLook: keepReply, keepTalk']);
  assert.deepEqual(lines(`${HEAD}wire({ clearLook: keepReply => clearLook(keepReply) });`), ['clearLook: keepTalk']);
  assert.deepEqual(lines(`${HEAD}declare const look: Needs;\nwire({ clearLook: () => look.clearLook() });`), ['clearLook: keepReply, keepTalk']);
  // two parts ask for it, one of them for less: what the other gives still counts
  assert.deepEqual(lines(`${HEAD}declare function both(needs: { clearLook(): void } & Needs): void;\nboth({ clearLook: () => clearLook() });`), ['clearLook: keepReply, keepTalk']);
});

test('one that passes everything on, or means something of its own, is left alone', () => {
  assert.deepEqual(lines(`${HEAD}wire({ clearLook: (...args) => clearLook(...args) });`), []);
  assert.deepEqual(lines(`${HEAD}wire({ clearLook: (keepReply, keepTalk) => clearLook(keepReply, keepTalk) });`), []);
  assert.deepEqual(lines(`${HEAD}wire({ clearLook: () => clearLook(true, true) });`), []);
  assert.deepEqual(lines(`${HEAD}declare function other(): void;\nwire({ clearLook: () => other() });`), []);
});

test('a function that takes more than the type it is provided under says is counted as it is, through every type in between', () => {
  const part = `interface Array<T> { length: number; [n: number]: T }
interface Needs { clearLook(keepReply?: boolean): void }
interface Gives { clearLook(keepReply?: boolean): void }
declare function wire(needs: Needs): void;
function part(): { provides: Gives } { function clearLook(keepReply?: boolean, keepTalk?: boolean): void {} return { provides: { clearLook } }; }\n`;
  assert.deepEqual(lines(`${part}const { clearLook } = part().provides;\nwire({ clearLook: keepReply => clearLook(keepReply) });`), ['clearLook: keepTalk']);
  assert.deepEqual(lines(`${part}const { clearLook } = part().provides;\nwire({ clearLook: (...args) => clearLook(...args) });`), []);
  assert.deepEqual(lines(`${part}interface More { clearLook: (keepReply?: boolean) => void }\nconst more: More = { clearLook: part().provides.clearLook };
wire({ clearLook: keepReply => more.clearLook(keepReply) });`), ['clearLook: keepTalk']);
  assert.deepEqual(lines(`${part}let clearLook!: Needs['clearLook'];\nclearLook = (keepReply?: boolean, keepTalk?: boolean) => {};\nwire({ clearLook: keepReply => clearLook(keepReply) });`), ['clearLook: keepTalk']);
});

test('a hand-on in between, however it is written, does not hide what the function behind it takes', () => {
  const part = `interface Array<T> { length: number; [n: number]: T }
interface Needs { clearLook(keepReply?: boolean): void }
interface Table { clearLook(keepReply?: boolean): void }
declare function wire(needs: Needs): void;
function part() { function clearLook(keepReply?: boolean, keepTalk?: boolean): void {} return { clearLook }; }
const { clearLook } = part();\n`;
  for (const between of ['(...args) => clearLook(...args)', 'keepReply => clearLook(keepReply)', 'keepReply => { clearLook(keepReply); }', 'keepReply => void clearLook(keepReply)']) {
    assert.ok(lines(`${part}const table: Table = { clearLook: ${between} };\nwire({ clearLook: keepReply => table.clearLook(keepReply) });`).includes('clearLook: keepTalk'), between);
  }
  assert.equal(lines(`${part}const table: Table = { clearLook: (...args) => clearLook(...args) };\nwire({ clearLook: keepReply => table.clearLook(keepReply) });`).length, 1);
});

test('one written with a body, or handing on to a function that takes any number, is looked at too', () => {
  assert.deepEqual(lines(`${HEAD}wire({ clearLook: keepReply => { clearLook(keepReply); } });`), ['clearLook: keepTalk']);
  assert.deepEqual(lines(`${HEAD}wire({ clearLook: keepReply => { return void clearLook(keepReply); } });`), ['clearLook: keepTalk']);
  assert.deepEqual(lines(`${HEAD}declare const all: { clearLook(...every: (boolean | undefined)[]): void };\nwire({ clearLook: keepReply => all.clearLook(keepReply) });`), ['clearLook: keepTalk']);
  assert.deepEqual(lines(`${HEAD}wire({ clearLook: keepReply => { clearLook(keepReply); clearLook(true, true); } });`), []);
});

test('a part that asks for less than a type openly offers has chosen to', () => {
  assert.deepEqual(lines(`${HEAD}interface Port { clearLook(): void }\ndeclare function port(needs: Port): void;\nport({ clearLook: () => clearLook() });`), []);
});

test('no hand-on in the app loses an argument', () => {
  const { count, lost } = lostArguments(appProgram(root), root);
  assert.ok(count > 300, `the entry files hand on hundreds of functions; only ${count} were seen`);
  assert.deepEqual(lost, []);
});
