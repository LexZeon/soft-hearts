// 感知's wiring, 看: her own visual topic (R10) — the look she starts herself and the line she says from it (moved from
// senses-look-wiring.ts, 2026-12-26, docs/claude/2026-12-25-night-splitsenses.md). Whether it may run now (visionEligible), the guard on
// what is shown (VisionPresentationGuard) and ProactiveVision's ports. Its switch is setVisionOptions; the state it shares (vision
// generation, "supported", the status line) lives in senses-look-wiring.ts.
// No module-level side effects: nothing here runs before electron/main.ts has set the profile folder (app.setPath('userData')).
import { app } from 'electron';
import path from 'node:path';
import { visionTopicPersonaTail } from '../../shared/senses';
import { cardLanguageOf, personalizeLanguageContext } from '../../shared/cards';
import { withSpeechLanguage } from '../../shared/brain';
import { proactiveChatFor } from './proactive-chat-wiring';
import { captureProactiveFrames, ProactiveVision, VisionPresentationGuard, type CameraSampleBroker, type ScreenSnapshots, type VisionProviderSupport,
  type VisualSelfLease, type VisualSelfRuntime } from '../senses';
import type { MediaRuntime } from '../senses/media-runtime';
import { smallCall } from '../brain';
import { PROFILE_FOLDER } from '../profile';
import { broadcast } from './shell-wiring';
import { unbound } from './unbound-wiring';
import { userActivity, type SensesNeeds } from './senses-wiring';
import type { wireSeeAndSay } from './see-and-say-wiring';
import { switchedOff } from './switched-off-wiring';
import { proactiveVisionEnabled, setVisionStatus, setVisionSupported, userInputUntil, visionGeneration } from './senses-look-wiring';

/** What her own visual topic reads from 看 (all made before it; the functions are called later). */
export interface LookTopicPorts {
  needs: SensesNeeds; media: MediaRuntime; visionSupport: VisionProviderSupport; visualSelfRuntime: VisualSelfRuntime;
  screenSnapshots: ScreenSnapshots; see: ReturnType<typeof wireSeeAndSay>;
  visualSelfData(lease: VisualSelfLease | null): string | undefined;
  captureGlanceThumbnail(signal: AbortSignal): Promise<string | null>;
  publishVisionState(): void;
}

