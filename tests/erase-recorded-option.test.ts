// The profile page while 「允许记录」 is off (docs/claude/2026-12-25-off-is-not-delete.md): it says that what was noted is kept and not read, never that there
// is none; 「把已经记下的也删掉」 stands beside the switch, does nothing until it was explained and confirmed, and is only in the control window. The real page and
// the real sentences in both languages. Made-up data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ load: (url, context, next) => url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context) });
const { UserProfilePanel } = await import('../src/memory/UserProfilePanel');
const { companionProfile } = await import('../src/memory/companion-profile');
const { movingMemoryStatus } = await import('../src/memory/MovingMemoryPanel');
const { CharacterArchivePanel } = await import('../src/cards/CharacterArchive');
const { registerUiMessages, setUiLanguage } = await import('../shared/foundation/ui-language');
const { ENGLISH_SETTINGS_UI_COPY } = await import('../shared/foundation/ui-copy.settings.en');
const moving = await import('../shared/foundation/ui-copy.moving-memory.en');
const { CAPABILITIES } = await import('../shared/settings/capabilities');

class El {
  children: El[] = []; className = ''; textContent = ''; value = ''; disabled = false; hidden = false; checked = false; type = ''; id = ''; rows = 0; maxLength = 0; placeholder = '';
  style: Record<string, string> = {}; dataset: Record<string, string> = {}; onclick?: () => void; oninput?: () => void; onchange?: () => void;
  constructor(readonly tag: string, readonly ownerDocument: unknown = null) {}
  append(...nodes: (El | string)[]) { this.children.push(...nodes.filter((node): node is El => typeof node !== 'string')); }
  replaceChildren(...nodes: El[]) { this.children = nodes; }
  setAttribute() {} addEventListener() {} removeEventListener() {} focus() {}
  all(): El[] { return [this, ...this.children.flatMap(child => child.all())]; }
}
const doc = { createElement: (tag: string) => new El(tag, doc) } as unknown as Document;
const turn = () => new Promise<void>(resolve => setImmediate(resolve));
const view = (scopeId: string, enabled: boolean, generation = 1) => ({ scopeId, generation, revision: 0, enabled, entries: [], diary: [], upcoming: [], reviews: [] });
const OPTION = '把已经记下的也删掉', SURE = '确认，全部删掉', KEEP = '不删，留着';

async function page(t: { after(run: () => void): void }, options: { enabled?: boolean; erase?: (request: unknown) => Promise<{ left: number }>; small?: boolean } = {}) {
  const asked: unknown[] = [], errors: string[] = []; let event!: (value: unknown) => void;
  const desktop = { getUserProfile: async () => view('a', options.enabled === true), onUserProfileChanged: (fn: (value: unknown) => void) => { event = fn; return () => {}; },
    editUserReview: async () => { throw Error('unused'); }, deleteUserReview: async () => { throw Error('unused'); }, openControls: async () => {},
    setUserProfileEnabled: async (request: { enabled: boolean }) => view('a', request.enabled, 5),
    eraseRecorded: (request: unknown) => { asked.push(request); return (options.erase ?? (async () => ({ left: 0 })))(request); } };
  const root = new El('section', doc); root.hidden = true;
  const panel = new UserProfilePanel(root as unknown as HTMLElement, new El('button', doc) as unknown as HTMLButtonElement,
    (options.small ? companionProfile(desktop, doc).api : desktop) as unknown as ConstructorParameters<typeof UserProfilePanel>[2], message => { errors.push(message); });
  t.after(() => panel.dispose());
  await turn(); panel.open(); await turn();
  const button = (text: string) => root.all().find(node => node.tag === 'button' && node.textContent === text) ?? null;
  return { root, panel, asked, errors, button, event: (value: unknown) => event(value), words: () => root.all().map(node => node.textContent).join('|'),
    press: async (text: string) => { const found = button(text); assert.ok(found && !found.disabled, text); found.onclick!(); await turn(); } };
}

test('off: the page says everything is kept and not read, and never that there is none; on: nothing of this is there', async t => {
  const off = await page(t);
  assert.match(off.words(), /关掉它不会删掉记过的：她不看、不用，也不记新的；没删过的，再打开就回来/u);
  assert.match(off.words(), /「允许记录」关着，先不显示。关掉它不删东西，没删过的打开就能看。/u); assert.doesNotMatch(off.words(), /她还没有记下什么/u);
  assert.doesNotMatch(off.words(), /全部删除|还不会主动问起/u);
  const on = await page(t, { enabled: true });
  assert.equal(on.button(OPTION), null); assert.doesNotMatch(on.words(), /先不显示/u);
});

test('turning it off asks nothing about deleting and deletes nothing; the option is there and not chosen', async t => {
  const p = await page(t, { enabled: true });
  const box = p.root.all().find(node => node.type === 'checkbox')!; box.checked = false; box.onchange!(); await turn();
  assert.ok(p.button(OPTION)); assert.equal(p.button(SURE), null); assert.deepEqual(p.asked, []);
});

