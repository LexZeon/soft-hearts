/**
 * I-279: every door through which a big action of hers starts, and which column of the table it asks (table.ts). The hosts' public methods are
 * all listed here or in BODY_NOT_ENTRIES (tests/body-hold-entries.test.ts reads each host class's public methods from its source file and fails
 * on one that is in neither list; it then drives the entries with her asleep and checks that each asked its column and nothing started). A new
 * big action: a new entry here, a row and a column in the table, and a `begin` / `end` in its host. Data only.
 */
import type { BodyHoldKind, BodySource, BodyStart } from './table';

export type BodyHost = 'HandsHost' | 'LifeHost' | 'PeekDirectorHost' | 'CloseMomentsHost' | 'RpsHost' | 'GiveHost';
export interface BodyEntry {
  /** The host class (its file: BODY_HOST_FILES). */
  host: BodyHost;
  /** The public method a start comes in through. */
  method: string;
  start: BodyStart;
  source: BodySource;
}

/** Where each host class lives. */
export const BODY_HOST_FILES: Readonly<Record<BodyHost, string>> = Object.freeze({
  HandsHost: 'electron/initiative/hands/host.ts', LifeHost: 'shared/unbound/life/host.ts', PeekDirectorHost: 'electron/unbound/peek.ts',
  CloseMomentsHost: 'electron/unbound/close-moments.ts', RpsHost: 'electron/initiative/rps/host.ts', GiveHost: 'electron/initiative/give/host.ts',
});

export const BODY_ENTRIES: readonly BodyEntry[] = Object.freeze([
  // electron/initiative/hands/host.ts: her own wish on a small-motion cue, your resting mouse, a plan you said (pinky), a won game and the one her reply wrote (high five).
  { host: 'HandsHost', method: 'claimCue', start: 'hands', source: 'own' },
  { host: 'HandsHost', method: 'request', start: 'hands', source: 'user' },
  { host: 'HandsHost', method: 'planNoted', start: 'hands', source: 'own' },
  { host: 'HandsHost', method: 'gameEnded', start: 'hands', source: 'own' },
  { host: 'HandsHost', method: 'replyDone', start: 'hands', source: 'own' },
  { host: 'HandsHost', method: 'offerHalf', start: 'hands', source: 'own' },
  // shared/unbound/life/host.ts: a "go where" word of her reply; her own walk (the arbiter's tick); the developer panel's 「试一下」.
  { host: 'LifeHost', method: 'goAsk', start: 'walk', source: 'reply' },
  { host: 'LifeHost', method: 'looked', start: 'walk', source: 'own' }, // I-271: a step nearer or back after you moved the full-screen camera
  { host: 'LifeHost', method: 'worried', start: 'walk', source: 'reply' }, // I-313: you are in danger and she comes to you: what gives way to a word of her reply gives way to it
  { host: 'LifeHost', method: 'tick', start: 'walk', source: 'own' },
  { host: 'LifeHost', method: 'trial', start: 'walk', source: 'own' }, // one of her own actions, played for the panel
  // electron/unbound/peek.ts: her own peek or (this time) kiss / hug (the tick), letting her go close after a pull (the look, or the kiss / hug she
  // chose), her reply's kiss / hug (the page asks through report), the panel's trial. The close moments' host is asked after the table (below).
  { host: 'PeekDirectorHost', method: 'tick', start: 'peek', source: 'own' },
  { host: 'PeekDirectorHost', method: 'tick', start: 'close', source: 'own' },
  { host: 'PeekDirectorHost', method: 'pulledNear', start: 'peek', source: 'user' },
  { host: 'PeekDirectorHost', method: 'pulledNear', start: 'close', source: 'user' },
  { host: 'PeekDirectorHost', method: 'report', start: 'close', source: 'reply' },
  { host: 'PeekDirectorHost', method: 'report', start: 'close', source: 'user' }, // I-278: you wait with your pointer on her forehead
  { host: 'PeekDirectorHost', method: 'chatBeat', start: 'close', source: 'reply' }, // what report does with the page's question
  { host: 'PeekDirectorHost', method: 'trial', start: 'peek', source: 'user' },
  // electron/initiative/rps/host.ts: every match starts in one place (you accepted, you asked, the panel's test).
  { host: 'RpsHost', method: 'respond', start: 'game', source: 'user' },
  { host: 'RpsHost', method: 'chatDone', start: 'game', source: 'user' },
  { host: 'RpsHost', method: 'testStart', start: 'game', source: 'user' },
  // electron/initiative/give/host.ts: her opening choice looks (peek), then the stage hands it over after her line (delivered).
  { host: 'GiveHost', method: 'peek', start: 'give', source: 'own' },
  { host: 'GiveHost', method: 'delivered', start: 'give', source: 'own' },
] as BodyEntry[]);

