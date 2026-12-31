// 通话里递的卡等后台读完时，要认得出是不是还在那一通（tests/danger-joins.test.ts）；接线文件一个测试文件只能载入一份，所以单独放。
import test from 'node:test';
import assert from 'node:assert/strict';
import { anything, importStubbed } from './helpers/stubbed-wiring';

test('接线：通话里递卡的那一层问得到是哪一通', async () => {
  let ports: { call?(): unknown } | undefined; class Offers { constructor(given: typeof ports) { ports = given; } }
  const wiring = await importStubbed('electron/wiring/senses-voice-input-wiring.ts', { with: { CallOffers: Offers } }), stand = anything(); const needs = new Proxy({}, { get: (_target, key) => key === 'voiceCall' ? new Proxy({}, { get: (_t, name) => name === 'view' ? () => ({ since: 77 }) : stand[name] }) : stand[key] });
  wiring.wireVoiceInput(needs, anything()); assert.equal(ports?.call?.(), 77);
});
