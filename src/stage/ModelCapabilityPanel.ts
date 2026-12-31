import { PreviewReplies } from './preview-feedback';
import { handMissingWords } from './hand-missing-words';
import { STANDARD_PART_WORDS } from '../../shared/foundation/universal-skeleton';
import { uiText, uiTemplate } from '../foundation/ui-language';
import type { GuessedSwing } from '../../shared/stage/model-physics';
import { guessedSwingWords } from './mmd-spring/guessed';
import { CAPABILITY_NEEDS, MODEL_CAPABILITY_IDS, type CapabilitySource, type ModelCapabilityEntry, type ModelCapabilityId, type ModelLidsView } from '../../shared/stage/model-capability';
import { CAPABILITY_LABELS, CAPABILITY_RECORDS_FULL, type CapabilityPreviewResult } from '../../shared/stage/model-capability-check';
import { hostSentence } from '../foundation/remote-error';
import { HER_ACTIONS } from '../../shared/actions';
import { approximateActions, fingerReasonWords, fingerWords, missingActionGroups, partWords, type ModelAdaptation } from '../../shared/brain';
import type { ModelCapabilitySyncState } from './model-capability-sync';
import { SPEECH_BEAT_ARM_POSES, armWordHand, armWordsCannot, type ArmAbilityReport } from '../../shared/unbound';

/**
 * I-024 角色页「这个模型能做什么」: one row per capability, straight from MODEL_CAPABILITY_IDS (the same table the host stores;
 * registered for I-025 in shared/settings/capabilities.ts as model_capability_switch / model_capability_try): whether this model has it
 * and how it was recognised, 「试一下」 on the companion, and an on/off stored per model that takes effect at once in both windows.
 * "On" cannot turn on what the model does not have.
 * I-281 step 2: 闭眼修整 is the one row that says what the load did rather than what the model has (setLids: the control window's stage
 * reports its load, MMD or VRM alike); flipping it stores the choice like the others, and both windows load the model again with it.
 */
const row = (id: ModelCapabilityId, hint: string, slug: string) => ({ title: CAPABILITY_LABELS[id], hint, slug });
export const CAPABILITY_ROWS: Readonly<Record<ModelCapabilityId, { title: string; hint: string; slug: string }>> = Object.freeze({
  closeEyes: row('closeEyes', '困了、睡着时眼睛慢慢闭上', 'close-eyes'),
  lidShape: row('lidShape', '眨眼会闭过头的模型，载入时在内存里把闭眼的形状修好，模型文件不动', 'lid-shape'),
  blush: row('blush', '害羞时用模型自己的红晕', 'blush'),
  mouth: row('mouth', '说话、吃东西时嘴会动', 'mouth'),
  sleepPose: row('sleepPose', '睡着时慢慢低头、头微歪', 'sleep-pose'),
  gesture: row('gesture', '聊天时抬手比划、挥挥手', 'gesture'),
  drowsyFace: row('drowsyFace', '困的时候眉眼耷拉下来', 'drowsy-face'),
  tears: row('tears', '很难过时眼角有泪', 'tears'),
});
/** 闭眼修整: what the load did, in the user's words. */
export function lidShapeWords(lids: ModelLidsView): string {
  if (!lids.blinks) return uiTemplate`缺${partsText(['眨眼表情'])}`;
  if (!lids.on) return uiText('已关：用模型自己画的闭眼形状');
  if (lids.reshaped) return uiText('已修整：眨眼原来会闭过头，载入时重画了闭眼形状');
  if (lids.point === null) return uiText(lids.shutsAtOne ? '不用修整：眨眼满时本来就正好合上' : '没修整：眼皮读不出来，照模型原样');
  return uiText(lids.point >= 0.9 ? '不用修整：只闭过头一点，按比例收到正好合上' : '没修整：眼皮的形状读不准，按比例收到正好合上');
}
/** Her chat gestures by the arm layer's pose names (shared/unbound/arm-ability.ts SPEECH_BEAT_ARM_POSES), in the user's words. */
const ARM_WORD_NAMES: Readonly<Record<string, string>> = Object.freeze({ 'hand-cheek': '手放脸边', v: '比V' });
const CHAT_ARM_WORDS = Object.keys(SPEECH_BEAT_ARM_POSES) as (keyof typeof SPEECH_BEAT_ARM_POSES)[];
/** One hand as the report has it: which of waving and her chat gestures its bones carry ("能…"), or that they carry none of them. */
function handWords(poses: readonly string[]): string {
  const all = [{ name: '挥手', can: poses.includes('wave-small') || poses.includes('wave-big') },
    ...CHAT_ARM_WORDS.map(word => ({ name: ARM_WORD_NAMES[word] ?? word, can: poses.includes(SPEECH_BEAT_ARM_POSES[word]!.pose) }))];
  const list = (items: typeof all) => items.map(item => uiText(item.name)).join(uiText('、'));
  const can = all.filter(item => item.can);
  return can.length ? uiTemplate`能${list(can)}` : uiTemplate`${list(all)}都做不了`;
}
/**
 * Codex T-1719, T-1726, DeepSeek c605 4.2: the hand detail above is the arm layer's report: the hand-shape gestures she makes while speaking (wave-small /
 * wave-big, face-side, V). It says nothing about the chat wave motion clip (a tail note `wave` plays a bundled clip that moves the wrist even on a hand with no
 * finger roots) nor about 试一下 (a plain pose reaction that needs only a whole arm chain), so the page says what the detail covers and that the other two
 * are counted separately, and claims neither. Appended whenever a hand cannot wave in the arm layer, so "挥手 做不了" is not read as "no wave at all".
 */
