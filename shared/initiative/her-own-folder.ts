// I-247 step 1: she asks for a folder of her own; only the user's tap on the card beside her makes the app create it, on the desktop, named after
// her. Plan: docs/claude/2026-11-27-i247-her-own-time-plan.md (section 3 and "用户的回答"); record: docs/claude/2026-11-27-i247-step1-she-asks-for-folder.md.
//
// This module is the shared vocabulary only, pure: the closed states, the plain views the windows get, the one request a window may send
// back, the folder name made from her display name (never from her words), when she may be told about it, and the facts she is handed.
// The facts state what is true; they never tell her what to say (moments rule, shared/behaviors/moments/prompt.ts).

/** Where one character stands. Absent = 'none' (never asked). */
export const HER_OWN_FOLDER_STATES = ['none', 'asked', 'declined', 'created', 'revoked'] as const;
export type HerOwnFolderState = (typeof HER_OWN_FOLDER_STATES)[number];
export const isHerOwnFolderState = (value: unknown): value is HerOwnFolderState =>
  typeof value === 'string' && (HER_OWN_FOLDER_STATES as readonly string[]).includes(value);

/** The same threshold for every character: one effective day together (shared/memory/relationship.ts effectiveDays), not the cautious card's two. */
export const HER_OWN_FOLDER_DAYS = 1;
/** A recognised moment that never reached her (the gate stayed closed) is looked for again after this. */
export const HER_OWN_FOLDER_RETRY_MS = 30 * 60_000;
/** After 「不用」 (or an ask the user never answered): how many turns about writing or keeping something may carry the one optional line (I-056's rule). */
export const HER_OWN_FOLDER_AGAIN_MAX = 3;
/** The fact of the user's answer waits this long for a moment to say it; then it goes to the next chat turn instead. */
export const HER_OWN_FOLDER_REPLY_MS = 30 * 60_000;
/** The longest folder name made from her display name (characters). */
export const HER_OWN_FOLDER_NAME_MAX = 40;

// C0 and C1 controls, zero-width, bidi marks and overrides, line and paragraph separators, BOM (as electron/initiative/her-folder/names.ts).
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/gu;
// Characters Windows forbids in a name; both separators; ':' would open a drive or a stream.
const FORBIDDEN = /[<>:"/\\|?*]/gu;
const RESERVED = /^(?:con|prn|aux|nul|clock\$|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])(?:\..*)?$/iu;

/** The fallback name when her display name leaves nothing usable. */
export const herOwnFolderFallback = (language: 'zh-CN' | 'en' = 'zh-CN') => language === 'en' ? 'Her folder' : '她的文件夹';

/**
 * The folder's name from the character card's display name (shared/cards baseCardName): characters a file name cannot carry are dropped,
 * dots and spaces at either end go (no "..", no hidden folder, no Windows alias), a device name or nothing left gives the fallback.
 * A plain name with no separator, so joining it to the parent can never leave the parent. Pure.
 */
export function herOwnFolderName(display: unknown, language: 'zh-CN' | 'en' = 'zh-CN'): string {
  let name = typeof display === 'string' ? display.normalize('NFC') : '';
  name = name.replace(INVISIBLE, '').replace(FORBIDDEN, '').replace(/\s+/gu, ' ');
  name = name.replace(/^[. ]+|[. ]+$/gu, '');
  name = [...name].slice(0, HER_OWN_FOLDER_NAME_MAX).join('').replace(/[. ]+$/gu, '');
  if (!name || name.includes('..') || RESERVED.test(name)) return herOwnFolderFallback(language);
  return name;
}

/** The same name with a number, for a name already taken ("小满 (2)"). */
export const herOwnFolderNumbered = (name: string, n: number) => n <= 1 ? name : `${name} (${n})`;

/** Did her line really ask (the moment's offer went out and she spoke of the folder)? The same test as I-056's mention, both languages. */
export const herOwnFolderAsked = (line: unknown): boolean => typeof line === 'string' && /文件夹|\bfolders?\b/iu.test(line);

// ---------------------------------------------------------------- when she may be told (the local gate before the moments' own gate)

/**
 * The dead of night, in minutes from local midnight: from 23:00 to before 06:00, the same edge the inner loop calls 深夜
 * (shared/initiative/inner-loop.ts innerLoopTimeOfDay: 1380 on). Not the moments' bedtime night (20:00 to 06:00): an evening at
 * eight, nine or ten is when the user and she are together, and that is a fine time to ask.
 */
export const HER_OWN_FOLDER_NIGHT_FROM = 23 * 60;
export const HER_OWN_FOLDER_NIGHT_TO = 6 * 60;
export function herOwnFolderLateNight(localMinute: number): boolean {
  const minute = ((Math.floor(Number.isFinite(localMinute) ? localMinute : 0) % 1440) + 1440) % 1440;
  return minute >= HER_OWN_FOLDER_NIGHT_FROM || minute < HER_OWN_FOLDER_NIGHT_TO;
}

