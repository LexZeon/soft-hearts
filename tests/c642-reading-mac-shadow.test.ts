// c642 25 (docs/claude/2026-12-25-audit-c642-643-reading.md). Fake engine; never run on a Mac.
// macOS system voice shadow: MacShadowEngine only says a shadow at the browser's
// normal pace (browser rate exactly 1, engine.ts). SystemShadowHost caches by
// engineRate(rate), which maps nearby browser rates (e.g. 1.1, 0.8) onto the same
// SAPI step as rate 1, so a later non-normal rate gets the cached normal-pace
// shadow instead of no shadow; its timings are off by the rate difference.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MacShadowEngine, SystemShadowHost } from '../electron/voice/system-shadow';

function wav(seconds = 0.4, rate = 16000): Buffer {
  const samples = Math.round(seconds * rate), bytes = Buffer.alloc(44 + samples * 2);
  bytes.write('RIFF', 0, 'ascii'); bytes.writeUInt32LE(36 + samples * 2, 4); bytes.write('WAVE', 8, 'ascii');
  bytes.write('fmt ', 12, 'ascii'); bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(rate, 24); bytes.writeUInt32LE(rate * 2, 28); bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36, 'ascii'); bytes.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) bytes.writeInt16LE(Math.round(0.2 * 32767 * Math.sin(2 * Math.PI * 200 * i / rate)), 44 + i * 2);
  return bytes;
}

test('macOS shadow: a cached normal-pace shadow is not handed to another browser rate', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audio-window-shadow-'));
  const exec = async (_file: string, args: readonly string[], _input: string | null): Promise<string | null> => {
    if (args[0] === '-v' && args[1] === '?') return 'Tingting             zh_CN    # 你好，我是婷婷。\n';
    const out = args[args.indexOf('-o') + 1];
    if (out) fs.writeFileSync(out, wav());
    return '';
  };
  const host = new SystemShadowHost({ engine: () => new MacShadowEngine(exec, dir) });
  try {
    const request = { voice: 'Tingting', lang: 'zh-CN', rate: 1, text: '你好世界' };
    const normal = await host.read(request);
    assert.ok(normal && normal.frames.length > 0, 'the normal pace gets its shadow');
    const faster = await host.read({ ...request, rate: 1.1 });
    assert.equal(faster, null, 'the macOS engine cannot speak at 1.1x: it must not reuse the 1x shadow');
  } finally {
    host.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
