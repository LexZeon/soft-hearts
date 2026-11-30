// scripts/lib/output-guard.ts: an output path may not be, contain, or lie inside something the script only reads
// (i139-draft-replay --save vs the chat snapshot; face-shots out vs the model files).
import assert from 'node:assert/strict';
import test from 'node:test';
import os from 'node:os';
import path from 'node:path';
import { assertNotOverwriting } from '../scripts/lib/output-guard';

const base = path.join(os.tmpdir(), 'output-guard-fake');
const snapshot = path.join(base, 'snapshot');

test('refuses an output that is the read-only path, inside it, or a parent of it', () => {
  const readOnly = [{ label: '聊天快照', path: snapshot }];
  for (const bad of [snapshot, path.join(snapshot, 'memories.jsonl'), path.join(snapshot, 'sub', '..', 'memory-scopes.json'), base, path.join(snapshot, '.')]) {
    assert.throws(() => assertNotOverwriting(bad, readOnly), /重叠，会覆盖它/, bad);
  }
});

test('accepts an output beside it, and a model file is protected by exact path', () => {
  assert.doesNotThrow(() => assertNotOverwriting(path.join(base, 'hashes.json'), [{ label: '聊天快照', path: snapshot }]));
  const model = path.join(base, 'model.pmx');
  assert.throws(() => assertNotOverwriting(model, [{ label: '模型文件', path: model }]), /模型文件/);
  assert.doesNotThrow(() => assertNotOverwriting(path.join(base, 'sheet.png'), [{ label: '模型文件', path: model }]));
  assert.doesNotThrow(() => assertNotOverwriting(path.join(base, 'sheet.png'), [{ label: '模型文件', path: '' }]), 'an empty path means nothing to protect');
});