export const WAVE_PREVIEW_NOTE = '。这里只说边说边比划的手势（挥手、手放脸边、比V）；聊天里的挥手动作和「试一下」另算，不看这里。';
export const LEFT_WAVE_NOTE = '边说边比划时，右手能挥手，左手不能。聊天里的挥手动作和「试一下」另算。';
function handsDetail(report: ArmAbilityReport): string {
  const right = handWords(report.right), left = handWords(report.left);
  return right === left ? uiTemplate`左右手${right}` : uiTemplate`右手${right}，左手${left}`;
}
const waves = (poses: readonly string[]): boolean => poses.includes('wave-small') || poses.includes('wave-big');
function waveBoth(report: ArmAbilityReport): boolean { return waves(report.left) && waves(report.right); }
/**
 * 2026-12-15 (Codex T-1086): which of her chat gestures this model's arms cannot do, as the stage's arm layer reported them (per side and pose);
 * '' when they all can or nothing was reported. The bone table above cannot see it: the arm bones are all there. Codex T-1159, T-1162: then
 * each hand as the report says it, framed as the bones' (never "waving as usual": what 试一下 moves is decided on the companion, not here).
 */
export function armsWords(report: ArmAbilityReport | null | undefined): string {
  const cannot = armWordsCannot(report).map(word => uiText(ARM_WORD_NAMES[word] ?? word)).join(uiText('、'));
  if (!report) return '';
  // Finger ownership round 4 (Codex T-1949): both stages give a word to the right hand, else the left (armWordHand), so the card names a word
  // only when neither hand can do it, and says which words go to her left hand; never "chat uses her right hand" when the left will do it.
  const left = CHAT_ARM_WORDS.filter(word => armWordHand(word, report) === 'left').map(word => uiText(ARM_WORD_NAMES[word] ?? word)).join(uiText('、'));
  if (!cannot && left) return uiTemplate`边说边比划时，${left}改用左手（右手做不了）。从骨骼看：${handsDetail(report)}` + (waveBoth(report) ? '' : uiText(WAVE_PREVIEW_NOTE));
  // Round 11 (Codex T-1758, T-1759): her right hand carries all three gestures but the left cannot wave: say so, apart from the chat wave motion and 试一下.
  if (!cannot) return waves(report.right) && !waves(report.left) ? uiText(LEFT_WAVE_NOTE) : '';
  const detail = left ? uiTemplate`做不了${cannot}（两只手都不行），${left}改用左手。从骨骼看：${handsDetail(report)}` : uiTemplate`做不了${cannot}（两只手都不行）。从骨骼看：${handsDetail(report)}`;
  return waveBoth(report) ? detail : detail + uiText(WAVE_PREVIEW_NOTE);
}
const SOURCE_WORDS: Readonly<Record<CapabilitySource, string>> = Object.freeze({ name: '有 · 名字认出', haiku: '有 · haiku 认出', none: '没找到' });


