/**
 * 「软软的」: the soft layer's settings page (I-238 + I-256; 11-30: "变形器也要有设置页面。能调一些设置"; docs/claude/2026-12-01-deform-page.md), on 她, next to 局部物理.
 * Everything is made from data: the rows from `DEFORM_TOOLS` (a tool that is made gets a row, with its words from SOFT_TOOL_TEXT), the state from
 * what her stage says (a tool this model cannot use is grey, and says why), the values from the app's one set of soft-layer settings.
 * A change is saved at once (no save button, like the physics switches beside it); the stage and the page hear each other through ports
 * (src/wiring/control-window-wiring.ts), so this file knows no window, no host and no file.
 * 「试一下」 asks her stage to do it by herself once: it is not you touching her (no reward, no memory).
 * The two older switches that belong here are mounted on their own elements just below this one (src/settings/soft-touch-gate.ts, head-rhythm-setting.ts).
 */
import { registerUiMessages } from '../../shared/foundation/ui-language';
import {
  DEFORM_TOOLS, SOFT_FEELS, SOFT_FEEL_TEXT, SOFT_REASON_TEXT, SOFT_TOOL_TEXT, SOFT_TRY_TEXT, defaultDeformSettings, normalizeDeformSettings, softCostMs, softFeelOf, softFeelPatch,
  softMasterPatch, softPageState, softPercent, softRows, softSceneKey, softToolPatch,
  type DeformPatch, type DeformSettings, type DeformToolName, type SoftReport, type SoftRow, type SoftTryResult, type SoftTryTool,
} from '../../shared/stage';
import { uiText } from '../foundation/ui-language';
import { SoftSaves, type SoftSaveNote } from './soft-save-queue';

