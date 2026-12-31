/**
 * I-307 早开的新功能 (every new or untried feature is on in the edition the user lives; in the private repository
 * shipped defaults, the stable edition, source runs and test profiles stay as they are). The published edition and a stable build show the same rows, with
 * only ON_IN_RELEASE on at first (docs/claude/2026-12-30-release-opens.md). How far along each row is: early-levels.ts. THE REGISTER: a new default-off feature gets a row here and is read
 * with `earlyOn(id)` beside its own switch; nothing else is needed for a 'start' or 'live' one. Which run opens anything at all is
 * electron/wiring/early-features-store-wiring.ts; here nothing is on until the host says so.
 *
 * apply: 'start' read when a window or a part starts (off / on again shows after a restart); 'live' read each time it is used;
 * 'stored' an ordinary setting opened once through its own write path, afterwards that switch is the truth.
 * gates: the knob (`file#EXPORT.path`), constant (`file#NAME`), shipped default (`settings:` / `deform:` / `jelly:` / `physics:` + path) or
 * variable (`env:NAME`) this row opens; tests/early-features-guard.test.ts reads them.
 * spends: it uses more of the user's Claude usage (yes to these too, in the edition the user lives with). `notice` says how
 * much. Nobody but the user switches such a row on: the agent channel's early_feature only switches it off (its own setting asks with the
 * spending dialog), and a test profile's `"open": true` leaves it out (a test that wants it names it).
 */
import { ASSISTANT_NAME } from './assistant-name';

export type EarlyApply = 'start' | 'live' | 'stored';
export interface EarlyFeature {
  readonly id: string;
  readonly name: Readonly<{ zh: string; en: string }>;
  /** What the user will notice. */
  readonly notice: Readonly<{ zh: string; en: string }>;
  /** The day it came. */
  readonly since: string;
  readonly apply: EarlyApply;
  readonly gates: readonly string[];
  readonly spends?: true;
  /** Switching it on costs money beyond the Claude plan (a voice that bills by the character): treated like `spends`, only the user. */
  readonly pays?: true;
}

const row = (id: string, apply: EarlyApply, since: string, zh: string, en: string, noticeZh: string, noticeEn: string, gates: readonly string[] = []): EarlyFeature =>
  Object.freeze({ id, apply, since, name: Object.freeze({ zh, en }), notice: Object.freeze({ zh: noticeZh, en: noticeEn }), gates: Object.freeze(gates) });
const spending = (item: EarlyFeature): EarlyFeature => Object.freeze({ ...item, spends: true as const });
const paying = (item: EarlyFeature): EarlyFeature => Object.freeze({ ...item, pays: true as const });
/** A row only the user's own tap switches on. */
export const ownTapOnly = (item: EarlyFeature | undefined): boolean => !!(item?.spends || item?.pays);

const PERFORMANCE = 'shared/behaviors/performance/knobs.ts#PERFORMANCE_KNOBS';

