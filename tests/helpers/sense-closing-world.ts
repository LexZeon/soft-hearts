// A turn that may close a sense: the small call is faked, the cards, the switches' facts and the tap are not (electron/brain/she-hears/closing.ts, also.ts).
import { DEFAULT_SETTINGS } from '../../shared/foundation/defaults';
import type { ChatSettingCardView } from '../../shared/brain/chat-settings';
import { DEFAULT_MUSIC_SETTINGS } from '../../shared/senses';
import { ChatSettingProposals } from '../../electron/brain/chat-settings';
import { offerSetting } from '../../electron/brain/she-hears/offer';

export type On = Partial<Record<'camera' | 'screen' | 'sound' | 'rhythm' | 'face' | 'mic' | 'windows' | 'call', boolean>>;
export const CAMERA = 'sense_camera', SCREEN = 'sense_screen', SOUND = 'sense_system_audio', MIC = 'voice_input';

/** `on`: what is open now; the tap changes it. `answer`: what the small call says. */
export function world(on: On, answer: object | string = { id: null }, more: { hears?: boolean; stuck?: string; graver?: boolean; /** The background judge still reads what the user said (electron/safety/still-read.ts). */ stillRead?: () => Promise<void> | null; meanwhile?: () => void; never?: boolean; hangs?: string } = {}) {
  const cards: ChatSettingCardView[] = [], asked: string[] = [], applied: string[] = [], outcomes: string[] = [], now = { ...on };
  const settings = structuredClone(DEFAULT_SETTINGS);
  const perception = () => ({ camera: !!now.camera, cameraImages: !!now.camera, cameraPose: false, screen: !!now.screen, faceCheck: !!now.face,
    systemAudio: { music: !!now.sound, movie: false }, ...(now.rhythm ? { systemAudioRhythmOnly: true } : {}) });
  const proposals = new ChatSettingProposals({ settings: () => settings, send: (_owner, card) => { cards.push(card); }, graver: () => more.graver === true, stillRead: () => more.stillRead?.() ?? null,
    hears: { on: () => more.hears !== false, note: outcome => { outcomes.push(outcome); },
      ...(more.never ? { timeoutMs: 1 } : {}),
      ask: async (prompt, system, signal) => { asked.push(system + '\n' + prompt); more.meanwhile?.(); if (more.never) await new Promise((_, no) => { signal.addEventListener('abort', () => no(new Error('stopped'))); }); return typeof answer === 'string' ? answer : JSON.stringify(answer); } } });
  const switches: Record<string, keyof On> = { [CAMERA]: 'camera', [SCREEN]: 'screen', [SOUND]: 'sound', sense_face_check: 'face' };
  proposals.connect(async (id, value) => { applied.push(`${id}=${value}`); if (more.hangs === id) await new Promise(() => {}); const previous = id === MIC ? !!now.mic : id === 'window_places' ? !!now.windows : null; if (id === MIC) now.mic = value === true; if (id === 'window_places') now.windows = value === true; return { ok: true, result: { previous, value } } as never; },
    { extras: () => ({ voiceInput: !!now.mic, voiceCall: !!now.call, host: { uiLanguage: 'system', music: DEFAULT_MUSIC_SETTINGS, windowPlaces: !!now.windows } }) as never,
      senses: { read: () => ({ perception: perception(), facePhase: 'ready' }) as never,
        apply: async (id, value) => { applied.push(`${id}=${value}`); if (more.hangs === id) await new Promise(() => {}); if (more.stuck === id) return { ok: true, result: { before: false, after: false } } as never; const before = !now[switches[id]!] && !(id === SOUND && now.rhythm); now[switches[id]!] = value !== 'off'; if (id === SOUND) now.rhythm = false; return { ok: true, result: { before, after: true } } as never; } } });
  /** A line of the user's, heard by her (her mark) or with a block of hers. */
  const say = async (text: string, block?: object, pasted?: unknown, still?: () => boolean) => {
    const { ticket } = proposals.beginTurn(text, undefined, pasted as never);
    const shown = await new Promise<boolean>(done => offerSetting(proposals, { ticket, owner: 1, replyId: 'r1', raw: block ? JSON.stringify(block) : null, wanted: true, ...(still ? { still } : {}) }, done));
    const open = cards.filter(card => card.state === 'open').at(-1);
    return shown ? open ?? null : null;
  };
  return { say, proposals, cards, asked, applied, outcomes, now, tap: (choiceId: string) => proposals.choose(1, { proposalId: cards.at(-1)!.proposalId, choiceId }) };
}
