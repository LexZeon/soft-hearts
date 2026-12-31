/**
 * I-263 委屈 H（原型，开关默认关）：她被伤到以后记住是为什么，过一阵才消，你哄得好。
 *
 * 为什么要有它：激素（D/O/E/N/C）记得住"现在低着"，记不住"为什么"。原来的情境只活 30 秒，之后剩下的高压力被读成"担心"，
 * 一句话也够不到"不高兴/失落"的门槛（docs/claude/2026-12-22-i263-why-never-sad.md）。H 是和想念 M、无聊 B 一样的心情值：
 *  - 读：她回复尾注的情境（offense / disappointment）和幅度、角色卡的敏感度和压力半衰期；
 *  - 做：H ≥ SHOW 时，读心情的那一步（getMoodSnapshot）把激素按在原有的"不满 / 失落"门槛之内、情境记着是为什么，
 *    于是原有的标签、脸、身体、给她看的字照原来的规则走；
 *  - 写：被哄（尾注 support / positive、摸头、喂食）就降；用户自己难过（concern）她先放下；时间到了自己消；
 *    从"看得出来"降下去时给一点释然（亲近、舒适上去一点，压力下来一点）。
 * 从心情出发（都相对这张卡自己的基线，基线时系数是 1）：紧绷（C 高）时伤得更深，舒坦（E 高）时不太往心里去；
 * 亲近（O 高）时好哄，疏远时难哄。回到心情：记的那一下，数已经由那条尾注写过了；和好写 relief；自己消掉的不另外扣数
 * （时间和各数自己的半衰期就是余温，因为没人哄就再罚她一笔等于拿内疚当手段）。困倦 A 在困倦那一层，引擎读不到，由台上的动作读；
 * 想念 M 在用户一开口时就清零，受伤那一刻总是 0，不读。
 * 开关默认关：关着时不记、不按，存档里留着的也不读回、不写出，行为和原来一字不差。纯函数，不读时钟、不写文件。
 */
import type { MoodChannel, MoodContext, MoodEvent, MoodParameters, MoodState, MoodValues } from './mood';
import { moodLevel, moodValueForLevel } from './mood-level';

/** 生气（不满）还是难过（失落）。 */
export type HurtKind = 'cross' | 'sad';

export interface Hurt {
  /** 0–100，`at` 时的值；之后按半衰期消。 */
  depth: number;
  kind: HurtKind;
  at: number;
  since: number;
  /** 为什么：她自己尾注里那句简短原因（给她看的字用；不进日志；「允许记录」关着时也不进存档，electron/mood/worry-kept.ts）。 */
  cause: string;
  /** 那句缘由以后也不写进存档（记下时「允许记录」关着）。只在内存里，存档里没有这个记号。 */
  causeUnkept?: true;
  /** 这句缘由记下的时间。只给她看的事实用，和委屈的起点 since、计算消散的 at 分开。 */
  causeAt?: number;
  /** 已经被哄过几次（脸上"偷瞄回来"用）：暖心话、点心各算一次，摸头按时长算（5 秒一次）；随口接着聊不算。 */
  coaxed: number;
  /** 用户难过时她放下了的那一份（看不见，照旧自己淡掉）：后面新的一笔不接着它算。 */
  putAway?: true;
}

export interface HurtLedger { hurt?: Hurt }

/** 她现在还在闹的这份（给脸、身体和给她看的字）。 */
/** `felt`: her numbers before the holding below, so the stage can tell a livelier or closer moment from a flat one. */
export interface HurtView { kind: HurtKind; depth: number; minutes: number; causeMinutes?: number; coaxed: number; cause: string; felt?: MoodValues }

