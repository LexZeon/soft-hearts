// Shared by the main process and both windows: what "chat is not available" looks like on the wire, and the
// plain-language copy for it. Nothing here runs a command or touches a file.
import { CLAUDE_FAILURE_KINDS, type ClaudeFailureKind } from './claude-failure';
import { t, currentUiLanguage } from '../foundation/ui-language';
import { ASSISTANT_CLI_NAME, ASSISTANT_COMMAND, CHAT_AGENT_IS_WRITTEN } from '../foundation/assistant-name';
import { KEY_FALLBACK_NAME } from '../foundation/edition.mjs';

export type ChatFailureKind = ClaudeFailureKind;
/** The six failure kinds, plus the line she says when chat comes back. */
export const OUTAGE_LINE_KINDS = [...CLAUDE_FAILURE_KINDS, 'recovered'] as const;
export type OutageLineKind = (typeof OUTAGE_LINE_KINDS)[number];

/**
 * Travels on the failed chat's `error` stream event. `speak` is false for a repeat of a failure she already
 * announced (until chat recovers); `line` is her own words from the active card's cache, or null when there is
 * none yet (the window then uses the generic gentle sentence for `kind`).
 */
export interface ChatOutageNotice { kind: ChatFailureKind; speak: boolean; line: string | null }

export interface ChatAvailabilityView {
  state: 'ok' | 'unavailable';
  kind?: ChatFailureKind;
  /** An administrator disabled usage. No raw provider error reaches the window. */
  adminDisabled?: true;
  /** Epoch ms of the first failure of this outage. */
  since?: number;
  /** Epoch ms the limit is expected to lift, only when the failure text said so. */
  resumeAt?: number;
  /** A retry is running. */
  checking: boolean;
  /** Present for one update after chat came back: her "recovered" line (null when none is cached). */
  recovered?: { line: string | null };
}

/** The only repair actions the control window may ask for. Each takes no argument. */
export type ChatAvailabilityAction = 'retry' | 'help' | 'network-settings';
export const CHAT_AVAILABILITY_ACTIONS: readonly ChatAvailabilityAction[] = ['retry', 'help', 'network-settings'];

export function actionsFor(kind: ChatFailureKind): ChatAvailabilityAction[] {
  if (kind === 'login-expired' || kind === 'not-found' || kind === 'certificate') return ['retry', 'help'];
  if (kind === 'network') return ['retry', 'network-settings'];
  return ['retry'];
}

/** Which of the two fixed guide pages "help" opens for a failure kind: install and sign-in, or proxy and certificates. */
export function helpTopicFor(kind: ChatFailureKind | undefined): 'setup' | 'network-config' {
  return kind === 'certificate' ? 'network-config' : 'setup';
}

export function actionLabel(action: ChatAvailabilityAction, kind?: ChatFailureKind): string {
  if (action === 'retry') return t('重试');
  if (action === 'network-settings') return t('打开系统网络设置');
  return t(kind === 'certificate' ? '查看公司代理和证书的说明' : `查看 ${ASSISTANT_CLI_NAME} 安装与登录说明`);
}

const tr = (source: string, ...values: unknown[]) => t(source, Object.fromEntries(values.map((value, index) => [String(index), String(value)])));

// ---- her words ------------------------------------------------------------------------------------

/** Gentle sentences for when no card-specific line is cached yet. Character-neutral on purpose. */
const GENERIC_LINES: Record<OutageLineKind, string> = {
  'login-expired': '我好像认不出自己的登录了……可以到「控制窗口」的「需要处理」帮我看一眼吗？',
  quota: '我今天说得有点多，要先歇一会儿啦。',
  network: '好像连不上网了……等网络好了，我再陪你说话。',
  certificate: '网络好像被什么拦住了，连不上安全的连接……可以到「控制窗口」的「需要处理」看看说明吗？',
  'not-found': '我现在没办法好好思考……可以到「控制窗口」的「需要处理」帮我看一眼吗？',
  'rate-limited': '我有点转不过来了，让我缓一小会儿，好吗？',
  other: '刚才好像出了点小问题，没能回答你……再试一次好吗？',
  recovered: '我回来啦。',
};
export function genericOutageLine(kind: OutageLineKind): string {
  return t(GENERIC_LINES[kind] ?? GENERIC_LINES.other);
}

/**
 * Until a line in her own voice is cached: she missed what the user just said (a reply that was stopped, empty or only a draft;
 * electron/brain/chat-availability.ts quietFailure). The second in a row asks for other words, which is what helps after a stop.
 */
const MISSED_LINES = ['唔，刚才那句我没接上……你再跟我说一次，好不好？', '又没接上……你换个说法，再跟我说一次好吗？'] as const;
export function missedLine(inARow: number): string { return t(MISSED_LINES[inARow > 1 ? 1 : 0]); }

const LINE_LIMIT = 200;
/**
 * What the chat window shows in place of a technical error. null: this is not an outage failure, use the
 * ordinary path. '': a repeat of something she already said, show nothing new.
 */