/** The hosts' other public methods: none of them starts a big action without the table having been asked (why, in a few words). */
export const BODY_NOT_ENTRIES: Readonly<Record<BodyHost, Readonly<Record<string, string>>>> = Object.freeze({
  HandsHost: { current: 'a read', clockMoved: 'moves its waiting mouse when the computer clock is set', turnLine: 'a read (the private line of a turn)', notTold: 'a note', answer: 'the page answers a reach on', eraseRecorded: 'forgets promises', cancel: 'ends one', dispose: 'ends all' },
  LifeHost: { chat: 'a cue', touched: 'a cue', pulled: 'a pull is yours (a probe)', here: 'a read', taskbar: 'a read', takeGoOutcomes: 'a read', claim: 'the peek asks through it',
    peekBlock: 'a read', peekPace: 'a read', fastForward: 'the panel', setKnobs: 'the panel', report: 'the page reports', stop: 'ends all', view: 'a read' },
  PeekDirectorHost: { interrupt: 'ends one', setKnobs: 'the panel', chat: 'a cue', stop: 'ends all', view: 'a read' },
  // The peek host asks the table before it asks these (tick: close.own, pulledNear: close.user, report: close.reply, handed in as `body`).
  CloseMomentsHost: { own: 'the peek asked first', pulled: 'the peek asked first', waited: 'the peek asked first', chat: 'the peek asked first and hands the answer in',
    plan: 'a plan for what already may start', happened: 'records', view: 'a read' },
  RpsHost: { view: 'a read', clockMoved: 'moves its times when the computer clock is set', inviteEligible: 'a read', invited: 'an invitation (a bubble; the match starts only when you say yes)', testInvite: 'the panel: an invitation', chatTurn: 'reads your message',
    throwHand: 'a throw in a match on', sweep: 'tidies', cancel: 'ends one', lineUnread: 'a note', diaryLine: 'a read', dispose: 'ends all' },
  GiveHost: { promptLine: 'a read', clockMoved: 'moves its times when the computer clock is set', pictureAsk: 'a read (words of the same question)', answered: 'her answer about a picture, kept with the plan', keepOurGesture: 'our things', answer: 'the page answers an offer on', picture: 'a picture of one taken', view: 'a read', load: 'a read', remove: 'our things',
    pictureData: 'a read', keepFed: 'our things', keepFirstHold: 'our things', cancel: 'ends one', dispose: 'ends all', current: 'a read' },
});

/**
 * The interruption arbiter's action kinds (shared/unbound/action-ends ACTION_KINDS) as rows here: the two halves must name the same big actions.
 * `null`: a small thing that gives way by itself (her own little moves, her reply's beats, the opening beat, the preview's act): it never holds her.
 */
export const ACTION_KIND_HOLDS: Readonly<Record<string, BodyHoldKind | null>> = Object.freeze({
  kiss: 'close', hug: 'close', forehead: 'close', look: 'peek', walk: 'walk', life: null, beat: null, opening: null, act: null,
});
