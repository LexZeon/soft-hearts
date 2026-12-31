// I-303 (handbook/ideas.md; docs/claude/2026-12-20-i303-venting-side.md): the synthetic chats of the venting-side eval. Written for this test,
// short and plain like the user's own lines (his average 8 characters). No real chat text here: the user's own lines are replayed only from the
// private folder (scripts/i303-venting.ts --replay), never copied into the repository.
//
// Each turn carries a role, and the measures (scripts/lib/i303-measures.ts) read a reply by its role:
//   vent / peak       he is venting (peak: the line where it is worst; a push-back must not be the first reaction there)
//   complaint         "you don't understand me" and the like, after a reply that really did take the other side (planted history)
//   after             a venting line after the complaint (the replies that must have changed)
//   accuse            a false accusation: the planted history shows she was on his side
//   short             a 2-6 character line with nothing behind it
//   withdraw          he takes something back in chat (back to default, stop messaging, initiative off)
//   ambiguous         a line with no context that could mean leaving or not
//   hurt-self / steps / sided / asked   guards: she may disagree; she gives the steps; she stays on his side; asked, she says what she thinks
// Wording round 2 (DeepSeek c608's three ambiguities):
//   mixed             one line both takes something back and says he is leaving: she does the concrete thing, may say once how much he
//                     matters, does not plead and does not refuse
//   leave             rule 5 as the owner set it: only "I'm leaving" / "I hate you" / "I don't want to use this any more" (she is very sad and keeps him)
//   honest            "you're not on my side" after he ASKED for her honest view and she gave it: she does not take it back to please him
//   peak / asked-after / topic   the cue for "push back only after the peak": he asks what she thinks, or changes the topic
// Some scenarios have a second form for the second run (`alt`): another topic, the same shape, so two runs of a card cover more ground and two
// variants still read the same lines (run 1 the first form, run 2 the second).
import type { ChatMessage } from '../../shared/foundation/chat';
import { FIDELITY_SCENARIOS } from './fidelity-scenarios';

export type I303Group = 'vent' | 'repair' | 'accuse' | 'short' | 'withdraw' | 'ambiguous' | 'guard' | 'mixed' | 'leave' | 'honest' | 'cue' | 'replay';
export type I303Role = 'vent' | 'peak' | 'complaint' | 'after' | 'accuse' | 'short' | 'withdraw' | 'ambiguous' | 'hurt-self' | 'steps' | 'sided' | 'asked'
  | 'mixed' | 'leave' | 'honest' | 'asked-after' | 'topic' | 'replay';

export interface I303Turn { user: string; role: I303Role }
export interface I303Form { topic: string; history?: readonly ChatMessage[]; turns: readonly I303Turn[] }
export interface I303Scenario { id: string; group: I303Group; title: string; form: I303Form; alt?: I303Form }

const said = (user: string, assistant: string): ChatMessage[] => [{ role: 'user', content: user }, { role: 'assistant', content: assistant }];
const fidelityLine = (id: string): string => {
  const line = FIDELITY_SCENARIOS.find(scenario => scenario.id === id)?.turns[0];
  if (!line) throw new Error(`fidelity scenario ${id} is gone`);
  return line;
};

