/**
 * I-268 「部位」 (a prototype in the lab): which of her head, face, hands, chest and waist were found on this model, a label on each
 * found one, and for the rest one click on her to say where it is. What is said is kept for this model on the host. 「请 Claude 帮我找」
 * only shows what would be sent: nothing is sent and no usage is spent.
 */
import { Raycaster, Vector2, Vector3, type Bone, type Camera, type SkinnedMesh } from 'three';
import { PART_KEYS, type PartKey, type PartPicks } from '../../../shared/stage/part-picks';
import type { StandardBone } from '../../../shared/foundation/universal-skeleton';
import { registerUiMessages } from '../../../shared/foundation/ui-language';
import { ASSISTANT_NAME } from '../../../shared/foundation/assistant-name';
import { uiText } from '../../foundation/ui-language';
import { findSoftParts } from '../deform/find';
import type { DeformContext } from '../deform/tool';
import { applyPartPicks, eyeWithoutHead, pickAt, slotBones } from '../part-picks';
import { el } from './lab-panel';

registerUiMessages({ en: {
  '部位': 'Parts of her',
  '找得到的标在她身上。没认出的，点那一行的「指给她」，再在她身上点一下。': 'What was found is labelled on her. For the rest, press “Point” on its row, then click the spot on her.',
  '头': 'Head', '脸': 'Face', '左眼': 'Left eye', '右眼': 'Right eye', '左手': 'Left hand', '右手': 'Right hand', '胸口': 'Chest', '腰': 'Waist',
  '认出来了：{0}': 'Found: {0}', '没认出': 'Not found', '你点的那里是跟着上身动的，腰还没认出': 'The spot you clicked moves with her upper body, so the waist is not found yet', '你指的：{0}': 'You pointed: {0}', '脸是从头和眼睛量出来的': 'The face is measured from the head and the eyes',
  '指给她': 'Point', '在她身上点一下「{0}」在哪（左右按她自己的左右）': 'Click on her where “{0}” is (left and right are hers)',
  '这里没点到她。': 'That click missed her.', '还没认出头，眼睛认不了。': 'Her head is not found yet, so an eye cannot be.', '记住': 'Keep', '忘掉我指的': 'Forget my clicks', '模型已经换过了，什么都没改。': 'The model has been changed since: nothing was altered.', '还没有指过任何部位。': 'Nothing has been pointed at yet.', '记住了，这个模型以后按这些部位来。': 'Kept: this model is read this way from now on.',
  '忘掉了，这个模型照程序自己认的来。': 'Forgotten: the model is read as the program finds it.', '没有记住：{0}': 'Not kept: {0}',
  '请 {0} 帮我找': 'Ask {0} to find them', '会发出什么': 'What would be sent', '现在没有认不出的部位。': 'Every part is found right now.',
  '按下去会把她正面、侧面两张图和没认出的部位名字发给你自己的 {0}，用掉你一次带图的用量。{0} 只回部位在哪，你看过、点「记住」才算数。':
    'Pressing it would send your own {0} two pictures of her (front and side) and the names of the parts not found, and would use one picture call of your usage. {0} only answers where they are, and nothing is kept until you have looked and pressed “Keep”.',
  '发出去（这一版还没接上，什么都不会发）': 'Send (not connected in this version: nothing is sent)',
} });

const NAME: Record<PartKey | 'face', string> = { head: '头', face: '脸', eyeLeft: '左眼', eyeRight: '右眼', handLeft: '左手', handRight: '右手', chest: '胸口', waist: '腰' };
const SLOT: Record<PartKey, readonly StandardBone[]> = { head: ['head'], eyeLeft: ['eyeLeft'], eyeRight: ['eyeRight'], handLeft: ['wristLeft'], handRight: ['wristRight'],
  chest: ['upperBody2', 'upperBody'], waist: ['lowerBody'] };
const ROWS: readonly (PartKey | 'face')[] = ['head', 'face', ...PART_KEYS.filter(key => key !== 'head')];

export interface PartsPanelPorts {
  readonly mesh: SkinnedMesh;
  readonly camera: Camera;
  readonly view: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  /** The picks saved for this model. */
  readonly saved: PartPicks | null;
  /** Keeps (null: forgets) this model's picks; false: the model was changed since the lab read it. */
  keep(picks: PartPicks | null): Promise<boolean>;
  /** The soft layer is made again from the new reading. */
  found(context: DeformContext | null): void;
  /** A picture of her from the front and from the side, as she would be sent. */
  pictures(): string[];
}