export const HURT_KNOBS = Object.freeze({
  /** 到这个数才看得出来（标签换成不满 / 失落）；低于 gone 就没了。 */
  show: 25,
  gone: 8,
  /** 被伤一次记多少：offense / disappointment 的底数和每 1 点幅度再加多少（幅度 0–6）。 */
  offense: { base: 34, per: 5 },
  // 底数要单独就过 show：反应清单开着时记账的幅度先乘 0.3（爽约 D-2 进账只有 0.6）。
  disappointment: { base: 30, per: 3 },
  /** 哄一次减多少：暖心的话（尾注 support / positive）、摸头（每 5 秒）、喂食；随口接着聊减一点。 */
  soothe: { warm: 24, pat: 10, food: 16, chat: 3 },
  /** 用户自己难过时，她的这份只剩几成；再深也压到刚好看不出来（show 以下），之后只会自己消，不会过一会儿又冒出来。 */
  yield: 0.35,
  /** 半衰期 = 角色卡的压力半衰期 × 这个数（默认卡 20 分钟 → 30 分钟，敏感的 Mumi 60 分钟）。 */
  halfLifeOfC: 1.5,
  /** 和好那一下：几个数各动多少。不借用重逢标记：那个标记会让她说"用户隔了一阵子才又出现"。 */
  relief: { D: 4, O: 6, E: 6, N: -4, C: -8 } as Partial<Record<MoodChannel, number>>,
  causeChars: 40,
  /** 她当时的数偏离基线（-1..1）乘这些权重，加到系数 1 上，夹在 low..high 之间。 */
  state: { depth: { C: 0.5, E: -0.4 }, coax: { O: 0.6 }, low: 0.6, high: 1.5 } as { depth: Partial<Record<MoodChannel, number>>; coax: Partial<Record<MoodChannel, number>>; low: number; high: number },
});

/**
 * 只在开关打开时接在记账（I-098 回复后的 haiku）的规则后面。实测（12-22，编的话）爽约、拿她和别人比它稳定给 disappointment，
 * 冲着她凶的话多半给 neutral（敏感的卡除外），于是嘴硬的那种从来不生气。
 */
export const HURT_JUDGE_LINE = '冲着她本人的呛、吼、嫌弃、贬低，context 用 offense；答应的事落空、拿她和别人比、把她推开，用 disappointment；随口的"嗯"、抱怨别人别的事、玩笑和引用不算。';

let enabled = false;
/** 原型开关：默认关。应用启动时、读心情存档之前设一次（SOFT_HEARTS_HURT 或早开的新功能 I-307）；用着的时候也能关、能开。 */
export function setHurtFeelings(on: boolean): void { enabled = on === true; }
export const hurtFeelingsOn = (): boolean => enabled;

const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const halfLife = (p: MoodParameters) => p.halfLifeMs.C * HURT_KNOBS.halfLifeOfC;

/** H 在 `now` 的值（没有或过去了是 0）。 */
export function hurtDepth(hurt: Hurt | undefined, now: number, p: MoodParameters): number {
  if (!hurt || !finite(hurt.depth) || hurt.depth <= 0) return 0;
  const depth = hurt.depth * Math.pow(2, -Math.max(0, now - hurt.at) / halfLife(p));
  return depth < HURT_KNOBS.gone ? 0 : depth;
}

/** 她这会儿离自己的基线多远（-1 见底、0 基线、1 到顶，按卡的 evidence.level 读）乘权重，得到一个系数。 */
function bend(values: MoodValues, p: MoodParameters, weights: Partial<Record<MoodChannel, number>>): number {
  let factor = 1;
  for (const [c, weight] of Object.entries(weights) as [MoodChannel, number][])
    factor += weight * clamp((moodLevel(values[c], p.baseline[c], p.evidence.level) - 50) / 50, -1, 1);
  return clamp(factor, HURT_KNOBS.state.low, HURT_KNOBS.state.high);
}

/** 按住的门槛（级别）：cross 读成"不满"要 C、N ≥ 60；sad 读成"失落"要 D ≤ 40。H 越深按得越紧一点。 */
function holds(kind: HurtKind, depth: number): { floor: Partial<Record<MoodChannel, number>>; ceiling: Partial<Record<MoodChannel, number>> } {
  const extra = (depth - HURT_KNOBS.show) / 10;
  return kind === 'cross'
    ? { floor: { C: 61 + extra, N: 61 + extra }, ceiling: { D: 45 - extra, O: 44 - extra, E: 46 - extra } }
    : { floor: { C: 53 + extra / 2 }, ceiling: { D: 39 - extra, O: 45 - extra, E: 42 - extra } };
}

