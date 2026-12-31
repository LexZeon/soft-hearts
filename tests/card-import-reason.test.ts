// A card that cannot be imported says why, right under the import button, and the notice does not say "try again" over it
// (docs/claude/2026-12-27-box-and-import.md, T-2056). The reasons are the host's own lines, shown in the page's language.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readCharacterCardJson } from '../electron/cards/character-card-json';
import { parseCharacterCardText } from '../electron/cards/character-card-text';
import { CharacterCardStore } from '../electron/cards/character-cards';
import { MAX_CHARACTER_CARDS, validateCharacterDraft } from '../shared/cards/character-cards';
import type { CharacterRosterView } from '../shared/cards/character-roster';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { CharacterPage, type CharacterPageApi } from '../src/cards/CharacterPage';
import { importReason } from '../src/cards/card-import-line';

const tavern = (data: Record<string, unknown>) => JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data: { name: 'A', description: 'd', first_mes: 'hi', ...data } });
const thrown = (run: () => unknown): Error => { try { run(); } catch (error) { return error as Error; } throw new Error('it did not refuse'); };
/** As it reaches the page: Electron puts its own words in front. */
const remote = (error: Error) => new Error(`Error invoking remote method 'desk:importCharacterCard': Error: ${error.message}`);
const english = <T>(run: () => T): T => { setUiLanguage('en'); try { return run(); } finally { setUiLanguage('zh-CN'); } };
const HAN = /\p{Script=Han}/u;

/** Every way the host is known to refuse a card file, as the host throws it. */
async function refusals(): Promise<Record<string, Error>> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-card-reason-'));
  try {
    const big = path.join(directory, 'big.json'), bytes = path.join(directory, 'bytes.json');
    await writeFile(big, ' '.repeat(1_000_001)); await writeFile(bytes, Buffer.from([0x81, 0x20, 0xff, 0xfe, 0x00, 0x81]));
    const full = new CharacterCardStore(path.join(directory, 'cards'), 'legacy');
    await full.load({ preinstalledGene: true, freshProfile: true });
    let count = full.publicState().cards.length;
    while (count < MAX_CHARACTER_CARDS) { await full.save({ name: `n${count}`, description: '', personality: '', scenario: '', greeting: '', examples: '', systemPrompt: '' }); count++; }
    const rejected = async (run: Promise<unknown>): Promise<Error> => run.then(() => { throw new Error('it did not refuse'); }, error => error as Error);
    return {
      greeting: thrown(() => parseCharacterCardText(tavern({ first_mes: '长'.repeat(4_001) }))),
      description: thrown(() => parseCharacterCardText(tavern({ description: '长'.repeat(4_005) }))),
      name: thrown(() => parseCharacterCardText(tavern({ name: '长'.repeat(81) }))),
      blank: thrown(() => parseCharacterCardText(tavern({ name: '  ' }))),
      type: thrown(() => parseCharacterCardText(tavern({ personality: 5 }))),
      persona: thrown(() => validateCharacterDraft({ name: 'A', description: '长'.repeat(4_000), personality: '长'.repeat(4_000), scenario: '长'.repeat(4_000), examples: '长'.repeat(100), systemPrompt: '' })),
      lorebook: thrown(() => parseCharacterCardText(tavern({ character_book: { entries: [] } }))),
      several: thrown(() => parseCharacterCardText(tavern({ character_book: {}, nickname: 'x' }))),
      unknown: thrown(() => parseCharacterCardText('不是 JSON')),
      tooBig: await rejected(readCharacterCardJson(big)),
      encoding: await rejected(readCharacterCardJson(bytes)),
      full: await rejected(full.import(tavern({}))),
    };
  } finally { await rm(directory, { recursive: true, force: true }); }
}

test('every known refusal says the reason, with the number the card has; never a field\'s English name', async () => {
  const all = await refusals(), said = Object.fromEntries(Object.entries(all).map(([key, error]) => [key, importReason(remote(error))]));
  assert.equal(said.greeting, '开场白最多 4000 字，这张有 4001 字。');
  assert.equal(said.description, '描述最多 4000 字，这张有 4005 字。');
  assert.equal(said.name, '名字最多 80 字，这张有 81 字。');
  assert.equal(said.lorebook, '没有导入：现在只支持基础文字，还不支持世界书。');
  assert.equal(said.several, '没有导入：现在只支持基础文字，还不支持世界书、昵称。');
  assert.equal(said.full, `最多保存 ${MAX_CHARACTER_CARDS} 张角色卡。`);
  for (const [key, line] of Object.entries(said)) {
    assert.ok(line, `${key}: a reason`);
    assert.doesNotMatch(line!, /greeting|description|personality|character_book|invoking|Error|[\\/]/, key);
  }
});

test('on an English page every known refusal is English', async () => {
  const all = await refusals();
  const said = english(() => Object.entries(all).map(([key, error]) => [key, importReason(remote(error))] as const));
  assert.deepEqual(said.filter(([, line]) => !line || HAN.test(line)), []);
  assert.equal(Object.fromEntries(said).greeting, 'Greeting can have at most 4000 characters; this one has 4001.');
});

