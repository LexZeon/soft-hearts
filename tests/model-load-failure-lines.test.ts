/**
 * docs/claude/2026-12-26-trial-fixes.md items 5 and 6: after a failed model load the control window neither keeps "preparing" up with nobody
 * there, nor keeps that failure's details once a model has loaded. Other failures stay.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ImmersiveNotice } from '../src/stage/ImmersiveNotice';

function page() {
  const element = () => { const classes = new Set<string>(); return { hidden: true, textContent: '', className: '', onclick: null, addEventListener() {}, removeEventListener() {},
    classList: { add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name), contains: (name: string) => classes.has(name) } }; };
  const nodes: Record<string, ReturnType<typeof element>> = Object.fromEntries(['toast', 'notice-details', 'notice-detail-panel', 'notice-detail-text', 'notice-detail-close'].map(id => [id, element()]));
  return { nodes, notice: new ImmersiveNotice({ getElementById: (id: string) => nodes[id] } as unknown as Document) };
}

test('a model that loads takes back the failed load\'s details, and only those', () => {
  const { nodes, notice } = page();
  try {
    notice.publish('模型载入失败：Unexpected end of data', true, undefined, 'model');
    assert.equal(nodes['notice-details'].hidden, false);
    notice.settle('model');
    assert.equal(nodes['notice-details'].hidden, true);
    assert.equal(nodes['notice-detail-text'].textContent, '');
    notice.publish('模型载入失败：x', true, undefined, 'model');
    notice.publish('保存没有完成', true); // another failure since
    notice.settle('model');
    assert.equal(nodes['notice-details'].hidden, false);
    assert.equal(nodes['notice-detail-text'].textContent, '保存没有完成');
  } finally { notice.dispose(); }
});

test('nobody on the stage after a failed load: the control window says so instead of "preparing"; her window says nothing', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] }); // it is read again after 1 s and 3 s first (tests/load-again.test.ts)
  const later = setInterval(() => t.mock.timers.tick(1000), 1); t.after(() => clearInterval(later));
  const { WindowStageModel } = await import('../src/unbound/window-mode/window-stage-model');
  const { stageCaption } = await import('../src/stage/model-load-words');
  const told: [string, string?][] = [], errors: unknown[] = [];
  const nothing = () => {};
  const stage = { disposed: false, modelGeneration: 1, holding: 0, presence: 0, body: null, loaded: null, swapping: false, modelUrl: 'soft://broken.pmx', settings: { pet: {} }, // no-pet-ok: settings key
    lidFollow: { loading: nothing }, fade: nothing, clearModel: nothing, tools: {}, idle: null, random: Math.random, host: {},
    options: { onStatus: (message: string, phase?: string) => told.push([message, phase]), onError: (_message: string, from?: string) => errors.push(from) } };
  await (WindowStageModel.prototype as unknown as { loadAs(this: unknown, generation: number, url: string): Promise<void> }).loadAs.call(stage, 1, 'soft://broken.pmx');
  assert.deepEqual(errors, ['model']);
  assert.equal(told.at(-1)![1], 'empty');
  assert.equal(stageCaption(told.at(-1)![1] as 'empty', false), '尚未载入模型');
  assert.equal(stageCaption('empty', true), '');
});