test('the first click only says what goes, that it is every character\'s and cannot come back; the second deletes; leaving the page or another character forgets the question', async t => {
  const p = await page(t);
  await p.press(OPTION);
  for (const said of [/她记得的事/u, /她眼中的你/u, /最打动她的一件事/u, /猜拳和喂食/u, /拉过的钩和你们常做的动作/u, /声纹/u, /所有角色的都会删/u, /找不回来/u, /日记、回顾和聊天不在里面/u]) assert.match(p.words(), said);
  assert.deepEqual(p.asked, [], 'nothing yet');
  await p.press(KEEP); assert.equal(p.button(SURE), null); assert.deepEqual(p.asked, []);
  await p.press(OPTION); p.panel.close(); p.panel.open(); await turn(); assert.equal(p.button(SURE), null, 'closed: asked again from the start');
  await p.press(OPTION); p.event(null); p.event(view('b', false, 2)); await turn(); assert.equal(p.button(SURE), null, 'another character');
  await p.press(OPTION); p.event(view('b', false, 3)); await turn();
  await p.press(SURE); assert.deepEqual(p.asked, [{ scopeId: 'b', generation: 3, revision: 0 }], 'the page as it is now');
  assert.match(p.words(), /已经删掉了。/u); assert.equal(p.button(SURE), null);
});

test('what could not go yet is said; a refusal is said and nothing claims it went; a second press meanwhile does nothing', async t => {
  assert.match(await (async () => { const p = await page(t, { erase: async () => ({ left: 2 }) }); await p.press(OPTION); await p.press(SURE); return p.words(); })(), /还没删掉；下次打开应用时会接着删/u);
  let refuse!: (problem: Error) => void;
  const p = await page(t, { erase: () => new Promise((_, reject) => { refuse = reject; }) });
  await p.press(OPTION); await p.press(SURE); assert.equal(p.button(SURE)?.disabled, true);
  refuse(Error('有一部分没有打开，什么都没删。')); await turn();
  assert.doesNotMatch(p.words(), /已经删掉了/u); assert.equal(p.errors.length, 1); assert.equal(p.button(SURE)?.disabled, false);
});

test('the companion window has no such button: it says where it is', async t => {
  const p = await page(t, { small: true });
  assert.equal(p.button(OPTION), null); assert.match(p.words(), /到控制窗口的「画像与称呼」里点/u);
});

test('in English every sentence of it is English', async t => {
  registerUiMessages({ en: ENGLISH_SETTINGS_UI_COPY, 'zh-CN': {} }); registerUiMessages({ en: Object.values(moving)[0] as Record<string, string>, 'zh-CN': {} }); setUiLanguage('en'); t.after(() => setUiLanguage('zh-CN'));
  const p = await page(t); await p.press('Also delete what was noted');
  assert.match(p.words(), /covers every character and cannot be brought back/u);
  const chinese = p.words().split('|').filter(text => /[\u4e00-\u9fff]/u.test(text)); assert.deepEqual(chinese, []);
  assert.match(movingMemoryStatus({ active: true, recordingOff: true, versions: [] }), /Turning it off deletes nothing/u);
});

test('the archive: while it is off her plans are said to be not shown, not to be none, also in a search', async t => {
  const sections = (['diary', 'notes', 'portrait', 'anniversaries', 'plans', 'familiarity', 'milestone', 'object'] as const).map(kind => ({ kind, total: 0, items: [], more: false }));
  const answer = { characterId: 'a', query: '', sections, milestone: null, object: null };
  let plansOff = true; const archive = new CharacterArchivePanel(doc, { api: async () => ({ ...answer, ...(plansOff ? { plansOff: true as const } : {}) }), onError: (message: string) => assert.fail(message) } as never);
  t.after(() => archive.dispose());
  const words = () => (archive.element as unknown as El).all().map(node => node.textContent).join('|');
  await archive.open('a', '小桃');
  assert.match(words(), /「允许记录」关着，先不显示/u); assert.doesNotMatch(words(), /她还没有记下你说过的计划/u);
  plansOff = false; archive.refresh(); await turn(); await turn(); assert.match(words(), /她还没有记下你说过的计划/u);
});

test('the user\'s own Claude cannot press it: it is on the list of what only the user does, and the switch says that off keeps everything', () => {
  const erase = CAPABILITIES.find(item => item.id === 'profile_erase_recorded')!, recording = CAPABILITIES.find(item => item.id === 'profile_recording')!;
  assert.equal(erase.level, 'never'); assert.equal(erase.channel, undefined); assert.ok(erase.controls.includes(`@user-profile-panel 「${OPTION}」`));
  assert.match(JSON.stringify(recording), /关掉不删任何东西/u);
});
