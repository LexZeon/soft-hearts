// Under 「允许记录」 on the user profile page, while it is off: what off means, and the separate option that deletes. Nothing is deleted without its two clicks: the first
// says what goes, the second does it. Drawn by UserProfilePanel; the companion window has no such call, so there it only says where the option is.
import { registerUiMessages } from '../../shared/foundation/ui-language';
import type { UserProfileExpected, UserProfileView, UserRecordedEraseResult } from '../../shared/memory/user-profile-ui';
import { uiText } from '../foundation/ui-language';

registerUiMessages({
  en: {
    '关掉它不会删掉记过的：她不看、不用，也不记新的；没删过的，再打开就回来。': 'Turning this off does not delete what was noted. She does not read it or use it, and notes nothing new. Whatever you have not deleted is back when you turn it on.',
    '把已经记下的也删掉': 'Also delete what was noted',
    '想把记过的也删掉，到控制窗口的「画像与称呼」里点。': 'To delete what was noted as well, use “Profile & names” in the control window.',
    '会删掉：她记得的事、她眼中的你、最打动她的一件事、猜拳和喂食的记录、拉过的钩和你们常做的动作、你的声纹。': 'This deletes: what she remembers, “You, as she sees you”, the thing that moved her most, the rock-paper-scissors and feeding records, your pinky promises and the gestures the two of you share, and your voiceprint.',
    '所有角色的都会删，删了就找不回来，这次删的不进「最近删除的」；以前已经在那里面的还在。': 'It covers every character and cannot be brought back; what goes now does not go to “Recently deleted”, and whatever was already there stays there.',
    '画像、日记、回顾和聊天不在里面，要删就在各自的地方删。': 'Your profile, the diary, the look-backs and the chats are not part of this; delete those where they are.',
    '确认，全部删掉': 'Yes, delete it all', '不删，留着': 'Keep it',
    '已经删掉了。': 'It has been deleted.', '有几样正被别的程序占着，还没删掉；下次打开应用时会接着删。': 'A few things are in use by another program and are not deleted yet. The app will finish the next time it starts.',
  },
  'zh-CN': {},
});

export class EraseRecordedOption {
  private asking = false;
  private busy = false;
  private said = '';
  /** Moves when the page is another one: an answer that comes after says nothing on it. */
  private turn = 0;
  constructor(private readonly doc: Document, private readonly redraw: () => void, private readonly fail: (problem: unknown) => void,
    private readonly erase: ((page: UserProfileExpected) => Promise<UserRecordedEraseResult>) | null) {}

  /** Another page, or this one closed: the question is not left open. */
  reset(): void { this.turn++; this.asking = false; this.busy = false; this.said = ''; }

  /** What stands under the switch; nothing while it is on. */
  render(view: UserProfileView, blocked: boolean): HTMLElement[] {
    if (view.enabled) { this.reset(); return []; }
    const box = this.node('div'); box.className = 'user-profile-recorded';
    box.append(this.node('p', uiText('关掉它不会删掉记过的：她不看、不用，也不记新的；没删过的，再打开就回来。')));
    if (!this.erase) { box.append(this.node('p', uiText('想把记过的也删掉，到控制窗口的「画像与称呼」里点。'))); return [box]; }
    const tools = this.node('div'); tools.className = 'user-profile-actions';
    if (this.asking) {
      const what = this.node('div'); what.className = 'user-profile-recorded-what'; what.setAttribute('role', 'group'); what.setAttribute('aria-label', uiText('把已经记下的也删掉'));
      what.append(this.node('strong', uiText('把已经记下的也删掉')), this.node('p', uiText('会删掉：她记得的事、她眼中的你、最打动她的一件事、猜拳和喂食的记录、拉过的钩和你们常做的动作、你的声纹。')), this.node('p', uiText('所有角色的都会删，删了就找不回来，这次删的不进「最近删除的」；以前已经在那里面的还在。')), this.node('p', uiText('画像、日记、回顾和聊天不在里面，要删就在各自的地方删。')));
      const sure = this.button(uiText('确认，全部删掉'), () => void this.run(view)); sure.className = 'user-profile-recorded-sure';
      sure.disabled = blocked || this.busy;
      const keep = this.button(uiText('不删，留着'), () => { this.asking = false; this.redraw(); }); keep.disabled = this.busy;
      tools.append(keep, sure); what.append(tools); box.append(what);
    } else {
      const option = this.button(uiText('把已经记下的也删掉'), () => { this.asking = true; this.said = ''; this.redraw(); }); option.disabled = blocked;
      option.id = 'erase-recorded';
      tools.append(option); box.append(tools);
    }
    const said = this.node('p', this.said); said.setAttribute('role', 'status'); box.append(said);
    return [box];
  }

  private async run(view: UserProfileView): Promise<void> {
    if (this.busy || !this.erase) return;
    const turn = ++this.turn; this.busy = true; this.redraw();
    try {
      const { left } = await this.erase({ scopeId: view.scopeId, generation: view.generation, revision: view.revision });
      if (turn === this.turn) { this.asking = false; this.said = left ? uiText('有几样正被别的程序占着，还没删掉；下次打开应用时会接着删。') : uiText('已经删掉了。'); }
    } catch (problem) { if (turn === this.turn) this.fail(problem); }
    finally { if (turn === this.turn) { this.busy = false; this.redraw(); } }
  }
  private node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
    const node = this.doc.createElement(tag); if (text !== undefined) node.textContent = text; return node;
  }
  private button(text: string, action: () => void): HTMLButtonElement {
    const button = this.node('button', text); button.type = 'button'; button.onclick = action; return button;
  }
}
