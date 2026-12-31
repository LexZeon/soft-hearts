// The lower audition button in the voice panel (Codex T-1613, T-1615). It does two things when pressed: it saves what the form says, then it
// plays. So its words say both, and name the voice that will really play: her own choice if she has one, else the default being edited.
// (Before, it said 「试听当前角色」 for any cloud field on screen and 「试听系统语音」 otherwise, and the second could play her instrument.)
import { uiText } from '../foundation/ui-language';
import type { TtsProvider } from '../../shared/voice/tts';

/** The label of the save-and-listen button for the voice that will be played. */
export function auditionButtonLabel(playing: TtsProvider): string {
  switch (playing) {
    case 'fish': return uiText('保存并试听 Drama 3');
    case 'bailian': return uiText('保存并试听百炼');
    case 'instrument': return uiText('保存并试听乐器声');
    default: return uiText('保存并试听系统声音');
  }
}