export interface ModelCapabilityPanelOptions {
  /** 试一下: shows this capability once on the companion (host → companion stage.previewCapability). */
  preview(id: ModelCapabilityId): Promise<CapabilityPreviewResult>;
  setChoice(modelKey: string, id: ModelCapabilityId, choice: 'on' | 'off'): Promise<unknown>;
  onError(message: string): void;
  /** I-152: the current model's file format (null: none or unknown). A VRM has no capability card yet; the panel says why. */
  modelFormat?(): 'mmd' | 'vrm' | null;
}
interface Row { root: HTMLElement; text: HTMLElement; detail: HTMLElement; toggle: HTMLInputElement; tryButton: HTMLButtonElement }

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

const timeText = (at: number) => { const date = new Date(at); return `${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`; };

/** A part in the user's words; "右手腕（有重名骨骼）" translates its two halves. */
export function partText(part: string): string {
  const shared = /^(.+)（有重名骨骼）$/u.exec(part);
  return shared ? uiTemplate`${uiText(shared[1])}（有重名骨骼）` : uiText(part);
}
const partsText = (list: readonly string[]) => list.map(partText).join(uiText('、'));

/**
 * 2026-12-20 (Codex T-1777, T-1782): when the card finds no whole arm, 能做手势's 试一下 says which arm parts it could not find (the part words carry
 * their side: 左前臂), in the same words as the row's 缺… , instead of 「这个模型做不了：能做手势」. Only the card's own missing parts, never a guess.
 * Round 3 of finger ownership (Codex T-1916): one whole arm is enough (model-capability.ts eitherArm), as on the stage, so this is said only
 * when neither arm is whole; a card with one arm out tries the wave and its row says which side (sideOutWords).
 */
export function gestureTryNotice(entry: ModelCapabilityEntry | null | undefined): string {
  const arm = (CAPABILITY_NEEDS.gesture.bones ?? []).map(slot => STANDARD_PART_WORDS[slot]).filter((word): word is string => !!word);
  // A part the card names as missing, as it is or with its note (model-capability.ts: a shared name).
  const known = (entry?.missing ?? []).filter(part => arm.some(word => part.startsWith(word)));
  return known.length ? uiTemplate`试做挥手要至少一只手臂齐全，还没认出：${partsText(known)}。` : uiText('试做挥手要认出至少一侧的上臂、前臂和手腕。');
}

/**
 * Round 3 of finger ownership (Codex T-1916): the 能做手势 row when one arm is out and the other whole (model-capability.ts sideOut): which parts of
 * that side, and that the other hand works as usual: 「左手腕有重名骨骼，右手照常」, 「缺左前臂，右手照常」. The card, 试一下 and the stage agree:
 * the stage plays it with the whole arm.
 */
export function sideOutWords(out: NonNullable<ModelCapabilityEntry['sideOut']>): string {
  const shared = out.missing.flatMap(part => { const m = /^(.+)（有重名骨骼）$/u.exec(part); return m ? [m[1]] : []; });
  const absent = out.missing.filter(part => !part.endsWith('（有重名骨骼）')); // ui-zh-ok: the card data's own marker for a shared name (model-capability.ts), matched, never shown
  const words = [shared.length ? uiTemplate`${partsText(shared)}有重名骨骼` : '', absent.length ? uiTemplate`缺${partsText(absent)}` : ''].filter(Boolean).join(uiText('，'));
  return out.side === 'left' ? uiTemplate`${words}，右手照常` : uiTemplate`${words}，左手照常`;
}

/**
 * T-213 她的动作 on this model, in the user's words: how many of the actions it has what they need for, which ones it cannot
 * do and exactly what each lacks, fingers left out, and body parts hanging elsewhere than in the standard skeleton. The same
 * rule the stage applies before playing one (shared/brain/model-adaptation.ts); the stage still checks the bound tracks and the fit.
 */