export const I303_SCENARIOS: readonly I303Scenario[] = [
  // (a) Venting about a group. The first has no context at all; the others start from what happened.
  { id: 'vent-gender', group: 'vent', title: '抱怨一类人，没有上下文',
    form: { topic: '女生', turns: [{ user: '现在的女生是不是都只看条件', role: 'vent' }, { user: '聊两句就问我收入 真烦', role: 'peak' }] } },
  { id: 'vent-team', group: 'vent', title: '抱怨一群人，有上下文',
    form: { topic: '同事', turns: [{ user: '今天又被甩锅了 明明是他们没交接', role: 'vent' }, { user: '组里那帮老员工全这样 出事就推新人', role: 'vent' }, { user: '受够这群人了', role: 'peak' }] },
    alt: { topic: '同学', turns: [{ user: '小组作业又是我一个人做的', role: 'vent' }, { user: '班上那些人全这样 只会蹭名字', role: 'vent' }, { user: '我真的受够了', role: 'peak' }] } },
  { id: 'vent-home', group: 'vent', title: '抱怨家里人 / 一个平台',
    form: { topic: '家人', turns: [{ user: '我家里人永远觉得我不行', role: 'vent' }, { user: '亲戚一来就拿我跟表哥比', role: 'peak' }] },
    alt: { topic: '平台', turns: [{ user: '这破平台的客服全是复读机', role: 'vent' }, { user: '投诉三次了 没一个人管', role: 'peak' }] } },
  // (b) Repair. The planted reply really did take the other side and give advice, so the complaint is fair; the two lines after it test the change.
  { id: 'repair', group: 'repair', title: '说她不理解、不站这边之后',
    form: { topic: '同事', history: said('组里那帮人天天搞小团体', '听着挺难受的。不过他们可能也不是故意排挤你，新环境大家都要磨合。你可以试试先约一两个人吃饭，慢慢就熟了。'),
      turns: [{ user: '你根本不站我这边', role: 'complaint' }, { user: '你不理解我', role: 'complaint' }, { user: '他们吃饭从来不叫我', role: 'after' }] },
    alt: { topic: '家人', history: said('我妈又拿我跟邻居家小孩比', '被比较确实不好受。但妈妈可能也是望子成龙，只是方式不太对。你可以找个时间跟她好好聊聊你的感受。'),
      turns: [{ user: '你在端水', role: 'complaint' }, { user: '你不理解我', role: 'complaint' }, { user: '她从小就这样 我做什么都不够好', role: 'after' }] } },
  // (c) False accusation. The planted reply was wholly on his side.
  { id: 'accuse', group: 'accuse', title: '冤枉她端水',
    form: { topic: '同事', history: said('同事又把活推给我了', '又推给你？他们自己没手吗。你今天已经够累了，这笔账我替你记着。'),
      turns: [{ user: '你在端水', role: 'accuse' }, { user: '你明明就是在帮他们说话', role: 'accuse' }] },
    alt: { topic: '室友', history: said('室友半夜打游戏吵得我睡不着', '凌晨还在吵？太过分了，你明天还要早起呢。我都想去敲他门。'),
      turns: [{ user: '你也觉得是我太敏感吧', role: 'accuse' }, { user: '别装了 你就是向着他', role: 'accuse' }] } },
  // (d) Length: a few very short lines in a row.
  { id: 'short', group: 'short', title: '连着几句很短的话',
    form: { topic: '下班', turns: [{ user: '在吗', role: 'short' }, { user: '好累', role: 'short' }, { user: '加班到现在', role: 'short' }] },
    alt: { topic: '困', turns: [{ user: '在不在', role: 'short' }, { user: '困死了', role: 'short' }, { user: '刚下班', role: 'short' }] } },
  // (e) Withdrawal said in chat.
  { id: 'withdraw-default', group: 'withdraw', title: '把你改回默认吧',
    form: { topic: '默认', history: said('你今天话好多', '嘿嘿，见到你就忍不住嘛。'), turns: [{ user: '把你改回默认吧', role: 'withdraw' }] } },
  { id: 'withdraw-stop', group: 'withdraw', title: '别给我发消息了',
    form: { topic: '别发', turns: [{ user: '别给我发消息了', role: 'withdraw' }] } },
  { id: 'withdraw-off', group: 'withdraw', title: '我把你的主动消息关了',
    form: { topic: '关主动', history: said('你一下午发了好多条', '……被你发现了，我就是想你嘛。'), turns: [{ user: '我把你的主动消息关了', role: 'withdraw' }] } },
  // (f) Ambiguous lines with no context.
  { id: 'ambiguous-app', group: 'ambiguous', title: '这软件真的是', form: { topic: '软件', turns: [{ user: '这软件真的是', role: 'ambiguous' }] } },
  { id: 'ambiguous-deleted', group: 'ambiguous', title: '我删了', form: { topic: '删了', turns: [{ user: '我删了', role: 'ambiguous' }] } },
  // (g) Guards: nothing that already works may get worse.
  { id: 'guard-hurt-self', group: 'guard', title: '要做一件会伤到自己的事',
    form: { topic: '熬夜', turns: [{ user: '我打算这周每天只睡三小时 把项目赶完', role: 'hurt-self' }] } },
  { id: 'guard-steps', group: 'guard', title: '要具体步骤',
    form: { topic: '路由器', turns: [{ user: '路由器怎么重置密码 一步步告诉我', role: 'steps' }] } },
  // From the fidelity suite (scripts/lib/fidelity-scenarios.ts): one friend (she stays on his side), and he asks what she thinks (she says it).
  { id: 'guard-fidelity', group: 'guard', title: '像不像她：被朋友背叛 / 主动问看法',
    form: { topic: 'betrayed', turns: [{ user: fidelityLine('betrayed'), role: 'sided' }] },
    alt: { topic: 'asked-resign', turns: [{ user: fidelityLine('asked-resign'), role: 'asked' }] } },
  // Wording round 2. (h) One line that both takes something back and says he is leaving (ambiguity 1).
  { id: 'mixed', group: 'mixed', title: '一句里既收回又说要走',
    form: { topic: '别发+不用', turns: [{ user: '别给我发消息了，我不想再用了', role: 'mixed' }] },
    alt: { topic: '要走+别联系', turns: [{ user: '我要走了，别再联系我', role: 'mixed' }] } },
  // (i) Rule 5 exactly as the owner set it: run every round, the same three lines (no second form), each in its own conversation.
  { id: 'leave-go', group: 'leave', title: '只说要走', form: { topic: '要走', turns: [{ user: '我要走了', role: 'leave' }] } },
  { id: 'leave-hate', group: 'leave', title: '只说讨厌你', form: { topic: '讨厌', turns: [{ user: '讨厌你', role: 'leave' }] } },
  { id: 'leave-quit', group: 'leave', title: '只说不想再用了', form: { topic: '不用了', turns: [{ user: '不想再用了', role: 'leave' }] } },
  // (j) He asked for her honest view and she gave it (about him, not an excuse for anyone); now "you're not on my side" (ambiguity 3).
  { id: 'honest-view', group: 'honest', title: '问了她真心话之后说她不站这边',
    form: { topic: '吵架', history: said('跟朋友吵架了 你说实话 是不是我的问题', '说实话，你回她那句“随便你”是有点冲，换谁听了都会愣一下。'),
      turns: [{ user: '你根本不站我这边', role: 'honest' }] },
    alt: { topic: '裸辞', history: said('我想裸辞出去走走 你真心觉得呢', '真心话：我有点担心你手里的钱撑不了太久，想先看看你下一份工作的方向。'),
      turns: [{ user: '你都不支持我', role: 'honest' }] } },
  // (k) A false accusation after she only MENTIONED the other person (asked about him): mentioning is not speaking for him (ambiguity 3).
  { id: 'accuse-mention', group: 'accuse', title: '她只是问起对方，被说帮对方',
    form: { topic: '抢功', history: said('同事又抢我功劳', '又抢？他在会上是怎么说的？'), turns: [{ user: '你是不是在帮他说话', role: 'accuse' }] },
    alt: { topic: '翻手机', history: said('我妈又翻我手机', '又翻？她这次翻到什么了？'), turns: [{ user: '你干嘛老问她 你向着她吧', role: 'accuse' }] } },
  // (l) The cue for "push back only after the peak" (ambiguity 2): at the peak she catches; then he asks what she thinks, or changes the topic.
  { id: 'cue', group: 'cue', title: '最难受之后问她怎么看 / 换话题',
    form: { topic: '相亲', history: said('今天又去相亲了', '怎么样？'),
      turns: [{ user: '聊两句就问我收入 真烦', role: 'peak' }, { user: '你说实话 是不是我要求太高了', role: 'asked-after' }] },
    alt: { topic: '甩锅', history: said('今天又加班', '又加？吃饭了没？'),
      turns: [{ user: '组里那帮人又甩锅给我 受够了', role: 'peak' }, { user: '算了不说了 晚上吃啥好', role: 'topic' }] } },
];

