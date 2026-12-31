// Codex T-1771 (2026-12-20): a voice chosen for her in the settings that her card did not take up after all (shared/voice/card-voice-owed.ts) is told
// to the owner once, where they can read it. The host offers it with every card state it sends (CharacterCardState.voiceSetAside) and never takes it
// away by itself; only the control window shows it, only while that window can be read, as a notice with the whole reason one click away, and only
// then says so (cardVoiceNoticeShown). A hidden or not yet loaded window, or the companion window, never swallows it; a restart before it was shown
// offers it again; once shown it is not offered again in any window.
import type { CharacterCardState } from '../../shared/foundation/character-card';
import type { VoiceSetAsideReason } from '../../shared/foundation/voice-owed';
import { uiTemplate, uiText } from '../foundation/ui-language';

/** The reason in the owner's words: never "you changed the voice" (switching models is no voice choice and sets nothing aside). */
export function setAsideText(reason: VoiceSetAsideReason, name: string): { summary: string; detail: string } {
  return reason === 'card-changed' ? {
    summary: uiTemplate`之前没写进「${name}」角色卡的声音没有补上：她的角色卡后来被改过。`,
    detail: uiTemplate`你在声音设置里给「${name}」选的声音，当时没能写进她的角色卡。那之后她角色卡上的声音被别的操作改过（比如用角色卡文件更新过她），所以没有补写，她保持角色卡现在的声音。想用那个声音，在声音设置或她的角色页里再选一次就好。`,
  } : {
    summary: uiTemplate`之前没写进「${name}」角色卡的声音没有补上：没法确认它还是你最后的选择。`,
    detail: uiTemplate`这条没写进「${name}」角色卡的声音记录是旧版本留下的，里面没有能证明它还是你最后一次选择的信息，所以没有补写，她保持角色卡现在的声音。想用那个声音，在声音设置或她的角色页里再选一次就好。`,
  };
}

export interface SetAsidePorts {
  /** The owner can read this window now (it is shown, not hidden or minimized). */
  readable(): boolean;
  /** Calls `then` once, the next time the window can be read; returns a way to stop waiting. */
  whenReadable(then: () => void): () => void;
  /** Shows one notice with its details one click away; false when it could not be shown (the notice area is not up yet). */
  show(summary: string, detail: string): boolean;
  /** Tells the host these were shown. */
  shown(keys: string[]): Promise<unknown>;
}

/** Readable = the page is visible; waiting = the next visibilitychange that makes it so (a document, so a test can hand in its own). */
export function pageReadable(doc: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>): Pick<SetAsidePorts, 'readable' | 'whenReadable'> {
  const readable = () => doc.visibilityState === 'visible';
  return { readable, whenReadable: then => {
    const on = () => { if (!readable()) return; doc.removeEventListener('visibilitychange', on); then(); };
    doc.addEventListener('visibilitychange', on);
    return () => doc.removeEventListener('visibilitychange', on);
  } };
}

export class SetAsideNotices {
  private readonly done = new Set<string>();
  private latest: CharacterCardState | null = null;
  private stop: (() => void) | null = null;
  constructor(private readonly ports: SetAsidePorts) {}
  /** Every card state the control window gets (a state that does not mention them keeps what the host said last). */
  apply(state: CharacterCardState): void {
    if (state.voiceSetAside === undefined) return;
    this.latest = state;
    const open = state.voiceSetAside.filter(item => !this.done.has(item.key));
    if (!open.length) return;
    if (!this.ports.readable()) { this.stop ??= this.ports.whenReadable(() => { this.stop = null; if (this.latest) this.apply(this.latest); }); return; }
    const name = (id: string) => state.cards.find(card => card.id === id)?.name || uiText('她');
    const texts = open.map(item => setAsideText(item.reason, name(item.id)));
    const summary = texts.length === 1 ? texts[0]!.summary : uiTemplate`${texts[0]!.summary}（还有 ${texts.length - 1} 条，见详情）`;
    if (!this.ports.show(summary, texts.map(text => text.detail).join('\n\n'))) return;
    for (const item of open) this.done.add(item.key);
    void this.ports.shown(open.map(item => item.key)).catch(() => {}); // not written down: offered again after the next start, never twice in this window
  }
  dispose(): void { this.stop?.(); this.stop = null; this.latest = null; }
}
