import { CapabilityPreviewRelay } from '../electron/stage/model-capability-host';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ExpressionPreviewButtons, bindPreviewCardButtons } from '../src/stage/ExpressionPreviewButtons';
import { ModelCapabilityPanel } from '../src/stage/ModelCapabilityPanel';
import { previewFeedback } from '../src/stage/preview-feedback';
import { ENGLISH_CHARACTER_UI_COPY } from '../shared/foundation/ui-copy.character.en';

class El {
  children: El[] = [];
  className = ''; id = ''; textContent = ''; disabled = false;
  dataset: Record<string, string> = {};
  onclick?: () => void;
  append(...xs: El[]) { this.children.push(...xs); }
  remove() {}
  setAttribute() {}
  all(): El[] { return [this, ...this.children.flatMap(c => c.all())]; }
}
Object.assign(globalThis, { document: { createElement: () => new El() } });
const flush = () => new Promise<void>(resolve => setImmediate(resolve));
function pending<T>() {
  let resolve!: (x: T) => void, reject!: (e: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const ok = { petVisible: true, sent: true }; // no-pet-ok: petVisible is the real field of the preview reply
function card() {
  const buttons = { 'surprise-preview': { onclick: null }, 'shy-preview': { onclick: null } };
  const calls = [pending<typeof ok>(), pending<typeof ok>()], events: string[] = [];
  let index = 0;
  bindPreviewCardButtons({
    button: id => buttons[id], play: () => calls[index++].promise,
    support: recipe => ({ recipe, usable: true, reason: '', parts: [recipe === 'shy' ? '红晕' : '眉毛上扬'], missing: [] }),
    status: line => events.push(line), error: line => events.push(line),
  });
  return { calls, events, click: (shy = false) => (buttons[shy ? 'shy-preview' : 'surprise-preview'] as unknown as El).onclick!() };
}
function panel(relay?: CapabilityPreviewRelay) {
  const root = new El(), errors: string[] = [], calls = [pending<'shown'>(), pending<'shown'>()];
  let index = 0;
  const p = new ModelCapabilityPanel(root as unknown as HTMLElement, {
    preview: id => relay ? relay.request(id) : calls[index++].promise, setChoice: async () => {}, onError: m => errors.push(m),
  });
  const entry = { source: 'name', detected: true, enabled: true };
  const update = (targetKey = 'A') => p.update({ loaded: true, targetKey, card: { closeEyes: entry, blush: entry } } as never);
  update();
  return { calls, errors, p, update, click: (slug: string) => root.all().find(e => e.id === 'model-capability-try-' + slug)!.onclick!(),
    line: () => root.all().find(e => e.className === 'model-capabilities-status')!.textContent.split('\n')[0] };
}

test('independent outputs do not cancel each other', async () => {
  const c = card(), a = panel(); c.click(); a.click('blush');
  c.calls[0].resolve(ok); a.calls[0].resolve('shown'); await flush();
  assert.deepEqual(c.events, ['惊喜：眉毛上扬']); assert.match(a.line(), /已发给她，让她试一下/);
  // Codex T-1741: not "drowsy" (ordinary drowsiness still waves); a quick second press may only try once, and a busy her may skip it.
  assert.match(a.line(), /连续点可能只试一次，她忙时也可能跳过/); assert.doesNotMatch(a.line(), /犯困/);
  assert.match(ENGLISH_CHARACTER_UI_COPY['已发给她，让她试一下：{0}（连续点可能只试一次，她忙时也可能跳过）'], /pressing again may only try once.*skip it when busy/);
});
test('old error cannot follow latest success', async () => {
  const c = card(); c.click(); c.click(true);
  c.calls[1].resolve(ok); await flush(); c.calls[0].reject(Error('旧请求失败')); await flush();
  assert.deepEqual(c.events, ['害羞：红晕']);
});
test('same-model card round trip invalidates even without a second click', async () => {
  const c = card(); c.click(); previewFeedback.change(); previewFeedback.change();
  c.calls[0].resolve(ok); await flush(); assert.deepEqual(c.events, []);
});
test('latest failure survives old success', async () => {
  const c = card(); c.click(); c.click(true);
  c.calls[1].reject(Error('新请求失败')); await flush(); c.calls[0].resolve(ok); await flush();
  assert.match(c.events.at(-1)!, /新请求失败/);
});
test('panel retains current failure across ordinary sync', async () => {
  const a = panel(); a.click('close-eyes'); a.click('blush'); a.update();
  a.calls[1].reject(Error('新请求失败')); await flush(); a.calls[0].resolve('shown'); await flush();
  assert.deepEqual(a.errors, ['新请求失败']); assert.match(a.line(), /还没准备好/);
});
test('panel immediate unsupported result takes precedence', async () => {
  const a = panel(); a.click('close-eyes'); a.click('mouth');
  a.calls[0].reject(Error('旧请求失败')); await flush();
  assert.deepEqual(a.errors, []); assert.match(a.line(), /这个模型做不了/);
});
test('panel A B A and same-key reload ignore old results', async () => {
  const a = panel(); const line = a.line(); a.click('close-eyes'); a.update('B'); a.update();
  a.calls[0].resolve('shown'); await flush(); assert.equal(a.line(), line);
  a.click('blush'); previewFeedback.change(); a.calls[1].reject(Error('旧请求失败')); await flush();
  assert.deepEqual(a.errors, []); assert.equal(a.line(), line);
});
test('disposed panel does not emit old notification', async () => {
  const a = panel(); a.click('close-eyes'); a.p.dispose(); a.calls[0].reject(Error('旧请求失败')); await flush();
  assert.deepEqual(a.errors, []);
});
test('character page keeps busy guard within role, stale finally cannot unlock next role', async () => {
  const calls = [pending<typeof ok>(), pending<typeof ok>()]; let count = 0;
  const view = new ExpressionPreviewButtons({ play: () => calls[count++].promise });
  try {
    const nodes = (view.root as unknown as El).all(), button = nodes.find(e => e.dataset.expressionPreview === 'surprise')!;
    button.onclick!(); button.onclick!(); assert.equal(count, 1);
    previewFeedback.change(); assert.equal(button.disabled, false);
    button.onclick!(); calls[0].reject(Error('旧请求失败')); await flush();
    assert.equal(button.disabled, true);
    const line = nodes.find(e => e.className === 'expression-preview-status')!;
    assert.equal(line.textContent, '');
    calls[1].reject(Error('新请求失败')); await flush();
    assert.equal(button.disabled, false); assert.match(line.textContent, /预览没发出去/);
  } finally { view.dispose(); }
});

function relayCase() {
  let serial = 0;
  const relay = new CapabilityPreviewRelay({ send: () => true, petSender: () => 3, id: () => String(++serial) }); // no-pet-ok: petSender is the relay's real option name
  const a = panel(relay);
  a.click('close-eyes'); a.click('blush');
  return { a, newer: () => relay.report(3, '2', false), older: () => relay.report(3, '1', true) };
}

test('host associates replies correctly but older shown must not replace newer cannot', async () => {
  const { a, newer, older } = relayCase();
  newer(); await flush(); const failed = a.line();
  older(); await flush(); assert.match(failed, /还没准备好/); assert.equal(a.line(), failed);
});
