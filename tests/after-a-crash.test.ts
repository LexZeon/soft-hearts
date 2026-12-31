// Coming back after her small window's page ended, and what is said about it (docs/claude/2026-12-22-after-a-crash.md):
// the sentences written for the user are shown in ordinary mode, a reply another window reads goes on, the tray's word follows where she is,
// and one action has one name.
import test from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { ImmersiveNotice } from '../src/stage/ImmersiveNotice';
import { conciseFailure, NOTICE_ACTIONS } from '../src/settings/notice-policy';
import { uiText } from '../src/foundation/ui-language';
import { rendererSource } from './helpers/renderer-source';
import { WIRING_PRELUDE, wiringFunction } from './helpers/wiring-source';
import { whenSeenChanges } from '../electron/stage/see-her';
import { CompletedPrefixProof } from '../electron/voice/completed-prefix-proof';
import { recoverySentence, RECOVERY_STEPS } from '../shared/stage/recovery';
import { CHANNEL_LINK_WORDS } from '../shared/safety/channel-link-attention';
import { ENGLISH_UI_COPY } from '../shared/foundation/ui-copy.en';

class Element {
  textContent = ''; hidden = false; private names = new Set<string>();
  get className() { return [...this.names].join(' '); } set className(value: string) { this.names = new Set(value.split(/\s+/).filter(Boolean)); }
  classList = { contains: (name: string) => this.names.has(name), remove: (name: string) => this.names.delete(name) };
  addEventListener() {} removeEventListener() {} removeAttribute() {} setAttribute() {}
}
const page = () => {
  const nodes = Object.fromEntries(['toast', 'notice-details', 'notice-detail-panel', 'notice-detail-text', 'notice-detail-close'].map(id => [id, new Element()]));
  return { nodes, document: { getElementById: (id: string) => nodes[id] } as unknown as Document, shown: () => nodes.toast.classList.contains('show') ? nodes.toast.textContent : null };
};