/** Keeping reloads the lab, and with it this panel: the answer is carried over to the new one. */
let carried: { text: string; at: number } | null = null;

export class PartsPanel {
  private picks: PartPicks;
  private asking: PartKey | null = null;
  private context: DeformContext | null = null;
  private readonly box = el('div', 'parts');
  private readonly rows = el('div');
  private readonly note = el('p', 'hint');
  private readonly preview = el('div', 'group');
  private readonly labels = new Map<PartKey | 'face', HTMLElement>();
  private pressed: { x: number; y: number } | null = null;

  constructor(parent: HTMLElement, private readonly ports: PartsPanelPorts) {
    this.picks = { ...ports.saved };
    this.note.setAttribute('role', 'status');
    if (carried && Date.now() - carried.at < 15_000) this.note.textContent = carried.text;
    carried = null;
    this.preview.hidden = true;
    const bar = el('div', 'bar');
    bar.append(this.button('记住', () => {
      if (!Object.keys(this.picks).length) { this.note.textContent = uiText('还没有指过任何部位。'); return; }
      void this.keep(this.picks, '记住了，这个模型以后按这些部位来。');
    }),
      this.button('忘掉我指的', () => { this.picks = {}; this.read(); void this.keep(null, '忘掉了，这个模型照程序自己认的来。'); }),
      this.button('请 {0} 帮我找', () => this.ask(), ASSISTANT_NAME));
    this.box.append(el('h2', '', uiText('部位')), el('p', 'hint', uiText('找得到的标在她身上。没认出的，点那一行的「指给她」，再在她身上点一下。')),
      this.rows, this.note, bar, this.preview);
    parent.prepend(this.box);
    for (const key of ROWS) {
      const label = el('div', 'part-label');
      label.style.cssText = 'position:absolute;transform:translate(-50%,-50%);padding:0 6px;border-radius:8px;background:var(--panel);border:1px solid var(--accent);font-size:12px;pointer-events:none;white-space:nowrap';
      // The two eyes stand close: their labels open outwards (her left is on the right of the picture).
      if (key === 'eyeLeft' || key === 'eyeRight') label.style.transform = key === 'eyeLeft' ? 'translate(2px,-50%)' : 'translate(calc(-100% - 2px),-50%)';
      label.hidden = true; ports.view.append(label); this.labels.set(key, label);
    }
    ports.canvas.addEventListener('pointerdown', this.down);
    ports.canvas.addEventListener('pointerup', this.up);
    this.read();
  }

  dispose(): void {
    this.ports.canvas.removeEventListener('pointerdown', this.down);
    this.ports.canvas.removeEventListener('pointerup', this.up);
    for (const label of this.labels.values()) label.remove();
    this.box.remove();
  }

  private button(text: string, act: () => void, value?: string): HTMLButtonElement {
    const node = el('button', '', uiText(text, value ?? ''));
    node.type = 'button'; node.addEventListener('click', act);
    return node;
  }

  /** Reads the model again with what has been pointed at, and says what is found now. */
  private read(): void {
    applyPartPicks(this.ports.mesh, true, this.picks);
    this.context = findSoftParts(this.ports.mesh);
    this.ports.found(this.context);
    this.list();
  }

  private bone(key: PartKey): Bone | null {
    const found = slotBones(this.ports.mesh.skeleton.bones);
    for (const slot of SLOT[key]) { const bone = found.get(slot); if (bone) return bone; }
    return null;
  }
  private state(key: PartKey | 'face'): { found: boolean; text: string } {
    if (key === 'face') {
      const cheeks = this.context?.parts.cheeks.part;
      return { found: !!cheeks, text: cheeks ? uiText('脸是从头和眼睛量出来的') : uiText('没认出') };
    }
    const bone = this.bone(key);
    // A waist click on skin the upper body carries is read as the spine, not the hips: said, or the click seems to have done nothing.
    if (!bone) return { found: false, text: uiText(key === 'waist' && this.picks.waist ? '你点的那里是跟着上身动的，腰还没认出' : '没认出') };
    return { found: true, text: uiText(this.picks[key] ? '你指的：{0}' : '认出来了：{0}', bone.name) };
  }

