// The user profile page in the companion window (docs/claude/2026-12-24-nickname-small.md). Four things on that page are the control
// window's only, on purpose: 「把已经记下的也删掉」 (EraseRecordedOption.ts says where it is), her page about you (her own writing about the user), 「让她自己留心」 (a switch that also uses more Claude
// usage, and her own notes) and the card's milestone (read through the character archive). The host refuses them from the companion
// window, so that window does not draw them; it says where they are and takes the user there. Nothing is opened for it.
import { registerUiMessages } from '../../shared/foundation/ui-language';
import { uiText } from '../foundation/ui-language';
import { refusalSentence } from '../foundation/remote-error';

/** The calls the companion window must not make; the page draws a section only when its call is there. */
export const CONTROL_ONLY_PROFILE_CALLS = ['herAlarms', 'herNotePage', 'getCharacterArchive', 'eraseRecorded'] as const;

type OpenControls = { openControls(page?: string, focus?: { anchor: string }): Promise<unknown> };

registerUiMessages({
  en: {
    '在控制窗口里看的': 'Kept in the control window',
    '「她眼中的你」和「让她自己留心（闹钟）」是她写下的话和你的开关，只在控制窗口里看和改。':
      '“You, as she sees you” and “Let her keep things in mind (alarms)” hold her own words and your switch; they are seen and changed only in the control window.',
    '去看「她眼中的你」': 'Open “You, as she sees you”',
    '去看闹钟': 'Open her alarms',
  },
  'zh-CN': {},
});

const ITEMS = ['user-profile-her-note', 'user-profile-her-alarms'];

/** Control window, a jump that names one of those items: the page it is on is opened (a closed panel would only show its button), and
 *  this waits, at most `tries` x 150 ms, until the item is drawn and has stopped moving. Any other name: nothing happens. */
export async function revealProfileItem(anchor: unknown, doc: Document, tries = 20, wait = () => new Promise<void>(done => { setTimeout(done, 150); })): Promise<void> {
  if (typeof anchor !== 'string' || !ITEMS.includes(anchor)) return;
  const toggle = doc.getElementById('user-profile-toggle');
  if (toggle && toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
  let last: number | null = null;
  for (let n = 0; n < tries; n += 1) {
    const item = doc.getElementById(anchor), top = item?.getClientRects().length ? item.getBoundingClientRect().top : null;
    if (top !== null && top === last) return;
    last = top;
    await wait();
  }
}

/** The page's ports for the companion window, and the one section that stands in for what it leaves out. */
export function companionProfile<T extends OpenControls>(desktop: T, doc: Document): { api: T; elsewhere: HTMLElement } {
  const api = { ...desktop } as Record<string, unknown>;
  for (const call of CONTROL_ONLY_PROFILE_CALLS) delete api[call];
  const node = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) => { const made = doc.createElement(tag); if (text !== undefined) made.textContent = text; return made; };
  const section = node('section'); section.className = 'user-profile-nickname user-profile-elsewhere';
  const said = node('p'); said.setAttribute('role', 'status');
  const tools = node('div'); tools.className = 'user-profile-actions';
  for (const [text, anchor] of [['去看「她眼中的你」', 'user-profile-her-note'], ['去看闹钟', 'user-profile-her-alarms']] as const) {
    const button = node('button', uiText(text)); button.type = 'button';
    button.onclick = () => { said.textContent = ''; void desktop.openControls('user-profile', { anchor }).catch(problem => { said.textContent = refusalSentence(problem); }); };
    tools.append(button);
  }
  section.append(node('strong', uiText('在控制窗口里看的')), node('p', uiText('「她眼中的你」和「让她自己留心（闹钟）」是她写下的话和你的开关，只在控制窗口里看和改。')), tools, said);
  return { api: api as T, elsewhere: section };
}
