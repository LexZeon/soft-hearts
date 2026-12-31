// Renderer wiring, 设置: the sense switches of the control window and the fields that say where and how speech is recognised.
// Moved out of settings-wiring.ts (it was at its size limit; docs/claude/2026-12-25-audit-c646-648-pages.md). Nothing here runs on import.
import type { AppSettings } from "../../shared/contracts";
import { DEFAULT_SETTINGS } from "../../shared/foundation/defaults";
import { $, notify } from './shell-wiring';
import { explainRuntimeReply, runtime } from './senses-wiring';
import { save, settings } from './settings-wiring';
/** 识别方式: the local recognizer's panel or the compatible address fields (control window). */
export function syncAsrEngine(): void {
  const local = settings.voiceInput?.engine !== 'compatible', localFields = $('asr-local-fields'), compatibleFields = $('asr-compatible-fields');
  if (localFields) localFields.hidden = !local;
  if (compatibleFields) compatibleFields.hidden = local;
  const raw = settings.voiceInput?.language ?? DEFAULT_SETTINGS.voiceInput!.language;
  const language = $<HTMLSelectElement>('asr-local-language');
  // Mirror the local recognizer's effective setting without rewriting an older or service-specific value.
  const key = raw.trim().toLowerCase().replace(/[-_].*$/, '');
  if (language) language.value = ['zh', 'en', 'yue', 'ja', 'ko'].includes(key) ? key : '';
  const code = $<HTMLInputElement>('asr-language');
  if (code && (local || code !== document.activeElement)) code.value = raw;
}
export function bindSenseControls(): void {
  for (const [id, feature] of [['runtime-voice','voiceInput'],['runtime-screen','screenSharing'],['runtime-camera','cameraLocal'],['runtime-camera-images','cameraImages']] as const)
    $<HTMLInputElement>(id).onchange = event => void window.desktop.setRuntimeState({ [feature]: (event.target as HTMLInputElement).checked })
      // A refused switch flips back (no state change is broadcast for it) and says why.
      .then(reply => { (event.target as HTMLInputElement).checked = reply[feature] === true; explainRuntimeReply(reply); }, error => { (event.target as HTMLInputElement).checked = runtime[feature] === true; notify(String(error), true); });
  // Where and how speech is recognised: the microphone is switched off first; a refused switch changes nothing, puts the control back and says why.
  const changeRecognition = (control: { value: string }, key: 'engine' | 'baseUrl' | 'model' | 'language' | 'apiKey', apply: (input: NonNullable<AppSettings['voiceInput']>) => void) => {
    const change = () => { apply(settings.voiceInput ??= structuredClone(DEFAULT_SETTINGS.voiceInput!)); syncAsrEngine(); void save(); };
    if (!runtime.voiceInput) return change();
    void window.desktop.setRuntimeState({ voiceInput: false, by: 'page' }).then(change, error => {
      control.value = (settings.voiceInput ?? DEFAULT_SETTINGS.voiceInput!)[key] ?? (key === 'engine' ? 'local' : '');
      if (key === 'language') syncAsrEngine();
      notify(String(error), true);
    });
  };
  $<HTMLSelectElement>('asr-engine').onchange = event => {
    const select = event.target as HTMLSelectElement, engine = select.value === 'compatible' ? 'compatible' : 'local';
    changeRecognition(select, 'engine', input => { input.engine = engine; });
  };
  const localLanguage = $<HTMLSelectElement>('asr-local-language');
  if (localLanguage) localLanguage.onchange = () => {
    const value = localLanguage.value;
    changeRecognition(localLanguage, 'language', input => { input.language = value; });
  };
  for (const [id, key] of [['asr-url','baseUrl'],['asr-model','model'],['asr-language','language'],['asr-key','apiKey']] as const)
    $<HTMLInputElement>(id).onchange = event => {
      const field = event.target as HTMLInputElement, value = field.value.trim();
      changeRecognition(field, key, input => {
        if (key === 'baseUrl' && input.baseUrl !== value) input.apiKey = '';
        input[key] = value;
      });
    };
}
