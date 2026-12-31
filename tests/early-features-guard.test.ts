// I-307: a new default-off feature must not be forgotten. Every off gate in a knob file, every exported `= false` constant, every shipped
// default that is off (settings, soft layer, jelly) and every SOFT_HEARTS_* variable the app reads is either on the early-features register
// or written down as not opened early, with the reason.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { EARLY_FEATURES, NOT_OPENED_EARLY, ownTapOnly } from '../shared/foundation/early-features';
import { AGENT_SETTINGS } from '../shared/safety/agent-channel';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { defaultDeformSettings } from '../shared/stage/deform-settings';
import { defaultJellyTuning } from '../shared/stage/jelly-tuning';
import { DEFAULT_MODEL_PHYSICS } from '../shared/stage/model-physics';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = (folder: string): string[] => readdirSync(path.join(ROOT, folder), { withFileTypes: true }).flatMap(entry =>
  entry.isDirectory() ? files(`${folder}/${entry.name}`) : /\.(ts|mts|mjs)$/.test(entry.name) ? [`${folder}/${entry.name}`] : []);
const SOURCES = ['electron', 'shared', 'src'].flatMap(files);

/** Every `false` in what a knob file exports: `file#EXPORT.path`. */
async function offGates(): Promise<string[]> {
  const found: string[] = [];
  for (const file of SOURCES.filter(name => /knobs[^/]*\.ts$/.test(name))) {
    const exported = await import(pathToFileURL(path.join(ROOT, file)).href) as Record<string, unknown>;
    const walk = (value: unknown, at: string, depth: number) => {
      if (value === false) found.push(`${file}#${at}`);
      else if (value && typeof value === 'object' && depth < 8) for (const [key, inner] of Object.entries(value)) walk(inner, `${at}.${key}`, depth + 1);
    };
    for (const [name, value] of Object.entries(exported)) if (name !== 'default') walk(value, name, 0);
  }
  return found;
}

/** Every `false` in the defaults the app ships with: `settings:` / `deform:` / `jelly:` / `physics:` + path. */
function offDefaults(): string[] {
  const found: string[] = [];
  const walk = (value: unknown, at: string) => {
    if (value === false) found.push(at);
    else if (value && typeof value === 'object') for (const [key, inner] of Object.entries(value)) walk(inner, `${at}${at.endsWith(':') ? '' : '.'}${key}`);
  };
  walk(DEFAULT_SETTINGS, 'settings:'); walk(defaultDeformSettings(), 'deform:'); walk(defaultJellyTuning(), 'jelly:'); walk(DEFAULT_MODEL_PHYSICS, 'physics:');
  if (DEFAULT_SETTINGS.voice.pauseTalk === undefined) found.push('settings:voice.pauseTalk'); // F7: its "off" is the field not being there
  return found;
}

/** A switch written as a constant instead of a knob: `file#NAME`. */
const offConstants = (): string[] => SOURCES.flatMap(file =>
  [...readFileSync(path.join(ROOT, file), 'utf8').matchAll(/^export const ([A-Z][A-Z0-9_]*)\s*(?::\s*boolean\s*)?=\s*false\b/gm)].map(match => `${file}#${match[1]}`));

const registered = new Set(EARLY_FEATURES.flatMap(item => item.gates));
/** The register's own mark, not a feature: the public export writes it true. */
const EXPORT_MARK = 'electron/wiring/early-features-store-wiring.ts#PUBLIC_SNAPSHOT';
const known = (gate: string) => registered.has(gate) || Object.hasOwn(NOT_OPENED_EARLY, gate) || gate === EXPORT_MARK;
const FIX = 'add a row to EARLY_FEATURES (shared/foundation/early-features.ts) and read earlyOn(id) beside the switch, or name it in NOT_OPENED_EARLY with the reason';

test('every off gate in a knob file is on the register or written down as not opened early', async () => {
  const gates = await offGates();
  assert.ok(gates.length >= 10, `the walk found the knob files (${gates.length})`);
  assert.deepEqual(gates.filter(gate => !known(gate)), [], FIX);
});

test('every off constant and every shipped default that is off is on the register or written down', () => {
  const gates = [...offConstants(), ...offDefaults()];
  assert.ok(gates.includes('src/stage/hair-pinch.ts#HAIR_PINCH_TRIAL') && gates.includes('settings:smileEyesOnReturn'), 'the walk sees them');
  assert.deepEqual(gates.filter(gate => !known(gate)), [], FIX);
});

