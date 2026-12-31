// 2026-12-25 small leftovers (docs/claude/2026-12-25-small-leftovers-words.md): the turn's perception line says only what is true, under
// every combination of switches, attached pictures and wording. It once told her "用户叫你看屏幕" for "陪我看会儿剧" with sharing off.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PERCEPTION_LINE_MAX, perceptionTurnLine, perceptionTurnState, type PerceptionTurn } from '../shared/brain/perception-rule';

const SAYINGS = ['嗯嗯', '陪我看会儿剧', '你看看这个', '给你看个东西', '快来看', '你看看我', '你能看到我屏幕吗', '你能看见我吗', '看看摄像头呢', '这是谁', '别看我屏幕'];
const RUNTIMES = [false, true].flatMap(screenSharing => [
  { screenSharing, cameraSharing: false },
  { screenSharing, cameraSharing: true, cameraLocal: true },
  { screenSharing, cameraSharing: true, cameraImages: true },
  { screenSharing, cameraSharing: true, cameraImages: true, cameraHeld: true },
]);
const GLANCES = [{}, { rough: null }, { rough: 'code' as const }, { watch: { ageMs: null } }, { watch: { ageMs: 90_000 } },
  { recentLook: true }, { recentLook: false }, { cameraGlance: true }, { screenSmall: true }, { screenCurious: true }];

function each(run: (turn: PerceptionTurn, line: string, text: string, label: string) => void): void {
  for (const runtime of RUNTIMES) {
    const sources = [[], ...(runtime.screenSharing ? [['screen']] : []), ...(runtime.cameraImages && !runtime.cameraHeld ? [['camera']] : []),
      ...(runtime.screenSharing && runtime.cameraImages && !runtime.cameraHeld ? [['screen', 'camera']] : [])];
    for (const source of sources) for (const text of SAYINGS) for (const glance of GLANCES) {
      const turn = perceptionTurnState(runtime, source.map(item => ({ source: item })), text, glance);
      run(turn, perceptionTurnLine(turn), text, `${JSON.stringify(runtime)} ${source.join('+')} 「${text}」 ${JSON.stringify(glance)}`);
    }
  }
}

test('没有一行替用户说话：用户没说"看屏幕 / 看摄像头"也可能走到这里（陪看的邀请、问你看不看得到、用手指画面）', () => {
  each((_turn, line, _text, label) => assert.doesNotMatch(line, /用户叫你看(?:屏幕|摄像头)/u, label));
});

test('说"没附画面"时要说清是哪一种画面：同一行里可能附着另一种', () => {
  each((_turn, line, _text, label) => {
    assert.doesNotMatch(line, /没附画面|没看画面/u, label);
  });
});

test('不说应用不知道的事：最近有没有看到过用户、她手上"只有"什么、用户在做什么只能说没读出来', () => {
  each((_turn, line, _text, label) => {
    assert.doesNotMatch(line, /最近也没看到|你知道的只有|你只有【|你不知道用户在做什么|你只知道/u, label);
  });
});

test('共享开着、这句叫她看、却没有画面：照实说这一轮没拿到，不说"用户叫你看一眼你就能看清"', () => {
  let seen = 0;
  each((turn, line, _text, label) => {
    if (!turn.screen || turn.attached.screen || (turn.asked !== 'screen' && turn.asked !== 'either')) return;
    seen++;
    if (!turn.attached.camera || turn.glance) assert.match(line, /屏幕共享开着，这一轮没拿到屏幕画面/u, label); // a clear camera picture alone keeps its own line
    assert.doesNotMatch(line, /叫你看一眼|要用户叫你/u, label);
  });
  assert.ok(seen > 0);
});

test('共享没开的几种说法：只说看不到', () => {
  for (const text of ['陪我看会儿剧', '给你看个东西', '你能看到我屏幕吗']) {
    const line = perceptionTurnLine(perceptionTurnState({ screenSharing: false, cameraSharing: false }, [], text));
    assert.equal(line, '【此刻的感知】屏幕共享没开，你看不到屏幕画面；照实说，别猜画面内容。', text);
  }
});

test('每一种组合都在一行、不超过上限', () => {
  each((_turn, line, _text, label) => { assert.ok(!line.includes('\n') && line.length <= PERCEPTION_LINE_MAX, `${line.length} ${label}`); });
});
