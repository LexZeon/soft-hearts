// A hint that says where to go must name a page or a section that is there now (2026-12-23 trial: the empty chat page sent people
// to 「连接与声音」, a page that was gone since the control window got its home page and four pages, I-264 part B).
// Checked: every string the app's source writes, the English of each, and the manuals that ship with the app. The names come from
// the panel's own registry and from the headings in the window's source, so a rename there fails here until the hints follow.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import { PANEL_PAGES, PANEL_SECTIONS } from '../src/settings/panel-registry';
import { setUiLanguage, t } from '../shared/foundation/ui-language';
import userManuals from '../shared/safety/user-manuals.json';
import { sourceFiles } from './helpers/source-files';

const source = sourceFiles('src', 'electron', 'shared').filter(file => /\.(ts|json)$/.test(file) && !/ui-copy\./.test(file));

/** The fixed text of every string in one file, a template's holes written {0}, {1}…, the same form uiTemplate looks up. */
export function literalsOf(file: string, text: string): string[] {
  const found: string[] = [];
  const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.json') ? ts.ScriptKind.JSON : ts.ScriptKind.TS);
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node)) found.push(node.text);
    else if (ts.isTemplateExpression(node)) found.push(node.head.text + node.templateSpans.map((span, index) => `{${index}}${span.literal.text}`).join(''));
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

const literals = source.flatMap(file => literalsOf(file, fs.readFileSync(file, 'utf8')).map(text => ({ file, text })));

