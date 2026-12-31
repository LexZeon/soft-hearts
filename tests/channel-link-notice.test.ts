// 2026-12-21 (docs/claude/2026-12-21-connector-follow.md): when the user's own agent still starts another version, or the link failed, the
// control window says so at the top in one plain sentence with one button; what is not the user's to fix, or is somebody else's entry, does
// not nag. shared/safety/channel-link-attention.ts (when, words) and src/safety/ChannelLinkNotice.ts (the banner).
import test from 'node:test';
import assert from 'node:assert/strict';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { SLOT_AGENTS } from '../shared/foundation/edition.mjs';
import type { AgentChannelView, AgentClaudeCodeLink } from '../shared/safety/agent-channel';
import { channelLinkAttention } from '../shared/safety/channel-link-attention';
import { ChannelLinkNotice, LINK_DONE_MS } from '../src/safety/ChannelLinkNotice';
import { manualClock } from './helpers/manual-clock';

class Element {
  children: Element[] = []; className = ''; textContent = ''; disabled = false; hidden = false; type = ''; dataset: Record<string, string> = {}; attributes = new Map<string, string>();
  onclick: (() => void) | null = null;
  private classes = new Set<string>();
  classList = { add: (name: string) => this.classes.add(name), remove: (name: string) => this.classes.delete(name), contains: (name: string) => this.classes.has(name) };
  constructor(readonly tagName: string) {}
  append(...children: Element[]) { this.children.push(...children); }
  replaceChildren(...children: Element[]) { this.children = [...children]; }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  set innerHTML(_value: string) { throw new Error('the banner never writes markup'); }
}
const shown = (root: Element): string[] => root.hidden ? [] : root.children.length ? root.children.flatMap(shown) : root.textContent ? [root.textContent] : [];
const find = (root: Element, name: string): Element => [root, ...root.children.flatMap(child => [child, ...child.children])].find(node => node.dataset.channelLink === name)!;
const flush = () => new Promise(resolve => setImmediate(resolve));
(globalThis as any).document = { createElement: (tag: string) => new Element(tag) };
setUiLanguage('zh-CN');

const PROGRAM = SLOT_AGENTS.channel.program;
const view = (link: Partial<AgentClaudeCodeLink>, enabled = true): AgentChannelView => ({ enabled, listening: true, connections: 0, lastAction: null,
  interconnect: { enabled, explicit: false, recycleDays: 7, recycleBin: [], claudeCode: { state: 'linked', name: 'x', message: 'C:\\Users\\someone\\private', ...link } } });
const OTHER = view({ state: 'stale', ownOtherVersion: true });

test('when it needs the user: our own entry on another version, a failure, an entry that could not be read; nothing else', () => {
  assert.equal(channelLinkAttention(OTHER), 'other-version');
  assert.equal(channelLinkAttention(view({ state: 'failed' })), 'failed');
  assert.equal(channelLinkAttention(view({ state: 'unverified', unreadable: { why: 'wrapped', rows: 1, headerRepeated: false } })), 'unread');
  assert.equal(channelLinkAttention(view({ state: 'stale' })), null, 'somebody else\'s entry: no button that invites replacing it');
  assert.equal(channelLinkAttention(view({ state: 'unverified', unreadable: { why: 'not-app-line', rows: 1, headerRepeated: false } })), null, 'the user\'s own wrapper');
  for (const state of ['idle', 'checking', 'linked', 'registered', 'updated', 'removed', 'missing', 'skipped'] as const) assert.equal(channelLinkAttention(view({ state })), null, state);
  assert.equal(channelLinkAttention(view({ state: 'failed', registers: 'install' })), null, 'the app cannot write there');
  assert.equal(channelLinkAttention(view({ state: 'failed' }, false)), null, '三方互通 is off'); assert.equal(channelLinkAttention(null), null);
});

function mount(first: AgentChannelView, relink: () => Promise<AgentChannelView>) {
  const root = new Element('section'), clock = manualClock(), errors: string[] = [];
  let push!: (value: AgentChannelView) => void;
  const notice = new ChannelLinkNotice(root as never, { get: async () => first, changed: callback => { push = callback; return () => {}; }, relink, error: message => errors.push(message), timers: clock.timers });
  return { root, clock, errors, notice, push: (value: AgentChannelView) => push(value) };
}

test('one sentence and the button; the click asks the host once, stays put while it runs, says it is done, then goes away', async () => {
  let answer!: (value: AgentChannelView) => void, clicks = 0;
  const { root, clock, push } = mount(OTHER, () => { clicks++; return new Promise(resolve => { answer = resolve; }); });
  await flush();
  assert.deepEqual(shown(root), ['需要处理', `你的 ${PROGRAM} 连着的不是现在这个版本的 soft hearts，点一下就改过来。`, '重新接上', '先不管']);
  assert.equal(root.attributes.get('role'), 'status');
  find(root, 'relink').onclick!(); find(root, 'relink').onclick!();
  assert.equal(clicks, 1); assert.equal(find(root, 'relink').disabled, true);
  push(view({ state: 'checking' }));
  assert.equal(root.hidden, false, 'the host\'s 「正在检查」 does not make it blink');
  answer(view({ state: 'updated' })); await flush();
  assert.deepEqual(shown(root), [`接好了，新开的 ${PROGRAM} 会话里就能用。`]); assert.ok(root.classList.contains('recovered'));
  push(view({ state: 'updated' })); assert.equal(root.hidden, false, 'the same news again does not cut it short');
  clock.advance(LINK_DONE_MS); assert.equal(root.hidden, true); assert.ok(!root.classList.contains('recovered'));
});

