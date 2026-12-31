/**
 * 2026-12-21 (docs/claude/2026-12-21-panel-switches.md): the senses of the full-screen panel wired to the user's own switches: each sense's
 * on/off (electron/unbound/sense-switches.ts), 「和她一起看」 (electron/unbound/input-watch.ts), and what she is told about them this turn
 * (shared/unbound/outside-line.ts). electron/wiring/unbound-wiring.ts makes one and hands it to the input box.
 */
import type { PerceptionSwitches } from '../safety';
import { onSwitched, type AmbientRefusal } from '../senses';
import { SenseSwitches } from '../unbound/sense-switches';
import { inputWatchTogether, type InputWatch } from '../unbound/input-watch';
import { bundleFactsFrom, type BundleItem } from '../unbound/permission-bundle';
import type { AudioReadingSource, AudioReadingView } from '../../shared/voice';
import { unboundOutsideLine } from '../../shared/unbound/outside-line';

export interface UnboundSwitchesNeeds {
  switches(): PerceptionSwitches | null;
  turnedOff(): readonly BundleItem[];
  cameraHeld(): boolean;
  /** The user locked the screen: the microphone and the camera are closed for it. */
  resting?(): boolean;
  view(): Pick<AudioReadingView, 'sources'> | null;
  /** The device was asked for and is not open yet. */
  opening(source: AudioReadingSource | 'camera'): boolean;
  /** Why the words of the computer's sound cannot come now (electron/senses/asr/ambient-route.ts wordsBlocked: read only). */
  wordsBlocked(): AmbientRefusal | null;
  /** The permission bundle is done with what the last switch brought about. */
  settled(): Promise<void>;
  state(): string | null | undefined;
}
export interface UnboundSwitchesHandle { switches: SenseSwitches; watch: InputWatch; outsideLine(): string }

export function wireUnboundSwitches(needs: UnboundSwitchesNeeds): UnboundSwitchesHandle {
  const ready = () => { const value = needs.switches(); if (!value) throw new Error('控制窗口尚未就绪。'); return value; };
  const sound = () => needs.view()?.sources?.['system-audio'];
  return {
    switches: new SenseSwitches({ switches: needs.switches, turnedOff: needs.turnedOff, cameraHeld: needs.cameraHeld, soundLost: () => sound()?.capture?.phase === 'error',
      opening: row => row === 'audio' ? needs.opening('system-audio') : row !== 'screen' && needs.opening(row), heard: onSwitched }),
    watch: inputWatchTogether({
      screen: () => needs.switches()?.read().screen === true, view: needs.view, screenHeld: () => needs.state() === 'unbound',
      sound: () => { const now = needs.switches()?.read(); return !!now && bundleFactsFrom(now).listen; },
      wordsBlocked: needs.wordsBlocked, screenTurnedOff: () => needs.turnedOff().includes('screen'), settled: needs.settled,
      // On: brought along by 一起看 (by 'watch'), so what the user turned off keeps its mark. Off: the user's hand.
      setScreen: on => ready().set('screen', on, [], () => {}, on ? 'watch' : undefined), setDialogue: on => ready().set('system_audio', on, ['movie'], () => {}, on ? 'watch' : undefined),
      soundOff: () => ready().set('system_audio', false, ['music', 'movie'], () => {}, 'app'),
      reconnect: async () => {
        const uses = (['music', 'movie'] as const).filter(purpose => sound()?.[purpose]?.intent === true);
        let stopped = false; // the user turned the sound off while it was being connected again
        const stop = onSwitched(note => { if (note.item === 'listen' && note.by === 'user' && !note.asked) stopped = true; });
        try {
          await ready().set('system_audio', false, uses, () => {}, 'app');
          await ready().set('system_audio', true, [...new Set([...uses, 'movie' as const])], () => { if (stopped) throw new Error('turned off by the user'); }, 'watch');
        } finally { stop(); }
      },
    }),
    outsideLine: () => {
      const state = needs.state();
      if (state !== 'unbound') return '';
      try {
        const facts = needs.switches()?.read(), awake = needs.resting?.() !== true;
        return unboundOutsideLine(state, facts ? { pose: awake && facts.cameraPose === true, images: awake && facts.cameraImages === true, held: needs.cameraHeld(), microphone: awake && facts.microphone, screen: facts.screen,
          sound: bundleFactsFrom(facts).listen, turnedOff: needs.turnedOff() } : null);
      } catch { return unboundOutsideLine(state); }
    },
  };
}
