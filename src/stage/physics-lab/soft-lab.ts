/**
 * 物理调参台「软层」 (I-238 + I-256, src/stage/deform/): the figure's own layer class on the lab's model, its section of the panel, and the
 * frame-time comparison. Plain DOM, textContent only, copy through the catalog.
 *  - the switches and amounts are the app's one set (shared/stage/deform-settings.ts): read from the host, written back to it at once, for
 *    every model; the settings page to come reads and writes the same one;
 *  - the expert knobs are this model's (shared/stage/deform-tuning.ts), in the working tuning, saved with it.
 */
import { DEFORM_BOUNDS, DEFORM_FEELS, DEFORM_TOOLS, FEELS, SPOT_AMOUNTS, defaultDeformTuning, type DeformFeel, type DeformSpringScale, type DeformToolName, type DeformTuning } from '../../../shared/stage/deform-tuning';
import { SOFT_TOOL_TEXT } from '../../../shared/stage/deform-page';
import { normalizeDeformSettings, resolveDeform, type DeformReason, type DeformSettings } from '../../../shared/stage/deform-settings';
import type { ModelPhysicsTuning } from '../../../shared/stage/physics-tuning';
import { uiText } from '../../foundation/ui-language';
import { SoftLayer } from '../deform/soft-layer';
import type { DeformContext } from '../deform/tool';
import { check, el, slider } from './lab-panel';
import { FrameBench, type BenchResult } from './soft-bench';

/** How long between two of her own pinches while they play (s), and how long after the last slider move the settings go to the host (ms). */
const DEMO_EVERY = 2.6, SAVE_AFTER = 200;

export interface SoftLabPorts {
  /** Writes the app's settings (validated by the host; returns what was stored). */
  save(settings: DeformSettings): Promise<DeformSettings>;
  /** This model's working tuning (its deform part is made when first edited). */
  tuning(): ModelPhysicsTuning;
}

export class SoftLab {
  private readonly layer: SoftLayer | null;
  private readonly refreshers: (() => void)[] = [];
  private readonly live = el('p', 'hint');
  private readonly cost = el('p', 'hint');
  private readonly button = el('button');
  private settings: DeformSettings;
  private bench: FrameBench | null = null;
  private demo: DeformToolName | null = null;
  /** What the comparison measures, and what the live line reads. */
  private measured: DeformToolName = 'grab';
  private demoTime = DEMO_EVERY;
  private side: 1 | -1 = -1;
  private timer = 0;
  private shownAt = 0;
  /** The lab's model has no body of its own that breathes: the same slow wave here, for the box's breath to be seen. */
  private readonly breath = { phase: 0, step(dt: number): number { this.phase = (this.phase + Math.max(0, dt) * 2 * Math.PI * 0.24) % (2 * Math.PI); return 0.5 * Math.sin(this.phase); } };
  /** The last comparison (the look script reads it). */
  result: BenchResult | null = null;

  constructor(root: HTMLElement, found: DeformContext | null, settings: DeformSettings | undefined, private readonly ports: SoftLabPorts) {
    this.settings = normalizeDeformSettings(settings);
    this.layer = found ? new SoftLayer(found) : null;
    this.build(root);
    this.apply();
  }

  get state() { return this.layer?.state() ?? null; }
  /** The box is on on this model: the jelly's layer 2 leaves her head and neck to it. */
  get boxOn(): boolean { return this.layer?.usable('box') === true; }
  get measuring(): boolean { return this.bench !== null; }

  /** The working tuning changed (a knob here, a preset): the layer takes it at once. */
  apply(): void { this.layer?.configure(resolveDeform(this.settings, this.ports.tuning().deform)); for (const refresh of this.refreshers) refresh(); }

  /** After the final pose, before render. */
  frame(dt: number): void {
    const layer = this.layer;
    if (!layer) return;
    if (this.bench) {
      const on = this.bench.on;
      const { grab, puff, spot, box, press, eyes, sway } = this.settings.tools;
      layer.configure(resolveDeform({ ...this.settings, enabled: on, tools: { grab: { ...grab, enabled: this.measured === 'grab' }, puff: { ...puff, enabled: this.measured === 'puff' }, spot: { ...spot, enabled: this.measured === 'spot' }, box: { ...box, enabled: this.measured === 'box' },
        press: { ...press, enabled: this.measured === 'press' }, eyes: { ...eyes, enabled: this.measured === 'eyes' }, sway: { ...sway, enabled: this.measured === 'sway' } } }, this.ports.tuning().deform));
      if (on) layer.tryOut(this.measured, 1, true); else layer.hide();
    } else if (this.demo && (this.demoTime += dt) >= DEMO_EVERY && layer.tryOut(this.demo, this.side = this.side === 1 ? -1 : 1)) this.demoTime = 0;
    layer.update({ dt, view: null, pinch: null, breath: this.breath.step(dt) });
    if (performance.now() - this.shownAt > 250) { this.shownAt = performance.now(); this.numbers(); }
  }