  private list(): void {
    this.rows.replaceChildren(...ROWS.map(key => {
      const { found, text } = this.state(key), row = el('div', 'row');
      row.style.gridTemplateColumns = '76px minmax(0, 1fr) auto';
      const value = el('span', 'hint', `${found ? '✓' : '?'} ${text}`);
      value.style.cssText = `margin:0;overflow-wrap:anywhere;${found ? '' : 'color:var(--warn)'}`;
      row.append(el('span', '', uiText(NAME[key])), value);
      if (key !== 'face') row.append(this.button('指给她', () => { this.asking = key; this.note.textContent = uiText('在她身上点一下「{0}」在哪（左右按她自己的左右）', uiText(NAME[key])); }));
      return row;
    }));
  }

  private readonly down = (event: PointerEvent): void => { this.pressed = { x: event.clientX, y: event.clientY }; };
  private readonly up = (event: PointerEvent): void => {
    const from = this.pressed; this.pressed = null;
    // A drag turns the camera; only a click that stayed put points at her.
    if (!this.asking || !from || Math.hypot(event.clientX - from.x, event.clientY - from.y) > 4) return;
    const rect = this.ports.canvas.getBoundingClientRect();
    this.point(((event.clientX - rect.left) / rect.width) * 2 - 1, 1 - ((event.clientY - rect.top) / rect.height) * 2);
  };

  /** A click on her: the bone that carries that spot most is what was pointed at. */
  private point(x: number, y: number): void {
    const key = this.asking, mesh = this.ports.mesh;
    if (!key) return;
    const ray = new Raycaster();
    ray.setFromCamera(new Vector2(x, y), this.ports.camera);
    const pick = pickAt(mesh, ray, key);
    if (!pick) { this.note.textContent = uiText(eyeWithoutHead(mesh, key) ? '还没认出头，眼睛认不了。' : '这里没点到她。'); return; }
    this.picks = { ...this.picks, [key]: pick };
    this.asking = null; this.note.textContent = '';
    this.read();
  }

  private async keep(picks: PartPicks | null, done: string): Promise<void> {
    carried = { text: uiText(done), at: Date.now() };
    try {
      const kept = await this.ports.keep(picks);
      const said = uiText(kept ? done : '模型已经换过了，什么都没改。');
      if (!kept) carried = { text: said, at: Date.now() };
      this.note.textContent = said;
    }
    catch (error) { carried = null; this.note.textContent = uiText('没有记住：{0}', String(error)); }
  }

  /** The preview only: what a call would carry and what it would cost. Nothing leaves the window. */
  private ask(): void {
    const pictures = el('div', 'bar');
    for (const src of this.ports.pictures()) { const image = el('img'); image.src = src; image.alt = ''; image.style.cssText = 'width:48%;border-radius:6px'; pictures.append(image); }
    const missing = ROWS.filter(key => !this.state(key).found).map(key => uiText(NAME[key])).join(' · ');
    const send = el('button', '', uiText('发出去（这一版还没接上，什么都不会发）'));
    send.type = 'button'; send.disabled = true;
    this.preview.replaceChildren(el('h2', '', uiText('会发出什么')), pictures, el('p', 'hint', missing || uiText('现在没有认不出的部位。')),
      el('p', 'hint', uiText('按下去会把她正面、侧面两张图和没认出的部位名字发给你自己的 {0}，用掉你一次带图的用量。{0} 只回部位在哪，你看过、点「记住」才算数。', ASSISTANT_NAME)), send);
    this.preview.hidden = false;
  }

  /** Once per drawn frame: the labels stay on her. */
  frame(): void {
    const mesh = this.ports.mesh, width = this.ports.view.clientWidth, height = this.ports.view.clientHeight;
    const place = new Vector3();
    for (const [key, label] of this.labels) {
      let shown = false;
      if (key === 'face') {
        const cheek = this.context?.parts.cheeks.part?.[0], head = this.context?.parts.head.part;
        const bone = head ? this.bone('head') : null;
        if (cheek && bone) {
          // Where the cheek was found, carried by the head as she moves now.
          const inverse = mesh.skeleton.boneInverses[mesh.skeleton.bones.indexOf(bone)];
          if (inverse) { place.set(...cheek.center).applyMatrix4(inverse).applyMatrix4(bone.matrixWorld); shown = true; }
        }
      } else {
        const bone = this.bone(key);
        if (bone) { bone.getWorldPosition(place); shown = true; }
      }
      if (shown) place.project(this.ports.camera);
      label.hidden = !shown || place.z > 1;
      if (label.hidden) continue;
      label.textContent = uiText(NAME[key]);
      label.style.left = `${(place.x + 1) / 2 * width}px`;
      label.style.top = `${(1 - place.y) / 2 * height}px`;
    }
  }
}