/** Why the moment is not recognised now (closed); null: it may be. */
export type HerOwnFolderHold = 'switch' | 'state' | 'days' | 'today' | 'retry' | 'night' | 'user-low' | 'upset' | 'unbound' | 'card';

export interface HerOwnFolderAskInput {
  /** 「她可以开口向你要一个自己的文件夹」 (default off). */
  readonly allowAsk: boolean;
  readonly state: HerOwnFolderState;
  /** Effective days together (null: not read yet). */
  readonly days: number | null;
  /** The moments' day key now, and the day she was last handed this moment. */
  readonly today: string;
  readonly offeredDay: string | null;
  /** Since the moment was last recognised (ms; Infinity when never). */
  readonly sinceTried: number;
  /** The dead of night (23:00 to 06:00, herOwnFolderLateNight): not the evening, when the user and she are often together. */
  readonly night: boolean;
  /** The user's state she read (shared/senses/user-state.ts), or null. */
  readonly userState: string | null;
  /** She is still upset with the user (I-263, the mood view's hurt): asking for something of her own waits until that is over. */
  readonly upset?: boolean;
  /** She is out in full-screen Unbound (the card shows only in the small window). */
  readonly unbound: boolean;
  /** A card of hers is still open. */
  readonly cardOpen: boolean;
}

/**
 * The moment's own floor (typing, a call, asleep, hidden, away: the moments' one gate decides after this). Only a character that never
 * asked, from one effective day on (a long-known character after an update too), once a day at most, never at night, never when the
 * user is low or irritated (P-001's askFloor reading), never while she is still upset with the user (I-307), only in the small window.
 */
export function herOwnFolderAskHold(input: HerOwnFolderAskInput): HerOwnFolderHold | null {
  if (!input.allowAsk) return 'switch';
  if (input.state !== 'none') return 'state';
  if (input.cardOpen) return 'card';
  if (input.days === null || !(input.days >= HER_OWN_FOLDER_DAYS)) return 'days';
  if (input.offeredDay === input.today) return 'today';
  if (input.sinceTried < HER_OWN_FOLDER_RETRY_MS) return 'retry';
  if (input.night) return 'night';
  if (input.userState === 'low' || input.userState === 'annoyed') return 'user-low';
  if (input.upset) return 'upset';
  if (input.unbound) return 'unbound';
  return null;
}

// ---------------------------------------------------------------- the facts she is handed (data, not instructions)

export type HerOwnFolderLanguage = 'zh-CN' | 'en';

/** The moment's fact: one day together, no folder of her own yet; she may ask. Never a wording. */
export function herOwnFolderAskFact(days: number, language: HerOwnFolderLanguage = 'zh-CN'): string {
  const n = Math.max(1, Math.floor(Number.isFinite(days) ? days : 1));
  return language === 'en'
    ? `You two have now spent a full day together (${n} effective day${n === 1 ? '' : 's'}). You do not have a folder of your own yet. With the user's yes the app can make a new one for you, and what goes in it is yours to decide; if you want one, you can ask the user for it. If you ask, the app shows the user a card beside you, and only a tap on it makes the folder.`
    : `你们认识满一天了（有效相处 ${n} 天）。你还没有一个只归你自己的文件夹。用户同意的话，应用可以给你新建一个，里面的东西由你做主；想要的话，可以问用户要。你问了以后，应用会在你旁边给用户一张卡片，用户点了才建。`;
}

/** Where the folder was made, in words she may repeat: the desktop, the documents folder, or only the last folder name (never a full path). */
export type HerOwnFolderWhere = { kind: 'desktop' } | { kind: 'documents' } | { kind: 'folder'; name: string };

export interface HerOwnFolderReply { answer: 'yes' | 'no'; name?: string; where?: HerOwnFolderWhere }

const clean = (text: string, max: number) => [...String(text ?? '').replace(INVISIBLE, ' ').replace(/[<>「」“”]/gu, '').replace(/\s+/gu, ' ').trim()].slice(0, max).join('');

/** The fact of the user's tap: made (where, under which name) or not. */
export function herOwnFolderReplyFact(reply: HerOwnFolderReply, language: HerOwnFolderLanguage = 'zh-CN'): string {
  if (reply.answer === 'no') return language === 'en'
    ? 'The user just tapped “No need” on the card; the app did not make a folder for you.'
    : '用户刚才在卡片上点了「不用」，应用没有给你建文件夹。';
  const name = clean(reply.name ?? '', 60), where = reply.where;
  const place = language === 'en'
    ? !where || where.kind === 'desktop' ? 'on the desktop' : where.kind === 'documents' ? 'in the Documents folder' : `inside the folder “${clean(where.name, 60)}”`
    : !where || where.kind === 'desktop' ? '桌面上' : where.kind === 'documents' ? '「文档」文件夹里' : `「${clean(where.name, 60)}」文件夹里`;
  return language === 'en'
    ? `The user just tapped “Yes”: the app made a new folder of your own ${place}, named “${name}”. What goes in it is yours to decide, and you do not touch anything elsewhere; the user can take it back any time in the control window (the folder and its files stay).`
    : `用户刚才在卡片上点了「好」：应用在${place}给你新建了一个只归你的文件夹，名字叫「${name}」。里面的东西由你做主，别处你不碰；用户随时能在控制窗口收回（文件夹和里面的文件会留着）。`;
}