export function outageDisplayText(notice: unknown): string | null {
  if (!notice || typeof notice !== 'object') return null;
  const { kind, speak, line } = notice as Partial<ChatOutageNotice>;
  if (typeof kind !== 'string' || !(CLAUDE_FAILURE_KINDS as readonly string[]).includes(kind)) return null;
  if (speak !== true) return '';
  return typeof line === 'string' && line.trim() && line.length <= LINE_LIMIT ? line.trim() : genericOutageLine(kind as OutageLineKind);
}

// ---- the control window's plain-language status -----------------------------------------------------

function dayKey(ms: number, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}
/** "13:20", "明天 13:20" or "11月5日 15:00", in the machine's own zone unless one is given. */
export function formatResumeTime(resumeAt: number, now: number, timeZone?: string): string {
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(resumeAt));
  if (dayKey(resumeAt, timeZone) === dayKey(now, timeZone)) return clock;
  if (dayKey(resumeAt, timeZone) === dayKey(now + 86_400_000, timeZone)) return tr('明天 {0}', clock);
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, month: 'numeric', day: 'numeric' }).formatToParts(new Date(resumeAt));
  const month = parts.find(part => part.type === 'month')?.value ?? '', day = parts.find(part => part.type === 'day')?.value ?? '';
  const date = currentUiLanguage() === 'en'
    ? new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric' }).format(new Date(resumeAt))
    : `${month}月${day}日`;
  return `${date} ${clock}`;
}

/**
 * I-246 shared pieces (item 3): the two hints that name the command the user runs. The Claude edition's sentences stay as written (the
 * desktop app's own copy is a Claude Code matter); another edition names its own program and command from the edition file.
 */
export function signInAgainHint(written: boolean = CHAT_AGENT_IS_WRITTEN, command: string = ASSISTANT_COMMAND, fallback: string | null = KEY_FALLBACK): string {
  return withKeyFallback(written ? t('需要登录一次：看一下说明，在终端运行 claude 完成登录，然后点「重试」。')
    : tr('需要登录一次：看一下说明，在终端运行 {0} 完成登录，然后点「重试」。', command), fallback);
}
export function installHint(written: boolean = CHAT_AGENT_IS_WRITTEN, command: string = ASSISTANT_COMMAND, program: string = ASSISTANT_CLI_NAME,
  fallback: string | null = KEY_FALLBACK): string {
  return withKeyFallback(written ? t('请安装官方 Claude Code，并在终端运行一次 claude 登录（Claude 桌面应用自带的那一份不能单独用），然后点「重试」。')
    : tr('请安装 {1}，并在终端运行一次 {0} 登录，然后点「重试」。', command, program), fallback);
}

/**
 * I-246 deep: an edition whose chat program has a direct agent with a key as its fallback (deep: DeepSeek Harness, then the DeepSeek API)
 * says where that fallback is, after the program's own sign-in or install hint. null on every other edition (its hints stay as they were).
 */
const KEY_FALLBACK: string | null = KEY_FALLBACK_NAME;
function withKeyFallback(hint: string, fallback: string | null): string {
  return fallback ? hint + tr('也可以在设置的「聊天连接」里改用 {0} 的 API 密钥直连。', fallback) : hint;
}

export interface OutageDescription { reason: string; hint: string; actions: ChatAvailabilityAction[] }
export function describeOutage(view: Pick<ChatAvailabilityView, 'kind' | 'resumeAt' | 'adminDisabled'>, now = Date.now(), timeZone?: string): OutageDescription {
  const kind = view.kind ?? 'other';
  const eta = view.resumeAt === undefined ? null
    : view.resumeAt > now ? tr('预计 {0} 恢复。', formatResumeTime(view.resumeAt, now, timeZone))
    : t('已经过了预计的恢复时间，可以点「重试」。');
  const actions = actionsFor(kind);
  switch (kind) {
    case 'login-expired':
      return { reason: t('Claude Code 还没登录，或者登录过期了'), hint: signInAgainHint(), actions };
    case 'quota':
      if (view.adminDisabled) return { reason: t('管理员已停用你的 Claude 使用额度'), hint: t('请联系组织管理员重新启用额度，然后点「重试」。'), actions };
      return { reason: t('Claude 的使用额度暂时用完了'), hint: eta ?? t('没有读到恢复时间，额度刷新后点「重试」就行。'), actions };
    case 'network':
      return { reason: t('连不上 Claude，网络可能断开了'), hint: t('网络恢复后点「重试」。'), actions };
    case 'certificate':
      return { reason: t('网络是通的，但安全连接被拦住了（常见于公司代理或杀毒软件的网络扫描）'), hint: t('这不是断网，重试多半没用。看一下说明里“公司代理和证书”一节，让网络管理员或安全软件放行后，再点「重试」。'), actions };
    case 'not-found':
      return { reason: t('找不到 Claude Code'), hint: installHint(), actions };
    case 'rate-limited':
      return { reason: t('Claude 现在有点忙（请求太密或服务繁忙）'), hint: eta ?? t('过一小会儿再点「重试」。'), actions };
    default:
      return { reason: t('这次没能得到 Claude 的回复，原因没认出来'), hint: t('可以点「重试」。如果一直这样，打开开发者模式可以看到详情。'), actions };
  }
}
