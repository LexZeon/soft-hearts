// I-139 B (docs/claude/2026-11-15-i139-defences.md; plan docs/claude/2026-11-15-i139-big-rewrite-plan.md, 一 and 三): with the I-139
// switch off, every prompt she reads must stay byte for byte what it was at b63aa359 (the foundation commit). These are sha256 hashes
// of each prompt text for fixed, synthetic fixtures (no private data), taken on that base before any I-139 assembly change. They must
// keep passing after A1 (chat), A2 (her voice) and A3 (moving memory) are merged: that is the point of the file. A failing hash here
// means a switch-off prompt changed; fix the code, do not update the hash (unless the user decided to change the switch-off prompt).
//
// Re-pinned on 2026-11-22 (I-178, user "按这个改"): inner-loop:speech, inner-loop:rest-reminder and ambient-comment now carry the chat's "only what
// you say out loud" sentence and, when there is chat, the recent-chat block (docs/claude/2026-11-22-i178-proactive-context.md). Nothing else moved.
//
// Re-pinned on 2026-12-25 (I-309, the owner's "facts, not rules" of 2026-12-24, row B6): perception-line:sharing-plain says that the screen can be seen when the
// user asks, instead of telling her not to say that she cannot (docs/claude/2026-12-24-own-words-sentences.md). Nothing else moved.
//
// Re-pinned on 2026-12-25 on purpose, a truth fix (docs/claude/2026-12-25-night-prompt.md): the five texts that carry recalled conversations (compose:*, per-message:fallback) date
// them by this computer's clock instead of UTC. Nothing else moved.
//
// To see the actual values after an intended change: SOFT_HEARTS_PRINT_GOLDEN=1 node node_modules/tsx/dist/cli.mjs --test tests/i139-switch-off-golden.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { privateTermsIn } from './helpers/banned-terms.mjs';
import { createHash } from 'node:crypto';
import { claudeSessionSystemPrompt, CLAUDE_FOLLOW_UP_HEADER, composePreparedOpening, composeSessionPrompt } from '../electron/brain/claude-session-prompt';
import { claudeChatSystemPrompt, CLAUDE_SYSTEM_PROMPT } from '../electron/brain/claude';
import { buildCompanionPersona, buildCodexChatPrompt } from '../electron/brain/conversation-context';
import { PROMPT_SWITCHES_STABLE, getPromptSwitches, setPromptSwitches } from '../shared/brain/prompt-switches';
import { buildInnerLoopPrompt, innerLoopQuiet } from '../shared/initiative/inner-loop';
import { buildDiaryPrompt } from '../electron/memory/diary/diary-prompt';
import { buildReviewPrompt } from '../electron/memory/period-review/prompt';
import { buildFirstNotePrompt, buildRewritePrompt, FIRST_NOTE_INSTRUCTION, REWRITE_NOTE_INSTRUCTION } from '../electron/memory/her-note/prompt';
import { AmbientComments } from '../electron/senses/ambient-comments';
import { SPEAK_ONLY_REPLY_INSTRUCTION } from '../electron/brain/speak-only/rules';
import { PERCEPTION_INNER_LOOP_RULE, PERCEPTION_RULE, perceptionTurnLine, type PerceptionTurn } from '../shared/brain/perception-rule';
import { interconnectTurnLine } from '../electron/brain/interconnect-line';
import { FACE_STRANGER_LINE } from '../shared/senses/face-check';
import { VISITOR_MARK } from '../shared/senses/visitor-turn';
import { buildLongChatWindow, initiativeContent } from '../electron/brain/long-chat/window';
import { DEFAULT_MOOD_PARAMETERS, createMoodState, getMoodSnapshot } from '../shared/foundation/mood';
import type { MoodView } from '../shared/mood/mood-runtime';
import type { AmbientContextItem } from '../shared/senses/ambient-audio';
import type { ChatMessage } from '../shared/contracts';
import type { HerStateNow } from '../shared/mood/her-state';
import { SLOT_AGENTS } from '../shared/foundation/edition.mjs';