test('every SOFT_HEARTS_ variable the app reads is on the register or written down', () => {
  const names = new Set<string>();
  for (const file of SOURCES) {
    if (file === 'shared/foundation/early-features.ts') continue;
    for (const match of readFileSync(path.join(ROOT, file), 'utf8').matchAll(/SOFT_HEARTS_[A-Z0-9_]*[A-Z0-9](?![A-Z0-9_])/g)) names.add(`env:${match[0]}`);
  }
  assert.ok(names.has('env:SOFT_HEARTS_HURT'));
  assert.deepEqual([...names].filter(name => !known(name)), [], FIX);
});

test('a gate on the register still exists and is still off as shipped', async () => {
  const gates = new Set(await offGates());
  const defaults = new Set(offDefaults());
  for (const gate of registered) {
    if (gate.startsWith('env:')) continue;
    if (/^(settings|deform|jelly|physics):/.test(gate)) { assert.ok(defaults.has(gate), `${gate}: gone or on by default now, so its row is out of date`); continue; }
    const [file, at] = gate.split('#');
    if (/knobs[^/]*\.ts$/.test(file!)) assert.ok(gates.has(gate), `${gate}: gone or on by default now, so its row is out of date`);
    else assert.equal((await import(pathToFileURL(path.join(ROOT, file!)).href) as Record<string, unknown>)[at!], false, gate);
  }
});

/**
 * Opening a row changes no shipped constant, so whoever reads one alone never hears of it (review c625: the small window's hair pinch).
 * Every read of a constant or knob on the register sits in one `… || earlyOn('<its row>')`, or is listed here with what answers instead.
 */
const READ_ALONE: Readonly<Record<string, string>> = Object.freeze({
  'shared/behaviors/performance/reaction-study.ts: override ?? KNOB.enabled': 'smile-eyes is a stored setting: the window sets it as the override',
  ...Object.fromEntries(['electron/memory/her-day/evening-source.ts: knobs', 'electron/memory/her-day/inner-loop-source.ts: knobs', 'electron/memory/her-day/page-dev.ts: knobs',
    'electron/memory/her-day/page.ts: core.knobs', 'electron/memory/her-day/wiring.ts: knobs', 'electron/memory/her-day/world-writer.ts: this.knobs']
    .map(reader => [reader.includes('page-dev') ? `${reader}.live.writing || dev !== 'off'` : `${reader}.live.writing`, 'the knobs of this run, handed in by memory-her-day-wiring.ts: herDayRunKnobs (page-dev.ts) asks for the row'])),
  'shared/behaviors/motion-style/style.ts: knobs === MOTION_STYLE_KNOBS ? motionJoinOn() : knobs.join': 'knobs handed in by a test or a study; the app\'s own go through motionJoinOn()',
});

