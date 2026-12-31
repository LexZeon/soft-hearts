import { uiText } from '../foundation/ui-language';
import type { AudioReadingView } from '../../shared/voice';
import { listenMusicSwitchOn, listenWordsOn } from '../../shared/senses/listen-together';

/**
 * I-016 一起听 (docs/claude/2026-11-03-listen-together.md): the one switch 「和她一起听」 in the companion's sound panel. It replaces the
 * four reading switches and the audio-rhythm button: on = the computer's sound, rhythm (M1, as before) and words (local
 * transcription) together; the microphone is not part of it. The host owns everything; this only shows and asks.
 */
export interface ListenSwitchFacts {
  view: AudioReadingView | null;
  /** The host's rhythm intent for the computer's sound (audio capture slot). */
  systemDance: boolean;
  /** A current rhythm frame reached the stage. */
  danceActive: boolean;
}

/** The status line under the switch (fixed shapes, Chinese source keys). */
export function listenSwitchStatus(facts: ListenSwitchFacts): string {
  if (!listenMusicSwitchOn(facts.view, facts.systemDance)) return facts.view?.sources['system-audio'].movie?.intent === true ? '关着。在听台词的是「和她一起看」，要停就点眼睛按钮' : '关着'; // I-187: 一起看's dialogue is not this switch
  // Words off: no local component yet, or 识别方式 is the compatible address (Codex T-207); her notice says which and what to do.
  if (!listenWordsOn(facts.view)) return '只听得到节奏：本机识别能用时，才听得懂歌词和对白';
  const capture = facts.view!.sources['system-audio'].capture;
  if (capture.phase === 'paused') return '你说话或她朗读时，先停一下';
  if (capture.phase === 'error') return '没能听到电脑的声音，请关掉再打开';
  if (capture.phase !== 'ready') return '正在准备…';
  return '在听：节奏、歌词和对白都在这台电脑上分析';
}

export const LISTEN_SWITCH_NOTE = '听的是电脑里放的声音，不是麦克风。声音只在这台电脑上转成文字。需要的文字会交给你的 Claude：整理笔记、你问到、聊到正在放的东西、她想开口时；和她一起看时（屏幕共享也开着），你发的话一般都会带上刚听到的几句，开会、通话的声音也算。通话、开会这类只是说话的声音不记。';

/** I-089 item 4: opening the switch also lets her read what Windows says is playing; said here, next to the switch, where it is turned on. */
export const LISTEN_PLAYING_NOTE = '打开后，她也会读到 Windows 报告的"正在播放"：歌名、歌手、哪个播放器，浏览器里视频的标题也算。这台电脑上只放在内存里，不存下来；你问到、聊到正在放的东西、她想开口时会交给你的 Claude，和她一起看时你发的话一般都会带上它。「和她一起听」（听得到歌词和对白时）和「和她一起看」有一个开着就会读；只听得到节奏时不读，两个都关掉就不再读。';

export class ListenTogetherSwitch {
  readonly element: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly status: HTMLOutputElement;
  private facts: ListenSwitchFacts = { view: null, systemDance: false, danceActive: false };
  private pending: boolean | null = null;
  private operation = 0;
  private disposed = false;

  constructor(container: HTMLElement, private readonly actions: { set(enabled: boolean): Promise<unknown> }) {
    this.element = document.createElement('section');
    this.element.className = 'listen-together-switch';
    this.element.dataset.moodUi = 'true';
    const label = document.createElement('label');
    label.className = 'listen-together-switch__choice';
    this.input = document.createElement('input');
    this.input.type = 'checkbox'; this.input.checked = false; this.input.disabled = true;
    this.input.dataset.role = 'listen-together';
    const title = document.createElement('span'); title.textContent = uiText('和她一起听');
    this.status = document.createElement('output');
    this.status.className = 'listen-together-switch__status';
    this.status.setAttribute('aria-live', 'polite');
    this.input.onchange = () => { void this.request(this.input.checked); };
    label.append(this.input, title);
    const note = document.createElement('p'); note.className = 'listen-together-switch__note'; note.textContent = uiText(LISTEN_SWITCH_NOTE);
    const playing = document.createElement('p'); playing.className = 'listen-together-switch__note'; playing.textContent = uiText(LISTEN_PLAYING_NOTE);
    this.element.append(label, this.status, note, playing);
    container.append(this.element);
    this.render();
  }

  update(facts: ListenSwitchFacts): void { if (!this.disposed) { this.facts = facts; this.render(); } }
  get on(): boolean { return listenMusicSwitchOn(this.facts.view, this.facts.systemDance); }

  dispose(): void { this.disposed = true; this.operation++; this.input.onchange = null; this.input.disabled = true; this.element.remove(); }

  private async request(enabled: boolean): Promise<void> {
    if (this.disposed || !this.facts.view) return;
    const operation = ++this.operation;
    this.pending = enabled; this.render();
    try { await this.actions.set(enabled); } catch { /* the host's state below is the truth; the error was already shown */ }
    if (this.disposed || operation !== this.operation) return;
    this.pending = null; this.render();
  }

  private render(): void {
    this.input.disabled = this.disposed || !this.facts.view;
    this.input.checked = this.pending ?? this.on;
    this.input.setAttribute('aria-busy', String(this.pending !== null));
    this.status.textContent = this.pending !== null ? uiText(this.pending ? '正在打开…' : '正在关掉…') : uiText(listenSwitchStatus(this.facts));
    this.status.dataset.active = String(this.on);
  }
}