test('what we are not sure of is not repeated: a raw English error or a path', () => {
  for (const message of ["ENOENT: no such file or directory, open 'C:\\Users\\x\\card.json'", 'Cannot read properties of undefined', '出错了 C:\\x\\y'])
    assert.equal(importReason(remote(new Error(message))), null, message);
});

// ---- the page ----
class Node {
  children: Node[] = []; textContent = ''; className = ''; id = ''; hidden = false; disabled = false; checked = false; type = ''; title = ''; src = ''; alt = '';
  dataset: Record<string, string> = {}; attributes: Record<string, string> = {}; onclick: (() => void) | null = null; shown = 0;
  constructor(readonly tagName: string, readonly doc: { activeElement: unknown }) {}
  append(...children: Node[]) { this.children.push(...children); }
  replaceChildren(...children: Node[]) { if (all(this).includes(this.doc.activeElement as Node)) this.doc.activeElement = null; this.children = [...children]; }
  setAttribute(name: string, value: string) { this.attributes[name] = value; }
  scrollIntoView() { this.shown++; }
  focus() { if (!this.disabled) this.doc.activeElement = this; }
  click() { this.onclick?.(); }
}
const all = (node: Node): Node[] => [node, ...node.children.flatMap(all)];
const flush = async () => { for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve)); };

async function page(importCharacterCard: () => Promise<unknown>, run: (world: { click(): Promise<void>; button(): Node; line(): Node; bottom(): Node; errors: string[]; doc: { activeElement: unknown } }) => Promise<void>) {
  const doc: { activeElement: unknown; createElement?: (tag: string) => Node } = { activeElement: null };
  doc.createElement = tag => {
    const node = new Node(tag, doc);
    let disabled = false; // a browser drops the keyboard from a button that goes dead
    Object.defineProperty(node, 'disabled', { get: () => disabled, set: (value: boolean) => { disabled = value; if (value && doc.activeElement === node) doc.activeElement = null; } });
    return node;
  };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc });
  try {
    const view: CharacterRosterView = { entries: [{ id: 'gene', name: 'Gene', tagline: '', active: true, preset: true, model: { state: 'bundled', name: 'Gene' }, avatar: { kind: 'initial', dataUrl: null, initial: 'G' }, knownDay: 1, lastChatAt: null }], activeId: 'gene', revision: 1, pendingSwitchId: null };
    const errors: string[] = [], root = doc.createElement('div');
    const api = { getCharacterRoster: async () => structuredClone(view), onCharacterRoster: () => () => {}, importCharacterCard } as unknown as CharacterPageApi;
    const wall = new CharacterPage(root as unknown as HTMLElement, { api, onError: message => errors.push(message) });
    await wall.init();
    const button = () => all(root).find(node => node.dataset.characterAdd === 'import')!;
    await run({ errors, doc, button, click: async () => { button().click(); await flush(); },
      line: () => all(root).find(node => node.className.startsWith('character-import-status'))!, bottom: () => all(root).find(node => node.className === 'character-page-status')! });
    wall.dispose();
  } finally { if (previous) Object.defineProperty(globalThis, 'document', previous); else Reflect.deleteProperty(globalThis, 'document'); }
}

test('a refused card: the reason stands under the import button, in view and read aloud; no notice says to try again; the keyboard stays on the button', async () => {
  const error = remote(thrown(() => parseCharacterCardText(tavern({ character_book: {} }))));
  await page(async () => { throw error; }, async w => {
    const line = w.line();
    assert.equal(line.attributes.role, 'status');
    w.button().focus(); await w.click();
    assert.equal(w.line(), line, 'the same live region, so it is read out');
    assert.equal(line.textContent, '没有导入：现在只支持基础文字，还不支持世界书。');
    assert.ok(line.shown > 0, 'brought into view');
    assert.deepEqual(w.errors, []);
    assert.equal(w.bottom().textContent, '', 'said once');
    assert.equal(w.doc.activeElement, w.button());
  });
});

test('the line sits in the add tile after the buttons, and a new try clears the old reason', async () => {
  let fail = true;
  await page(async () => { if (fail) throw remote(new Error('请填写角色名称。')); return null; }, async w => {
    await w.click();
    assert.equal(w.line().textContent, '请填写角色名称。');
    fail = false; await w.click();
    assert.equal(w.line().textContent, '', 'the file window was closed: nothing to say');
    assert.equal(w.doc.activeElement, null, 'a mouse click leaves the keyboard alone');
  });
});

test('a failure we are not sure of keeps the general words, in both places', async () => {
  await page(async () => { throw new Error("ENOENT: no such file, open 'C:\\x.json'"); }, async w => {
    await w.click();
    assert.equal(w.line().textContent, '操作没有完成，可查看详情后重试。');
    assert.equal(w.errors.length, 1, 'the notice with its details, as before');
  });
});

test('success is said under the button too, and the keyboard is back on it after the wall repaints', async () => {
  const state = { activeId: 'gene', revision: 2, cards: [{ id: 'gene', name: 'Gene' }, { id: 'new', name: 'Nova' }] };
  await page(async () => state, async w => {
    w.button().focus(); await w.click();
    assert.equal(w.line().textContent, '已导入「Nova」；点「换成她」开始陪你。');
    assert.equal(w.doc.activeElement, w.button());
  });
});