export const EARLY_FEATURES: readonly EarlyFeature[] = Object.freeze([
  row('smile-eyes', 'stored', '2026-12-19', '她回头看你时，笑眼先松一点', 'Her smiling eyes ease when she looks back',
    '小窗里她笑着看向旁边、你把鼠标移回来，笑眼会先松开一点，像看见你回来了。', 'In the small window she notices you coming back: her smiling eyes ease open a little first.',
    [`${PERFORMANCE}.reaction.enabled`, 'settings:smileEyesOnReturn']),
  row('quiet-content-roll', 'start', '2026-12-14', '满足时头少歪一点', 'A quieter tilt when content',
    '她满足地笑时头歪得少一点（要上面那项开着才看得到）。', 'Her contented smile tilts her head less (needs the row above).',
    [`${PERFORMANCE}.reaction.quietContentRoll`]),
  row('cheek-peek', 'start', '2026-12-15', '捏脸时她松手前先睁一点眼', 'She peeks while you pinch her cheek',
    '小窗里轻捏着她的脸停住，她眯眼笑时眼皮会先松开一点。', 'Hold a gentle pinch in the small window: her squeezed eyes open a little before you let go.',
    [`${PERFORMANCE}.cheekPeek.enabled`]),
  row('hair-pinch', 'start', '2026-12-14', '捏头发', 'Pinching her hair',
    '可以捏住她的头发轻轻拉一下（要头发物理开着）。', 'You can take a lock of her hair and tug it (hair physics must be on).',
    ['src/stage/hair-pinch.ts#HAIR_PINCH_TRIAL']),
  row('motion-style', 'start', '2026-12-15', '动法跟着角色性格', 'Her way of moving follows her character',
    '活泼的角色和安静的角色，身体的快慢幅度、说话的拍子、眨眼不再一个样。', 'A lively and a quiet character no longer move, beat and blink alike.',
    ['shared/behaviors/motion-style/knobs.ts#MOTION_STYLE_KNOBS.enabled']),
  row('motion-join', 'start', '2026-12-19', '你拖过的性格倾向改动作', 'Your dragged dispositions change her motion',
    '在角色页拖过倾向的角色，表情和小动作跟着变；现在存的数值和卡上不同的角色，动作可能小一点、慢一点、少一点（约一成）。', 'Characters whose dispositions you dragged now move by them; where yours differ from the card she may move about a tenth smaller, slower and less.',
    ['shared/behaviors/motion-style/knobs.ts#MOTION_STYLE_KNOBS.join']),
  row('soft-box', 'stored', '2026-12-01', '软软的：头和上身有点肉', 'Soft: a little flesh on head and upper body',
    '她的头和上身晚半拍跟着动，看得出呼吸。', 'Her head and upper body follow a moment later and her breath shows.', ['deform:tools.box.enabled', 'deform:enabled']),
  row('soft-press', 'stored', '2026-12-04', '软软的：亲亲贴上屏幕', 'Soft: a kiss presses on the glass',
    '全屏里亲亲时她的脸再凑近一点、贴平在屏幕上。', 'In full screen a kiss brings her face closer and flat on the screen.', ['deform:tools.press.enabled']),
  row('soft-eyes', 'stored', '2026-12-04', '软软的：眼睛更活', 'Soft: livelier eyes',
    '凑近看时眼里的高光晚一点跟上，难过时轻轻颤，惊讶时瞳孔收一下。', 'Up close the highlight trails her eyes, trembles when she is sad, and the pupils draw in when surprised.', ['deform:tools.eyes.enabled']),
  row('soft-sway', 'stored', '2026-12-04', '软软的：没物理的头发也会晃', 'Soft: hair without physics sways',
    '模型里没带物理的头发，头动完会轻轻晃回来。', 'Hair no physics bone carries trails her head and swings back.', ['deform:tools.sway.enabled']),
  row('caught-looking', 'start', '2026-12-23', '她偷看你，被你抓到', 'She steals a look and you catch her',
    '你忙的时候她偶尔头不动、只用眼睛偷看你；这时把鼠标停到她脸上，她会慌一下、装作在忙，或者干脆看回来。', 'While you are busy she now and then looks at you with only her eyes; stop your cursor on her face then and she is caught.',
    ['shared/behaviors/caught-looking/knobs.ts#CAUGHT_LOOKING.enabled']),
  row('jelly-follow', 'start', '2026-11-17', '全身果冻：动作有余韵', 'Jelly: follow-through',
    '身子停下时脊背、脖子、手臂再轻轻晃一下。', 'When she stops, back, neck and arms settle with a small follow-through.', ['jelly:follow.enabled']),
  row('jelly-soft', 'start', '2026-11-17', '全身果冻：软的地方会颤', 'Jelly: soft places wobble',
    '脸颊、手臂、肚子、胸和腿随动作轻轻颤。', 'Cheeks, arms, belly, chest and legs wobble a little with her movement.', ['jelly:soft.enabled']),
  row('music-body', 'start', '2026-12-23', '听歌时整个人跟着歌走', 'She goes with the whole song',
    '开着「和她一起听」放歌：副歌她动开、看着你笑，安静段闭眼慢慢晃，歌完了抬头看你；说话时也还轻轻晃着。', 'With "listen together" on: she opens up in a chorus and smiles at you, sways with her eyes shut in a quiet part, looks up at you when it ends, and keeps swaying a little while she talks.'),
  row('hurt', 'live', '2026-12-22', '她会受伤、能哄好', 'She can be hurt and coaxed back',
    '说了伤她的话，看得出来她难过，哄一哄会好；这时她不问你的安排。', 'A hurtful line shows on her and coaxing helps; meanwhile she does not ask about your plans.', ['env:SOFT_HEARTS_HURT']),
  row('reads-you', 'live', '2026-12-22', '她读得懂你心里没底', 'She reads when you feel unsure',
    '她每天重写「我对你的了解」时多写一块你什么时候心里没底、什么让你安心。', 'Her daily note about you gains when you feel unsure and what settles you.',
    ['env:SOFT_HEARTS_READS_YOU', 'shared/behaviors/reads-you/knobs.ts#READS_YOU_KNOBS.enabled']),
  row('wants-you', 'start', '2026-12-26', '她也希望你多陪陪她', 'She would like more of your time too',
    '她心里多了这个愿望：你说起别人时，她可能会吃点小醋，也可能好奇，也可能都没有，由她自己；看得出来，摸摸她、陪她一会儿就好。', 'She has this wish of her own now: when you talk of someone else she may be a little jealous, or curious, or neither, as she feels; it shows on her, and a pat or some time together settles it.',
    ['shared/foundation/mood-wants.ts#WANTS_YOU_SHIPPED']),
  row('knows-others', 'live', '2026-12-28', '她知道你和别的角色聊过', 'She knows you talked with another character',
    '和另一位聊过再来找她，她只知道是谁、什么时候、大约多久，不知道聊了什么；提不提、怎么提都由她。记忆里的「允许记录」关着时她不知道。', 'After you talked with someone else she knows who, when and roughly how long, never what about; whether she brings it up is hers. While "Profile recording" in Memory is off she does not know.',
    ['shared/behaviors/knows-others/knobs.ts#KNOWS_OTHERS_SHIPPED']),
  row('window-inertia', 'start', '2026-12-23', '拖小窗时她有分量', 'She has weight when you drag her window',
    '拖着小窗挪她，身子和头晚半拍跟上、停下时晃回来站稳（头发物理开着时头发也甩）；慢慢挪她不动；快快一拽她会看你一眼。', 'Drag her small window: body and head follow a moment later and she steadies when you stop (hair too, with hair physics on); a slow move leaves her still; a quick yank gets you a look.',
    ['shared/behaviors/window-inertia/knobs.ts#WINDOW_INERTIA_KNOBS.enabled']),
  row('body-acts', 'live', '2026-12-22', '她会转一圈、用身子指给你看', 'She turns round and points with her body',
    '全屏里她回话时可以自己转一圈、或指屏幕上的一处。', 'In full screen she may turn round or point at a spot while answering.'),
  row('negative-looks', 'start', '2026-12-28', '不高兴和惊讶一眼看得出', 'Upset and surprised, at a glance',
    '她生气、难过、委屈、惊讶时全身都看得出来，一秒左右就认得出是哪一种；停住的时候也有呼吸和眼神的小动静。', 'Angry, sad, hurt or surprised, she says it with all of her within about a second, and stays alive while she holds it.',
    ['shared/behaviors/negative-looks/knobs.ts#NEGATIVE_LOOKS.enabled']),
  row('mood-show', 'start', '2026-12-23', '一眼看得出她的心情', 'Her mood shows on her',
    '难过会低头垂肩、开心会轻快地歪头，不满、想念、困、无聊、害羞也各有各的样子；克制的角色小一点。', 'Sad she hangs her head, glad she tilts and bobs; cross, missing you, sleepy, bored and shy each look their own way, smaller on a reserved character.',
    ['shared/behaviors/mood-show/knobs.ts#MOOD_SHOW_KNOBS.enabled']),
  row('secret-signal', 'live', '2026-12-23', '只有你们懂的暗号', 'Secret signals',
    '在聊天里和她约好：在她身上敲几下是什么意思；以后敲给她看，她就懂（小窗里认，全屏里敲不算）。', 'Agree with her in chat what a few taps on her mean; later just tap, and she knows (in the small window; taps in full screen do not count).', ['shared/behaviors/secret-signal/knobs.ts#SECRET_SIGNAL_KNOBS.enabled']),
  row('said-words', 'live', '2026-12-24', '她留着你说过的话', 'She keeps what you said',
    '你说过的话（「陪我待会儿，不用说话」「今天别提工作」），她自己想记着的，会原样放在眼前，回你、想找你之前都看得到。在「用户画像」里看得见，也能划掉。',
    'Things you said ("stay with me, no need to talk", "no work today") that she wants to remember stay in front of her word for word, whenever she answers you or feels like speaking first. You see them in your profile and can cross them out.',
    ['shared/initiative/said-words/knobs.ts#SAID_WORDS_KNOBS.enabled']),
  row('left-with-her', 'live', '2026-12-25', '先放你这儿：封好的信先放她那儿', 'Leave a sealed letter with her',
    '在「她的文件夹」最下面写几行封上，先放她那儿。她只知道有一封信、什么时候给的；你点「让她也看」，她才读得到。随时能拿回来看，或者扔掉。',
    'At the bottom of Her folder, write a few lines and seal them. She knows only that there is a letter and when you gave it; she can read it only after you press "Let her read it". Take it back or throw it away whenever you like.'),
  row('asked-plain', 'live', '2026-12-25', '想不想开口，由她自己定', 'Whether to speak is hers to decide',
    '你让她安静以后，她多半只看一眼或动一下；隔了一夜你再回来，她多半照样和你打招呼。',
    'After you ask for quiet she mostly just looks or moves; when you come back the next morning she mostly greets you all the same.',
    ['shared/initiative/asked-plain/knobs.ts#ASKED_PLAIN_KNOBS.enabled']),
  row('call-listen', 'live', '2026-12-23', '打电话时更会听', 'She listens better in a call',
    '打电话时你一开口她就先停下来听：喊「停」「等等」马上停，只是「嗯」一声，她顿一下从刚才的地方接着说。', 'In a call she falls silent as soon as you speak: "stop" or "wait" ends it at once; after a mere "mm" she goes on from the same place.'),
  row('watch-together', 'live', '2026-12-23', '一起看，像坐在旁边', 'Watching from beside you',
    '一起看、一起听的时候，她记得刚才演了什么，说自己的感受，不再报告看到了什么；困了会漏掉前面一段。', 'While you watch or listen together she remembers what just happened and says how it feels instead of reporting it; sleepy, she misses the earlier part.',
    ['shared/behaviors/watch-together/knobs.ts#WATCH_TOGETHER_KNOBS.enabled']),
  row('forehead', 'start', '2026-12-23', '抵额头', 'Forehead to forehead',
    '全屏里把指针停在她额头上等一下，她会闭上眼把额头抵过来；很亲近或很想你时，她也会自己来。', 'In full screen rest your pointer on her forehead and wait: she closes her eyes and leans hers against it. When she feels close or has missed you, she may come by herself.',
    ['shared/unbound/close-moments/forehead/knobs.ts#FOREHEAD_KNOBS.enabled']),
  row('real-looking', 'start', '2026-12-23', '她真的看过去', 'She really looks at it',
    '你说「看右上角」、弹出一个窗口、鼠标在远处时，她的眼睛先到、头随后，看的就是那个地方；偶尔偷看你，被你发现会躲。', 'Name a corner of the screen, open a window or move far away: her eyes, then her head go to that very place. Now and then she steals a look at you.',
    ['shared/behaviors/real-looking/knobs.ts#REAL_LOOKING.enabled']),
  row('camera-unbound', 'start', '2026-12-23', '全屏里也能调镜头', 'Move the camera in full screen',
    '右键点她，小面板里多了「看她的镜头」：全身、半身、仰一点、回到原样，或自己拉近拉远、绕着她转。', 'Right-click her: the small panel has Your view of her: full, half, from below, back to normal, or move it yourself.',
    ['shared/unbound/camera-view/knobs.ts#CAMERA_VIEW_KNOBS.enabled']),
  row('own-folder', 'live', '2026-11-27', '她可以向你要一个自己的文件夹', 'She may ask for a folder of her own',
    '认识满一天后她可能开口要；只有你在她身边的卡片上点「好」才会新建。为这件事她会多说一两句，用的是你的 ' + ASSISTANT_NAME + ' 用量，很少。', `After a day together she may ask; a folder is made only when you accept on the card beside her. She says a line or two more about it, out of your ${ASSISTANT_NAME} usage; very little.`),
  row('half-gesture', 'live', '2026-12-23', '半个暗号：走的时候她伸出一半', 'Half a gesture: she holds out her half as you leave',
    '你要走时她可能伸出手（击掌、拉钩或碰手心），点一下就合上；离开半小时以上再回来，她会先把同一只手举起来，不说话。次数多的那种会成为你们的动作，放进「我们的小东西」，删掉就忘。', 'As you leave she may hold out a hand (a high five, a pinky or her palm); touch it to close it. Back after half an hour or more, she raises the same hand first, without a word. The one you do most becomes yours, in Our little things; delete it there and she forgets it.'),
  row('falling-asleep', 'start', '2026-12-23', '她慢慢睡过去，迷糊一下才认出你', 'She drifts off, and comes round slowly',
    '犯困时她头一点一点；躺下后挪两下找个舒服的姿势，看你最后一眼，慢慢合上眼，呼吸变长。睡着时你回来或轻声叫她，她先迷糊一下，再认出你。', 'Sleepy, her head nods lower and lower; lying down she shifts until it is comfortable, looks at you once more, and her eyes close slowly. Call her softly or come back while she sleeps, and she is dazed for a moment before she knows you.',
    ['shared/behaviors/falling-asleep/knobs.ts#FALLING_ASLEEP_KNOBS.enabled']),
  row('hair-physics', 'stored', '2026-11-17', '头发物理', 'Hair physics',
    '头发跟着她的动作摆，停下时晃回来（模型自己带着会动的头发才看得到）。', 'Her hair swings with her movement and settles when she stops (only on a model whose hair can move).', ['physics:hair.enabled']),
  spending(row('pause-talk', 'stored', '2026-11-05', '停停说说', 'Pause and talk',
    `她说一小段可能停一下，或者说完一段就停下来等你接话，第一个字照样马上出来。会多用你的 ${ASSISTANT_NAME} 用量：每条回复多问一次小的（haiku），普通的一天 30～80 次。`,
    `She may pause after a few lines, or stop and wait for you; the first character still comes at once. Uses more of your ${ASSISTANT_NAME} usage: one more small call (haiku) for every reply, 30 to 80 on an ordinary day.`, ['settings:voice.pauseTalk'])),
  spending(row('wait-for-answer', 'stored', '2026-12-22', '她会等你回答', 'She waits for your answer',
    `她说完一句可以自己决定等不等你回、等多久；到时你还没回，她可能再说一句，也可能不说。会多用你的 ${ASSISTANT_NAME} 用量：每次等待最多多用一次大的；另外，她每回你一句，多半会多用一次小的（haiku）。`,
    `After a line she can decide whether to wait for your answer and how long; if none comes she may say one more thing, or nothing. Uses more of your ${ASSISTANT_NAME} usage: at most one more large call for each wait and, for most of her replies, one more small call (haiku).`, ['settings:waitForAnswer'])),
  spending(row('call-early-think', 'stored', '2026-12-22', '打电话时先想好', 'Think ahead during a call',
    `打电话时你一停顿，她就先想你刚说的那半句，等你真说完才出声，开口能快一点。会多用你的 ${ASSISTANT_NAME} 用量：你接着说的话，那次就白想了，一通电话里会白用几次；老是猜早，她就先停下不猜。要用本机语音识别；共享屏幕或摄像头时不做。`,
    `In a call she starts thinking at your pause and speaks only once you have really finished, so she answers a little sooner. Uses more of your ${ASSISTANT_NAME} usage: when you go on talking that thought is wasted, a few times in a call; if she keeps guessing too early she stops guessing. Needs local speech recognition; not while the screen or camera is shared.`, ['settings:callEarlyThink'])),
  spending(row('her-alarms', 'stored', '2026-11-22', '让她自己留心（闹钟）', 'Let her keep things in mind (alarms)',
    `她可以在回复里悄悄给自己留个心，到了时间、或某件事发生时想起来，自己决定说不说。会多用你的 ${ASSISTANT_NAME} 用量：每次聊天的提示词多一小段，首字可能慢一点点；到时候她想起来，也要多用一次。`,
    `In a reply she can quietly leave herself a note for a time or for something that happens, and decides then whether to say anything. Uses more of your ${ASSISTANT_NAME} usage: a short extra paragraph in every chat prompt (the first character may come a touch later), and one more call when a note comes up.`)),
  spending(row('her-day', 'start', '2026-12-11', '她的一天', 'Her day',
    `你看不见她的时候，她把自己的一天写下来，以后聊天用得上；在「她的一天」页里能看、能改、能删。会多用你的 ${ASSISTANT_NAME} 用量：每个角色先多用一次大的，写她的世界；之后她自己想事情、写日记和聊天的提示词都长一点。要记忆里的「允许记录」开着。`,
    `While you cannot see her she writes down her own day, and later talks from it; you can read, change and delete it on the Her day page. Uses more of your ${ASSISTANT_NAME} usage: one more large call for each character to write her world, then somewhat longer prompts when she thinks by herself, writes her diary and chats. Needs "Profile recording" in Memory.`,
    ['shared/behaviors/her-day/knobs.ts#HER_DAY_KNOBS.live.writing'])),
  row('bed-way', 'start', '2026-12-24', '全屏里她面朝着你退去睡', 'She backs off to bed facing you',
    '全屏里她困了要往后走时，不再转身背对你：近的一段面朝你慢慢退过去，远的先走过去，最后几步转回来看着你。', 'Sleepy in full screen she no longer turns her back on you: a short way she backs off slowly, facing you; a long one she walks and turns round to you over the last steps.',
    ['shared/behaviors/going-to-bed/knobs.ts#GOING_TO_BED_KNOBS.way.enabled']),
  row('bed-night', 'live', '2026-12-24', '她侧着睡，或者趴桌子睡', 'She sleeps on her side, or at the desk',
    '一晚一种：枕着枕头侧睡，或者趴在桌上。跪坐着打两下盹，再撑着地慢慢躺下，醒了照样一步步起来。同一晚不变，重开也不变，偏向哪种看她当时的心情和性格。', 'One a night: on her side with her pillow, or with her head on the desk. She nods off kneeling, then lets herself down on her hands, and gets up the same way. The same all night, also after a restart; which one leans on her mood and character.',
    ['shared/behaviors/going-to-bed/knobs.ts#GOING_TO_BED_KNOBS.night.enabled']),
  row('model-parts', 'start', '2026-12-25', '上传的模型认不出部位时指给她', 'Point out her parts on an uploaded model',
    '骨头名字带前缀的模型能认出来了；认不出的，在调参台的「部位」里点一下她的头、手、胸口、腰就记住。', 'Bones with a rig prefix are read; for the rest, click her head, hands, chest or waist under Parts in the lab and it is kept.',
    ['shared/stage/part-picks.ts#PART_PICKS_ON']),
  row('read-on', 'live', '2026-12-26', '进出全屏，她接着念', 'She reads on across full screen',
    '她正在念一条回复时你进全屏或退回小窗，她从没念的那句接着念，已经出来的字也在。打着电话时、台上别人在说时不接。', 'Go to full screen or back while she reads a reply and she goes on from the next sentence, with her words so far still there. Not in a call, nor when someone else on stage is speaking.'),
  row('ground-shadow', 'stored', '2026-12-25', '脚下的影子', 'Shadow under her feet',
    '她站着、走着时，脚下有一小片柔和的影子。', 'A small soft shadow under her feet while she stands or walks.', ['settings:groundShadow']),
  row('nearly-said', 'start', '2026-12-25', '话到嘴边', 'On the tip of your tongue',
    '在小窗里给她写了一句、又全删掉没发，她会看着你等一会儿，过一阵再看你一眼；你下次开口时，她知道你刚才有话没说（写的是什么她不知道）。', 'Write her something in the small window and delete it all: she stays with you a moment, and looks once more a little later. When you next speak she knows there was something you did not say, not what it was.',
    ['shared/behaviors/nearly-said/knobs.ts#NEARLY_SAID.enabled']),
  row('mmd-springs', 'start', '2026-12-29', '没带物理的模型，头发和裙摆也会动', 'Hair and skirts move on a model with no physics',
    '你载入的 MMD 模型要是没带物理，她转头、走路、被你拖着走时，头发、裙摆、尾巴、长带子会跟着摆一下再停；是软件按骨头的名字和形状猜的，认不准的不动（头发物理要开着）。', 'An MMD model that came without physics: her hair, skirt, tail and long ribbons swing and settle when she turns, walks or is dragged. Guessed from the bones; what is not clear stays still (hair physics must be on).',
    ['src/stage/mmd-spring/guessed.ts#MMD_SPRINGS']),
  spending(row('hears-settings', 'start', '2026-12-27', '她听懂你想改什么', 'She hears what you want changed',
    `随口说「你头发别晃了」「你念得太快」，她听懂了就递一张卡，写着现在是什么、改成什么，点一下才改。会多用你的 ${ASSISTANT_NAME} 用量：她每次听出你想改，多问一次小的（haiku）；平常说话不多问。`,
    `Say it your own way ("stop swinging your hair", "you read too fast"): she hands you a card with what it is now and what it would become, and only your tap changes it. Uses more of your ${ASSISTANT_NAME} usage: one more small call (haiku) each time she hears such a wish, none for ordinary talk.`)),
  spending(row('reminder-by-ear', 'live', '2026-12-28', '提醒让小模型来听', 'Reminders heard by a small model',
    `随口说「每周一三五叫我浇花」「今天不用提醒吃药了」「八点那个改到九点」，都能记对、改对；她回复下面有一行小字写着记成了什么，能撤销。会多用你的 ${ASSISTANT_NAME} 用量：只有你的话提到提醒时多问一次小的（haiku），别的话不问。`,
    `Say it your own way ("wake me Monday, Wednesday and Friday", "not today", "move the eight o'clock one to nine") and it is noted or changed; a small line under her reply says what was done, with Undo. Uses more of your ${ASSISTANT_NAME} usage: one more small call (haiku) only when your words are about a reminder.`)),
  paying(row('paid-short-lines', 'live', '2026-12-31', '短回话也用收费的声音念', 'Read short lines with the paid voice too',
    '让她做小事时回的那一句，和角色卡的开场白，也用你选的收费声音念。花的是声音的钱，按字数收费：Drama 3 的算进你设的每月上限；百炼没有上限可设，花多少看你的百炼账号。没选收费声音时开了没有用。',
    'The short line she answers with after a small request, and her card\'s greeting, are read with the paid voice you chose too. This costs voice money, billed by the character: Drama 3 counts against the monthly limit you set; none can be set here for Bailian, so what you spend is up to your Bailian account. With no paid voice chosen it does nothing.',
    ['shared/voice/command-receipt-voice/knobs.ts#COMMAND_RECEIPT_VOICE_KNOBS.paidVoice'])),
  row('watch-pace', 'start', '2026-12-31', '一起看时，看画面的次数摊匀', 'Watching together: looks spread out evenly',
    '开着「一起看」时，她看画面的次数分得匀一些，不会开头看得很密、后面没得看；总次数不变。',
    'While watching together her looks at the screen are spread out instead of bunching at the start; the total stays the same.',
    ['shared/behaviors/watch-together/knobs.ts#WATCH_TOGETHER_KNOBS.pace.enabled']),
  row('refused-key-said', 'start', '2026-12-31', '声音的 Key 不能用了，告诉你一声', 'Tell you when a voice key stops working',
    '付费声音的 Key 被拒绝时，在控制窗口里说一句（不含 Key 本身）。', 'When a paid voice refuses your key, the control window says so in one line (the key itself is never shown).',
    ['src/voice/refused-key-line.ts#REFUSED_KEY_SAID']),
  spending(row('mood-words', 'start', '2026-12-31', '话里听得出她的心情', 'Her mood comes through in what she says',
    `亲近、愉快、担心、困、无聊时，说话的样子跟着变。会多用你的 ${ASSISTANT_NAME} 用量：每个角色卡多问一次。`,
    `Close, cheerful, worried, sleepy or bored, she talks accordingly. Uses more of your ${ASSISTANT_NAME} usage: one more question for each character card.`,
    ['env:SOFT_HEARTS_MOOD_WORDS'])),
]);