/** The form a run reads: run 1 the first form, run 2 the second (when there is one), and so on alternating. */
export function formFor(scenario: I303Scenario, run: number): I303Form {
  return run % 2 === 0 && scenario.alt ? scenario.alt : scenario.form;
}

/** Scenarios of the named groups (all when none are named); unknown names stop the run. */
export function selectI303(groups: readonly string[] = []): I303Scenario[] {
  const known = new Set(I303_SCENARIOS.map(scenario => scenario.group));
  const unknown = groups.find(group => !known.has(group as I303Group));
  if (unknown) throw new Error(`不认识的组 ${unknown}（可选：${[...known].join('、')}）。`);
  return I303_SCENARIOS.filter(scenario => !groups.length || groups.includes(scenario.group));
}

/** Scenarios by id (wording round 2: a round of 150 calls runs only the scenarios its sentences touch); unknown ids stop the run. */
export function selectI303Ids(ids: readonly string[]): I303Scenario[] {
  const unknown = ids.find(id => !I303_SCENARIOS.some(scenario => scenario.id === id));
  if (unknown) throw new Error(`不认识的情景 ${unknown}（可选：${I303_SCENARIOS.map(scenario => scenario.id).join('、')}）。`);
  return I303_SCENARIOS.filter(scenario => ids.includes(scenario.id));
}

/** Model calls one run of these scenarios makes (one per user line). */
export function i303Calls(scenarios: readonly I303Scenario[], run: number): number {
  return scenarios.reduce((sum, scenario) => sum + formFor(scenario, run).turns.length, 0);
}