registerUiMessages({
  en: {
    '软软的': 'Softness',
    '脸颊、身体的软': 'How her cheek and body give',
    '让她软软的': 'Let her be soft',
    '你捏她、拉她的时候，被碰的地方像真的皮肉一样软一点；不碰时她和现在一模一样，除非打开下面的“头和身体的肉感”。只改画出来的样子，不动骨头、不改表情。':
      'When you pinch or pull her, the spot you touch gives a little like real skin; untouched, she looks exactly as now, unless “Flesh on her head and body” below is on. It changes only the drawn shape, never her bones or expressions.',
    '试一下': 'Try it',
    '她自己演一遍': 'She does it once by herself',
    '她自己演一遍，不算你在碰她，没有奖励，也不会记进体验记录。': 'She does it once by herself; it does not count as you touching her, with no reward and nothing in the experience record.',
    '先打开上面的开关再试': 'Switch it on above first',
    '先打开这一样再试': 'Switch this one on first',
    '整体手感': 'Overall feel',
    '一档管全部：换一档，捏脸和拉身体的幅度、回弹跟着换；下面还能单独调。': 'One step for everything: another step changes how far and how quickly it springs back; below you can still adjust each one.',
    '写实': 'Realistic', '像真的皮肉，幅度小、回弹闷（默认）': 'Like real skin: small, a dull rebound (default)',
    '软糯': 'Soft and squishy', '软一些，幅度中等，回弹有一点弹': 'Softer: medium, with a little bounce',
    '卡通': 'Cartoon', '漫画那样夸张，幅度最大': 'Exaggerated like a comic: the biggest',
    '捏脸': 'Pinch her cheek',
    '你捏住她的脸颊往外拉时，脸颊跟着手走，松手后弹回去；周围的皮肤一圈比一圈少，看不出边。': 'When you pinch her cheek and pull, it follows your hand and springs back when you let go; the skin around it follows less and less, with no visible edge.',
    '拉得多远': 'How far it pulls',
    '鼓脸': 'Puff her cheeks', '她鼓腮、撅嘴、嚼点心时，脸颊从里往外鼓一点；模型自己有鼓腮的形状就用它自己的，不再叠一层。': 'When she puffs, pouts or chews a snack, her cheeks swell a little from inside; a model with its own cheek-puff shape uses that instead of a second layer.',
    '鼓得多大': 'How big the swelling is',
    '拉身体和衣服': 'Pull her body and clothes',
    '你拉她的袖子、衣服、手时，抓住的那一小块先跟着手走，身体再跟上；松手弹回，轻点会凹一下。头发、裙摆这些会自己飘的地方不动。': 'When you pull her sleeve, her clothes or her hand, the piece you hold goes with your hand first and her body follows; let go and it springs back, and a light tap dents it. Hair, skirts and the like, which sway by themselves, stay as they are.',
    '跟手多远': 'How far it follows your hand',
    '头和身体的肉感': 'Flesh on her head and body',
    '转头、点头时，头顶和头发外缘、肩膀晚一点跟上再收回；呼吸时胸口和肩看得见起伏；难过、惊讶、开心、笑、说话、被摸头时有一点点形状。都很小，脸上的五官不变形，髋部以下不动。':
      'When she turns or nods, the crown, the edge of her hair and her shoulders follow a moment later and come back; when she breathes, her chest and shoulders visibly rise; sad, surprised, happy, laughing, speaking or patted, she has a little shape. All of it is small; her features do not change shape, and nothing moves from her hips down.',
    '多少': 'How much',
    '眼睛更活': 'Livelier eyes',
    '近看时，眼睛转过去，眼睛里的亮点晚一点跟上、过一点点再回来；她难过时亮点轻轻发颤；惊讶时瞳孔和虹膜收一下再慢慢放开。都很小，只动眼睛这一小块；闭眼、眨眼时不动。':
      'Up close, when her eyes turn, the highlight in them follows a moment later, goes a little past and comes back; when she is sad it trembles gently; when she is surprised the pupil and iris draw in, then slowly let go. All of it is very small and only on the eyes themselves; nothing moves while she blinks or has her eyes closed.',
    '呼吸看得见多少': 'How much her breath shows',
    '她呼吸时胸口往前、肩往上动多少：0 是看不见，和现在一样。快慢跟着她自己的呼吸，困了、睡着了也是。':
      'How much her chest moves forward and her shoulders up as she breathes: 0 shows nothing, as now. The pace is her own breath, drowsy and asleep too.',
    '贴到屏幕': 'Pressed to the screen',
    '全屏里亲亲时，她再靠近一点，鼻尖和嘴碰到屏幕这一面，被轻轻压平一点。眼睛不压扁，头发不动，离镜头的安全距离不变。抱抱时她的脸侧得多，先碰到的是眼角，所以抱抱不压。关掉就停在和现在一样的地方。':
      'In full screen, when she kisses you, she comes a little nearer and the tip of her nose and her lips touch this side of the screen and press a little flat. Her eyes keep their shape, her hair does not move, and she keeps the same safe distance from the camera. In a hug her face is turned so far that the corner of her eye would touch first, so a hug does not press. Switched off, she stops exactly where she does now.',
    '再靠近多少': 'How much nearer',
    '头发晃一晃': 'Hair sway',
    '没有物理带着的头发：她转头、点头、走动时，发梢慢半拍、轻轻晃回来；发根不动，脸和肩膀上不穿插，髋部以下不动。她自己的物理带着的头发不碰。':
      'Hair that no physics carries: when she turns, nods or moves, the tips trail a moment behind and swing gently back; the roots stay, nothing pokes through her face or shoulders, and nothing moves from the hips down. Hair her own physics carries is left alone.',
    '晃回来快慢': 'How fast it swings back',
    '发梢晃回来有多快：慢就松一点、飘一点，快就利落一点。': 'How quickly the tips swing back: slow is looser and floatier, quick is crisper.',
    '这个模型的头发都由物理带着（或没认出头发）': 'All of this model\'s hair is carried by physics (or no hair was found)',
    '回弹快慢': 'How fast it springs back',
    '松手后弹回去有多快：慢就沉一点、闷一点，快就轻一点、跳一下。': 'How quickly it returns after you let go: slow is heavier and duller, quick is lighter with a little jump.',
    '慢': 'Slow', '快': 'Quick', '适中': 'Medium', '头宽的 {0}': '{0} of her head width',
    '用不了：{0}': 'Not available here: {0}',
    '没认出她的头': 'Her head was not found',
    '没认出她的脸颊': 'Her cheeks were not found',
    '这个模型上没有可以动的地方': 'This model has nowhere for it to work',
    '没认出她的眼睛（要有左右两个眼骨和眼里的高光）': 'Her eyes were not found (they need an eye bone on each side and a highlight in the eye)',
    '这个模型上这一样都用不了。': 'None of these can be used on this model.',
    '她演了一遍。': 'She did it.',
    '她现在藏着，没人看得见，演不了。先让她出来。': 'She is out of sight now, so there is nothing to show. Bring her out first.',
    '这个模型上演不了这一样。': 'This one cannot be shown on this model.',
    '她还没准备好（模型在载入，或窗口没有回答），过一会儿再试。': 'She is not ready (the model is loading, or the window did not answer); try again in a moment.',
    '还没有载入模型。载入以后，这里会告诉你这个模型上哪几样能用、哪几样不能。': 'No model is loaded. Once one is, this page tells you which of these work on it and which do not.',
    '正在看这个模型……': 'Looking at this model…',
    '现在每帧多用 {0} 毫秒': 'Right now each frame costs {0} ms more',
    '现在没在动，每帧不多用时间': 'Nothing is moving now, so each frame costs nothing extra',
    '恢复默认': 'Restore defaults',
    '去物理调参台': 'Go to the physics lab',
    '频率、阻尼、衰减这类细旋钮在物理调参台里（只在开发者模式里能开），按模型保存。': 'Fine knobs such as frequency, damping and decay are in the physics lab (developer mode only), saved per model.',
    '设置保存在本机，所有角色和模型共用一份。': 'Saved on this computer: one set for every character and model.',
    '正在保存…': 'Saving…', '已保存': 'Saved', '没能保存，已恢复上次的设置': 'Could not save; the last settings are back',
    '已恢复默认': 'Defaults are back',
    '有设置没能保存，请核对当前值': 'Some settings could not be saved. Check the current values.',
  },
  'zh-CN': {},
});