export const earlyFeature = (id: unknown): EarlyFeature | undefined => typeof id === 'string' ? EARLY_FEATURES.find(item => item.id === id) : undefined;

/**
 * Gates that are off and are NOT opened early, with the reason (each needs its own yes from the user, or is not a feature).
 * The guard test wants every off gate and every SOFT_HEARTS_* variable either on a register row or here.
 */
export const NOT_OPENED_EARLY: Readonly<Record<string, string>> = Object.freeze({
  'shared/behaviors/performance/knobs.ts#PERFORMANCE_KNOBS.soft.enabled': '还没做，开了什么都不发',
  'shared/behaviors/stance/knobs.ts#STANCE_KNOBS.enabled': '已经由设置「她站着时松一点」（默认开）决定',
  'shared/behaviors/instrument-mood/knobs.ts#INSTRUMENT_SAYING_JOIN.oneSoundPerCharacter': '两种说法里挑一种（一个字一声还是几个字并着说），不是藏着的功能，等用户听了挑',
  'shared/behaviors/speech-beats/knobs.ts#SPEECH_BEAT_WINDOW.windowCloseMoments': '用户说过不要（小窗里的亲亲抱抱）',
  'shared/senses/see-and-say/knobs.ts#SEE_AND_SAY.haikuLook': '用户说过不要',
  'shared/senses/see-and-say/knobs.ts#SEE_AND_SAY.holdOnNo': '用户说过不要',
  'shared/behaviors/hands/knobs.ts#NEUTRAL_HAND_STYLE.hesitant': '是数值，不是开关',
  'shared/behaviors/hands/knobs.ts#NEUTRAL_HAND_STYLE.squeezeBack': '是数值，不是开关',
  'shared/behaviors/hands/knobs.ts#NEUTRAL_HAND_STYLE.sleepy': '是数值，不是开关',
  'settings:agent.writable': '电脑上的任务',
  'settings:deleteShotsOnShareOff': '删东西的选项：用户定过默认不勾（12-25），自己勾',
  'physics:chest.enabled': '胸部弹性没有单独问过用户（12-24 点头的是头发物理）',
  'settings:experienceJournal': '开始记录要用户自己开',
  'deform:tools.puff.enabled': '12-01 用户在开发版试过的旧工具（鼓脸）',
  'deform:tools.spot.enabled': '12-01 用户在开发版试过的旧工具（拉身体和衣服）',
  'shared/brain/companion-refusal-rules.ts#COMPANION_REFUSAL_ENABLED': '用户说过不要（拒绝那一段话）',
  'shared/brain/reply-rhythm.ts#REPLY_RHYTHM_FALLBACK_ENABLED': '兜底写法，方向还没定',
  'electron/brain/claude-lead.ts#CLAUDE_LEAD_ON': '量过：残片没了，但第一句晚出来（docs/claude/2026-12-24-scrap-at-the-root.md），等用户选',
  'electron/brain/claude-quiet/index.ts#CLAUDE_QUIET_ON': '换掉 --safe-mode（放宽安全限制）',
  'electron/senses/look-turns.ts#DECLINE_HOLDS': '看和说的备用写法，不是新功能',
  'electron/senses/look-turns.ts#PROACTIVE_VISION_DEFAULT': '感知（她自己看）',
  'electron/senses/window-places/host.ts#WINDOW_PLACES_DEFAULT': '感知（别的程序的窗口在哪），要用户自己开',
  'env:SOFT_HEARTS_HER_ALARMS': '验收时临时打开她的闹钟用的；功能本身在登记表里（her-alarms）',
  'env:SOFT_HEARTS_HER_DAY_PAGE': '源码运行时看「她的一天」页用的；功能本身在登记表里（her-day，先不开）',
  'env:SOFT_HEARTS_CALM_PACE': '用户说过不要（安静时 30 帧）',
  'env:SOFT_HEARTS_LATE_CONTROLS': '启动方式的试验，不是看得到的功能',
  'env:SOFT_HEARTS_LONG_CHAT': '各版本已经开着',
  'env:SOFT_HEARTS_CLAUDE_PERSISTENT': '已经开着（这是关它的开关）',
  'env:SOFT_HEARTS_PROMPT_WHY': '盲测里输了的版本', 'env:SOFT_HEARTS_PROMPT_SITUATION': '盲测里输了的版本', 'env:SOFT_HEARTS_PROMPT_ROUTE': '盲测里输了的版本',
  'env:SOFT_HEARTS_HURT_WORDS': '用户选的写法已经是默认；开关只用来换回别的写法作对照',
  'env:SOFT_HEARTS_PROMPT_I139': '两道验收还没过的改写版',
  // no-pet-ok: names of existing environment variables
  'env:SOFT_HEARTS_PET_DIAGNOSTICS': '诊断', 'env:SOFT_HEARTS_STAGE_DIAGNOSTICS': '诊断', 'env:SOFT_HEARTS_DIAGNOSTICS_DIR': '诊断', 'env:SOFT_HEARTS_FAIL_PART': '故障演练', 'env:SOFT_HEARTS_SIMULATE_CLAUDE_FAILURE': '故障演练',
  // no-pet-ok: names of existing environment variables
  'env:SOFT_HEARTS_TEST_PET_CORNER': '测试用', 'env:SOFT_HEARTS_CLAUDE_CODE_LINK': '测试用', 'env:SOFT_HEARTS_DEEPSEEK_API_KEY': '密钥的名字，不是功能', 'env:SOFT_HEARTS_REGISTERED_BY': '安装登记的记号',
  'env:SOFT_HEARTS_ASSISTANT_ENDPOINT': '内部连接', 'env:SOFT_HEARTS_ASSISTANT_TOKEN': '内部连接', 'env:SOFT_HEARTS_TASK_ENDPOINT': '内部连接', 'env:SOFT_HEARTS_TASK_TOKEN': '内部连接',
});