  /** After render and the wait for the GPU: what the frame cost (ms). */
  rendered(ms: number): void {
    const bench = this.bench;
    if (!bench) return;
    bench.add(ms);
    this.button.disabled = !bench.done;
    this.cost.textContent = uiText('正在量，还剩 {0} 帧。', bench.left);
    if (!bench.done) return;
    this.result = bench.result(); this.bench = null;
    this.layer?.hide(); this.apply();
    const r = this.result;
    this.cost.textContent = uiText('每帧用时（等显卡做完）：关 中位 {0} ms、p95 {1} ms；拉满捏着 中位 {2} ms、p95 {3} ms（{4} 帧）。',
      r.offMedian.toFixed(2), r.offP95.toFixed(2), r.onMedian.toFixed(2), r.onP95.toFixed(2), r.frames);
  }

  dispose(): void { window.clearTimeout(this.timer); this.layer?.dispose(); }

  private numbers(): void {
    const state = this.state, tool = state?.tools[this.measured];
    this.live.textContent = !state || !tool ? '' : uiText('现在：{0}，拉到上限的 {1}%，改了 {2} 个材质，这一层每帧 {3} ms（CPU）。',
      state.showing ? uiText('在动') : uiText('静止'), Math.round(tool.pulled * 100), state.materials, (state.status.find(s => s.tool === this.measured)?.ms ?? 0).toFixed(3));
  }

