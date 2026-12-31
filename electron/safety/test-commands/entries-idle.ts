/**
 * 待机定格 (the real-shots tool, scripts/model-shots/vrm-real-shots.mjs; docs/claude/2026-12-08-vrm-real-shots.md): her idle restarts
 * from one seed and stands on its first sample, the same pose on every model, so two versions of a model compare picture by picture;
 * since 2026-12-08 her whole stance holds (src/unbound/window-mode/window-stand-still.ts; C-493: no body motion or chat gesture of her own,
 * no look at the cursor); her face and blinks go on, her actions still play and come back to it. And let go. Developer mode only, as every test command; the stage also lets go by itself
 * when developer mode goes off (IdleHold in src/unbound/motion/unbound-idle.ts). Kept out of entries.ts, which is over the size. The notes
 * say "asked" only: the effect goes to every window with no answer; whether it held is the developer readout `idleHold` (C-489 F4).
 */
import { caughtLookingOn } from '../../../shared/mood';
import { t } from '../../../shared/foundation/ui-language';
import type { TestEntry } from './entries';

export interface IdleHoldDeps {
  /** Every window's stage: its idle held (true) or let go (false); the closed-set test effects 'idle-hold' / 'idle-free'. */
  idle: { hold(on: boolean): void; /** 'steal-look': the companion steals a look at you once she is free. */ look(): void };
}

export function idleHoldEntries(deps: IdleHoldDeps): TestEntry[] {
  return [
    {
      id: 'IDLE.hold', name: '待机定格',
      summary: '她整个站姿定在同一个起始姿势（每个模型都一样）：待机、站姿、重心、呼吸、自己的小动作和视线都停住；表情、眨眼照常，测试动作照常做，做完回到这个姿势',
      aliases: ['定格待机', '待机停住', '固定待机', '实拍定格', '定住待机'],
      run: () => { deps.idle.hold(true); return t('（测试：已请她的待机定格：整个站姿停在同一个起始姿势，她自己不起新的身体动作和聊天手势，也不跟着鼠标看；表情、眨眼照常，测试动作照常做，做完回到这个姿势。说“测试：恢复待机”或关掉开发者模式就恢复。定住没有、站稳没有看开发者读数 idleHold 的 settled。）'); },
    },
    {
      id: 'IDLE.free', name: '恢复待机', summary: '取消“待机定格”，她的待机从定格的姿势接着动',
      aliases: ['取消定格', '待机恢复', '解除定格', '取消待机定格'],
      run: () => { deps.idle.hold(false); return t('（测试：已请她的待机恢复，从定格的姿势接着动。）'); },
    },
    {
      id: 'CAUGHT.look', name: '偷看我一眼', summary: '她马上偷看你一次（头不动、眼睛挪过来，十来秒）；这时把鼠标停到她脸上，就是抓到她了',
      aliases: ['偷看我', '偷看一下我', '她偷看我'],
      run: () => {
        if (!caughtLookingOn()) return t('（测试：“她偷看你，被你抓到”没有开，她不会偷看。）');
        deps.idle.look();
        return t('（测试：她空下来就偷看你一次：先做几秒自己的事，再把眼睛挪过来。那时把鼠标停到她脸上试试；她在说话、睡着、委屈或你正碰着她时不会。）');
      },
    },
  ];
}
