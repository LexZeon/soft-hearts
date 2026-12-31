// The lighter hug lets go on its own plan once she has finished speaking (docs/claude/2026-12-20-one-wrist-one-owner.md 第三轮; Codex
// T-1814). It used to read "still speaking" as "not ended this frame", and "ended" is true once per reply: after that frame (or when the
// beats took it first) she seemed to speak forever and the hug held to its cap. Full screen, bundled Gene, the page's own frame order.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fullTurnRun } from './helpers/turn-hands-full';

const say = (line: string) => { if (process.env.TURN_HANDS_REPORT === '1') console.log(line); };
const backAt = (phases: (string | null)[]) => phases.findIndex(p => p === 'back') + 1;

for (const fps of [30, 60] as const) {
  test(`${fps} fps: a short reply with a hug: the hug lets go on its plan after her words end, not at its cap; one that never ends holds as before`, async () => {
    const k = fps / 30;
    const never = await fullTurnRun({ fps, beat: 'hug', waveAt: null, seconds: 16 });
    const short = await fullTurnRun({ fps, beat: 'hug', waveAt: null, seconds: 16, doneFrame: 20 * k });
    const long = await fullTurnRun({ fps, beat: 'hug', waveAt: null, seconds: 16, doneFrame: 180 * k, text: '你好呀，今天我们一起走走吧，天气这么好，我想和你在河边慢慢地走一会儿，看看水面上的光，再说说今天发生的事情。' });
    const hold = short.closePhase.indexOf('hold') + 1;
    say(`  ${fps} fps: hold from F${hold}; lets go at F${backAt(short.closePhase)} (short), F${backAt(long.closePhase)} (long, done F${180 * k}), F${backAt(never.closePhase)} (never ends)`);
    assert.ok(hold > 0 && backAt(short.closePhase) > hold, 'it held');
    assert.ok(backAt(short.closePhase) < backAt(never.closePhase) - 3 * fps, 'the short reply lets go seconds before the cap');
    assert.ok(backAt(long.closePhase) > backAt(short.closePhase), 'a reply still being spoken holds longer');
    assert.ok(backAt(long.closePhase) < backAt(never.closePhase), 'and lets go when it is over');
  });
}
