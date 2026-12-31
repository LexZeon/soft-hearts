// character_voice_rate written (I-316, 2026-12-29): the pace of one character's own reading voice, the same number as the 语速 slider of 「她的声音」. Where it
// is kept and what is written: shared/voice/own-pace.ts. One write, onto what is there when its turn comes; no provider, voice or key is touched, and what is
// kept with her model never moves her card: her own voice may be the one that reads her by then. "Hers" is the voice picked for her last, on her card yet
// or not (./voice-standing.ts): a pace never puts back the voice a pick replaced.
import { characterTtsConfig, isPaidProvider, ownPace, withOwnPace, type PaceWrite, type VoiceSubject } from '../../../../shared/voice';
import type { AgentCommitGuard } from '../registry';
import type { AgentAppBridge } from './app-bridge';
import { cardAsChosen, sameChoice, voiceStanding } from './voice-standing';

/** Writes it for this one character, whoever is on stage beside her. Throws where it did not take. `back` is its 撤回: that number alone, while it is still the one written here. `wrote`: something was, be it only the voice still owed. */
export async function saveOwnPace(bridge: AgentAppBridge, characterId: string, percent: number, guard: AgentCommitGuard, unavailable: (message: string) => Error): Promise<{ back: (guard: AgentCommitGuard) => Promise<void>; wrote: boolean }> {
  const standing = () => voiceStanding(bridge.settings(), bridge.characters(), characterId);
  const card = () => cardAsChosen(bridge.settings(), bridge.characters(), characterId) as unknown as VoiceSubject | null;
  const model = () => bridge.characters().activeId === characterId ? bridge.settings().model?.path ?? '' : '';
  const reads = () => ownPace(bridge.settings(), card(), model())?.percent;
  /** All her pace is written from: what waited ahead of this write may have changed it. */
  const held = () => JSON.stringify([model(), bridge.settings().tts ?? null]);
  /** The voice picked for her last starts to be read, and paid, with the write that puts it on her card: not something a pace is asked for. */
  const startsPaying = () => {
    if (!standing().owed) return false;
    const now = bridge.characters().cards.find(item => item.id === characterId) as unknown as VoiceSubject, paid = (hers: VoiceSubject | null) => isPaidProvider(characterTtsConfig(bridge.settings(), hers, model()).provider);
    return paid(card()) && !paid(now);
  };
  if (!bridge.saveCharacterVoice) throw unavailable('这个版本还不能这样改她声音的语速，可以在「角色」页「她的声音」里改。');
  /** What `make` says is to be written, made again where a save of the user's own went first. */
  const put = async (make: () => PaceWrite, guard: AgentCommitGuard): Promise<void> => {
    for (let more = 2; ; more--) {
      const settings = bridge.settings(), was = standing(), at = held(), write = make();
      let late = false;
      const still = () => { guard(); if (!sameChoice(standing(), was) || held() !== at) { late = true; throw unavailable('她的声音刚刚又改过，语速没有改，请再试一次。'); } };
      try {
        if ('voice' in write) await bridge.saveCharacterVoice!(characterId, write.voice, still);
        else await bridge.saveSettings({ ...settings, tts: write.tts }, still, settings, true);
        return;
      } catch (error) { if (!late || more <= 0) throw error; }
    }
  };
  let change: ReturnType<typeof withOwnPace> = null;
  const make = (): PaceWrite => {
    if (startsPaying()) throw unavailable('设置里刚选的付费声音还没写进她的角色卡，写进去就开始花钱，语速没有改。请在「角色」页「她的声音」里再选一次。');
    change = withOwnPace(bridge.settings(), card(), percent, model());
    if (!change) throw unavailable(standing().owed ? '设置里刚选的声音没有自己的语速，什么都没改。' : '她现在用的声音没有自己的语速，什么都没改。');
    return change.write;
  };
  make();
  // At that pace already: nothing to write, but for a voice picked and still owed. She is read in the one it replaced until it is on her card.
  if (reads() === percent && !standing().owed) return { back: async () => {}, wrote: false };
  await put(make, guard);
  if (reads() !== percent) throw unavailable('她声音的语速没有写进去，请在「角色」页「她的声音」里改。');
  const { back } = change!;
  return { wrote: true, back: undo => put(() => {
    const write = startsPaying() ? null : back(bridge.settings(), card());
    if (!write) throw unavailable('她的声音之后又改过了，没有撤回。');
    return write;
  }, undo) };
}