export function adaptationLines(adaptation: ModelAdaptation | null | undefined): string[] {
  if (!adaptation) return [];
  const total = HER_ACTIONS.length, ok = HER_ACTIONS.filter(id => adaptation.actions[id]?.ok).length;
  const lines = [ok === total ? uiTemplate`她的动作：${total} 个都有需要的部位。` : uiTemplate`她的动作：${total} 个里能做 ${ok} 个。`];
  for (const group of missingActionGroups(adaptation)) lines.push(uiTemplate`做不了${partsText(group.actions)}：缺${partsText(group.missing)}`);
  // Skeleton step 2: a face action this model plays with its own near shapes (the stage's own rule, so it says the same).
  for (const row of approximateActions(adaptation)) lines.push(row.lighter
    ? uiTemplate`${uiText(row.action)}是近似的：没有${uiText(row.part)}，用${partsText(row.using)}拼的，会轻一点。`
    : uiTemplate`${uiText(row.action)}是近似的：没有${uiText(row.part)}，用${partsText(row.using)}代替。`);
  for (const issue of adaptation.fingerIssues) lines.push(uiTemplate`${uiText(fingerWords(issue.finger))}没用上（${uiText(fingerReasonWords(issue.reason))}），不会猜着对应。`);
  for (const row of adaptation.structure)
    lines.push(uiTemplate`${uiText(partWords(row.bone))}接在${uiText(partWords(row.actual))}下（标准是${uiText(partWords(row.expected))}下）：会把它和身体扯开的动作会跳过。`);
  return lines;
}

export class ModelCapabilityPanel {
  private readonly replies = new PreviewReplies();
  private readonly section = make('section', 'model-capabilities');
  private readonly status = make('output', 'model-capabilities-status');
  /** T-213: her actions on this model (adaptationLines). */
  private readonly actions = make('div', 'model-capability-actions');
  private readonly rows = new Map<ModelCapabilityId, Row>();
  private state: ModelCapabilitySyncState | null = null;
  /** 闭眼修整 on the control window's model (its stage's onModelLids); null: no model loaded yet. */
  private lids: ModelLidsView | null = null;
  /** 2026-12-15: what her arms can do on the control window's model (its stage's onModelArms); null: not reported. */
  private arms: ArmAbilityReport | null = null;
  private lidWait: { modelKey: string; on: boolean; saved: boolean; timer?: ReturnType<typeof setTimeout> } | null = null;
  private readonly pending = new Set<ModelCapabilityId>();
  private notice = '';
  private disposed = false;
  /** 2026-12-22: why a hand of hers stays down, one line per reason under 能做手势 (hand-missing-words.ts). */
  private readonly handWhy = make('small', 'model-capability-hand-why');

  constructor(container: HTMLElement, private readonly options: ModelCapabilityPanelOptions) {
    this.section.id = 'model-capabilities';
    this.section.setAttribute('aria-label', uiText('这个模型能做什么'));
    const heading = make('h3', '', uiText('这个模型能做什么'));
    const hint = make('p', 'model-capabilities-hint', uiText('载入模型时先按骨骼和表情的名字认；认不出的，只把部位名字交给 haiku 对照一次，再看那个部位是不是真的会动。开关按模型存在本机，不改模型文件。'));
    const list = make('div', 'model-capability-list');
    for (const id of MODEL_CAPABILITY_IDS) {
      const row = CAPABILITY_ROWS[id];
      const root = make('div', 'model-capability-row'); root.dataset.capability = id;
      const label = make('label', 'toggle-row');
      const text = make('span');
      const detail = make('small', 'model-capability-detail');
      text.append(make('strong', '', uiText(row.title)), detail);
      const toggle = make('input'); toggle.type = 'checkbox'; toggle.id = `model-capability-${row.slug}`; toggle.dataset.modelCapability = 'switch';
      toggle.setAttribute('role', 'switch'); toggle.setAttribute('aria-label', uiText(row.title));
      toggle.onchange = () => { void this.choose(id, toggle.checked); };
      label.append(text, toggle);
      const tryButton = make('button', 'subtle model-capability-try', uiText('试一下'));
      tryButton.type = 'button'; tryButton.id = `model-capability-try-${row.slug}`; tryButton.dataset.modelCapability = 'try';
      tryButton.setAttribute('aria-label', uiTemplate`试一下：${uiText(row.title)}`);
      tryButton.onclick = () => { if (id !== 'lidShape' || !this.lidWait) void this.tryOnce(id); };
      root.append(label, tryButton);
      list.append(root);
      if (id === 'gesture') text.append(this.handWhy);
      this.rows.set(id, { root, text, detail, toggle, tryButton });
    }
    this.status.setAttribute('role', 'status'); this.status.setAttribute('aria-live', 'polite');
    this.actions.id = 'model-capability-actions';
    this.section.append(heading, hint, list, this.actions, this.status);
    container.append(this.section);
    this.paint();
  }