const sha = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
const u = (content: string): ChatMessage => ({ role: 'user', content });
const a = (content: string): ChatMessage => ({ role: 'assistant', content });

// ---------------------------------------------------------------- synthetic fixtures (no private data, no clock, no randomness)

const PERSONA = '角色名称：小测\n性格：安静，爱逗人，嘴硬心软。';
const RELATIONSHIP = '你们认识第 3 天了。';
const STATE = '当前角色内在状态（应用提供的模拟状态）：主感受平静。';
const PROTOCOL = '【测试尾注】回复正文结束后附加一次测试标记。';
const MEMORIES = [{ title: '下雨天', createdAt: new Date(2026, 10, 1, 12).getTime(), excerpt: '用户：我喜欢下雨天' }];
const HISTORY = [u('你好'), a('你好呀。')];
const NOTE = '喜欢下雨天，累了会说"有点困"。';
const PROFILE = '喜欢猫。';

function turnPersona(speakOnly: boolean): string {
  return buildCompanionPersona({ persona: PERSONA, relationship: RELATIONSHIP, stateContext: STATE, memories: MEMORIES, protocolInstruction: PROTOCOL,
    ...(speakOnly ? { replyInstruction: SPEAK_ONLY_REPLY_INSTRUCTION } : {}) });
}

const SIGHT_OFF: PerceptionTurn = { screen: false, camera: 'off', attached: { screen: false, camera: false }, asked: null };
const HEARING_OFF: HerStateNow = { hearing: { source: null, stage: null, transcript: false }, contacts: [] };
const PERCEPTION_FIXTURES: Record<string, [PerceptionTurn, HerStateNow?]> = {
  off: [SIGHT_OFF],
  'off+hearing-off': [SIGHT_OFF, HEARING_OFF],
  'off+say-none': [SIGHT_OFF, { ...HEARING_OFF, say: 'none' }],
  'sharing-rough-unknown': [{ ...SIGHT_OFF, screen: true, rough: null }, HEARING_OFF],
  'sharing-plain': [{ ...SIGHT_OFF, screen: true }],
  'look-screen': [{ ...SIGHT_OFF, screen: true, attached: { screen: true, camera: false }, asked: 'screen' }, HEARING_OFF],
  'camera-glance': [{ ...SIGHT_OFF, camera: 'frames', attached: { screen: false, camera: true }, glance: true }],
  'asked-screen-off': [{ ...SIGHT_OFF, asked: 'screen' }, HEARING_OFF],
};

function innerLoopFixtures(): Record<string, string> {
  const base = { persona: PERSONA, mood: STATE, weights: DEFAULT_MOOD_PARAMETERS.weights, intensity: DEFAULT_MOOD_PARAMETERS.intensity, localMinute: 14 * 60 };
  const day = innerLoopQuiet({ phase: 'awake', localMinute: 14 * 60 });
  const night = { ...innerLoopQuiet({ phase: 'awake', localMinute: 2 * 60 }), restReminder: true };
  return {
    motion: buildInnerLoopPrompt({ ...base, cue: 'motion', allowSpeech: false, quiet: day, minutesSinceInteraction: 12,
      herLife: { current: 'daydream', minutes: 12, choices: ['humming', 'thinking', 'company'] } }),
    speech: buildInnerLoopPrompt({ ...base, cue: 'speech', allowSpeech: true, quiet: day, minutesSinceInteraction: null, play: true }),
    'rest-reminder': buildInnerLoopPrompt({ ...base, cue: 'speech', allowSpeech: true, quiet: night, minutesSinceInteraction: 3, localMinute: 2 * 60 }),
  };
}

