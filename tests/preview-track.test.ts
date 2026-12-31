import assert from 'node:assert/strict';
import test from 'node:test';
import { MotionPreviewSession } from '../src/actions/motion-preview';

function setup() {
  const events: unknown[] = [], applied: unknown[] = [];
  const opts = {
    getSettings: () => ({ model: { path: 'm' }, motionLayers: { pose: null, gesture: null, expression: null } }),
    load: async (_pack: unknown, id: string) => ({ name: id, path: id, url: id }),
    inspect: async ({name}: {name: string}): Promise<string|null> => {
      if (name === 'bad') throw Error('load failed');
      return name === 'ok' ? null : 'expression';
    },
    apply: async (s: unknown) => { applied.push(s); }, onState: (s: unknown) => events.push(s),
  };
  const session = new MotionPreviewSession(opts as never);
  const start = (id: string) => session.start('pack' as never, {id, name:id} as never, 'gesture');
  return { session, applied, events, opts, start };
}

test('empty target keeps earlier preview and advises without changing layers', async () => {
  const { session, start, applied, events } = setup();
  await start('ok');
  assert.equal(await start('wink'), false);
  assert.equal(applied.length, 2);
  assert.equal(session.state.motionId, 'ok');
  assert.equal((events.at(-1) as any).notice, 'expression');
});
test('inspect load failure remains a failure and keeps the previous motion', async () => {
  const { session, start, applied } = setup();
  await start('ok');
  await assert.rejects(start('bad'), /load failed/);
  assert.equal(applied.length, 2);
  assert.equal(session.state.motionId, 'ok');
});
test('stop during inspection discards its answer', async () => {
  const { session, start, events, opts } = setup();
  let done!: (v:string)=>void;
  opts.inspect = async () => new Promise<string>(resolve=>{done=resolve});
  const result = start('test');
  await Promise.resolve();
  await session.stop();
  done('expression');
  assert.equal(await result, false);
  assert.equal(events.length, 0);
});

import { previewNotice } from '../src/stage/preview-notice';
const wink = { morphs: [{ morphName: 'eye', frameNum: 3, weight: 1 }], motions: [] };
const bound = [{ name: '.morphTargetInfluences[1]' }];
test('only a confirmed alternative suggests changing layers', () => {
  assert.equal(previewNotice('gesture', wink, bound), 'expression');
  assert.equal(previewNotice('pose', wink, bound), 'expression');
  assert.equal(previewNotice('expression', wink, bound), null);
  assert.equal(previewNotice('gesture', { morphs: [], motions: [] }, []), 'empty');
  assert.equal(previewNotice('gesture', wink, []), 'unbound');
  assert.equal(previewNotice('expression', wink, []), 'unbound');
  const mixed = { ...wink, motions: [{ boneName: '右腕', frameNum: 1, position: [0,0,0], rotation: [0,0,0,1] }] };
  assert.equal(previewNotice('gesture', mixed, bound), 'unbound');
  assert.equal(previewNotice('pose', mixed, [{name: '.bones[右腕].quaternion'}]), null);
});
test('without an inspector the preview runs unchanged', async () => {
  const { opts, start, applied } = setup();
  Reflect.deleteProperty(opts, 'inspect');
  assert.equal(await start('wink'), true);
  assert.equal(applied.length, 2);
});