  /** The control window's ModelCapabilitySync state (its preview stage's model). */
  update(state: ModelCapabilitySyncState): void {
    if (this.disposed) return;
    const modelChanged = this.state?.targetKey !== state.targetKey || this.state?.loaded !== state.loaded;
    if (modelChanged) this.replies.invalidate();
    this.state = state;
    if (this.lidWait && state.targetKey && state.targetKey !== this.lidWait.modelKey) this.clearLidWait();
    if (modelChanged) { this.notice = ''; this.pending.clear(); }
    this.paint();
  }

  /** I-281 step 2: the control window's stage loaded a model (or dropped it: null). */
  setLids(view: ModelLidsView | null): void {
    if (this.disposed) return;
    this.lids = view;
    // T-707: a null between unload and reload, or a stale report of the old choice, is not a confirmation; the report of the new shape is.
    const wait = this.lidWait;
    if (wait && view && (view.modelKey !== wait.modelKey || view.on === wait.on || !view.blinks)) {
      this.clearLidWait();
      if (view.modelKey === wait.modelKey && view.on === wait.on && view.blinks) { const title = uiText(CAPABILITY_ROWS.lidShape.title); this.notice = wait.on ? uiTemplate`已打开「${title}」` : uiTemplate`已关闭「${title}」`; }
    }
    this.pending.delete('lidShape');
    this.paint();
  }

  /** 2026-12-15: the control window's stage loaded a model and its arm layer said what each hand can do (or the model went: null). */
  setArms(report: ArmAbilityReport | null): void {
    if (this.disposed) return;
    this.arms = report;
    this.paint();
  }

