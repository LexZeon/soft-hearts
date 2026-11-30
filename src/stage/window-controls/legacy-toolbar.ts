// no-pet-ok-file: names the existing element ids and class names of the small window (pet-toolbar, pet-camera-sharing, ...), which keep their old names
/**
 * I-259 step 0: the small window's toolbar exactly as it was written by hand in renderPet (src/stage/PetUI.ts) before the controls were
 * registered. It is what the small window draws while the 「登记表」 switch is off; tests/i259-window-registry.test.ts checks that the
 * markup generated from the table (registry.ts) says the same thing, so the switch changes nothing the user can see.
 * Retire this file (and the switch) once the registry path has been the default for a release.
 */
import { icon } from '../../foundation/icons';
import { uiHtml } from '../../foundation/ui-language';

export function handWrittenToolbarMarkup(): string {
  return uiHtml`
      <button id="pet-move-window" title="按住拖动窗口" aria-label="按住拖动窗口">${icon('move')}</button>
      <button id="pet-always-on-top" type="button" title="始终置顶" aria-label="始终置顶" aria-pressed="false" disabled>${icon('pin')}</button>
      <button id="pet-size-toggle" title="进入窗口调整模式" aria-label="窗口调整模式" aria-pressed="false">${icon('size')}</button>
      <button id="pet-camera-edit" title="调整镜头" aria-label="调整镜头" aria-pressed="false">${icon('sliders')}</button>
      <button id="pet-voice-input" title="语音输入：关闭" aria-label="语音输入" aria-pressed="false">${icon('mic')}</button><button id="pet-voice-input-sources" class="pet-source-caret" type="button" title="选麦克风" aria-label="选麦克风" aria-haspopup="menu" aria-expanded="false">▾</button>
      <button id="pet-screen-sharing" title="屏幕共享：关闭" aria-label="屏幕共享" aria-pressed="false">${icon('screen')}</button><button id="pet-screen-sharing-sources" class="pet-source-caret" type="button" title="选屏幕或窗口" aria-label="选屏幕或窗口" aria-haspopup="menu" aria-expanded="false">▾</button>
      <button id="pet-watch-together" title="和她一起看" aria-label="和她一起看" aria-pressed="false">${icon('eye')}</button>
      <button id="pet-camera-sharing" title="摄像头共享：关闭" aria-label="摄像头共享" aria-pressed="false">${icon('camera')}<span class="pet-panel-chevron" aria-hidden="true">▾</span></button>
      <button id="pet-system-audio-sharing" title="读取本机音频" aria-label="读取本机音频" aria-expanded="false" aria-controls="ambient-audio-controls" aria-pressed="false">${icon('music')}<span class="pet-panel-chevron" aria-hidden="true">▾</span></button>
      <button id="pet-developer-mode" title="开发者模式：关闭" aria-label="开发者模式" aria-pressed="false">${icon('terminal')}</button>
      <button id="notice-details" class="notice-details-button" type="button" title="查看问题详情" aria-label="查看问题详情" hidden>${icon('terminal')}</button>
      <button id="open-controls" title="打开控制窗口" aria-label="打开控制窗口">${icon('cpu')}</button>
      <button id="user-profile-toggle" type="button" title="用户画像" aria-label="用户画像" aria-controls="user-profile-panel" aria-expanded="false">${icon('chat')}</button>
      <button id="pet-read-reply" type="button" title="查看完整回复" aria-label="查看完整回复" disabled>${icon('chat')}</button>
      <button id="pet-toolbar-toggle" type="button" title="收起工具栏" aria-label="收起工具栏" aria-expanded="true" aria-controls="pet-toolbar">&gt;</button>
      <output id="pet-window-size" class="pet-window-size" aria-label="当前窗口尺寸"></output>
    `;
}