/**
 * 读心情时用的那份状态：H 够看得出来时，激素按在门槛里，情境记着是为什么。没开、没有、正在担心用户或刚被吓到时原样。
 * `view` 给快照带上（脸、身体、给她看的字读）。原状态不改。
 */
export function hurtHeld(state: MoodState, now: number, p: MoodParameters): { state: MoodState; view: HurtView | null } {
  if (!enabled) return { state, view: null };
  const depth = hurtDepth(state.hurt, now, p), hurt = state.hurt;
  if (!hurt || depth < HURT_KNOBS.show) return { state, view: null };
  const fresh = state.reason && now - state.reason.at <= 30_000 ? state.reason.context : 'neutral';
  if (fresh === 'concern' || fresh === 'fright') return { state, view: null };
  const { floor, ceiling } = holds(hurt.kind, depth);
  const values: MoodValues = { ...state.values };
  const at = (c: MoodChannel, level: number) => moodValueForLevel(level, p.baseline[c], p.evidence.level); // the label rules read it back with the card's evidence
  for (const [c, level] of Object.entries(floor) as [MoodChannel, number][]) values[c] = clamp(Math.max(values[c], at(c, level)), 0, 100);
  for (const [c, level] of Object.entries(ceiling) as [MoodChannel, number][]) values[c] = clamp(Math.min(values[c], at(c, level)), 0, 100);
  const context: MoodContext = hurt.kind === 'cross' ? 'offense' : 'disappointment';
  return {
    state: { ...state, values, reason: { text: hurt.cause, at: now, context, eventId: state.reason?.eventId ?? 'hurt' } },
    view: { kind: hurt.kind, depth, minutes: Math.floor(Math.max(0, now - hurt.since) / 60_000),
      causeMinutes: Math.floor(Math.max(0, now - (hurt.causeAt ?? hurt.since)) / 60_000),
      coaxed: hurt.coaxed, cause: hurt.cause, felt: { ...state.values } },
  };
}

/** 哄一下：H 减 `amount`，"哄过几次"加 `times`。返回要不要给一点释然。 */
function soothe(state: MoodState, amount: number, times: number, now: number, p: MoodParameters): boolean {
  const before = hurtDepth(state.hurt, now, p);
  if (!state.hurt || before <= 0) { delete state.hurt; return false; }
  const after = before - amount;
  if (after < HURT_KNOBS.gone) delete state.hurt;
  else state.hurt = { ...state.hurt, depth: after, at: now, coaxed: Math.min(99, state.hurt.coaxed + times) };
  return before >= HURT_KNOBS.show && after < HURT_KNOBS.show;
}

/** 和好时的那一下释然。 */
function relieved(values: MoodValues): MoodValues {
  const next = { ...values };
  for (const [c, delta] of Object.entries(HURT_KNOBS.relief) as [MoodChannel, number][]) next[c] = clamp(next[c] + delta, 0, 100);
  return next;
}

/** 受伤记一笔：已经在闹的加深（封顶 100），种类跟着更重的那个。放下了的不算在闹：种类、起点、深浅、缘由都从这一笔开始。 */
function note(state: MoodState, kind: HurtKind, amount: number, cause: string, now: number, p: MoodParameters): void {
  const held = state.hurt?.putAway ? undefined : state.hurt, before = hurtDepth(held, now, p), old = before > 0 ? held : undefined;
  const depth = clamp(before + amount * clamp(p.sensitivity.C, 0, 4), 0, 100);
  if (depth < HURT_KNOBS.gone) return;
  const shown = old && before >= HURT_KNOBS.show ? old : undefined; // a faded one lends neither its age nor its reason
  state.hurt = { depth, kind: old && old.kind === 'cross' ? 'cross' : kind, at: now, since: shown ? shown.since : now,
    causeAt: !cause && shown?.cause ? shown.causeAt ?? shown.since : now,
    cause: (cause || shown?.cause || '').trim().slice(0, HURT_KNOBS.causeChars), ...(!cause && shown?.causeUnkept ? { causeUnkept: true as const } : {}), coaxed: 0 };
}

/**
 * 一个已经进账的事件之后记 H（electron 那头不用另接：applyMoodEvent 末尾调用）。开关关着时不记；用着的时候才关的，手里那份也在这时放下
 * （和重启一样，再打开不会冒出关之前的那份），没有委屈就原样返回。
 * 只读事件的种类、情境、幅度和原因；用户原话不进来。
 */