export interface SoftLayerPagePorts {
  /** The app's soft-layer settings now. */
  get(): Promise<DeformSettings | null>;
  /** Saves a part of them; resolves to what was stored. */
  save(patch: DeformPatch): Promise<DeformSettings>;
  /** Another window, the lab or the user's own Claude changed them. */
  changed(callback: (settings: DeformSettings) => void): () => void;
  /** What her stage can do on this model now (asking also tells the stage a page is looking), and when that changes. */
  report(): Promise<SoftReport>;
  reportChanged(callback: (report: SoftReport) => void): () => void;
  tryOut(tool: SoftTryTool): Promise<SoftTryResult>;
  /** The physics lab (developer mode only); absent: no such button. */
  lab?: { open(): Promise<unknown>; developerMode(): Promise<boolean>; developerModeChanged(callback: (on: boolean) => void): () => void };
  error?(message: string): void;
}
export interface SoftLayerPageTimers { every(run: () => void, ms: number): () => void }
const REASK_MS = 4_000;
const realTimers: SoftLayerPageTimers = { every: (run, ms) => { const id = setInterval(run, ms); return () => clearInterval(id); } };

interface RowEls { tool: DeformToolName; enabled: HTMLInputElement; amount: HTMLInputElement; amountValue: HTMLOutputElement; rebound: HTMLInputElement | null; breath: HTMLInputElement | null; try: HTMLButtonElement; tryNote: HTMLElement; reason: HTMLElement; box: HTMLElement }

const SAVE_NOTE: Record<SoftSaveNote, string> = { saving: '正在保存…', saved: '已保存', defaults: '已恢复默认', 'rolled-back': '没能保存，已恢复上次的设置', partial: '有设置没能保存，请核对当前值' };

export class SoftLayerPage {
  /** The settings the page draws (confirmed ones plus edits still waiting for their receipt) and how they are saved: src/settings/soft-save-queue.ts. */
  private readonly saves: SoftSaves;
  private report: SoftReport | null = null;
  /** Which model and window the stage answered for; a 试一下 receipt that comes after this changed is not told (DeepSeek c530 5). */
  private scene = '';
  private trialGen = 0;
  private note = '';
  /** The page line is a trial's answer (not a save result): it goes with the scene it was about. */
  private tryLine = false;
  private trying: SoftTryTool | null = null;
  private developer = false;
  // A focused slider can defer an external update or rollback until the next render after blur.
  private rangePending = false;
  private readonly stops: (() => void)[] = [];
  private readonly rows: RowEls[] = [];
  private readonly master: HTMLInputElement;
  private readonly feel: HTMLSelectElement;
  private readonly tryAll: HTMLButtonElement;
  private readonly explain: HTMLElement;
  private readonly body: HTMLElement;
  private readonly cost: HTMLElement;
  private readonly noneHere: HTMLElement;
  private readonly status: HTMLElement;
  private readonly reset: HTMLButtonElement;
  private lab: HTMLButtonElement | null = null;
  private labHint: HTMLElement | null = null;