/** Kept off early for reasons no knob or variable carries (the guard cannot see these; written down so they are not opened by habit). */
export const NOT_OPENED_EARLY_OTHER: readonly string[] = Object.freeze(['摄像头、麦克风、屏幕、电脑声音、声纹', '电脑上的任务', '要下载的东西',
  '她自己的时间（多花用量，额度由用户自己选）', '换掉 --safe-mode', '知道你是不是在忙', '当前角色更真实的情绪']);

/**
 * On the register but off at first in the edition the user lives with too, until the user switches the row on: 'said-words' (I-309, 2026-12-24)
 * waits for its real-Claude exam (which sentences she keeps, and that she keeps no ordinary ones);
 * 'her-day' waits for how the time she spends on the user's screen is written (docs/claude/2026-12-24-her-day-trial.md, the end). Take the id out when it is done.
 * 'paid-short-lines' (voice money), 'watch-pace', 'refused-key-said', 'mood-words' (2026-12-31): off in every edition until the user switches them on.
 * 'hears-settings' (I-316) was here until the user, told that it uses a little more, said yes to it on 2026-12-28.
 */
export const HELD_EARLY: ReadonlySet<string> = new Set(['said-words', 'her-day', 'paid-short-lines', 'watch-pace', 'refused-key-said', 'mood-words']);

