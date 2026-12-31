// The companion window says no failure notices (the user, 2026-11-02), so why its microphone stopped is told to the control window.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ImmersiveNotice } from '../src/stage/ImmersiveNotice';
import { micGone, micStoppedNotice, type MicStoppedPorts } from '../src/senses/mic-stopped-line';
import { SENSE_WHY_LINES } from '../shared/unbound/sense-switches';
import { MIC_DEFAULT_CHANGED } from '../shared/senses/audio-capture';
import { senseLostOf } from '../electron/senses/switch-hand';
import { deviceMenu } from '../shared/senses/source-picker';

function windows() {
  let stored: string | null = null;
  const listeners = new Map<object, ((event: { key: string; newValue: string | null }) => void)>();
  const open = (shows: boolean) => {
    const id = {}, line = { textContent: '', hidden: true }, toasts: string[] = [], mended: number[] = [];
    let runtime: (state: { voiceInput: boolean }) => void = () => {};
    const ports: MicStoppedPorts = {
      line: shows ? line : null, toast: text => toasts.push(text), onRuntime: callback => { runtime = callback; },
      storage: { setItem(key, value) { stored = value; for (const [other, listener] of listeners) if (other !== id) listener({ key, newValue: stored }); } },
      onStorage: callback => { listeners.set(id, callback); },
      mended: () => { mended.push(1); },
    };
    return { line, toasts, mended, tell: micStoppedNotice(ports), runtime: (voiceInput: boolean) => runtime({ voiceInput }) };
  };
  return { open };
}

test('the control window shows why the companion window stopped listening, until the microphone is on again', () => {
  const w = windows(), companion = w.open(false), controls = w.open(true);
  companion.tell(MIC_DEFAULT_CHANGED);
  assert.deepEqual([controls.line.textContent, controls.line.hidden, controls.toasts], [MIC_DEFAULT_CHANGED, false, [MIC_DEFAULT_CHANGED]]);
  assert.deepEqual([companion.line.textContent, companion.toasts], ['', []], 'the companion window says nothing');
  controls.runtime(false); assert.equal(controls.line.hidden, false);
  controls.runtime(true); assert.equal(controls.line.hidden, true);
  companion.tell(MIC_DEFAULT_CHANGED); assert.equal(controls.line.hidden, false, 'told again the next time');
});

test('the control window that held the microphone itself keeps the line too, without a second toast', () => {
  const controls = windows().open(true);
  controls.tell('麦克风已断开');
  assert.equal(controls.line.hidden, true, 'another failure is not this one');
  controls.tell(MIC_DEFAULT_CHANGED);
  assert.deepEqual([controls.line.textContent, controls.line.hidden, controls.toasts], [MIC_DEFAULT_CHANGED, false, []]);
});

test('the full-screen panel says the same sentence as the small window', () => {
  assert.equal(SENSE_WHY_LINES.microphone.changed, MIC_DEFAULT_CHANGED);
});

test('a window that cannot read names marks the unplugged choice from the list another window wrote', () => {
  const menu = deviceMenu('microphone', ['USB'], ['Array'], false, true);
  assert.equal(menu.items.find(item => item.checked)?.label, 'USB（未接入）');
  assert.equal(deviceMenu('microphone', ['USB'], [], false, true).items.find(item => item.checked)?.label, 'USB', 'nothing was ever read: not claimed');
});

test('a changed default reaches the panel as its own word', () => {
  assert.deepEqual(['changed', 'timeout', 'busy', true].map(senseLostOf), ['changed', 'failed', 'device', 'device']);
});

test('the microphone coming back on after it went takes its failure back once', () => {
  const controls = windows().open(true);
  controls.runtime(true); controls.runtime(true);
  assert.equal(controls.mended.length, 0, 'the state merely repeating mends nothing: the failure may be newer');
  controls.runtime(false); assert.equal(controls.mended.length, 0);
  controls.runtime(true); assert.equal(controls.mended.length, 1);
});

test('only a microphone that went or would not open is marked as one that turning it on mends', () => {
  for (const line of [MIC_DEFAULT_CHANGED, '麦克风已断开，相关音频功能已停止，请明确重新开启。', '没有找到麦克风。接上麦克风后再打开一次。', '麦克风打不开，可能正被别的程序占用。关掉那个程序后再打开一次。',
    "Your system's default microphone changed, so listening stopped.", 'No microphone was found. Plug one in and turn it on again.', 'The microphone would not open; another program may be using it.'])
    assert.equal(micGone(line), 'mic', line);
  for (const line of ['麦克风律动分析已停止；其他已开启用途保持，请明确重新开启律动。', '识别服务回了一个错误。', 'fetch failed']) assert.equal(micGone(line), undefined, line);
});

test('its details and button go when it is mended; another failure since then keeps them', () => {
  const node = () => ({ textContent: '', hidden: true, className: '', classList: { contains: () => false, remove() {} }, addEventListener() {}, removeEventListener() {} });
  const nodes = Object.fromEntries(['toast', 'notice-details', 'notice-detail-panel', 'notice-detail-text', 'notice-detail-close'].map(key => [key, node()]));
  const notice = new ImmersiveNotice({ getElementById: (id: string) => nodes[id] } as unknown as Document);
  notice.publish(MIC_DEFAULT_CHANGED, true, undefined, micGone(MIC_DEFAULT_CHANGED));
  notice.settle('mic');
  assert.equal(nodes['notice-details'].hidden, true);
  notice.publish(MIC_DEFAULT_CHANGED, true, undefined, 'mic');
  notice.publish('保存失败', true);
  notice.settle('mic');
  assert.equal(nodes['notice-details'].hidden, false, 'the newer failure is not mended by the microphone');
  notice.dispose();
});
