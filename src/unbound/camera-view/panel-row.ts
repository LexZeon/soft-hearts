/** I-271: the full-screen small panel's 「看她的镜头」: the presets, back to how it was, and 「自己调」 (the box closes and the frame opens round her). DOM only. */
import { uiText } from '../../foundation/ui-language';
import { CAMERA_PRESETS } from '../../../shared/unbound/camera-view/setup';
import type { CameraTell } from '../../../shared/unbound/camera-view';
import { CAMERA_TEXT } from './edit';

export type CameraClick = Extract<CameraTell, { type: 'do' }>['what'];
type Make = (tag: string, className: string, text?: string) => HTMLElement;

export function cameraRows(make: Make, choose: (what: CameraClick) => void): HTMLElement[] {
  const button = (what: CameraClick) => {
    const node = make('button', 'senses-pick', uiText(CAMERA_TEXT[what])) as HTMLButtonElement;
    node.type = 'button'; node.dataset.key = `camera:${what}`;
    node.addEventListener('click', () => choose(what));
    return node;
  };
  const head = make('div', 'senses-row senses-watch'), chips = make('div', 'senses-camera');
  head.dataset.sense = 'camera-view';
  head.append(make('span', 'senses-name', uiText(CAMERA_TEXT.title)), make('span', ''), button('edit'));
  chips.append(...[...CAMERA_PRESETS, 'reset' as const].map(button));
  return [head, chips];
}