test('nobody reads a gate on the register without asking whether it is open now', () => {
  const program = ts.createProgram(SOURCES.filter(file => file.endsWith('.ts') || file.endsWith('.mts')).map(file => path.join(ROOT, file)),
    { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, resolveJsonModule: true, allowImportingTsExtensions: true, noEmit: true, types: [], skipLibCheck: true });
  const checker = program.getTypeChecker();
  const gates = new Map<ts.Declaration, { gate: string; row: string; name: string }>();
  for (const item of EARLY_FEATURES) for (const gate of item.gates) {
    if (/^(env|settings|deform|jelly|physics):/.test(gate)) continue;
    const [file, at] = gate.split('#') as [string, string], [first, ...rest] = at.split('.');
    const source = program.getSourceFile(path.join(ROOT, file).replaceAll('\\', '/'))!;
    let symbol = checker.getExportsOfModule(checker.getSymbolAtLocation(source)!).find(found => found.name === first);
    for (const part of rest) symbol = symbol && checker.getTypeOfSymbolAtLocation(symbol, source).getProperty(part);
    assert.ok(symbol?.declarations?.length, `${gate}: not found`);
    for (const declaration of symbol.declarations) gates.set(declaration, { gate, row: item.id, name: symbol.name });
  }
  const names = new Set([...gates.values()].map(found => found.name));
  const alone: string[] = [], used = new Set<string>();
  let reads = 0;
  for (const file of SOURCES) {
    const source = program.getSourceFile(path.join(ROOT, file).replaceAll('\\', '/'));
    if (!source) continue;
    const walk = (node: ts.Node): void => {
      ts.forEachChild(node, walk);
      if (!ts.isIdentifier(node) || !names.has(node.text)) return;
      const parent = node.parent;
      if ((ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent)) && !parent.propertyName) return; // passed on under its own name
      let symbol = ts.isShorthandPropertyAssignment(parent) ? checker.getShorthandAssignmentValueSymbol(parent) : checker.getSymbolAtLocation(node);
      if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
      const hit = symbol?.declarations?.map(declaration => ({ declaration, found: gates.get(declaration) })).find(entry => entry.found);
      if (!hit?.found || (hit.declaration as ts.NamedDeclaration).name === node) return;
      reads++;
      let whole: ts.Node = ts.isPropertyAccessExpression(parent) && parent.name === node ? parent : node;
      while (ts.isParenthesizedExpression(whole.parent) || ts.isConditionalExpression(whole.parent) && whole.parent.condition !== whole
        || ts.isBinaryExpression(whole.parent) && (whole.parent.operatorToken.kind === ts.SyntaxKind.BarBarToken || whole.parent.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)) whole = whole.parent;
      const text = whole.getText(source), listed = `${file}: ${text}`;
      if (text.includes(`earlyOn('${hit.found.row}')`)) return;
      if (Object.hasOwn(READ_ALONE, listed)) used.add(listed); else alone.push(`${listed}  (${hit.found.gate})`);
    };
    walk(source);
  }
  assert.ok(reads >= 6, `the walk sees the readers (${reads})`);
  assert.deepEqual(alone, [], 'read it as `X || earlyOn(id)` (one function, used everywhere), or say in READ_ALONE what answers instead');
  assert.deepEqual([...used].sort(), Object.keys(READ_ALONE).sort(), 'a listed reader is gone: take it off the list');
  for (const item of EARLY_FEATURES) for (const gate of item.gates.filter(name => name.startsWith('env:'))) {
    const name = gate.slice(4), asks = new RegExp(`env(?:\\??\\.|\\[['"])${name}\\b`);
    for (const file of SOURCES) {
      const code = readFileSync(path.join(ROOT, file), 'utf8');
      if (asks.test(code)) assert.ok(code.includes(`earlyOn('${item.id}')`), `${file} reads ${name} without earlyOn('${item.id}')`);
    }
  }
});

test('the agent channel can switch every row, and no other', () => {
  const spec = AGENT_SETTINGS.find(setting => setting.id === 'early_feature');
  assert.ok(spec && spec.kind === 'enum');
  assert.deepEqual(spec.choices.map(choice => choice.value), EARLY_FEATURES.flatMap(item => [...(ownTapOnly(item) ? [] : [`${item.id}:on`]), `${item.id}:off`]));
  assert.deepEqual(spec.confirmWhen, EARLY_FEATURES.filter(item => !ownTapOnly(item)).map(item => `${item.id}:on`), 'opening takes the user\'s words');
  for (const item of EARLY_FEATURES) assert.ok(spec.choices.some(choice => choice.label.includes(item.name.zh)), item.id);
});

/**
 * early_feature asks for the user's words only (consent: behavior). A switch whose own setting opens the dialog because it uses the user's Claude
 * usage must not have a second, quieter way on: its row says `spends`, and then early_feature offers no "on" for it (the test above) and the
 * host refuses one (tests/early-spending-rows.test.ts).
 */
test('a row that opens a switch with a spending dialog of its own, or says it uses more Claude usage, is marked as spending', () => {
  const own: Readonly<Record<string, string>> = { 'settings:voice.pauseTalk': 'pause_talk', 'settings:waitForAnswer': 'wait_for_answer', 'settings:callEarlyThink': 'call_early_think' };
  for (const [gate, id] of Object.entries(own)) {
    assert.equal(AGENT_SETTINGS.find(setting => setting.id === id)?.consent, 'spending', id);
    const row = EARLY_FEATURES.find(item => item.gates.includes(gate));
    assert.equal(row?.spends, true, `${gate}: its row must say spends, or early_feature turns it on without the dialog`);
  }
  for (const item of EARLY_FEATURES) {
    assert.equal(item.spends === true, /会多用你的 Claude 用量/u.test(item.notice.zh), `${item.id}: the row says how much more it uses exactly when it is marked`);
    assert.equal(item.spends === true, /more of your Claude usage/u.test(item.notice.en), item.id);
  }
  assert.deepEqual(EARLY_FEATURES.filter(item => item.spends).map(item => item.id), ['pause-talk', 'wait-for-answer', 'call-early-think', 'her-alarms', 'her-day', 'hears-settings', 'reminder-by-ear', 'mood-words']);
});