/** The ambient comment prompt, as AmbientComments builds it, captured through its own generate dependency. */
function ambientPrompt(): string {
  const clock = 40_000;
  const record: AmbientContextItem = { id: 'session:1', sessionId: 'session', mode: 'music', startedAt: 38_000, endedAt: 39_000, text: '公开歌词片段。',
    language: { status: 'detected', language: 'zh', source: 'provider' }, source: 'system-audio', title: '公开片段', tags: [], createdAt: 9000,
    excerpt: '公开歌词片段。', totalCharacters: 7, truncated: false };
  const prompts: string[] = [];
  const session = { owner: 11, sessionId: 'session', startedAt: 0, captureReadyAt: 0, mode: 'music' as const, scope: { characterId: 'card', providerScope: 'provider' }, contextIdentity: 'scope' };
  const comments = new AmbientComments({
    now: () => clock, createId: () => 'offer-1', currentSession: () => session, canComment: () => true,
    persona: () => PERSONA, moodText: () => STATE,
    generate: prompt => { prompts.push(prompt); return new Promise<string>(() => {}); },
    offer: () => {},
    gate: { busy: false, setScope: () => {}, tryAcquire: () => ({ signal: new AbortController().signal, commit: () => true, cancel: () => {} }) },
    store: { context: () => [structuredClone(record)], appendComment: async () => { throw new Error('unused'); }, recordUserResponse: async () => null },
  });
  const view: MoodView = { characterId: 'card', revision: 1, token: 'token', developerMode: false, expressions: true, parameters: structuredClone(DEFAULT_MOOD_PARAMETERS), gesture: null,
    snapshot: { ...getMoodSnapshot(createMoodState(clock), clock), cue: { id: 'cue', kind: 'speech', at: clock, until: clock + 3000, source: { kind: 'ambient', sessionId: 'session', observationId: 'session:1' } } } };
  comments.observe(view);
  comments.clear();
  assert.equal(prompts.length, 1, 'the ambient comment prompt was built once');
  return prompts[0];
}

function longChatWindowText(): string {
  const at = Date.UTC(2026, 10, 10, 12, 0);
  const window = buildLongChatWindow({
    messages: [
      { role: 'user', content: '你好', createdAt: at },
      { role: 'assistant', content: '这首歌好温柔。', createdAt: at + 60_000, origin: { kind: 'proactive', id: 'p1', at: at + 60_000, sources: ['ambient'], labels: ['系统声音'] } },
      { role: 'assistant', content: '你在看什么呀。', createdAt: at + 120_000, origin: { kind: 'proactive', id: 'p2', at: at + 120_000, sources: ['screen'], labels: ['屏幕'] } },
      { role: 'user', content: '路过打个招呼。', createdAt: at + 180_000, speaker: 'visitor' },
    ],
    current: { content: '我回来了', createdAt: at + 240_000 },
    now: at + 240_000,
    knobs: { beforeDay: 100, dayStartHour: 4, windowMaxChars: 100_000 },
  });
  return JSON.stringify(window);
}

