/**
 * How far along each row of the early-features register is, as the settings pages say it (「实验功能」 and the tag beside a switch elsewhere).
 * 'works': it does what it says; 'open': something about it is not settled yet. `note` says what a new user should know (every 'open' row has one).
 * Every register id has exactly one entry here (a test holds that). The register itself is early-features.ts.
 */
import { registerUiMessages } from './ui-language';

export type EarlyLevel = 'works' | 'open';
export type EarlyLevelEntry = Readonly<{ level: EarlyLevel; note?: Readonly<{ zh: string; en: string }> }>;

const entry = (level: EarlyLevel, zh?: string, en?: string): EarlyLevelEntry => Object.freeze(zh && en ? { level, note: Object.freeze({ zh, en }) } : { level });
const works = (zh?: string, en?: string): EarlyLevelEntry => entry('works', zh, en);
const open = (zh: string, en: string): EarlyLevelEntry => entry('open', zh, en);

export const EARLY_LEVELS: Readonly<Record<string, EarlyLevelEntry>> = Object.freeze({
  'smile-eyes': open('很细微，而且只在她刚笑起来的两秒里、你的鼠标移开又回来时才有，实际用时还没看清过。', 'Very subtle, and only within two seconds of a smile when your pointer leaves and comes back; it has not been clearly seen in real use.'),
  'quiet-content-roll': open('很细微，和她平时的小动作混在一起，实际用时还没看清过。', 'Very subtle and mixed with her ordinary small movements; it has not been clearly seen in real use.'),
  'cheek-peek': works(),
  'hair-pinch': works(),
  'motion-style': open('角色之间只差百分之几，看不看得出来还没确认。', 'Characters differ by only a few percent; whether you can see it is not confirmed.'),
  'motion-join': open('打开后，调过性格倾向的角色动作可能变小变慢，这样好不好还没定。', 'Characters whose dispositions you adjusted may move a bit smaller and slower, and whether that is better is not settled.'),
  'soft-box': works('默认力度下很淡，可以在「软软的」里调大。', 'Faint at the default strength; turn it up under Softness.'),
  'soft-press': works(),
  'soft-eyes': works('凑近了才看得到。', 'Only visible up close.'),
  'soft-sway': works('晃动很小。', 'The sway is slight.'),
  'caught-looking': works(),
  'jelly-follow': open('停下时的余晃好不好看、幅度合不合适，还没人认真看过。', 'Nobody has properly judged whether the follow-through after she stops looks good or is the right size.'),
  'jelly-soft': open('脸颊、肚子、胸这些会颤的位置是软件猜的，有些模型上可能偏了或看着别扭。', 'The places that wobble are guessed, so on some models they may be off or look odd.'),
  'music-body': open('只用合成的曲子试过，听真实歌曲时节拍可能跟不准。', 'Only tried with a synthetic tune, so with real songs she may miss the beat.'),
  hurt: open('她什么时候算受伤、难过多久才合适还没定，有时看上去像冷淡。', 'When she should feel hurt and for how long is not settled, and it can look like coldness.'),
  'reads-you': open('她写下的“你什么时候心里没底”准不准、会不会让人不舒服，还没确认。', 'Whether her notes on when you feel unsure are accurate, or feel intrusive, is not yet known.'),
  'wants-you': open('她吃醋的分寸会不会让人觉得有压力，还没确认。', 'Her jealousy may come across as pressure; how it feels over time is not settled.'),
  'knows-others': open('有的性格每次都会提起，还带点责怪，这样合不合适还没定。', 'Some characters bring it up every time and sound reproachful, and whether that is all right is not decided.'),
  'window-inertia': works(),
  'body-acts': works('转身时长衣和长发可能穿到腿或身体里。', 'A long coat or long hair may cut into her legs or body while she turns.'),
  'negative-looks': open('在部分模型上，生气或委屈有时会被看成冷淡。', 'On some models anger or hurt can be mistaken for coldness.'),
  'mood-show': works('有几种心情还容易看混。', 'A few moods are still easy to mix up.'),
  'secret-signal': works('只在小窗里认。', 'Only in the small window.'),
  'said-words': open('她会记下哪些话还不稳定，该记的常常漏掉。', 'Which of your sentences she keeps is still unreliable, and she often misses ones she should keep.'),
  'left-with-her': open('封信、让她看这几步还没在实际软件里点过，她读后的反应也没确认。', 'Sealing a letter and letting her read it have not been tried in the running app, nor has her reaction to it.'),
  'asked-plain': open('她会不会因此太安静或太爱开口，长期用起来还不知道。', 'Over time she may turn out too quiet or too talkative; this has not been observed yet.'),
  'call-listen': works('开着外放时，她会不会被自己的声音打断，还没试够。', 'With loudspeakers she might pause at her own voice; this needs more trying.'),
  'watch-together': open('还没用真实的画面和声音试过，她说出来像不像在陪你看也没确认。', 'It has not been tried with a real screen and sound, so her remarks may not feel like someone watching with you.'),
  forehead: works(),
  'real-looking': works('别的程序弹出窗口时她也看过去，要另外打开「知道你别的程序的窗口在哪」；没打开时，只看你说的地方和你的鼠标。', 'For her to look at a window another program opens, “Knowing where your other windows are” has to be on too; without it she looks only where you say and at your pointer.'),
  'camera-unbound': works(),
  'own-folder': open('卡片和建文件夹都走通了；她认识你满一天后第一次自己开口，还没等到过。', 'The card and making the folder work; her first asking by herself, after a day with you, has not been waited for yet.'),
  'half-gesture': works(),
  'falling-asleep': works(),
  'hair-physics': works('有的模型发丝间会露出小块肤色；配置低的电脑上流不流畅还没量过。', 'Some models show small patches of skin through the hair; smoothness on weaker computers has not been measured.'),
  'pause-talk': open('停顿停得像不像说话、值不值得多花的用量，还没确认。', 'Whether her pauses feel natural, and are worth the extra usage, is not confirmed.'),
  'wait-for-answer': open('她追问时有时像在催你，偶尔还会说出没看到的事。', 'Her follow-up can sound like nagging, or mention things she never saw.'),
  'call-early-think': open('快得不多，多花的用量值不值还没定。', 'The gain in speed is small, and whether it is worth the extra usage is not settled.'),
  'her-alarms': open('她会不会记对、记得多不多，还没用真实的对话看够。', 'Whether she notes things correctly and sensibly has not been watched enough in real chats.'),
  'her-day': open('她写下的一天有时把随口的话当成经历，或者前后重复。', 'Her account of the day can turn passing remarks into events or repeat itself.'),
  'bed-way': works(),
  'bed-night': open('有的模型趴桌时脸会埋进手臂看不见，衣服和头发也可能穿模。', 'On some models her face is buried in her arm at the desk, and clothes or hair may clip.'),
  'model-parts': open('只用自带模型改了名字试过；认不出时，要打开开发者模式才能去指。', 'Only tried on the bundled models with renamed bones; pointing out a part needs developer mode.'),
  'read-on': open('只关着声音试过：来回切换，没有漏念也没有重念。接得顺不顺，还没有人用耳朵听过。', 'Tried only with the sound off: going back and forth, nothing was skipped or read twice. Nobody has listened yet to how smoothly it goes on.'),
  'ground-shadow': works('背景很暗时几乎看不见。', 'Almost invisible on a dark background.'),
  'nearly-said': open('她知道你删掉过一句话，说出来会不会让人别扭还没确认。', 'She learns that you deleted something, and whether her response to that feels uncomfortable is not known.'),
  'mmd-springs': open('头发裙摆怎么动是软件猜的，别人做的模型上可能动错或不动。', 'The movement is guessed, so on other models hair or skirts may swing wrongly or not at all.'),
  'hears-settings': works('卡片大约要等她说完几秒才出来。', 'The card comes a few seconds after she has answered.'),
  'reminder-by-ear': open('说法绕一点时可能记错时间或记成两条，记完请看一眼那行小字。', 'With unusual phrasing it may get the time wrong or note it twice, so check the small line it shows.'),
  'paid-short-lines': open('还没有长期用过；短回话多的时候花费会多出多少，没有量过。', 'Not used over a longer time yet; how much it adds when there are many short lines has not been measured.'),
  'watch-pace': open('还没在真的影片上试过；开头几分钟她看得会比现在少。', 'Not tried on a real film yet; in the first minutes she looks less often than now.'),
  'refused-key-said': open('还没拿真的失效的 Key 试过。', 'Not tried yet with a key that really stopped working.'),
  'mood-words': open('聊久了会不会反复用同样的说法、会不会太明显，还没确认。', 'Whether she falls into the same phrases over a long chat, or overdoes it, is not confirmed.'),
});

/**
 * Features still on trial that are not register rows (they have switches of their own): only their tag. 'works' was walked through in the
 * real app with small faults at most (handbook/features.md), else 'open'.
 */
export const OTHER_LEVELS: Readonly<Record<string, EarlyLevel>> = Object.freeze({
  reactions: 'works', 'mood-judge': 'works', 'unbound-entry': 'works', 'speech-beats': 'works', 'touch-soft': 'works',
  'face-check': 'open', 'three-on-stage': 'open', 'chime-in': 'open', company: 'open',
});

/** The level of a switch that stands for these rows: 'open' as soon as one of them is. */
export const levelOf = (ids: readonly string[]): EarlyLevel => ids.some(id => (EARLY_LEVELS[id]?.level ?? OTHER_LEVELS[id]) !== 'works') ? 'open' : 'works';
export const LEVEL_TAGS: Readonly<Record<EarlyLevel, string>> = Object.freeze({ works: '实验 · 基本能用', open: '实验 · 有待考究' });
registerUiMessages({ en: { '实验 · 基本能用': 'Experimental · works', '实验 · 有待考究': 'Experimental · unproven' }, 'zh-CN': {} });