export function hurtAfterEvent(state: MoodState, event: MoodEvent, applied: MoodValues, now: number, p: MoodParameters): MoodState {
  if (!enabled) { if (!state.hurt) return state; const { hurt: _old, ...rest } = state; return rest; }
  const next: MoodState = { ...state, ...(state.hurt ? { hurt: { ...state.hurt } } : {}) };
  const context = event.type === 'chat' || event.type === 'appraisal' ? event.context : undefined;
  // Her state when it happened: the event's own push is taken back out, so a hurt is weighed by how she was, not by itself.
  const before = { ...state.values };
  for (const c of Object.keys(before) as MoodChannel[]) before[c] = clamp(before[c] - (applied[c] ?? 0), 0, 100);
  let madeUp = false;
  if (context === 'offense' || context === 'disappointment') {
    const size = context === 'offense' ? Math.max(applied.C, -applied.O, -applied.E, 0) : Math.max(-applied.D, -applied.O, 0);
    const k = context === 'offense' ? HURT_KNOBS.offense : HURT_KNOBS.disappointment;
    note(next, context === 'offense' ? 'cross' : 'sad', (k.base + k.per * clamp(size, 0, 6)) * bend(before, p, HURT_KNOBS.state.depth), 'reason' in event ? event.reason ?? '' : '', now, p);
  } else if (context === 'concern') {
    const left = Math.min(hurtDepth(next.hurt, now, p) * HURT_KNOBS.yield, HURT_KNOBS.show - 1);
    if (next.hurt) { if (left < HURT_KNOBS.gone) delete next.hurt; else next.hurt = { ...next.hurt, depth: left, at: now, putAway: true }; }
  } else {
    const good = p.weights.comfortable; // 好哄
    // A stroke arrives as many small doses, so a pat counts by its length; an ordinary next line only wears it down.
    const stroke = event.type === 'rua' ? clamp(event.effectiveMs / p.interaction.ruaDoseMs, 0, 1) : 0;
    const [amount, times] = event.type === 'appraisal' && (context === 'support' || context === 'positive') ? [HURT_KNOBS.soothe.warm, 1]
      : event.type === 'rua' ? [HURT_KNOBS.soothe.pat * stroke, stroke]
        : event.type === 'food' ? [HURT_KNOBS.soothe.food, 1]
          : event.type === 'appraisal' ? [HURT_KNOBS.soothe.chat, 0] : [0, 0];
    if (amount > 0) madeUp = soothe(next, amount * clamp(good, 0.5, 2) * bend(before, p, HURT_KNOBS.state.coax), times, now, p);
  }
  if (madeUp) next.values = relieved(next.values);
  return next;
}

/**
 * 存档里读回来（坏数据就丢掉这一项，不影响别的）。开关关着时不读回：下一次写心情时存档里也就没有了，以后再打开，从没有委屈开始；
 * 关着的那段一次都没写过存档的话，再打开时那份还在，按真正过去的时间消。`savedAt`：比它还晚的时间不是她的（后来钟拨回去过），夹到那一刻，
 * 不然要等到那个时间才开始淡（mood-saved.ts，和 restoreWants 一样）。
 */
export function restoreHurt(value: unknown, savedAt = Infinity): Hurt | undefined {
  if (!enabled) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const h = value as Record<string, unknown>;
  if (!finite(h.depth) || h.depth < 0 || h.depth > 100 || (h.kind !== 'cross' && h.kind !== 'sad') || !finite(h.at) || h.at < 0
    || !finite(h.since) || h.since < 0 || typeof h.cause !== 'string' || h.cause.length > 200 || !finite(h.coaxed) || h.coaxed < 0) return undefined;
  const time = (at: number) => Math.min(at, savedAt);
  return { depth: h.depth, kind: h.kind, at: time(h.at), since: time(h.since), cause: h.cause,
    ...(finite(h.causeAt) && h.causeAt >= h.since && h.causeAt <= h.at ? { causeAt: time(h.causeAt) } : {}),
    coaxed: Math.min(99, h.coaxed), ...(h.putAway === true ? { putAway: true as const } : {}) };
}