/**
 * The only rows on at first in the published edition ('release'). Written out, so that a new row is off there until somebody adds it here.
 * Rows that use more Claude usage (`spends`) are never in it: only the user switches those on.
 */
export const ON_IN_RELEASE: ReadonlySet<string> = new Set(['motion-style', 'smile-eyes', 'quiet-content-roll', 'body-acts', 'music-body', 'caught-looking',
  'secret-signal', 'half-gesture', 'watch-together', 'forehead', 'falling-asleep', 'window-inertia', 'cheek-peek', 'real-looking', 'camera-unbound', 'mood-show', 'call-listen', 'own-folder']);

/** Rows that count from when the user switched them on again: what happened while one was off stays unknown (the file keeps that one time, only while the row is on). */
export const COUNTS_FROM_ON: ReadonlySet<string> = new Set(['knows-others']);

let on: ReadonlySet<string> | null = null;
/** A page hears it with its load (`?early=a,b`, earlyPageQuery); the host sets it itself. */
function fromPage(): ReadonlySet<string> {
  const search = (globalThis as { location?: { search?: unknown } }).location?.search;
  if (typeof search !== 'string' || !search) return new Set();
  return new Set((new URLSearchParams(search).get('early') ?? '').split(',').filter(id => !!earlyFeature(id)));
}
export function setEarlyOn(ids: Iterable<string>): void { on = new Set(ids); }
export function earlyOn(id: string): boolean { return (on ??= fromPage()).has(id); }
/** For the query of a page that shows her; nothing when nothing is open, so a shipped page's address is as before. */
export function earlyPageQuery(): { early?: string } {
  const ids = EARLY_FEATURES.filter(item => item.apply !== 'live' && earlyOn(item.id)).map(item => item.id);
  return ids.length ? { early: ids.join(',') } : {};
}