  constructor(private readonly root: HTMLElement, private readonly ports: SoftLayerPagePorts, timers: SoftLayerPageTimers = realTimers) {
    this.saves = new SoftSaves(ports, note => { if (note) this.setNote(uiText(SAVE_NOTE[note])); this.render(); });
    const doc = root.ownerDocument, el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] => {
      const node = doc.createElement(tag); if (className) node.className = className; if (text) node.textContent = text; return node;
    };
    const heading = el('h3', '', uiText('软软的')); const small = el('small', '', uiText('脸颊、身体的软')); heading.append(small);
    this.explain = el('p', 'hint soft-state'); this.explain.setAttribute('role', 'status'); this.explain.hidden = true;
    this.body = el('div', 'soft-body');

    const masterRow = el('label', 'toggle-row'), masterCopy = el('span'), masterTitle = el('strong', '', uiText('让她软软的')), masterHint = el('small', '', uiText('你捏她、拉她的时候，被碰的地方像真的皮肉一样软一点；不碰时她和现在一模一样，除非打开下面的“头和身体的肉感”。只改画出来的样子，不动骨头、不改表情。'));
    masterCopy.append(masterTitle, masterHint);
    this.master = el('input'); this.master.type = 'checkbox'; this.master.id = 'soft-layer-enabled'; this.master.setAttribute('role', 'switch');
    this.master.onchange = () => this.save(softMasterPatch(this.master.checked));
    masterRow.append(masterCopy, this.master);

    const tryRow = el('div', 'soft-try-row');
    this.tryAll = el('button', 'subtle', uiText('试一下')); this.tryAll.type = 'button'; this.tryAll.id = 'soft-layer-try';
    this.tryAll.title = uiText('她自己演一遍，不算你在碰她，没有奖励，也不会记进体验记录。');
    this.tryAll.onclick = () => void this.tryOut('any');
    this.status = el('p', 'hint soft-status'); this.status.id = 'soft-layer-status'; this.status.setAttribute('role', 'status');
    tryRow.append(this.tryAll, this.status);

    const feelField = el('label', 'field horizontal'), feelTitle = el('span', '', uiText('整体手感'));
    this.feel = el('select'); this.feel.id = 'soft-layer-feel'; this.feel.setAttribute('aria-describedby', 'soft-layer-feel-hint');
    for (const feel of SOFT_FEELS) { const option = el('option', '', uiText(SOFT_FEEL_TEXT[feel].title)); option.value = feel; this.feel.append(option); }
    this.feel.onchange = () => { const feel = SOFT_FEELS.find(item => item === this.feel.value); if (feel) this.save(softFeelPatch(feel)); };
    feelField.append(feelTitle, this.feel);
    const feelHint = el('p', 'hint'); feelHint.id = 'soft-layer-feel-hint';

    const list = el('div', 'soft-tools');
    for (const tool of DEFORM_TOOLS) list.append(this.makeRow(tool, doc, el));

    this.noneHere = el('p', 'hint soft-none', uiText('这个模型上这一样都用不了。')); this.noneHere.hidden = true;
    this.cost = el('p', 'hint soft-cost'); this.cost.id = 'soft-layer-cost';
    const footer = el('div', 'soft-footer');
    this.reset = el('button', 'subtle', uiText('恢复默认')); this.reset.type = 'button'; this.reset.id = 'soft-layer-reset';
    this.reset.onclick = () => this.restore();
    footer.append(this.reset);
    if (ports.lab) {
      const lab = el('button', 'subtle', uiText('去物理调参台')); lab.type = 'button'; lab.id = 'soft-layer-lab'; lab.hidden = true;
      lab.onclick = () => { lab.disabled = true; void ports.lab!.open().catch(() => {}).finally(() => { lab.disabled = false; }); };
      this.lab = lab; footer.append(lab);
      const hint = el('p', 'hint', uiText('频率、阻尼、衰减这类细旋钮在物理调参台里（只在开发者模式里能开），按模型保存。')); hint.hidden = true;
      this.labHint = hint;
    }
    const saved = el('p', 'hint', uiText('设置保存在本机，所有角色和模型共用一份。'));
    this.body.append(masterRow, tryRow, feelField, feelHint, list, this.noneHere, this.cost, footer, ...(this.labHint ? [this.labHint] : []), saved);
    root.replaceChildren(heading, this.explain, this.body);