export function wireLookTopic(ports: LookTopicPorts) {
  const { needs, media, visionSupport, visualSelfRuntime, see, visualSelfData, captureGlanceThumbnail, publishVisionState } = ports;
  const { replySurface, herOnScreen, proactiveSpeechGate, speechScope } = needs;
  const visionPresentation = new VisionPresentationGuard({
    surface: replySurface,
    identity: () => { try { return `${speechScope()}:${visionGeneration}`; } catch { return ''; } },
    eligible: visionEligible,
  });
  const proactiveVision: ProactiveVision = new ProactiveVision({
    gate: proactiveSpeechGate,
    current: () => visionEligible(), unable: (id, stage) => needs.innerLoopHost.opening.unable(id, stage), turnedAway: id => needs.innerLoopHost.opening.turnedAway(id), // I-020 #10 备选: no frame or no line, she may pick once more
    capture: async signal => {
      const { store } = needs; // read when called
      const generation = visionGeneration;
      const supported = await visionSupport.supports({ ...store.current.provider }, signal);
      signal.throwIfAborted();
      if (generation !== visionGeneration) throw new Error('Vision context changed');
      setVisionSupported(supported);
      if (!supported) {
        setVisionStatus('当前连接的图像能力未确认；API 模型可先发送一次附图验证。');
        publishVisionState();
        return [];
      }
      setVisionStatus('');
      publishVisionState();
      // R10: she starts this look herself, so only the small pictures (the same two the every-turn small frames take).
      return captureProactiveFrames({ screenOn: () => media.state.screenSharing, smallScreen: s => captureGlanceThumbnail(s), media,
        smallCamera: s => see.lookPorts.freshGlance(s) }, signal);
    },
    generate: async (attachments, signal) => {
      const { store, personalizeLanguage, characterCards, companion } = needs; // read when called
      const settings = structuredClone(store.current);
      const languageProfile = settings.provider.kind === 'claude' ? personalizeLanguage?.effectiveProfile(characterCards.getActive().id) : undefined;
      settings.persona += visionTopicPersonaTail(companion.mood.chatContext(), attachments.map(a => a.source), proactiveChatFor(() => ({ companion, characterCards }))(), cardLanguageOf(characterCards.getActive())); // I-178: + what you two talked about lately, and the spoken-words-only sentence
      const request = { id: proactiveVision.pendingId!, messages: [{ role: 'user' as const, content: '（这一句不是对方说的：是我自己刚瞥了一眼，想开口。）' }], attachments };
      const visualLease = visualSelfRuntime.accept('accepted-proactive-vision', request.id, attachments, Date.now() + 60_000);
      let text = '';
      const append = (part: string) => { if (text.length + part.length > 2_000) throw new Error('Vision reply too long'); text += part; };
      try {
      if (settings.provider.kind === 'claude') await smallCall({ kind: 'chat', model: settings.provider.model,
        workingDirectory: path.join(store.directory, 'chat'), writable: false,
        get prompt() { const data = visualSelfData(visualLease);
          return withSpeechLanguage(`${settings.persona}${personalizeLanguageContext(languageProfile)}${data ? `\n\n${data}` : ''}\n\n${request.messages[0].content}`, cardLanguageOf(characterCards.getActive())); },
        imageDataUrls: attachments.map(frame => frame.dataUrl), imageTemporaryRoot: path.join(app.getPath('temp'), PROFILE_FOLDER, 'chat') },
        signal, (type, value) => { if (type === 'delta') append(value); });
      return text;
      } finally { visualSelfRuntime.cancel(visualLease); }
    },
    offer: message => {
      const { pet } = needs; // read when called
      if (!visionEligible() || !pet || pet.isDestroyed()) return false;
      pet.webContents.send('desk:vision-initiative', { type: 'offer', message, ...unbound?.holdVisionLine(message), ...(userActivity?.presence().presence === 'meeting' ? { silent: true as const } : {}) });
    },
    present: (message, signal) => visionPresentation.present(message, signal),
    presentationCurrent: message => visionPresentation.current(message),
    cancelOffer: id => broadcast('desk:vision-initiative', { type: 'cancel', id }),
    archive: async message => {
      const { companion } = needs; // read when called
      const scope = companion.currentScope(), generation = visionGeneration, acceptedScope = speechScope();
      await companion.memory.appendInitiative(scope, { id: message.id, text: message.text, at: message.origin.at, origin: message.origin });
      if (message.origin.sources.includes('screen')) switchedOff.sawScreen(scope.characterId); // I-303: she did see it, also when sharing is off later
      if (generation !== visionGeneration || !visionEligible()) return;
      try { if (acceptedScope !== speechScope()) return; } catch { return; }
      broadcast('desk:vision-initiative-delivered', message);
      broadcast('desk:memory-changed', undefined);
    },
    onError: stage => { setVisionStatus(stage === 'archive' ? '主动画面话题的文字保存失败，请查看聊天记忆。' : '本次主动画面话题已跳过；不会重试采集或请求模型。'); publishVisionState(); },
  });
  function visionEligible(): boolean {
    const { companion, store, petWindowDrag, pending } = needs; // read when called
    return !!companion && !!store && proactiveVisionEnabled && (media.state.screenSharing || media.sharesCameraFrames())
      && herOnScreen()
      && !petWindowDrag?.active && Date.now() >= userInputUntil
      // New opportunities check speech busy state in the shared tick. A confirmed
      // presentation must remain valid while its own final PCM is playing.
      && companion.mood.get().snapshot.phase === 'idle'
      && ![...pending.values()].some(task => task.kind === 'chat');
  }
  return { visionPresentation, proactiveVision, visionEligible };
}