/** Headings the window writes inside a section: `<h3>输入与共享</h3>`, `node('h3', uiText('她的声音'))`, `node('h5', 'class', uiText('…'))`. */
const headings = new Set(source.filter(file => file.startsWith('src/')).flatMap(file => {
  const text = fs.readFileSync(file, 'utf8');
  return [...text.matchAll(/<h[2-5][^>]*>([^<$]+)|["']h[2-5]["'],\s*(?:["'][^"']*["'],\s*)?uiText\(["']([^"']+)["']/g)].map(match => (match[1] ?? match[2]).trim());
}));
const pages = new Map(PANEL_PAGES.map(page => [page.title, new Set(PANEL_SECTIONS.filter(entry => entry.page === page.id).map(entry => entry.title))]));
const sections = new Set(PANEL_SECTIONS.map(entry => entry.title));
/** What a card's 「更多」 menu holds on the character page. */
const cardMenu = new Set([...fs.readFileSync('src/cards/CharacterPage.ts', 'utf8').matchAll(/button\('[a-z-]+', uiText\('([^']+)'\)/g)].map(match => match[1]!));
/** Places that are not this window's: the pages of a voice provider's own web site. */
const OUTSIDE = new Set(['API 密钥', 'API 账单']);
/** Headings built from a provider's name, which the scan above cannot read. */
const BUILT = new Set(['百炼语音', 'Drama 3 语音']);
const known = new Set([...pages.keys(), ...sections, ...headings, ...BUILT]);

/** Names the app had and no longer shows; written anywhere in a hint, they send the reader to nothing. */
export const RETIRED: Readonly<Record<string, string>> = {
  '连接与声音': 'Connection & voice', '隐私与设置': 'Privacy & settings', '模型与镜头': 'Model & camera', '心情和反应': 'Mood & reactions', '数据与记录': 'Data & records',
  '「隐私」': 'Privacy page', '隐私页的': 'the privacy page',
};
/** Other English the old names were once translated to. */
const RETIRED_TOO = ['Connection & sound', 'under Privacy'];
/** The old address book (take-me-there and the scripts open pages by it) and the dictionaries of retired words keep them as ids, never as a hint. */
const ADDRESS_BOOK = new Set(['src/settings/control-navigation-state.ts']);

/** The places one Chinese sentence sends the reader to, each as its path: ['声音与感知', '语音输入']. */
export function placesIn(text: string): string[][] {
  const found: string[][] = [];
  const rest = text.replace(/「[^「」]+」(?:\s*→\s*「[^「」]+」)+|「[^「」]*→[^「」]*」/g, chain => {
    const steps = chain.split('→').map(step => step.replace(/[「」]/g, '').trim());
    if (steps[0] !== '设置' && !steps.includes('系统')) found.push(steps); // Windows' own 设置 → 系统 → …
    return ' ';
  });
  for (const match of rest.matchAll(/控制窗口(?:的)?「([^「」{}]+)」|「([^「」{}]+)」(?:这一页|那一页|页(?![面数]))|「([^「」{}]+)」(?:里打开|里自己设置)/g)) found.push([match[1] ?? match[2] ?? match[3]]);
  // The same without corner brackets: 控制窗口的隐私页, 控制窗口的“外观”页.
  for (const match of rest.matchAll(/控制窗口(?:里)?的(?:“([^“”{}]+)”页|(?!某一|这一|那一|哪一)([^，。；：、（）「」“”{}\s]{1,8}?)页(?![面数]))/g)) found.push([match[1] ?? match[2]!]);
  return found;
}

/** Why a path leads nowhere, or null when every step of it is there. */
export function deadEnd(written: readonly string[]): string | null {
  // A name that is only filled in at run time says nothing here; a name with the assistant filled in reads as the Claude edition's.
  if (written.some(step => /^\{\d+\}$/.test(step)) || written.every(step => OUTSIDE.has(step))) return null;
  const path = written.map(step => step.replace(/\{\d+\}/g, 'Claude'));
  if (path[0] === '更多' && cardMenu.has(path[1]!)) return null;
  const missing = path.find(step => !known.has(step));
  if (missing) return `没有叫「${missing}」的页面或栏目`;
  const under = pages.get(path[0]);
  if (under && path.length > 1 && !under.has(path[1])) return `「${path[0]}」这一页没有「${path[1]}」`;
  return null;
}

const hints = literals.flatMap(({ file, text }) => placesIn(text).map(path => ({ file, text, path })));
// Release notes say what was true in that release, so they keep the names of their day.
// README and START-HERE do not ship as manuals, but a stranger and their agent find the way by them (2026-12-31: both still sent people to pages gone since 12-23).
const GUIDES = ['README.md', 'START-HERE.md'];
const manuals = [...Object.keys(userManuals.manuals).filter(file => !/release-notes/.test(file)), ...GUIDES].flatMap(file => fs.readFileSync(file, 'utf8').split('\n').map(text => ({ file, text })));

test('the scan reads the hints it should', () => {
  assert.ok(known.has('聊天模型') && known.has('输入与共享'));
  assert.deepEqual(placesIn('先在「聊天与记忆 → 聊天模型」选'), [['聊天与记忆', '聊天模型']]);
  assert.deepEqual(placesIn('在控制窗口的「声音与感知」→「语音输入」点'), [['声音与感知', '语音输入']]);
  assert.deepEqual(placesIn('在「画像与称呼」页里'), [['画像与称呼']]);
  assert.deepEqual([placesIn('在控制窗口的隐私页关'), placesIn('打开控制窗口的“外观”页'), placesIn('控制窗口的某一页')], [[['隐私']], [['外观']], []]);
  assert.match(deadEnd(['连接与声音'])!, /没有叫/);
  assert.match(deadEnd(['更多', '语音输入'])!, /这一页没有/);
  assert.ok(hints.length >= 15, String(hints.length));
});

test('every page and section a hint names is there now', () => {
  const dead = [...hints, ...manuals.flatMap(({ file, text }) => placesIn(text).map(path => ({ file, text, path })))]
    .flatMap(({ file, path }) => { const why = deadEnd(path); return why ? [`${file}: ${path.join(' → ')}：${why}`] : []; });
  assert.deepEqual(dead, []);
});

test('no hint and no manual uses a retired page name, in either language', () => {
  const stale: string[] = [];
  for (const { file, text } of [...literals, ...manuals]) {
    if (ADDRESS_BOOK.has(file)) continue;
    for (const name of Object.keys(RETIRED)) if (text.includes(name)) stale.push(`${file}: ${name}`);
    if (GUIDES.includes(file)) for (const name of ['Connection & voice', 'Privacy & settings', 'Model & camera', 'Mood & reactions', 'Data & records']) if (text.includes(name)) stale.push(`${file}: ${name}`);
  }
  setUiLanguage('en');
  try {
    for (const { file, text } of literals) {
      if (ADDRESS_BOOK.has(file)) continue;
      const english = t(text);
      for (const name of [...Object.values(RETIRED), ...RETIRED_TOO]) if (english.includes(name)) stale.push(`${file} (en): ${name}`);
    }
  } finally { setUiLanguage('zh-CN'); }
  assert.deepEqual([...new Set(stale)], []);
});

test('the English of a hint names the same page and section in English', () => {
  const wrong: string[] = [];
  setUiLanguage('en');
  try {
    for (const { file, text, path } of hints.filter(hint => !hint.path.every(step => OUTSIDE.has(step)))) {
      const english = t(text);
      if (english === text) continue; // Chinese-only text (the internal channel's own words to Claude)
      for (const step of path) if (!/\{\d+\}/.test(step) && !english.toLowerCase().includes(t(step).toLowerCase())) wrong.push(`${file}: “${english}” does not name ${t(step)}`);
    }
  } finally { setUiLanguage('zh-CN'); }
  assert.deepEqual(wrong, []);
});