    this.stops.push(ports.changed(next => { this.saves.adopt(next); this.render(); }));
    this.stops.push(ports.reportChanged(report => { this.takeReport(report); this.render(); }));
    if (ports.lab) {
      void ports.lab.developerMode().then(on => { this.developer = on; this.render(); }, () => {});
      this.stops.push(ports.lab.developerModeChanged(on => {
        // Same value again: nothing to redraw. Unless a slider kept focus and skipped its write, then the next notice after blur must write it back.
        if (on === this.developer && !this.rangePending) return;
        this.developer = on;
        this.render();
      }));
    }
    void ports.get().then(value => { this.saves.adopt(value ?? defaultDeformSettings(), true); this.render(); }, error => { ports.error?.(String(error)); this.render(); });
    this.ask();
    this.stops.push(timers.every(() => { if (this.shown()) this.ask(); }, REASK_MS));
    this.render();
  }

  dispose(): void { for (const stop of this.stops.splice(0)) stop(); }

  private shown(): boolean { return this.root.isConnected && !document.hidden && this.root.getClientRects().length > 0; }
  /** Asking is also what tells the stage that a page looks (it then looks at the model for the soft layer). */
  private ask(): void { void this.ports.report().then(report => { this.takeReport(report); this.render(); }, () => {}); }
  /** Another model or window ends a 试一下 still waiting for its answer: its late receipt would read as the new model's. */
  private takeReport(report: SoftReport): void {
    this.report = report;
    const scene = softSceneKey(report);
    // Any change of scene (another model, another character under the same model, another window) ends the trial and what it said, whether or not
    // its receipt is still on the way: the receipt, when it comes, is dropped (tryOut compares the scene it was sent in).
    if (scene !== this.scene) { if (this.scene !== '') { this.trialGen++; this.trying = null; this.clearTryNotes(); if (this.tryLine) this.setNote(''); } this.scene = scene; }
  }

  private makeRow(tool: DeformToolName, doc: Document, el: <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => HTMLElementTagNameMap[K]): HTMLElement {
    const text = SOFT_TOOL_TEXT[tool], box = el('div', 'soft-tool'); box.dataset.tool = tool;
    const toggle = el('label', 'toggle-row'), copy = el('span'), title = el('strong', '', uiText(text.title)), hint = el('small', '', uiText(text.hint));
    copy.append(title, hint);
    const enabled = el('input'); enabled.type = 'checkbox'; enabled.id = `soft-tool-${tool}-enabled`; enabled.setAttribute('role', 'switch');
    enabled.onchange = () => this.save(softToolPatch(tool, { enabled: enabled.checked }));
    toggle.append(copy, enabled);
    const reason = el('p', 'hint soft-reason'); reason.setAttribute('role', 'status'); reason.hidden = true;
    const range = (suffix: string, label: string, onSave: (value: number) => void): { wrap: HTMLElement; input: HTMLInputElement; out: HTMLOutputElement } => {
      const wrap = el('label', 'range-field'), name = el('span'), out = el('output'), input = el('input');
      name.append(doc.createTextNode(uiText(label)), out); input.type = 'range'; input.id = `soft-tool-${tool}-${suffix}`; out.id = `${input.id}-value`;
      input.setAttribute('aria-label', `${uiText(text.title)} · ${uiText(label)}`); // the <output> ahead of it takes the <label>
      input.oninput = () => { this.rangePending = true; out.textContent = this.shownValue(tool, suffix, input.valueAsNumber); };
      input.onchange = () => { if (Number.isFinite(input.valueAsNumber)) onSave(input.valueAsNumber); };
      wrap.append(name, input); return { wrap, input, out };
    };
    const amount = range('amount', text.amount, value => this.save(softToolPatch(tool, { amount: value })));
    const parts: HTMLElement[] = [toggle, reason, amount.wrap];
    let rebound: HTMLInputElement | null = null;
    if (text.rebound) {
      const slider = range('rebound', text.rebound.title, value => this.save(softToolPatch(tool, { rebound: value })));
      slider.input.min = '0'; slider.input.max = '1'; slider.input.step = '0.05';
      slider.input.title = uiText(text.rebound.hint);
      rebound = slider.input; parts.push(slider.wrap);
    }
    let breath: HTMLInputElement | null = null;
    if (text.breath) {
      const slider = range('breath', text.breath.title, value => this.save(softToolPatch(tool, { breath: value })));
      slider.input.min = '0'; slider.input.max = '1'; slider.input.step = '0.05';
      slider.input.title = uiText(text.breath.hint);
      breath = slider.input; parts.push(slider.wrap);
    }
    const tryButton = el('button', 'subtle soft-tool-try', uiText('试一下')); tryButton.type = 'button'; tryButton.id = `soft-tool-${tool}-try`;
    tryButton.setAttribute('aria-label', `${uiText('试一下')} · ${uiText(text.title)}`);
    tryButton.onclick = () => void this.tryOut(tool);
    // The answer of 试一下 shows beside the button that was pressed (the page-top line can be scrolled out of sight; C-520, Codex T-757).
    const tryNote = el('p', 'hint soft-try-note'); tryNote.setAttribute('role', 'status'); tryNote.hidden = true;
    parts.push(tryButton, tryNote);
    box.append(...parts);
    this.rows.push({ tool, enabled, amount: amount.input, amountValue: amount.out, rebound, breath, try: tryButton, tryNote, reason, box });
    return box;
  }

  private shownValue(tool: DeformToolName, suffix: string, value: number): string {
    if (suffix === 'breath' || (suffix === 'amount' && SOFT_TOOL_TEXT[tool].share)) return softPercent(value);
    if (suffix === 'amount') return uiText('头宽的 {0}', softPercent(value));
    return uiText(value < 0.34 ? '慢' : value > 0.66 ? '快' : '适中');
  }

  // ---- saving ---------------------------------------------------------------------------------------------------------------------------
  private save(patch: DeformPatch, reset = false): void { this.saves.edit(patch, reset); }
  private restore(): void {
    // The defaults as a patch: everything the page can change, back to what a new install has.
    const base = defaultDeformSettings(), tools: NonNullable<DeformPatch['tools']> = {};
    for (const tool of DEFORM_TOOLS) tools[tool] = { ...(base.tools as Record<string, object>)[tool] };
    this.save({ enabled: base.enabled, softness: base.softness, tools }, true); // "defaults are back" is told when the receipt is
  }
  private setNote(text: string): void { this.tryLine = false; this.note = text; this.status.textContent = text; }

  // ---- 试一下 ---------------------------------------------------------------------------------------------------------------------------
  private async tryOut(tool: SoftTryTool): Promise<void> {
    // While an edit has no receipt yet the stored value is the old one: no trial then (the sliders stay usable; Codex T-781).
    if (this.trying || this.saves.pending) return;
    // When an edit came after the trial was sent, the page line belongs to that edit's save result, so a late receipt (or failure) of the
    // trial only tells in its own row. A new model or window since (takeReport) drops the receipt altogether.
    const edits = this.saves.serial, gen = ++this.trialGen, sentIn = this.scene;
    this.trying = tool; this.clearTryNotes(); this.setNote(''); this.render();
    try { const result = await this.ports.tryOut(tool); if (gen === this.trialGen && sentIn === this.scene) this.tell(tool, uiText(SOFT_TRY_TEXT[result]), edits === this.saves.serial); }
    catch (error) { this.ports.error?.(String(error)); if (gen === this.trialGen && sentIn === this.scene) this.tell(tool, uiText(SOFT_TRY_TEXT['not-ready']), edits === this.saves.serial); }
    finally { if (gen === this.trialGen) { this.trying = null; this.render(); } }
  }
  private clearTryNotes(): void { for (const row of this.rows) { row.tryNote.textContent = ''; row.tryNote.hidden = true; } }
  /** The page line says it, and so does the row whose button was pressed. */
  private tell(tool: SoftTryTool, line: string, page = true): void {
    if (page) { this.setNote(line); this.tryLine = true; }
    const row = this.rows.find(entry => entry.tool === tool);
    if (row) { row.tryNote.textContent = line; row.tryNote.hidden = false; }
  }

  // ---- showing --------------------------------------------------------------------------------------------------------------------------
  private render(): void {
    const state = softPageState(this.report), settings = this.saves.settings, loaded = this.saves.loaded, rows = softRows(settings, this.report), ready = loaded && (state === 'rows' || state === 'nothing-here');
    this.explain.hidden = ready;
    this.explain.textContent = state === 'no-model' ? uiText('还没有载入模型。载入以后，这里会告诉你这个模型上哪几样能用、哪几样不能。') : state === 'checking' ? uiText('正在看这个模型……') : '';
    this.body.hidden = !ready;
    this.master.checked = settings.enabled;
    this.feel.value = softFeelOf(settings);
    const feelHint = this.root.querySelector<HTMLElement>('#soft-layer-feel-hint');
    if (feelHint) feelHint.textContent = uiText('一档管全部：换一档，捏脸和拉身体的幅度、回弹跟着换；下面还能单独调。') + ' ' + uiText(SOFT_FEEL_TEXT[softFeelOf(settings)].hint);
    const waiting = this.saves.pending > 0, busy = this.trying !== null || waiting, anyUsable = rows.some(row => row.usable);
    this.tryAll.disabled = busy || !settings.enabled || !anyUsable;
    this.tryAll.title = waiting ? uiText('正在保存…') : settings.enabled ? uiText('她自己演一遍，不算你在碰她，没有奖励，也不会记进体验记录。') : uiText('先打开上面的开关再试');
    this.rangePending = false;
    for (const row of rows) this.renderRow(row, busy, settings.enabled, waiting);
    this.noneHere.hidden = anyUsable || rows.length === 0;
    const ms = softCostMs(this.report);
    this.cost.textContent = ms === null ? '' : ms > 0 ? uiText('现在每帧多用 {0} 毫秒', ms) : uiText('现在没在动，每帧不多用时间');
    this.cost.hidden = ms === null;
    if (this.lab) { this.lab.hidden = !this.developer; if (this.labHint) this.labHint.hidden = !this.developer; }
    if (this.note && this.status.textContent !== this.note) this.status.textContent = this.note;
  }

  private renderRow(row: SoftRow, busy: boolean, masterOn: boolean, waiting: boolean): void {
    const els = this.rows.find(entry => entry.tool === row.tool)!;
    els.box.classList.toggle('is-unusable', !row.usable);
    els.enabled.checked = row.enabled; els.enabled.disabled = !row.usable;
    els.amount.min = String(row.min); els.amount.max = String(row.max); els.amount.step = String(row.step);
    if (document.activeElement !== els.amount) els.amount.value = String(row.amount);
    else this.rangePending = true;
    els.amount.disabled = !row.usable;
    els.amountValue.textContent = this.shownValue(row.tool, 'amount', Number(els.amount.value));
    if (els.rebound) {
      if (document.activeElement !== els.rebound) els.rebound.value = String(row.rebound ?? 0.5);
      else this.rangePending = true;
      els.rebound.disabled = !row.usable;
      const out = els.rebound.id + '-value', output = this.root.querySelector<HTMLOutputElement>('#' + out);
      if (output) output.textContent = this.shownValue(row.tool, 'rebound', Number(els.rebound.value));
    }
    if (els.breath) {
      if (document.activeElement !== els.breath) els.breath.value = String(row.breath ?? 0.5);
      else this.rangePending = true;
      els.breath.disabled = !row.usable;
      const output = this.root.querySelector<HTMLOutputElement>(`#${els.breath.id}-value`);
      if (output) output.textContent = this.shownValue(row.tool, 'breath', Number(els.breath.value));
    }
    els.try.disabled = busy || !row.usable || !masterOn || !row.enabled;
    els.try.title = !row.usable ? '' : waiting ? uiText('正在保存…') : !masterOn ? uiText('先打开上面的开关再试') : !row.enabled ? uiText('先打开这一样再试') : uiText('她自己演一遍，不算你在碰她，没有奖励，也不会记进体验记录。');
    els.reason.hidden = row.usable;
    els.reason.textContent = row.usable ? '' : uiText('用不了：{0}', row.reason ? uiText(SOFT_REASON_TEXT[row.reason]) : '');
  }
}