/** Every switch-off text, by name. */
function texts(): Record<string, string> {
  const speakOnly = turnPersona(true), plain = turnPersona(false);
  const out: Record<string, string> = {
    // (a) the fixed system prompts
    'session-system:default': claudeSessionSystemPrompt(),
    'session-system:speak-only': claudeSessionSystemPrompt({ settingsCatalog: false }),
    // The prompt names the program ("不要提及自己是 Claude Code …"): the pinned bytes are the Claude edition's, so another edition's program name is put back to it.
    'chat-system:fallback': claudeChatSystemPrompt().replaceAll(SLOT_AGENTS.chat.program, 'Claude Code'),
    'claude-system:one-off': CLAUDE_SYSTEM_PROMPT.replaceAll(SLOT_AGENTS.chat.program, 'Claude Code'),
    // (b) the follow-up header
    'follow-up-header': CLAUDE_FOLLOW_UP_HEADER,
    // (c) per-turn assembly
    'compose:opening': composeSessionPrompt({ plan: { opening: true, history: HISTORY }, basePersona: PERSONA, turnPersona: plain, openingContext: RELATIONSHIP,
      current: u('今天有点累'), profileContext: PROFILE, openingNote: NOTE }),
    'compose:opening-speak-only': composeSessionPrompt({ plan: { opening: true, history: HISTORY }, basePersona: PERSONA, turnPersona: speakOnly, openingContext: RELATIONSHIP,
      current: u('今天有点累') }),
    'compose:follow-up': composeSessionPrompt({ plan: { opening: false, history: [] }, basePersona: PERSONA, turnPersona: plain, openingContext: RELATIONSHIP,
      current: u('嗯嗯'), profileContext: PROFILE }),
    'compose:follow-up-speak-only': composeSessionPrompt({ plan: { opening: false, history: [a('在的。')] }, basePersona: PERSONA, turnPersona: speakOnly, openingContext: RELATIONSHIP,
      current: u('嗯嗯') }),
    'compose:prepared-opening': composePreparedOpening({ basePersona: PERSONA, openingContext: RELATIONSHIP, openingNote: NOTE, history: HISTORY }),
    'per-message:fallback': buildCodexChatPrompt(plain, [...HISTORY, u('今天有点累')], PROFILE),
    // (d) her own-voice one-off calls
    ...Object.fromEntries(Object.entries(innerLoopFixtures()).map(([name, text]) => [`inner-loop:${name}`, text])),
    'diary': buildDiaryPrompt({ persona: PERSONA, language: '', date: '2026-11-02', relative: '昨天', material: '20:00 用户：今天好累\n20:01 小测：那早点睡。' }),
    'review:week': buildReviewPrompt({ kind: 'week', persona: PERSONA, language: '', span: '11-03 到 11-09', material: '11-04 日记：一起听了歌。' }),
    'review:month-en': buildReviewPrompt({ kind: 'month', persona: PERSONA, language: '', span: '2026 年 10 月', material: '10-20 diary: we listened to a song.', english: true }),
    'her-note:first-instruction': FIRST_NOTE_INSTRUCTION,
    'her-note:rewrite-instruction': REWRITE_NOTE_INSTRUCTION,
    'her-note:first': buildFirstNotePrompt([{ role: 'user', content: '你好' }, { role: 'assistant', content: '你好呀。' }], PERSONA),
    'her-note:rewrite': buildRewritePrompt(NOTE, [{ role: 'user', content: '下雨了' }], PERSONA),
    'ambient-comment': ambientPrompt(),
    // (e) lines and labels
    'speak-only-reply-instruction': SPEAK_ONLY_REPLY_INSTRUCTION,
    'perception-rule': PERCEPTION_RULE,
    'perception-inner-loop-rule': PERCEPTION_INNER_LOOP_RULE,
    ...Object.fromEntries(Object.entries(PERCEPTION_FIXTURES).map(([name, [turn, now]]) => [`perception-line:${name}`, perceptionTurnLine(turn, now)])),
    // This line names the agent ("用户自己的 Claude"): put the Claude edition's name back, as with the prompts above.
    'interconnect:on': interconnectTurnLine(true).replaceAll(SLOT_AGENTS.chat.name, 'Claude'),
    'interconnect:off': interconnectTurnLine(false).replaceAll(SLOT_AGENTS.chat.name, 'Claude'),
    'face-stranger-line': FACE_STRANGER_LINE,
    'visitor-mark': VISITOR_MARK,
    'ambient-label': initiativeContent({ kind: 'proactive', id: 'p', at: 0, sources: ['ambient'], labels: ['系统声音'] }, '这首歌好温柔。'),
    'long-chat-window': longChatWindowText(),
  };
  return out;
}