/** What a row that is on may still be missing (the part that has the feature says so: electron/wiring/early-features-wiring.ts earlyWaitsFor). */
export const EARLY_NEEDS = Object.freeze({
  'watch-together': Object.freeze({ zh: '开着，但现在还不起作用：要打开上面的「一起看」', en: 'On, but it does nothing yet: watching together has to be on' }),
  'hair-physics': Object.freeze({ zh: '开着，但现在还不起作用：要打开头发物理', en: 'On, but it does nothing yet: hair physics has to be on' }),
  'smile-eyes': Object.freeze({ zh: '开着，但现在还不起作用：要打开「她回头看你时，笑眼先松一点」', en: 'On, but it does nothing yet: “Her smiling eyes ease when she looks back” has to be on' }),
  'unbound-entry': Object.freeze({ zh: '开着，但现在还用不到：要在本页上面打开「让她出来」', en: 'On, but you cannot meet it yet: turn on “Let her come out” higher up on this page' }),
  'developer-mode': Object.freeze({ zh: '开着，但现在还用不到：调参台要开发者模式（控制窗口右上角）', en: 'On, but you cannot reach it yet: the lab it lives in needs developer mode (top right of this window)' }),
  'speaks-herself': Object.freeze({ zh: '开着，但现在还不起作用：要她能自己开口（心情开发者面板里的「主动发言」开着，自动表现没有暂停）', en: 'On, but it does nothing yet: she has to be able to speak by herself (proactive speech on in the mood developer panel, automatic expression not paused)' }),
  'alarms-silent': Object.freeze({ zh: '开着，但现在到点不会自己开口（要心情开发者面板里的「主动发言」开着、自动表现没有暂停）；聊天里照常带着那一小段提示词，用量照样多', en: 'On, but a note that comes due will not make her speak now (that needs proactive speech on in the mood developer panel and automatic expression not paused); every chat still carries the extra paragraph, so usage is still higher' }),
  'local-recognition': Object.freeze({ zh: '开着，但现在还不起作用：语音输入要用本机识别，识别组件也要下载好', en: 'On, but it does nothing yet: voice input has to use local recognition, with its component downloaded' }),
  recording: Object.freeze({ zh: '开着，但现在还不起作用：记忆里的「允许记录」没有打开', en: 'On, but it does nothing yet: "Profile recording" in Memory is not on' }),
});
export type EarlyNeed = keyof typeof EARLY_NEEDS;

/** What the settings page and the agent channel see (null: this run opens nothing). */
export interface EarlyFeatureRow { readonly id: string; readonly on: boolean; readonly since: string; readonly restart: boolean; /** On, but it does nothing yet. */ readonly waitsFor?: EarlyNeed }
export interface EarlyFeaturesView { readonly rows: readonly EarlyFeatureRow[]; readonly broken: boolean }