test('a click that did not help says so and can be tried again; a call that threw is reported; none of the agent\'s own text is shown', async () => {
  const answers = [async () => view({ state: 'failed' }), async () => { throw new Error('请先打开“三方互通”。'); }];
  const { root, errors } = mount(view({ state: 'failed' }), () => answers.shift()!());
  await flush();
  find(root, 'relink').onclick!(); await flush();
  assert.ok(shown(root).includes('还是没成，原因写在设置的「内部通道」那一块。')); assert.equal(find(root, 'relink').disabled, false);
  assert.ok(!shown(root).join().includes('private'));
  find(root, 'relink').onclick!(); await flush();
  assert.deepEqual(errors, ['请先打开“三方互通”。']); assert.equal(find(root, 'relink').textContent, '重新接上'); assert.equal(find(root, 'relink').disabled, false);
});

// Found in review (2026-12-21): "nothing to remind about" was read as "it worked", so these three said 「接好了」 with the old entry untouched.
const STILL = '还是没成，原因写在设置的「内部通道」那一块。';
test('after a click, only a link that works is called done: no agent found, somebody else\'s entry in the way, and a link that never ran say it did not work and keep the button', async () => {
  for (const state of ['missing', 'stale', 'unverified', 'removed', 'skipped', 'idle'] as const) {
    const answer = view({ state, ...(state === 'unverified' ? { unreadable: { why: 'not-app-line' as const, rows: 1, headerRepeated: false } } : {}) });
    const { root, clock, push } = mount(OTHER, async () => answer);
    await flush(); find(root, 'relink').onclick!(); await flush();
    const said = shown(root);
    assert.ok(!said.join().includes('接好了') && !root.classList.contains('recovered'), `${state}: ${said.join(' | ')}`);
    assert.deepEqual(said, ['需要处理', `你的 ${PROGRAM} 连着的不是现在这个版本的 soft hearts，点一下就改过来。`, STILL, '重新接上', '先不管'], state);
    assert.equal(find(root, 'relink').disabled, false, state);
    // The host sends the same view again whenever an agent connects or does something: the answer to the click stays.
    push(answer); clock.advance(LINK_DONE_MS); assert.deepEqual(shown(root), said, `${state}: the same news again`);
    push(view({ state: 'linked' })); assert.equal(root.hidden, true, `${state}: it works now`);
  }
  for (const state of ['linked', 'registered', 'updated'] as const) {
    const { root } = mount(OTHER, async () => view({ state })); await flush(); find(root, 'relink').onclick!(); await flush();
    assert.deepEqual(shown(root), [`接好了，新开的 ${PROGRAM} 会话里就能用。`], state);
  }
});

test('三方互通 turned off while the click runs: the banner just goes, whatever the link says; another check still running gives its own answer', async () => {
  for (const link of [{ state: 'idle' }, { state: 'updated' }] as const) {
    const { root } = mount(OTHER, async () => view(link, false)); await flush(); find(root, 'relink').onclick!(); await flush();
    assert.deepEqual(shown(root), [], link.state); assert.ok(!root.classList.contains('recovered'));
  }
  const { root, push } = mount(OTHER, async () => view({ state: 'checking' })); await flush(); find(root, 'relink').onclick!(); await flush();
  assert.deepEqual(shown(root), []); push(view({ state: 'failed' })); assert.equal(root.hidden, false);
});

test('a click that did not help, then 「先不管」: the same news does not bring it back; a second click that works says so', async () => {
  const answers = [view({ state: 'missing' }), view({ state: 'missing' }), view({ state: 'updated' })];
  const { root, push } = mount(OTHER, async () => answers.shift()!);
  await flush(); find(root, 'relink').onclick!(); await flush(); find(root, 'later').onclick!();
  push(view({ state: 'missing' })); push(OTHER); assert.equal(root.hidden, true);
  push(view({ state: 'failed' })); assert.equal(root.hidden, false); assert.ok(!shown(root).includes(STILL), 'a new kind, not an answer to the click');
  find(root, 'relink').onclick!(); await flush(); assert.ok(shown(root).includes(STILL));
  find(root, 'relink').onclick!(); await flush(); assert.deepEqual(shown(root), [`接好了，新开的 ${PROGRAM} 会话里就能用。`]);
});

test('「先不管」 hides this kind until the window opens again; a different one still shows; nothing to do shows nothing', async () => {
  const { root, push } = mount(OTHER, async () => OTHER);
  await flush();
  find(root, 'later').onclick!(); assert.equal(root.hidden, true);
  push(OTHER); assert.equal(root.hidden, true);
  push(view({ state: 'failed' })); assert.equal(root.hidden, false);
  push(view({ state: 'linked' })); assert.equal(root.hidden, true);
  const quiet = mount(view({ state: 'linked' }), async () => OTHER); await flush(); assert.equal(quiet.root.hidden, true);
});

test('English: the same banner from the catalog', async () => {
  setUiLanguage('en');
  try {
    for (const first of [OTHER, view({ state: 'failed' }), view({ state: 'unverified' })]) {
      const { root } = mount(first, async () => first); await flush();
      find(root, 'relink').onclick!(); await flush();
      assert.ok(!/[一-鿿]/u.test(shown(root).join('')), shown(root).join(' | '));
    }
  } finally { setUiLanguage('zh-CN'); }
});