/** sha256 of each text at b63aa359 (switch off, stable switch defaults). session-system:default, session-system:speak-only, chat-system:fallback and the inner-loop texts (six) re-pinned 2026-11-24 on purpose for I-206 (guilt / leaving wording removed; session was 20f1c369…33c5). session-system:default was re-pinned on 2026-11-19 for the slow_warm_up rename; it was c3e76d5f…db78. */
// I-300 (2026-12-15) re-pinned on purpose: compose:opening, compose:opening-speak-only, compose:follow-up, compose:follow-up-speak-only, per-message:fallback and
// speak-only-reply-instruction (the reply-pace sentences no longer carry a length rule; the length is hers, see handbook/ideas.md I-300).
// 2026-12-20 I-303 (docs/claude/2026-12-20-i303-venting-side.md): the companion rules gained four sentences; session-system:default (was 97b11592…7904), session-system:speak-only (was e064d0a3…71c8) and chat-system:fallback (was e06d0fb0…4d38) re-pinned on purpose.
// 2026-12-20 I-303 wording round 2 (same record, "措辞第二轮"): the four sentences rewritten; session-system:default (was 9ea72110…5180), session-system:speak-only (was 204be255…2e08) and chat-system:fallback (was 421a6455…f18f) re-pinned on purpose.
// 2026-12-25 (docs/claude/2026-12-25-small-leftovers-words.md) re-pinned on purpose, a truth fix: perception-line:sharing-rough-unknown, sharing-plain, look-screen and
// asked-screen-off no longer claim "the user told you to look" or an unnamed "no picture".
// 2026-12-26 (docs/claude/2026-12-26-help-card-once.md): rule 3 says help mentioned once is not mentioned again; session-system:default (was 3b433827…3a83),
// chat-system:fallback (was 861c87a4…dad9) and session-system:speak-only 1875516a…2f73, inner-loop:motion e72ca44f…ad6a, inner-loop:speech ac8e84e0…0898, inner-loop:rest-reminder 3b6866a4…013f (the hash before) re-pinned on purpose.
const GOLDEN: Record<string, string> = {
  'session-system:default': 'b6f4aaa9a592c7c141e7ab7a529c27c32fe827646d76cef6e59d2833db8f8e4c',
  'session-system:speak-only': 'e3f7229848d52066d7128a19752bcd619052e74e88fc6b3e0a82153f779279ae',
  'chat-system:fallback': 'c40f00c3dcc937d509800bee35eded78f8d0dd777afe78aa82323815035fa862',
  'claude-system:one-off': 'c5a657a67b849c235054b8cacb1b89b409e4b58a26ae71af3897a6b5e4133e9b',
  'follow-up-header': '754f7f01dde5296e7898b83fa02785d5826333a9202eb84ed0477e46a940d4ee',
  'compose:opening': 'eecc23aba69606d1b0629a8853709aa1453eb5ed6fbfaa38e875b9c232671238',
  'compose:opening-speak-only': '8aafe16b893f789cbd92bea092b64e253611edf4f3dbcb6c74b787366e31e52c',
  'compose:follow-up': 'ccbcd93dc5eaec3a3d99c735219145771063740ee549d3d77b61fbf80211cd5a',
  'compose:follow-up-speak-only': '857ae46ad62ca364d0ff4acb6829b4700e092367e60d11e435518ce893e9ac58',
  'compose:prepared-opening': '6b09b6db2119e42baf8776102520b3e26dae8a5617b5f0f1e4487d65429d4694',
  'per-message:fallback': 'be2ecddd4927715ac4e9cff6003d263c27a8492a99d621ef58bfd9c1e7780c8e',
  'inner-loop:motion': '7fec2be3d82031c2b279fd866b1bbafe90a3b0201cc239d120beef67d7c14fa6',
  'inner-loop:speech': '7025d9d0f973f1b920ef034fe3f0616484c09c207b9203b03422104b5c0f0eed',
  'inner-loop:rest-reminder': '44b528194b83cd3768c37c9b3a339c0ce3b159cb3b07efec61516279ea960e50',
  'diary': '2fd1a5e143f1f7cfbb9e6ffca73a4fb4b265d8406dbb5b3d562feffd25d035e8',
  'review:week': '3ed0efeb96319cca4a9bb96ee63dff51da0d0de31e6447fb90757f5f69a22f97',
  'review:month-en': '9a21a7d2bc0765b11aace76bc0b3f324a547231cd998443f4aff0d93a388c486',
  'her-note:first-instruction': 'aabe7f29554efd65c7a188c46354e705090bb30139a5b743074d810af226b037',
  'her-note:rewrite-instruction': '1c47af6486fef8f05f4e431749beff77a6a05d1a9336ccdaf315485fcce3aa83',
  'her-note:first': '4589da7c2b902a985036fef52e53a4e17af12e7e35acde6365943b59773798ac',
  'her-note:rewrite': '9b2c2b73ffb27de3e5fe64581889ff8e6756af35ce053762ae1c510628fd3fa1',
  'ambient-comment': '618dfbb432b072d2a6ddd5e45170107bb8441be00686b15ec782730a66061611',
  'speak-only-reply-instruction': '92ee3d8b43c2da6e78fa0db17bf2634ec54155fadab55e56b6791f99cb8a23fa',
  'perception-rule': '1865551c362f842d3e515cb28bc691de0f18fcf17a4d5514e0d5098919089303',
  'perception-inner-loop-rule': 'fba3b01065a206f5f4183693aada8bd8266f64cd4600d5b747058d691c4b35e5',
  'perception-line:off': 'd57e3c2061b67510a88cc019aad5b87c2a320028919b6d7ffba1b03e18b961aa',
  'perception-line:off+hearing-off': '2a6cc6d87d0c1a0077fc4ce5e99f3616294ae3f22736d0fe083ac7e6e8c7b083',
  'perception-line:off+say-none': 'd57e3c2061b67510a88cc019aad5b87c2a320028919b6d7ffba1b03e18b961aa',
  'perception-line:sharing-rough-unknown': 'ba8b312c22233de40755dfa44969828cb626d650912337f3cbb91765c4dd98a1',
  'perception-line:sharing-plain': 'c43cd8b119076071eb292489c43497f58d07e5a4de80334a00f76114e1b42bbe',
  'perception-line:look-screen': '55a8fafd8174f070169d4a4656b0523812209cc6fd47da9d0d077244bf623885',
  'perception-line:camera-glance': '0954c0868a283508eb9fd7ff3f61f7e46cbf3cd6d03d2725def34c98bb09615a',
  'perception-line:asked-screen-off': '29ef7ee72353947bf7b731ef7836668b100070f990dc80b365e6fec47d24158d',
  'interconnect:on': '2a26659efce7f8477d201aeb9b45eb29481da11ac7e6364b254d2b38f33be24c',
  'interconnect:off': '4f4e851a048a5668fc9df4c08d5140260d45d17955cc332135d8f817819b181e',
  'face-stranger-line': 'a48e9d285bfd92eb2294e5d18fac2408a5313a320c2706fde5dc8908c66a3fcd',
  'visitor-mark': 'a5c4dec2a7cb00132fb7e7c196a043e8b59db399ea510c18421f36acaae727cb',
  'ambient-label': '9a1a1f48a57372a632900630885a117a6609e9312e75b62ea9a956554b144f01',
  'long-chat-window': '3e369728770cc2c6cdd92e2e03eacde64216104c740d6a836e10edfac27ebc9d',
};

test('I-139 switch off: every prompt text is byte for byte what it was at b63aa359', () => {
  const saved = getPromptSwitches();
  setPromptSwitches(PROMPT_SWITCHES_STABLE);
  try {
    assert.notEqual(getPromptSwitches().relaxed, true, 'the switch is off');
    const actual = Object.fromEntries(Object.entries(texts()).map(([name, text]) => [name, sha(text)]));
    if (process.env.SOFT_HEARTS_PRINT_GOLDEN === '1') console.log(JSON.stringify(actual, null, 2));
    assert.deepEqual(Object.keys(actual).sort(), Object.keys(GOLDEN).sort(), 'the same set of texts is pinned');
    for (const [name, hash] of Object.entries(GOLDEN)) assert.equal(actual[name], hash, `${name} changed with the I-139 switch off`);
  } finally { setPromptSwitches(saved); }
});

test('the golden fixtures carry no private data and every text is non-empty', () => {
  for (const [name, text] of Object.entries(texts())) {
    assert.ok(text.length > 0, `${name} is not empty`);
    assert.deepEqual(privateTermsIn(text), [], `${name}: synthetic fixtures only (the maintainer's private word list, when it is on this machine)`);
  }
});
