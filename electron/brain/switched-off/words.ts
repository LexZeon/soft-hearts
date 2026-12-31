// I-303 point 4 (docs/claude/2026-12-30-knows-its-off.md): what is off now and she would else not know, as one line of this turn's facts. She said yes to
// 「下午你先开口叫我」 with her own speech switched off, 「记下了」 with 「允许记录」 off, and went on with a name the user had taken back. Facts only, never what to make of
// them (I-309); each sentence has to be true under every other switch. As short as that allows: a longer one had her think and write twice as much, and take back
// promises in lines about something else (docs/claude/2026-12-30-knows-its-off-exam.md). Pure: no clock, no settings, no files.

export type OffLanguage = 'zh-CN' | 'en';
/** One pair of names that changed by hand. `was`: the word she knew, null when only the change is known (after a restart: no name is kept for this). `now`: what is set now. */
export interface NameChange { readonly was: string | null; readonly now: string | null }
export interface OffNow {
  /** Whether she can begin to speak by herself. 'no': not on her own, which holds back no reminder of the user's; 'nothing': those wait too (「暂停自动表现」). */
  readonly speaksFirst: 'yes' | 'no' | 'nothing';
  /** Though she cannot: a line about what she is looking at, or listening to, with the user comes by its own switch. */
  readonly sees: boolean;
  readonly hears: boolean;
  /** They watch together: once the share is lost she says that much, whatever is off (electron/senses/watch-continuity/facts-turn.ts). */
  readonly together: boolean;
  /** 「允许记录」; null: not known, nothing is said of it. */
  readonly recording: boolean | null;
  /** Reading aloud. `before`: it was on once while she answered. `said`: this turn already has the line that it is off (she-hears/in-force.ts). */
  readonly readAloud: { readonly on: boolean; readonly before: boolean; readonly said: boolean };
  /** When a picture of the user's screen last reached her, while none is shared now; null: never, long ago, or it is shared. */
  readonly screenSeen: number | null;
  /** What she calls the user, and what the user calls her. */
  readonly forUser?: NameChange | null;
  readonly forHer?: { readonly was: readonly string[] | null; readonly now: readonly string[] } | null;
}

const zhName = (name: string): string => `「${name}」`, enName = (name: string): string => `"${name}"`;

function speech(now: OffNow, en: boolean): string {
  if (now.speaksFirst === 'yes') return '';
  const but = en ? [now.sees && 'about what you are watching', now.hears && 'about what you are listening to', now.together && 'when watching together breaks off'].filter(Boolean).join(', ')
    : [now.sees && '正看着的画面', now.hears && '正听着的声音', now.together && '一起看断了'].filter(Boolean).join('、');
  const base = en ? 'You will not start talking by yourself' : '你不会自己先开口', except = en ? `except ${but}` : `${but}除外`;
  if (now.speaksFirst === 'nothing') return `${base}${but ? en ? ` (${except})` : `（${except}）` : ''}${en ? ', and the reminders the user set do not go off for now' : '，用户定的提醒现在也不响'}`;
  return en ? `${base} (${but ? `${except}; ` : ''}the reminders the user set are not affected)` : `${base}（${but ? `${except}；` : ''}用户定的提醒不受影响）`;
}
function recorded(now: OffNow, en: boolean): string {
  if (now.recording !== false) return '';
  return en ? 'what is said now is not kept in your notes about the user or in your diary' : '现在的话不记进画像和日记';
}
function aloud({ readAloud: { on, before, said } }: OffNow, en: boolean): string {
  if (on) return '';
  if (said) return !before ? '' : en ? 'reading aloud was on before' : '朗读以前开过';
  return en ? `reading aloud is off${before ? ', it was on before' : ''}` : `朗读关着${before ? '，以前开过' : ''}`;
}
function screen(now: OffNow, en: boolean): string {
  if (now.screenSeen === null) return '';
  const at = new Date(now.screenSeen), clock = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  return en ? `you really did see the user's screen (${at.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}, ${clock}), it is not shared now`
    : `你真的看到过用户的屏幕（${at.getMonth() + 1} 月 ${at.getDate()} 日 ${clock}），现在没共享`;
}
function names(now: OffNow, en: boolean): string {
  const out: string[] = [], user = now.forUser, her = now.forHer;
  if (user) {
    if (en) out.push(user.now ? `the user changed what you call them${user.was ? ` from ${enName(user.was)}` : ''} to ${enName(user.now)}`
      : `the user took back the name you called them by${user.was ? `, ${enName(user.was)}` : ''}, and set no other`);
    else out.push(user.now ? `用户把你对用户的称呼${user.was ? `从${zhName(user.was)}` : ''}改成了${zhName(user.now)}` : `用户撤掉了你对用户的称呼${user.was ? zhName(user.was) : ''}，没定别的`);
  }
  if (her && (her.was === null || her.was.length)) {
    const was = her.was ?? [], left = her.now;
    if (en) out.push(`the user took back ${was.length ? `the nickname${was.length > 1 ? 's' : ''} they had for you, ${was.map(enName).join(', ')}` : 'a nickname they had for you'}, and ${left.length ? `kept ${left.map(enName).join(', ')}` : 'none is left'}`);
    else out.push(`用户撤掉了给你起的小名${was.map(zhName).join('')}，${left.length ? `还留着${left.map(zhName).join('')}` : '没留别的'}`);
  }
  return out.join(en ? '; ' : '；');
}

/** One line for all of it; '' when nothing is off and no name changed (not one byte is added then). */
export function offLine(now: OffNow, language: OffLanguage): string {
  const en = language === 'en', text = [speech(now, en), recorded(now, en), aloud(now, en), screen(now, en), names(now, en)].filter(Boolean).join(en ? '; ' : '；');
  return !text ? '' : en ? `[As things are set now] ${text[0].toUpperCase()}${text.slice(1)}.` : `【现在的设置】${text}。`;
}
