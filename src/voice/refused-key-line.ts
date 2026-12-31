// A paid voice refused her key (2026-12-26): the line she reads stays without sound, and the window that reads is often the companion's,
// which shows no failure notices, so the user was told nothing anywhere. The control window says which voice and what to do; the companion
// shows no more than before. Only this one kind of failure: the others stay as they were.
import { registerUiMessages } from '../../shared/foundation/ui-language';
import { uiText } from '../foundation/ui-language';

export type RefusedKeyVoice = 'fish' | 'bailian';
const LINES: Readonly<Record<RefusedKeyVoice, string>> = {
  // ui-zh-ok: shown through uiText below; its English is registered right under
  fish: 'Drama 3 的 API Key 不对或已经失效，她的话没有读出声。到 fish.audio 的「API 密钥」页重新复制，填进朗读设置。',
  // ui-zh-ok: shown through uiText below; its English is registered right under
  bailian: '百炼没有接受这次朗读的 Key 或权限，她的话没有读出声。到朗读设置里核对 Key、地域、模型和音色。',
};
registerUiMessages({
  en: {
    [LINES.fish]: 'The Drama 3 API key is wrong or no longer valid, so her words were not read aloud. Copy it again from the API keys page on fish.audio into the reading settings.',
    [LINES.bailian]: 'Bailian did not accept the key or its permissions, so her words were not read aloud. Check the key, region, model and voice in the reading settings.',
  },
});

/** Which voice refused the key, from the host's own sentence for it (electron/voice/tts.ts); null for every other failure. */
export function refusedKeyVoice(message: string): RefusedKeyVoice | null {
  // ui-zh-ok: the host's own sentence, matched, never shown from here
  if (message.includes('Drama 3 的 API Key 不对')) return 'fish';
  // ui-zh-ok: the host's own sentence, matched, never shown from here
  return /百炼语音返回 HTTP 40[13]|百炼语音拒绝了请求/u.test(message) ? 'bailian' : null;
}

/**
 * Off until the user has decided (asked 2026-12-26): on 2026-11-03 the user chose that a reading that failed is simply not read, with no
 * notice. A refused key is the one failure that never passes by itself, so this line is proposed, not switched on. Off: nothing is sent
 * between the windows and every failure goes the way it went before.
 */
export const REFUSED_KEY_SAID: boolean = false;

export interface RefusedKeyPorts {
  /** Whether the line is said at all: REFUSED_KEY_SAID in the app. */
  on: boolean;
  /** This is the control window: the line is said here. Otherwise it is sent on to it. */
  controls(): boolean;
  say(line: string): void;
  send(message: { keyRefused: RefusedKeyVoice }): void;
  page?: Pick<Document, 'visibilityState' | 'addEventListener'>;
}

export class RefusedKeyNotice {
  /** Waiting for the control window to be looked at: a short line said to a hidden window is never seen. */
  private waiting: RefusedKeyVoice | null = null;
  constructor(private readonly ports: RefusedKeyPorts) {
    ports.page?.addEventListener('visibilitychange', () => { if (this.waiting) this.tell(this.waiting); });
  }
  /** A reading of this window failed. True: said here in place of the general failure line. */
  failed(message: string): boolean {
    if (!this.ports.on) return false;
    const voice = refusedKeyVoice(message);
    if (!voice) return false;
    if (!this.ports.controls()) { this.ports.send({ keyRefused: voice }); return false; }
    this.tell(voice);
    return true;
  }
  /** A message of the channel between the two windows. */
  heard(data: unknown): void {
    if (!this.ports.on) return;
    const voice = data && typeof data === 'object' ? (data as { keyRefused?: unknown }).keyRefused : undefined;
    if ((voice === 'fish' || voice === 'bailian') && this.ports.controls()) this.tell(voice);
  }
  /** She was heard again, in either window: an unseen line is no longer true. */
  sounded(): void { this.waiting = null; }
  private tell(voice: RefusedKeyVoice): void {
    if (this.ports.page?.visibilityState === 'hidden') { this.waiting = voice; return; }
    this.waiting = null;
    this.ports.say(uiText(LINES[voice]));
  }
}
