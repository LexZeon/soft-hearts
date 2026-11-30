#!/usr/bin/env node
// I-246 step 1: the copies of the edition names in files that cannot import the edition file, kept honest. The PowerShell and .cmd
// launchers keep their own text (why: scripts/lib/edition-copy-lines.json, "about"); package.json is read by electron-builder and the
// channel catalog (shared/safety/agent-channel-catalog.json) is plain data copied into the package. This checks all three against
// shared/foundation/edition.json and rewrites them for another edition.
//
//   node scripts/lib/edition-copies.mjs            check (exit 1 and the problems when a line is stale or unlisted)
//   node scripts/lib/edition-copies.mjs --write    rewrite the listed lines and package.json's names from the edition file
//
// tests/edition-file.test.ts runs the check, and runs --write on a copy under a made-up edition.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EDITION } from '../../shared/foundation/edition.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const LINES_FILE = 'scripts/lib/edition-copy-lines.json';
export const CATALOG_FILE = 'shared/safety/agent-channel-catalog.json';

/** The placeholder values for an edition, longest first where one holds another (the source shortcut holds the product name). */
export function placeholderValues(edition = EDITION) {
  const { product } = edition;
  return {
    sourceShortcut: product.shortcuts.source,
    devFolder: product.profileFolders.development,
    stableFolder: product.profileFolders.stable,
    packageName: product.packageName,
    appId: product.appId,
    product: product.name,
  };
}
/**
 * I-246 shared pieces (item 3): the chat slot's agent's program and command, for the launcher lines that name them (setup.ps1's
 * agent check). Rendered like the names above but not part of the leak check: a word like "claude" is everywhere in these files.
 */
export function agentPlaceholderValues(edition = EDITION) {
  const agent = edition.agents[edition.slots.chat];
  return { chatProgram: agent.program, chatCommand: agent.command };
}
/** Everything a line template may name. */
export const lineValues = (edition = EDITION) => ({ ...placeholderValues(edition), ...agentPlaceholderValues(edition) });
export const render = (template, values) => template.replace(/\{(\w+)\}/g, (marker, name) => Object.hasOwn(values, name) ? values[name] : marker);
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A template as a pattern that matches the line for any edition. */
const pattern = template => new RegExp('^' + template.split(/(\{\w+\})/).map(part => /^\{\w+\}$/.test(part) ? '(.+?)' : escape(part)).join('') + '$');

export const readLines = (root = ROOT) => JSON.parse(readFileSync(path.join(root, LINES_FILE), 'utf8')).files;
const splitLines = text => text.split(/\r?\n/);

/** What package.json must say for this edition (electron-builder reads it; it cannot import the edition file). */
export function packageNames(edition = EDITION) {
  return { name: edition.product.packageName, appId: edition.product.appId, productName: edition.product.name };
}

/** Problems: a listed line that is missing or stale, a line holding an edition name that is not listed, package.json names. */
export function checkLaunchers(root = ROOT, edition = EDITION) {
  const values = lineValues(edition);
  const names = Object.values(placeholderValues(edition));
  const problems = [];
  for (const [file, templates] of Object.entries(readLines(root))) {
    const lines = splitLines(readFileSync(path.join(root, file), 'utf8'));
    const expected = templates.map(template => render(template, values));
    for (const line of expected) {
      const count = lines.filter(candidate => candidate === line).length;
      if (count !== 1) problems.push(`${file}: expected once, found ${count}: ${line.trim().slice(0, 120)}`);
    }
    for (const line of lines)
      if (names.some(name => line.includes(name)) && !expected.includes(line)) problems.push(`${file}: names the edition but is not in ${LINES_FILE}: ${line.trim().slice(0, 120)}`);
  }
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  const want = packageNames(edition);
  if (pkg.name !== want.name) problems.push(`package.json name is ${pkg.name}, the edition says ${want.name}`);
  if (pkg.build?.appId !== want.appId) problems.push(`package.json build.appId is ${pkg.build?.appId}, the edition says ${want.appId}`);
  if (pkg.build?.productName !== want.productName) problems.push(`package.json build.productName is ${pkg.build?.productName}, the edition says ${want.productName}`);
  if (!String(pkg.build?.artifactName ?? '').startsWith(want.name + '-')) problems.push(`package.json build.artifactName does not start with ${want.name}-`);
  const catalog = JSON.parse(readFileSync(path.join(root, CATALOG_FILE), 'utf8'));
  if (catalog.server?.name !== edition.product.channelServers.stable) problems.push(`${CATALOG_FILE} server.name is ${catalog.server?.name}, the edition says ${edition.product.channelServers.stable}`);
  return problems;
}

/** Rewrites every listed line (found by its template's shape) and package.json's names for `edition`. Returns the files changed. */
export function writeLaunchers(root = ROOT, edition = EDITION) {
  const values = lineValues(edition);
  const changed = [];
  for (const [file, templates] of Object.entries(readLines(root))) {
    const full = path.join(root, file);
    const text = readFileSync(full, 'utf8');
    const eol = /\r\n/.test(text) ? '\r\n' : '\n';
    const lines = splitLines(text);
    for (const template of templates) {
      const shape = pattern(template);
      const at = lines.map((line, index) => shape.test(line) ? index : -1).filter(index => index >= 0);
      if (at.length !== 1) throw Error(`${file}: the line for "${template.trim().slice(0, 80)}" is found ${at.length} times`);
      lines[at[0]] = render(template, values);
    }
    const next = lines.join(eol);
    if (next !== text) { writeFileSync(full, next); changed.push(file); }
  }
  const pkgFile = path.join(root, 'package.json');
  const pkgText = readFileSync(pkgFile, 'utf8');
  const pkg = JSON.parse(pkgText), want = packageNames(edition);
  // Only the four values change, in place, so the file keeps its layout.
  let next = pkgText;
  const swap = (from, to) => { if (from !== to) next = next.split(JSON.stringify(from)).join(JSON.stringify(to)); };
  swap(pkg.name, want.name); swap(pkg.build.appId, want.appId); swap(pkg.build.productName, want.productName);
  next = next.replace(JSON.stringify(pkg.build.artifactName), JSON.stringify(String(pkg.build.artifactName).replace(/^[^$]*?-\$/, want.name + '-$')));
  if (next !== pkgText) { writeFileSync(pkgFile, next); changed.push('package.json'); }
  const catalogFile = path.join(root, CATALOG_FILE);
  const catalogText = readFileSync(catalogFile, 'utf8');
  const server = JSON.parse(catalogText).server?.name;
  const nextCatalog = catalogText.replace('"name": ' + JSON.stringify(server), '"name": ' + JSON.stringify(edition.product.channelServers.stable));
  if (nextCatalog !== catalogText) { writeFileSync(catalogFile, nextCatalog); changed.push(CATALOG_FILE); }
  return changed;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--write')) console.log(writeLaunchers().join('\n') || 'nothing to change');
  const problems = checkLaunchers();
  for (const problem of problems) console.error(problem);
  process.exitCode = problems.length ? 1 : 0;
}
