// 2026-12-21 (docs/claude/2026-12-21-connector-follow.md): when the link between the app and the user's own agent needs the user, and the
// one plain sentence for it. Until then a failed or refused check was one grey line deep in 「Claude 内部通道」, and the user's agent kept
// starting an old version for weeks. Shown at the top of the control window by src/safety/ChannelLinkNotice.ts. Closed kinds only: nothing
// of the agent's own output reaches the sentence. No Electron, no DOM: tests/channel-link-notice.test.ts.
import type { AgentChannelView } from './agent-channel';

/**
 * 'other-version'  this profile's entry starts another version, and nothing says the app made it: the app leaves it until the user clicks.
 * 'failed'         the check, the registration or the move did not work.
 * 'unread'         there is an entry, and what it starts could not be read.
 */
export type ChannelLinkAttention = 'other-version' | 'failed' | 'unread';

/**
 * null: nothing for the user to do. Left out on purpose, the panel still says them: an entry the user removed; one that is somebody else's
 * (another profile, the user's own wrapper: a button here would invite replacing it); no agent found (the chat's own notice says so); an
 * edition whose agent registered the channel at install time (the app cannot write there).
 */
export function channelLinkAttention(view: AgentChannelView | null): ChannelLinkAttention | null {
  const link = view?.interconnect?.enabled ? view.interconnect.claudeCode : null;
  if (!link || link.registers === 'install') return null;
  if (link.state === 'failed') return 'failed';
  if (link.state === 'stale') return link.ownOtherVersion ? 'other-version' : null;
  if (link.state === 'unverified') return link.unreadable?.why === 'not-app-line' ? null : 'unread';
  return null;
}

/**
 * What the click on the banner's button led to. Not the opposite of channelLinkAttention: "nothing to remind about" also holds for no agent
 * found and for somebody else's entry in the way, and after a click those are failures.
 * 'done'   the link works. 'still'  anything else the check ended with.
 * 'none'   nothing to answer: 三方互通 was turned off meanwhile, or another check is running and gives its own answer.
 */
export function channelLinkAfterClick(view: AgentChannelView | null): 'done' | 'still' | 'none' {
  const link = view?.interconnect?.enabled ? view.interconnect.claudeCode : null;
  if (!link || link.state === 'checking') return 'none';
  return link.state === 'linked' || link.state === 'registered' || link.state === 'updated' ? 'done' : 'still';
}

/** The sentence and the button, as catalog keys with the agent's program as {0} (English: ui-copy.agent-channel.en.ts). */
export const CHANNEL_LINK_WORDS: Readonly<Record<ChannelLinkAttention, { readonly line: string; readonly button: string }>> = Object.freeze({
  'other-version': { line: '你的 {0} 连着的不是现在这个版本的 soft hearts，点一下就改过来。', button: '重新接上' },
  failed: { line: '这次没能接上你的 {0}，聊天不受影响。', button: '重新接上' },
  unread: { line: '没看出你的 {0} 连着的是不是现在这个版本的 soft hearts。', button: '重新接上' },
});
export const CHANNEL_LINK_DONE = '接好了，新开的 {0} 会话里就能用。';
export const CHANNEL_LINK_STILL = '还是没成，原因写在设置的「内部通道」那一块。';