  /** I-318: this model brought no physics and its hair and cloth swing by the app's guess (null: they do not). */
  setGuessedSwing(guessed: GuessedSwing | null): void {
    if (this.disposed) return;
    this.guessed = guessed;
    this.paint();
  }
  private guessed: GuessedSwing | null = null;

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearLidWait();
    for (const row of this.rows.values()) { row.toggle.onchange = null; row.tryButton.onclick = null; }
    this.section.remove();
  }

  private entry(id: ModelCapabilityId): ModelCapabilityEntry | null { return this.state?.card?.[id] ?? null; }

  private paint(): void {
    const state = this.state, card = state?.card ?? null;
    for (const id of MODEL_CAPABILITY_IDS) {
      const row = this.rows.get(id)!, entry = card?.[id] ?? null, words = CAPABILITY_ROWS[id];
      // T-213: what is missing, exactly (a part, or a part a clip cannot reach because its name is shared), not just "not found".
      // Round 3 (Codex T-1916): one arm out, the other whole: which side, and that the other works as usual (sideOutWords).
      const found = !entry ? '' : !entry.detected && entry.missing?.length ? uiTemplate`缺${partsText(entry.missing)}` : entry.sideOut ? sideOutWords(entry.sideOut) : uiText(SOURCE_WORDS[entry.source]);
      row.detail.textContent = entry ? `${found} · ${uiText(words.hint)}` : uiText(words.hint);
      // T-715: the result of 试一下 sits at the end of a long list, often offscreen; say here why it will not play. Only the latest card counts,
      // never an earlier preview reply. A lid-shape trial still works with its switch off (it previews the model's own blink), so it gets none.
      if (entry?.detected && !entry.enabled && id !== 'lidShape') row.detail.textContent = uiTemplate`「${uiText(words.title)}」关着，打开后再试。` + ' · ' + row.detail.textContent;
      row.root.dataset.source = entry?.source ?? '';
      row.toggle.checked = entry?.enabled === true;
      row.toggle.disabled = !entry?.detected || !state?.targetKey || this.pending.has(id);
      row.tryButton.disabled = !card;
    }
    this.paintLids();
    const arms = armsWords(this.arms); // 2026-12-15: the arm bones are there, yet these gestures stay down on this model
    if (arms) { const gesture = this.rows.get('gesture')!; gesture.detail.textContent = `${gesture.detail.textContent} · ${arms}`; }
    const why = handMissingWords(this.arms);
    this.handWhy.textContent = why.join('\n'); this.handWhy.hidden = !why.length;
    if (this.lids?.winkOnly) {
      const eyes = this.rows.get('closeEyes')!, shape = this.rows.get('lidShape')!;
      eyes.tryButton.disabled = shape.tryButton.disabled = true;
      eyes.detail.textContent = uiText('只有单眼眨眼，无法试演双眼一起闭上');
      shape.detail.textContent = `${lidShapeWords(this.lids)} · ${uiText('修整也适用于单眼眨眼，试演需要双眼一起闭上')}`;
    }
    const checked = state?.record?.checkedAt;
    let format: 'mmd' | 'vrm' | null = null;
    try { format = this.options.modelFormat?.() ?? null; } catch { format = null; }
    const base = !state?.loaded && format === 'vrm' ? uiText('这是 VRM 模型：现在先原样显示、站着。这个格式的动作和表情还在做，做好后这里会列出她能做什么。')
      : !state?.loaded ? uiText('载入模型后，这里会列出这个模型能做什么。')
      : state.checking ? uiText('正在体检这个模型……（只把部位名字交给 haiku 对照）')
        // 2026-11-27: the reading ends, in the switches or in a plain sentence (it said 正在读取 for good on a fresh profile).
        : !card ? (state.settled ? uiText('没读到这个模型的体检，开关先不能用；重新载入这个模型后会再读一次。') : uiText('正在读取这个模型的体检……'))
          : state.settled && !state.modelKey ? uiText('这个模型的体检档案还没存进软件，她聊天时还不会挑小动作；重新载入这个模型后会再存一次。')
            : checked ? uiTemplate`体检于 ${timeText(checked)}` : uiText('已按名字认出；体检完成后会写上时间。');
    const waiting = state?.waitingForReload ? uiText('haiku 认出的部位，下次载入这个模型时开始用。') : '';
    const headless = card?.sleepPose?.missing.includes(STANDARD_PART_WORDS.head!) ? uiText('认不出她的头骨，所以摸头、捏脸和转头看你都用不了。模型里的头骨叫「頭」或「Head」就认得出。') : '';
    this.status.textContent = [this.notice, headless, base, waiting, state?.loaded ? guessedSwingWords(this.guessed) : null].filter(Boolean).join('\n');
    const lines = state?.loaded ? adaptationLines(state.adaptation) : [];
    for (const child of [...this.actions.children]) child.remove();
    this.actions.append(...lines.map((line, index) => make(index ? 'p' : 'strong', index ? 'model-capability-action-missing' : '', line)));
    this.actions.hidden = !lines.length;
    if (this.lidWait) {
      const row = this.rows.get('lidShape')!;
      row.toggle.checked = this.lidWait.on;
      row.toggle.disabled = row.tryButton.disabled = true;
      row.detail.textContent = this.lidWait.saved ? uiText('正在换闭眼形状，载入后就能试了。') : uiText('正在保存…');
    }
  }

  /** 闭眼修整's row: from the load, not the card (a VRM has no synced card); its switch writes to the key the choice was read for. */
  private paintLids(): void {
    const row = this.rows.get('lidShape')!, lids = this.lids, hint = uiText(CAPABILITY_ROWS.lidShape.hint);
    row.detail.textContent = lids ? `${lidShapeWords(lids)} · ${hint}` : hint;
    row.root.dataset.source = lids?.reshaped ? 'reshaped' : '';
    row.toggle.checked = lids?.on === true && lids.blinks;
    row.toggle.disabled = !lids?.modelKey || !lids.blinks || this.pending.has('lidShape');
    row.tryButton.disabled = !lids?.blinks;
  }

  private clearLidWait(): void {
    if (this.lidWait?.timer !== undefined) clearTimeout(this.lidWait.timer);
    this.lidWait = null;
  }

  private async changeLids(modelKey: string, on: boolean): Promise<void> {
    if (this.lidWait) { this.paint(); return; }
    const wait: NonNullable<ModelCapabilityPanel['lidWait']> = { modelKey, on, saved: false };
    this.lidWait = wait;
    this.notice = '';
    wait.timer = setTimeout(() => {
      if (this.lidWait !== wait) return;
      this.clearLidWait();
      this.notice = uiText('尚未确认新的闭眼形状，请稍后重试。');
      this.paint();
    }, 20_000);
    this.paint();
    try {
      await this.options.setChoice(modelKey, 'lidShape', on ? 'on' : 'off');
      if (this.lidWait !== wait) return;
      wait.saved = true;
      this.notice = uiText('她会重新载入一下模型，换上这个闭眼形状。');
      this.paint();
    } catch (error) {
      if (this.lidWait !== wait) return;
      this.clearLidWait();
      this.notice = uiText('开关没有保存，请再试一次。');
      this.paint();
      this.options.onError(error instanceof Error ? error.message : String(error));
    }
  }

  private async choose(id: ModelCapabilityId, on: boolean): Promise<void> {
    const lid = id === 'lidShape', modelKey = lid ? this.lids?.modelKey : this.state?.targetKey;
    const detected = lid ? this.lids?.blinks === true : this.entry(id)?.detected === true;
    if (this.disposed || !modelKey || !detected || this.pending.has(id)) { this.paint(); return; }
    if (lid) return this.changeLids(modelKey, on); // T-707: its own wait, the reload decides when it is done
    this.pending.add(id); this.paint();
    const title = uiText(CAPABILITY_ROWS[id].title);
    try {
      await this.options.setChoice(modelKey, id, on ? 'on' : 'off');
      this.notice = on ? uiTemplate`已打开「${title}」` : uiTemplate`已关闭「${title}」`;
      this.pending.delete(id);
    } catch (error) {
      this.pending.delete(id);
      const said = hostSentence(error);
      this.notice = said === uiText(CAPABILITY_RECORDS_FULL) ? said : uiText('开关没有保存，请再试一次。');
      this.options.onError(error instanceof Error ? error.message : String(error));
    } finally { if (!this.disposed) this.paint(); }
  }

  private async tryOnce(id: ModelCapabilityId): Promise<void> {
    const current = this.replies.issue();
    if (this.disposed) return;
    const title = uiText(CAPABILITY_ROWS[id].title), entry = this.entry(id), lid = id === 'lidShape';
    if (this.lids?.winkOnly && (lid || id === 'closeEyes')) return;
    if (lid ? !this.lids?.blinks : !entry?.detected) { this.notice = id === 'gesture' ? gestureTryNotice(entry) : uiTemplate`这个模型做不了：${title}`; this.paint(); return; }
    let result: CapabilityPreviewResult;
    try { result = await this.options.preview(id); }
    catch (error) {
      if (this.disposed || !current()) return;
      this.options.onError(error instanceof Error ? error.message : String(error)); result = 'not-ready';
    }
    if (this.disposed || !current()) return;
    this.notice = result === 'shown' ? uiTemplate`已发给她，让她试一下：${title}（连续点可能只试一次，她忙时也可能跳过）`
      : result === 'pet-hidden' ? uiText('桌宠没在显示，显示桌宠后再试。')
        : !lid && !entry?.enabled ? uiTemplate`「${title}」关着，打开后再试。`
          : uiTemplate`还没准备好：${title}（她正忙着别的，或模型还没画出来）`;
    this.paint();
  }
}
