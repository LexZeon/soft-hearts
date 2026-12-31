// 「你对她的称呼」 in the companion window (docs/claude/2026-12-24-nickname-small.md). Found in the real app: 加上 and 删除 were drawn there
// and the host refused both. These run the real guard (electron/wiring/ipc-wiring.ts) over the real registrations of the wiring, and the
// real profile page with the ports that window is given, comparing every request it makes with the register (wiring golden). Made-up data.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire, registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';
import ts from 'typescript';
import { wiringRegistration } from './helpers/wiring-source';
import { refusalSentence } from '../src/foundation/remote-error';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { revealProfileItem, CONTROL_ONLY_PROFILE_CALLS, companionProfile } from '../src/memory/companion-profile';

registerHooks({ load: (url, context, next) => url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context) });
const { UserProfilePanel } = await import('../src/memory/UserProfilePanel');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const golden = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/wiring-golden.json'), 'utf8')) as { handlers: { controlOnly: string[]; eitherWindow: string[] } };

type Handler = (event: unknown, ...args: unknown[]) => unknown;
/** The real guard, the two windows and a third one, and the two nickname registrations as the wiring writes them. */
function host() {
  const handlers = new Map<string, Handler>();
  const ipcMain = { handle: (channel: string, handler: Handler) => { handlers.set(channel, handler); } };
  const source = fs.readFileSync(path.join(ROOT, 'electron/wiring/ipc-wiring.ts'), 'utf8');
  const module = { exports: {} as Record<string, any> };
  const local = createRequire(path.join(ROOT, 'electron/wiring/ipc-wiring.ts'));
  new Function('module', 'exports', 'require', transformSync(source, { loader: 'ts', format: 'cjs', target: 'es2022' }).code)(
    module, module.exports, (name: string) => name === 'electron' ? { ipcMain } : name === './parts-wiring' ? { PartOffError: Error, partRunner: () => null } : local(name));
  const window = (id: number) => ({ webContents: { id, mainFrame: { id } } });
  const controls = window(1), companionWindow = window(2), stranger = window(3);
  module.exports.wireIpc({ windows: () => [controls, companionWindow], controls: () => controls });

  let shown = 'page-a';
  const names: string[] = ['小艾'], steps: string[] = [];
  const env = {
    host: module.exports.host, scopedHost: module.exports.scopedHost,
    assertShownPage: (page: unknown) => { if (page !== shown) throw Error('用户画像已变化，请重新读取后再操作。'); },
    companion: { mood: { get: () => ({ characterId: 'c1' }) }, relationship: {
      ensure: async () => {}, herNicknames: () => [...names],
      addHerNickname: async (_who: string, value: string) => { if (!/^[\p{L}\p{N}]{1,8}$/u.test(value)) return 'invalid'; names.push(value); return 'saved'; },
      removeHerNickname: async (_who: string, value: string) => { steps.push('removed'); names.splice(names.indexOf(value), 1); return value; },
    } },
    broadcast: (channel: string) => { steps.push(channel); },
    recycleSingle: async (take: () => unknown, remove: () => Promise<unknown>) => { take(); return remove(); },
    takeHerNickname: (_stores: unknown, _who: string, value: string) => { steps.push(`bin:${value}`); }, recycleStores: () => ({}),
  };
  for (const method of ['addHerNickname', 'removeHerNickname']) {
    const code = ts.transpileModule(wiringRegistration(method), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
    new Function(...Object.keys(env), code)(...Object.values(env));
  }
  const call = async (method: string, from: { webContents: { id: number; mainFrame: object } }, args: unknown[], frame: object = from.webContents.mainFrame) =>
    handlers.get(`desk:${method}`)!({ sender: from.webContents, senderFrame: frame }, ...args);
  return { call, names, steps, controls, companionWindow, stranger, switchPage: (page: string) => { shown = page; } };
}

test('the companion window may add and remove what you call her; a removed name goes into the recycle bin first; the other window is told', async () => {
  const h = host();
  assert.deepEqual(await h.call('addHerNickname', h.companionWindow, ['菲菲', 'page-a']), ['小艾', '菲菲']);
  assert.ok(h.steps.includes('desk:memory-changed'));
  h.steps.length = 0;
  assert.deepEqual(await h.call('removeHerNickname', h.companionWindow, ['小艾', 'page-a']), ['菲菲']);
  assert.deepEqual(h.steps, ['bin:小艾', 'removed']);
  assert.deepEqual(await h.call('addHerNickname', h.controls, ['桃桃', 'page-a']), ['菲菲', '桃桃'], 'the control window as before');
});

test('refused, and nothing changes: another window, a frame inside the companion window, a late request for another character, words that are no name', async () => {
  const h = host();
  for (const [method, value] of [['addHerNickname', '网页名'], ['removeHerNickname', '小艾']] as const) {
    await assert.rejects(h.call(method, h.stranger, [value, 'page-a']), /请求来源未授权/, `${method}: another window`);
    await assert.rejects(h.call(method, h.companionWindow, [value, 'page-a'], { id: 99 }), /请求来源未授权/, `${method}: web content in a frame`);
    await assert.rejects(h.call(method, h.companionWindow, [value, 'page-before']), /用户画像已变化/, `${method}: late`);
  }
  await assert.rejects(h.call('addHerNickname', h.companionWindow, ['一二三四五六七八九', 'page-a']), /1 到 8 个字/);
  assert.deepEqual(h.names, ['小艾']);
  assert.deepEqual(h.steps, []);
});

// ---- the page in the companion window ----
class El {
  children: El[] = []; className = ''; textContent = ''; value = ''; disabled = false; hidden = false; checked = false; type = ''; rows = 0; maxLength = 0; id = '';
  style: Record<string, string> = {}; dataset: Record<string, string> = {}; attrs: Record<string, string> = {}; onclick?: () => void; oninput?: () => void; onchange?: () => void;
  constructor(readonly tagName: string, readonly ownerDocument: any = null) {}
  append(...nodes: (El | string)[]) { this.children.push(...nodes.filter((node): node is El => typeof node !== 'string')); }
  replaceChildren(...nodes: El[]) { this.children = nodes; }
  setAttribute(key: string, value: string) { this.attrs[key] = value; } addEventListener() {} removeEventListener() {} focus() {}
  contains(node: unknown): boolean { return this.all().includes(node as El); }
  all(): El[] { return [this, ...this.children.flatMap(child => child.all())]; }
}
const turn = () => new Promise<void>(resolve => setImmediate(resolve));

async function companionPage(refuse: Record<string, string> = {}) {
  const doc: any = { activeElement: null }; doc.createElement = (tag: string) => new El(tag.toUpperCase(), doc);
  const requests = new Set<string>(), opened: unknown[][] = [], errors: string[] = [];
  const names = ['小艾'];
  let changed = () => {};
  const view = { scopeId: 'a', generation: 1, revision: 0, enabled: true,
    entries: [{ id: 'e', text: '爱喝茶', kind: 'fact', source: { quote: '我爱喝茶' } }], diary: [{ date: '2026-11-01', text: '日记', writtenAt: 1 }],
    reviews: [{ kind: 'week', key: '2026-11-02', text: '回顾', writtenAt: 1 }], upcoming: [{ id: 'u', what: '面试', said: '明天', dueAt: 0, state: 'waiting' }] };
  const answers: Record<string, (...args: any[]) => unknown> = {
    getUserProfile: () => view, getRelationshipNickname: () => '阿泽', getNicknameTable: () => ({ herName: '小桃', herNicknames: [...names], userNickname: '阿泽' }),
    addHerNickname: (name: string) => { names.push(name); return [...names]; }, removeHerNickname: (name: string) => { names.splice(names.indexOf(name), 1); return [...names]; },
    getTextMemorials: () => ({ scopeId: 'a', generation: 1, revision: 0, entries: [{ id: 'm', text: '一句话', purpose: '纪念' }] }),
    getCharacterArchive: () => ({ milestone: null }), herAlarms: () => ({ on: false, items: [] }), herNotePage: () => ({ scopeId: 'a', note: null, maxChars: 9 }),
  };
  const all = [...golden.handlers.controlOnly, ...golden.handlers.eitherWindow];
  const desktop: Record<string, any> = {};
  for (const method of all) desktop[method] = async (...args: unknown[]) => {
    requests.add(method);
    if (refuse[method]) throw Error(`Error invoking remote method 'desk:${method}': Error: ${refuse[method]}`);
    return answers[method] ? answers[method](...args) : view;
  };
  desktop.openControls = async (...args: unknown[]) => { requests.add('openControls'); opened.push(args); };
  desktop.onUserProfileChanged = () => () => {}; desktop.onTextMemorialsChanged = () => () => {};
  desktop.onMemoryChanged = (callback: () => void) => { changed = callback; return () => {}; };
  const companion = companionProfile(desktop as any, doc);
  const root = new El('SECTION', doc); root.hidden = true;
  const panel = new UserProfilePanel(root as unknown as HTMLElement, new El('BUTTON', doc) as unknown as HTMLButtonElement, companion.api as any, message => { errors.push(message); });
  const { TextMemorialPanel } = await import('../src/memory/TextMemorialPanel');
  panel.setMemorials(new TextMemorialPanel(companion.api as any, () => panel.refreshMemorials()));
  panel.setElsewhere(companion.elsewhere as unknown as HTMLElement);
  await turn(); panel.open(); await turn();
  const buttons = () => root.all().filter(node => node.tagName === 'BUTTON');
  const press = async (text: string) => { const found = buttons().find(node => node.textContent === text && !node.disabled); assert.ok(found, text); found.onclick!(); await turn(); };
  const box = () => root.all().find(node => node.attrs['aria-label'] === '加一个称呼（1 到 8 个字）')!;
  const add = async (name: string) => { box().value = name; box().oninput!(); await press('加上'); };
  const pressName = async () => { root.all().find(node => node.className === 'nickname-table-list')!.all().find(node => node.textContent === '删除')!.onclick!(); await turn(); };
  const words = () => root.all().map(node => node.textContent).join('|');
  return { doc, root, panel, requests, opened, errors, names, buttons, press, add, pressName, box, words, changed: () => changed() };
}

test('every request the companion window\'s profile page makes, button by button, is one its window may make', async () => {
  const page = await companionPage();
  const pressed = new Set<string>();
  // Press every button, and the ones each press brings up (确认删除 and the like), until none is new.
  for (let round = 0; round < 80; round++) {
    const next = page.buttons().find(node => !node.disabled && node.textContent !== '关闭' && !pressed.has(node.textContent));
    if (!next) break;
    pressed.add(next.textContent);
    if (next.textContent === '加上') { await page.add('菲菲'); continue; }
    next.onclick!(); await turn();
  }
  // 删除 is also a profile entry's word: the names' own button, by its list.
  await page.pressName();
  const check = page.root.all().find(node => node.tagName === 'INPUT' && node.type === 'checkbox')!;
  check.onchange!(); await turn();
  for (const needed of ['addHerNickname', 'removeHerNickname', 'deleteUserProfile', 'deleteUserDiary', 'editTextMemorial', 'openControls', 'setUserProfileEnabled'])
    assert.ok(page.requests.has(needed), `the walk reached ${needed}: ${[...page.requests]}`);
  const refused = [...page.requests].filter(method => !golden.handlers.eitherWindow.includes(method));
  assert.deepEqual(refused, [], 'drawn there, refused by the host');
  assert.ok(!page.words().includes('正在读取'), 'no section left waiting for an answer it may not have');
});

test('what the control window keeps is not opened for the companion window: it is pointed to, not drawn', async () => {
  for (const call of CONTROL_ONLY_PROFILE_CALLS) assert.ok(golden.handlers.controlOnly.includes(call), `${call} stays control-window only`);
  const page = await companionPage();
  assert.ok(!page.words().includes('让她自己留心（闹钟）她现在'));
  await page.press('去看「她眼中的你」'); await page.press('去看闹钟');
  assert.deepEqual(page.opened, [['user-profile', { anchor: 'user-profile-her-note' }], ['user-profile', { anchor: 'user-profile-her-alarms' }]]);
});

test('the request for an item reaches the host with the item (the preload passes it on)', async () => {
  const line = fs.readFileSync(path.join(ROOT, 'electron/safety/preload.ts'), 'utf8').split('\n').find(row => row.trim().startsWith('openControls:'))!;
  const sent: unknown[][] = [];
  const code = transformSync(`const api = {${line}\n}; return api;`, { loader: 'ts' }).code;
  const api = new Function('invoke', code)((...args: unknown[]) => { sent.push(args); });
  api.openControls('user-profile', { anchor: 'x' }); api.openControls('user-profile'); api.openControls();
  assert.deepEqual(sent, [['openControls', 'user-profile', { anchor: 'x' }], ['openControls', 'user-profile'], ['openControls']]); // the host takes a page and, I-173, the item to scroll to
});

test('the control window opens the profile page for a named item, waits for it, and does nothing for any other name', async () => {
  let clicks = 0, open = false, looks = 0;
  const item = { getClientRects: () => [1], getBoundingClientRect: () => ({ top: 40 }) };
  const doc = { getElementById: (id: string) => id === 'user-profile-toggle'
    ? { getAttribute: () => String(open), click: () => { clicks += 1; open = true; } }
    : open && ++looks > 2 ? item : null } as unknown as Document;
  const wait = async () => {};
  await revealProfileItem('bailian-key', doc, 20, wait); await revealProfileItem(undefined, doc, 20, wait);
  assert.equal(clicks, 0, 'another name opens nothing');
  await revealProfileItem('user-profile-her-alarms', doc, 20, wait);
  assert.equal(clicks, 1); assert.equal(looks, 4, 'two looks before it is drawn, then two at the same place');
  await revealProfileItem('user-profile-her-note', doc, 20, wait);
  assert.equal(clicks, 1, 'an open page is not closed again');
});

test('a refused button says so on the page, in plain words (the companion window shows no failure notices)', async () => {
  const page = await companionPage({ addHerNickname: '请求来源未授权。', removeHerNickname: '用户画像已变化，请重新读取后再操作。', deleteUserDiary: 'EPERM: operation not permitted' });
  await page.add('菲菲');
  assert.ok(page.words().includes('这个窗口做不了这一步，请到控制窗口里操作。'), page.words());
  assert.ok(!page.words().includes('invoking'));
  await page.press('删除'); // the first 删除 on the page is the profile entry's: ask, then cancel
  await page.press('取消');
  await page.pressName();
  assert.ok(page.words().includes('用户画像已变化，请重新读取后再操作。'));
  await page.press('删除这天的日记'); await page.press('确认删除这天的日记');
  const status = page.root.all().find(node => node.className === 'user-profile-status')!;
  assert.equal(status.textContent, '操作没有完成，请查看详情后重试。', 'a system error is not shown as it came');
  assert.equal(refusalSentence(Error('读不到 C:\\某处\\文件')), '操作没有完成，请查看详情后重试。');
});

test('a name added in the other window shows here, also while the caret is in the box, and the box keeps what is typed', async () => {
  const page = await companionPage();
  const input = page.box(); input.value = '半'; input.oninput!();
  (input as any).type = 'text'; page.doc.activeElement = input;
  page.names.push('对面加的'); page.changed(); await turn();
  assert.ok(page.words().includes('对面加的'));
  assert.equal(page.box(), input, 'the same box: the caret is not taken away');
  assert.equal(input.value, '半');
});

// Review 2026-12-24.
test('English: a host sentence with no English is not shown in Chinese on an English page; one that has it is', () => {
  setUiLanguage('en');
  try {
    assert.equal(refusalSentence(Error('这是一句还没有英文的话。')), 'The action did not finish. View details and try again.');
    assert.equal(refusalSentence(Error('用户画像暂时不可用。')), 'The action did not finish. View details and try again.');
    assert.equal(refusalSentence(Error('称呼需要是 1 到 8 个字的普通文字。')), 'A name needs to be 1 to 8 characters of ordinary text.');
  } finally { setUiLanguage('zh-CN'); }
});

test('the page opened again does not still say why a button did nothing last time', async () => {
  const page = await companionPage({ addHerNickname: '称呼需要是 1 到 8 个字的普通文字。', deleteUserDiary: '用户画像已变化，请重新读取后再操作。' });
  await page.add('菲菲');
  await page.press('删除这天的日记'); await page.press('确认删除这天的日记');
  assert.ok(page.words().includes('称呼需要是') && page.words().includes('用户画像已变化'));
  page.panel.close(); page.panel.open(); await turn();
  assert.ok(!page.words().includes('称呼需要是'), 'the line beside the names');
  assert.ok(!page.words().includes('用户画像已变化'), 'the line at the foot of the page');
});

test('a read of the names from before a change does not bring a deleted one back on the page (review c632)', async () => {
  const { NicknameTableSection } = await import('../src/memory/NicknameTableSection');
  const doc: any = { createElement: (tag: string) => new El(tag.toUpperCase(), doc) }, answers: ((view: object) => void)[] = [];
  let names = ['小艾', '桃桃'];
  const table = () => ({ herName: '小桃', herNicknames: [...names], userNickname: null });
  const section = new NicknameTableSection(doc, { getNicknameTable: () => new Promise(resolve => { answers.push(resolve as (view: object) => void); }),
    addHerNickname: async () => [...names], removeHerNickname: async (name: string) => { names = names.filter(item => item !== name); return [...names]; } } as never, () => {});
  const listed = () => (section.element as unknown as El).all().some(node => node.textContent === '桃桃');
  section.follow('page-a');
  const first = section.read(); answers[0](table()); await first;
  assert.ok(listed());
  const early = section.read(), before = table(); // under way: the other window said the names changed
  (section.element as unknown as El).all().find(node => node.tagName === 'LI' && node.children.some(child => child.textContent === '桃桃'))!.children.at(-1)!.onclick!();
  await turn();
  assert.equal(listed(), false, 'deleted');
  answers[1](before); await early;
  assert.equal(listed(), false, 'the earlier answer is not newer than the deletion');
  const later = section.read(); names.push('桃桃'); answers[2](table()); await later;
  assert.equal(listed(), true, 'a read after it counts again');
});