/** The window's own `notify` (src/wiring/shell-wiring.ts) over a real notice. */
function notifyInto(notice: ImmersiveNotice): (message: string, error?: boolean) => void {
  const source = rendererSource(), ast = ts.createSourceFile('renderer.ts', source, ts.ScriptTarget.Latest, true);
  const found = ast.statements.filter(node => ts.isFunctionDeclaration(node) && node.name?.text === 'notify');
  assert.equal(found.length, 1);
  const code = ts.transpileModule(found[0].getText(ast).replace(/^export\s+/, ''), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function('immersiveNotice', 'pendingNotice', 'conciseFailure', 'NOTICE_ACTIONS', 'uiText', `${code}\nreturn notify;`)(notice, null, conciseFailure, NOTICE_ACTIONS, uiText);
}

test('in ordinary mode, on both windows, a sentence written for the user is shown; routine diagnostics stay quiet', () => {
  for (const quietOrdinaryFailures of [false, true]) {
    const { document, shown } = page(), notice = new ImmersiveNotice(document, { quietOrdinaryFailures }), notify = notifyInto(notice);
    try {
      for (const sentence of [recoverySentence(['reopened', 'moved']), '没发出去，再试一次。', '本月 Drama 3 额度用完了，先用她自己的乐器声', '由 Claude 操作：让她回来']) {
        notify(sentence);
        assert.equal(shown(), sentence);
        notice.setDeveloperMode(false); // every mood broadcast says the mode again
        assert.equal(shown(), sentence, 'it stays');
      }
      notice.publish('routine provider status');
      assert.equal(shown(), '由 Claude 操作：让她回来', 'publish without an error is for developers');
    } finally { notice.dispose(); }
  }
});

test('a long sentence is shown (cut at the far end), never dropped; only fixed guidance stays in front of a call\'s reason', () => {
  const { document, shown } = page(), notice = new ImmersiveNotice(document);
  try {
    const english = recoverySentence(RECOVERY_STEPS, (source, ...values) => (ENGLISH_UI_COPY[source] ?? source).replace('{0}', values[0] ?? ''));
    assert.ok(english.length > 160, 'longer than a guidance line may be');
    notice.publishSaid(english); assert.equal(shown(), english);
    notice.publishSaid('长'.repeat(5000)); assert.ok(shown()!.length <= 600 && shown()!.endsWith('…'));
    notice.publishSaid('模型已载入'); notice.publishAlongside('通话已挂断'); assert.equal(shown(), '通话已挂断');
    notice.publishAction('怎么修好它'); notice.publishAlongside('通话已挂断'); assert.equal(shown(), '通话已挂断 怎么修好它');
  } finally { notice.dispose(); }
});

test('her small window\'s page ending, renewing or closing does not stop a reply another window reads', () => {
  const stopped: unknown[] = [];
  const code = ts.transpileModule(WIRING_PRELUDE + '\n' + ['petPageGone', 'resetPetBody', 'petWindowClosed'].map(name => wiringFunction(name)).join('\n') // no-pet-ok: the wiring's own names
    + '\nreturn [petPageGone, resetPetBody, petWindowClosed];', { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText; // no-pet-ok: the wiring's own names
  const env = { companion: { mood: { cancelBodyPresentation() {}, invalidate() {} } }, bumpBodyModelGeneration() {}, petWindowDrag: null, petPointerInput: { reset() {} }, stopSystemAudio() {}, // no-pet-ok: the wiring's own names
    cancelCompletedReply: (by: unknown) => stopped.push(by) };
  const steps = new Function(...Object.keys(env), code)(...Object.values(env)) as Array<(win: unknown, owner: string, id: number) => void>;
  for (const step of steps) step({}, 'pet', 7); // no-pet-ok: the existing window kind value
  assert.deepEqual(stopped, [], 'what that page itself was reading is dropped by its owner id (dropWindowSpeech)');
});

test('the tray is worded again when what can be seen changes without a show or a hide', () => {
  let seen = true, worded = 0;
  const moved = whenSeenChanges(() => seen, () => { worded++; });
  moved(); const first = worded;
  moved(); moved(); assert.equal(worded, first, 'a drag does not rebuild the menu at every step');
  seen = false; moved(); assert.equal(worded, first + 1, 'she is off every display now');
  seen = true; moved(); assert.equal(worded, first + 2);
  // Hidden, a display changes, shown again, and only then off every display: the show has to be known here too.
  seen = false; moved('always'); moved(); seen = true; moved('always'); const shown = worded;
  seen = false; moved(); assert.equal(worded, shown + 1, 'the last change is not swallowed');
});

test('one action has one name, in both languages, and copying is not duplicating', () => {
  for (const { button } of Object.values(CHANNEL_LINK_WORDS)) assert.equal(button, '重新接上');
  const named = Object.entries(ENGLISH_UI_COPY).filter(([key]) => key.includes('点「重新接上」'));
  assert.ok(named.length > 5);
  for (const [, english] of named) assert.ok(english.includes(`“${ENGLISH_UI_COPY['重新接上']}”`), english);
  assert.equal(ENGLISH_UI_COPY['复制这段'], 'Copy');
  assert.match(fs.readFileSync(new URL('../src/safety/AgentChannelPanel.ts', import.meta.url), 'utf8'), /registerUiMessages\(\{ 'zh-CN': \{ '复制这段': '复制' \} \}\)/, 'the Chinese button still reads 「复制」');
  assert.equal(ENGLISH_UI_COPY['复制'], 'Duplicate', 'the character card\'s button');
});

test('her page dies between two sentences: the next one waits for no bubble, and the page that comes back is not asked for the old one', { timeout: 60_000 }, async () => {
  let dead = false, died = false, text = '第一句。';
  const proof = new CompletedPrefixProof({ snapshot: () => ({ text: dead ? '' : text, revision: 1, ownerCurrent: true, ready: !dead && !!text }),
    current: () => false, waitExact: async () => false, following: () => dead ? '' : text, lost: () => dead || died });
  const wait = () => { const stop = new AbortController(); const taken: string[] = [];
    return { taken, stop, done: proof.wait('第一句。第二句。', 4, stop.signal, 60_000, candidate => { taken.push(candidate); return true; }) }; };
  const pending = wait(); // the bubble holds the first sentence, not yet painted
  dead = died = true; proof.changed();
  assert.equal(await pending.done, true); assert.deepEqual(pending.taken, ['第一句。第二句。']);
  dead = false; text = ''; // the new page: no bubble for a finished reply
  assert.equal(await wait().done, true);
});