  private changed(): void {
    this.apply();
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => { void this.ports.save(this.settings).then(stored => { this.settings = stored; this.apply(); }, () => {}); }, SAVE_AFTER);
  }
  private deform(): DeformTuning { return this.ports.tuning().deform ??= defaultDeformTuning(); }

  private build(root: HTMLElement): void {
    const b = DEFORM_BOUNDS.grab, box = el('div'); box.id = 'soft-layer'; root.append(box);
    const grab = () => this.settings.tools.grab, changed = () => this.changed();
    box.append(el('h2', '', uiText('软层（实验）')), el('p', 'hint', uiText('默认关。只改画出来的样子：不动骨头、表情和模型文件，不发任何事件。没在捏的时候，她和现在逐像素一样。')),
      el('p', 'hint', uiText('下面这几项是整个应用一份的设置（和以后的设置页同一份），改了马上存，桌宠和 Unbound 马上生效。')));
    this.refreshers.push(check(box, uiText('打开软层'), () => this.settings.enabled, value => { this.settings.enabled = value; changed(); }));
    this.refreshers.push(slider(box, uiText('整体软硬'), [0, 1], 0.05, () => this.settings.softness, value => { this.settings.softness = value; changed(); }));
    this.refreshers.push(check(box, uiText('抓：捏脸（脸颊跟着手走，越拉越难拉，松手弹回）'), () => grab().enabled, value => { grab().enabled = value; changed(); }));
    const spot = () => this.settings.tools.spot, sb = DEFORM_BOUNDS.spot;
    this.refreshers.push(check(box, uiText('抓：拉身体和衣服（抓住的那一小块先跟手，再带动身体）'), () => spot().enabled, value => { spot().enabled = value; changed(); }));
    const row = el('label', 'row'), feel = el('select');
    for (const value of DEFORM_FEELS) { const option = el('option', '', feelText(value)); option.value = value; feel.append(option); }
    feel.addEventListener('change', () => { grab().feel = feel.value as DeformFeel; grab().amount = FEELS[grab().feel].amount; spot().amount = SPOT_AMOUNTS[grab().feel]; changed(); });
    row.append(el('span', '', uiText('手感')), feel, el('span')); box.append(row);
    this.refreshers.push(() => { feel.value = grab().feel; });
    this.refreshers.push(slider(box, uiText('幅度'), [b.amount[0] * 100, b.amount[1] * 100], 0.5, () => grab().amount * 100, value => { grab().amount = value / 100; changed(); }, '%'));
    box.append(el('p', 'hint', uiText('拉满时最多拉出头宽的百分之几：6.5 偏写实（起点），13.5 软糯，30 漫画式。换手感会带上它自己的幅度和弹簧。')));
    this.refreshers.push(slider(box, uiText('回弹快慢'), [0, 1], 0.05, () => grab().rebound, value => { grab().rebound = value; changed(); }));

    box.append(el('p', 'hint', uiText(SOFT_TOOL_TEXT.spot.hint)));
    this.refreshers.push(slider(box, uiText('拉身体的幅度'), [sb.amount[0] * 100, sb.amount[1] * 100], 0.5, () => spot().amount * 100, value => { spot().amount = value / 100; changed(); }, '%'));
    this.refreshers.push(slider(box, uiText('拉身体的回弹快慢'), [0, 1], 0.05, () => spot().rebound, value => { spot().rebound = value; changed(); }));

    const flesh = () => this.settings.tools.box;
    box.append(el('p', 'hint', uiText(SOFT_TOOL_TEXT.box.hint)));
    this.refreshers.push(check(box, uiText(SOFT_TOOL_TEXT.box.title), () => flesh().enabled, value => { flesh().enabled = value; changed(); }));
    this.refreshers.push(slider(box, uiText(SOFT_TOOL_TEXT.box.amount), [0, 100], 5, () => flesh().amount * 100, value => { flesh().amount = value / 100; changed(); }, '%'));
    this.refreshers.push(slider(box, uiText(SOFT_TOOL_TEXT.box.breath!.title), [0, 100], 5, () => flesh().breath * 100, value => { flesh().breath = value / 100; changed(); }, '%'));

    const more = el('details', 'group'), summary = el('summary'); summary.append(el('span', '', uiText('专家旋钮（只给这个模型，点上面的「保存为这个模型的设置」才存）'))); more.append(summary); box.append(more);
    const knob = (label: string, bounds: readonly [number, number], step: number, get: () => number, set: (value: number) => void, unit = '') =>
      this.refreshers.push(slider(more, label, bounds, step, get, value => { set(value); this.apply(); }, unit));
    const now = () => this.ports.tuning().deform?.grab ?? defaultDeformTuning().grab;
    knob(uiText('幅度倍数'), b.scale, 0.05, () => now().amountScale, value => { this.deform().grab.amountScale = value; }, '×');
    knob(uiText('带动范围'), b.reach, 0.05, () => now().reachScale, value => { this.deform().grab.reachScale = value; }, '×');
    knob(uiText('跟手快慢倍数'), b.scale, 0.05, () => now().hold.hzScale, value => { this.deform().grab.hold.hzScale = value; }, '×');
    knob(uiText('跟手阻尼倍数'), b.scale, 0.05, () => now().hold.dampingScale, value => { this.deform().grab.hold.dampingScale = value; }, '×');
    knob(uiText('回弹快慢倍数'), b.scale, 0.05, () => now().release.hzScale, value => { this.deform().grab.release.hzScale = value; }, '×');
    knob(uiText('回弹阻尼倍数'), b.scale, 0.05, () => now().release.dampingScale, value => { this.deform().grab.release.dampingScale = value; }, '×');

    const spotNow = () => this.ports.tuning().deform?.spot ?? defaultDeformTuning().spot, edit = () => this.deform().spot;
    more.append(el('p', 'hint', uiText(SOFT_TOOL_TEXT.spot.title)));
    knob(uiText('幅度倍数'), sb.scale, 0.05, () => spotNow().amountScale, value => { edit().amountScale = value; }, '×');
    knob(uiText('衣服比皮肤多几成'), sb.scale, 0.05, () => spotNow().clothScale, value => { edit().clothScale = value; }, '×');
    knob(uiText('带动范围'), sb.reach, 0.05, () => spotNow().reachScale, value => { edit().reachScale = value; }, '×');
    knob(uiText('轻点凹多深'), sb.press, 0.05, () => spotNow().pressScale, value => { edit().pressScale = value; }, '×');
    const springs: [string, (s: DeformTuning['spot']) => DeformSpringScale, keyof DeformSpringScale][] = [[uiText('跟手快慢倍数'), s => s.hold, 'hzScale'], [uiText('跟手阻尼倍数'), s => s.hold, 'dampingScale'], [uiText('回弹快慢倍数'), s => s.release, 'hzScale'], [uiText('回弹阻尼倍数'), s => s.release, 'dampingScale']];
    for (const [label, of, key] of springs) knob(label, sb.scale, 0.05, () => of(spotNow())[key], value => { of(edit())[key] = value; }, '×');

    const xb = DEFORM_BOUNDS.box, fleshNow = () => this.ports.tuning().deform?.box ?? defaultDeformTuning().box, fleshEdit = () => this.deform().box;
    more.append(el('p', 'hint', uiText(SOFT_TOOL_TEXT.box.title)));
    knob(uiText('幅度倍数'), xb.scale, 0.05, () => fleshNow().amountScale, value => { fleshEdit().amountScale = value; }, '×');
    knob(uiText('呼吸倍数'), xb.scale, 0.05, () => fleshNow().breathScale, value => { fleshEdit().breathScale = value; }, '×');
    knob(uiText('心情的形状倍数（0 = 没有）'), xb.mood, 0.05, () => fleshNow().moodScale, value => { fleshEdit().moodScale = value; }, '×');
    knob(uiText('慢半拍快慢倍数'), xb.scale, 0.05, () => fleshNow().follow.hzScale, value => { fleshEdit().follow.hzScale = value; }, '×');
    knob(uiText('慢半拍阻尼倍数'), xb.scale, 0.05, () => fleshNow().follow.dampingScale, value => { fleshEdit().follow.dampingScale = value; }, '×');

    const wb = DEFORM_BOUNDS.sway, swayNow = () => this.ports.tuning().deform?.sway ?? defaultDeformTuning().sway, swayEdit = () => this.deform().sway;
    more.append(el('p', 'hint', uiText('头发晃一晃')));
    knob(uiText('晃的幅度倍数'), wb.scale, 0.05, () => swayNow().amountScale, value => { swayEdit().amountScale = value; }, '×');
    knob(uiText('自己飘动的倍数（0 = 站着不动时发梢也不动）'), wb.driftScale, 0.05, () => swayNow().driftScale, value => { swayEdit().driftScale = value; }, '×');
    knob(uiText('晃回来快慢倍数'), wb.scale, 0.05, () => swayNow().follow.hzScale, value => { swayEdit().follow.hzScale = value; }, '×');
    knob(uiText('晃回来阻尼倍数'), wb.scale, 0.05, () => swayNow().follow.dampingScale, value => { swayEdit().follow.dampingScale = value; }, '×');

    this.refreshers.push(check(box, uiText('自动捏给我看（只在调参台的画面里，左右脸轮流）'), () => this.demo === 'grab', value => { this.demo = value ? 'grab' : null; this.demoTime = DEMO_EVERY; this.measured = 'grab'; }));
    this.refreshers.push(check(box, uiText('自动拉给我看（袖子，左右轮流）'), () => this.demo === 'spot', value => { this.demo = value ? 'spot' : null; this.demoTime = DEMO_EVERY; this.measured = 'spot'; }));
    this.refreshers.push(check(box, uiText('自动鼓给我看（只在调参台的画面里）'), () => this.demo === 'puff', value => { this.demo = value ? 'puff' : null; this.demoTime = DEMO_EVERY; this.measured = 'puff'; }));
    this.refreshers.push(check(box, uiText('自动演肉感给我看（深呼吸；调参台里她的头不会转）'), () => this.demo === 'box', value => { this.demo = value ? 'box' : null; this.demoTime = DEMO_EVERY; this.measured = 'box'; }));
    const which = el('label', 'row'), pick = el('select');
    pick.id = 'soft-measure';
    for (const tool of DEFORM_TOOLS) { const option = el('option', '', uiText(SOFT_TOOL_TEXT[tool].title)); option.value = tool; pick.append(option); }
    pick.addEventListener('change', () => { if (!this.bench) this.measured = pick.value as DeformToolName; pick.value = this.measured; });
    this.refreshers.push(() => { pick.value = this.measured; });
    which.append(el('span', '', uiText('量哪一样')), pick, el('span')); box.append(which);
    this.button.type = 'button'; this.button.textContent = uiText('量一量开销（开和关轮流，约 20 秒）');
    this.button.addEventListener('click', () => { if (this.layer && !this.bench) { this.result = null; this.bench = new FrameBench(); } });
    const bar = el('div', 'bar'); bar.append(this.button); box.append(bar, this.cost, this.live);
    for (const { tool, reason } of this.layer ? this.state!.status : [{ tool: null, reason: 'no-head' as DeformReason }])
      if (reason) box.append(el('p', 'hint', tool ? uiText('{0}，这个模型上用不了：{1}。', uiText(SOFT_TOOL_TEXT[tool].title), reasonText(reason)) : uiText('这个模型上用不了：{0}。', reasonText(reason))));
  }
}

export function feelText(feel: DeformFeel): string { return feel === 'real' ? uiText('偏写实') : feel === 'soft' ? uiText('软糯') : uiText('漫画式'); }

/** Why a tool cannot be used on this model, in words (shared/stage/deform-settings.ts DEFORM_REASONS). */
export function reasonText(reason: DeformReason): string {
  return reason === 'no-head' ? uiText('没认出头') : reason === 'no-cheeks' ? uiText('没认出脸颊') : reason === 'no-eyes' ? uiText('没认出眼睛') : reason === 'no-loose-hair' ? uiText('头发都由物理带着') : uiText('没有能动的地方');
}