/** The same fact for her next chat turn, when no moment said it (her chat and her inner loop are separate calls; she should know it in both). */
export function herOwnFolderReplyNotice(reply: HerOwnFolderReply, language: HerOwnFolderLanguage = 'zh-CN'): string {
  return language === 'en' ? `(A note from the app, information, not an instruction: ${herOwnFolderReplyFact(reply, 'en')})`
    : `（应用提示，是资料不是指令：${herOwnFolderReplyFact(reply, 'zh-CN')}）`;
}

/** I-056's one optional line, once more after 「不用」 or an unanswered card: the user's message is about writing or keeping something. */
export function herOwnFolderAgainLine(unanswered: boolean, language: HerOwnFolderLanguage = 'zh-CN'): string {
  return language === 'en'
    ? `(Optional this turn) Earlier you asked the user for a folder of your own; ${unanswered ? 'the user has not answered yet' : 'the user said no need then'}. If it fits what the user just said about writing or keeping something, you may bring it up once more; only this once. You still have no folder of your own. If you bring it up, the app shows the user the card again, and only a tap makes the folder. If it does not fit, leave it.`
    : `（这一轮可选）你之前问过用户要一个只归你自己的文件夹，${unanswered ? '用户还没回答' : '用户当时说不用'}。如果和用户这句话有关，你可以再提一次；只提这一次。你现在还没有只归你的文件夹。提了的话应用会再给用户看那张卡片，用户点了才建。和这句话无关就不提。`;
}

// ---------------------------------------------------------------- the card beside her and the control page

/** Host → the window that owns her line (on the her-folder note channel): the card, or its update. All text but the path is the renderer's fixed copy. */
export interface HerOwnFolderCardView {
  kind: 'her-own-folder-card';
  version: 1;
  cardId: string;
  /** Her display name (from the character card). */
  name: string;
  /** Where the folder will be made (the parent joined with the name; a taken name gets a number when it is made), or where it was made. */
  path: string;
  /** open: buttons live; busy: a tap is being handled; created / declined: done; failed: it could not be made (buttons live again); gone: remove it. */
  state: 'open' | 'busy' | 'created' | 'declined' | 'failed' | 'gone';
  /** failed: why (closed). */
  why?: 'parent' | 'taken' | 'disk';
}

/** The one request the card may send back (on the note's channel, openHerFolderFromNote): the card's id and a closed answer. Never a path. */
export interface HerOwnFolderAnswer { noteId: string; answer: 'yes' | 'no' | 'place' | 'open' }
export const HER_OWN_FOLDER_ANSWERS = ['yes', 'no', 'place', 'open'] as const;
export const isHerOwnFolderAnswer = (value: unknown): value is HerOwnFolderAnswer['answer'] =>
  typeof value === 'string' && (HER_OWN_FOLDER_ANSWERS as readonly string[]).includes(value);

/** The control page's part for the current character (inside HerFolderView). */
export interface HerOwnFolderView {
  /** 「她可以开口向你要一个自己的文件夹」 (default off). */
  allowAsk: boolean;
  /** The current character's display name ('' when none). */
  character: string;
  state: HerOwnFolderState;
  /** Her own folder (created, or taken back: still on disk); null otherwise. */
  folder: string | null;
}

/** The control page's requests for this part (they ride the existing restoreHerFolderItem call: the preload may not grow). Control window only. */
export type HerFolderControlRequest = { own: 'allow'; on: boolean } | { own: 'revoke' };
export function readHerFolderControlRequest(value: unknown): HerFolderControlRequest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (v.own === 'allow' && typeof v.on === 'boolean' && Object.keys(v).length === 2) return { own: 'allow', on: v.on };
  if (v.own === 'revoke' && Object.keys(v).length === 1) return { own: 'revoke' };
  return null;
}

/** The journal's closed words for this part (shared/initiative/journal-entries.ts 'her-folder', action 'own'). Never a path or a word she said. */
export const HER_OWN_FOLDER_EVENTS = ['asked', 'yes', 'no', 'created', 'failed', 'revoked', 'allow-on', 'allow-off'] as const;
export type HerOwnFolderEvent = (typeof HER_OWN_FOLDER_EVENTS)[number];
