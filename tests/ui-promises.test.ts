// Sentences about privacy and money that must match what the program does (docs/claude/2026-12-27-promises.md): one test per promise,
// in Chinese and in English.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fishBudgetExhausted } from '../shared/voice/fish-voice';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { LookTurns } from '../electron/senses/look-turns';
import { drama3LimitLine, drama3View, monthlyLimitConfirmation } from '../electron/safety/agent-channel/tools/voice-spend';
import { FishBudget } from '../electron/voice/fish-voice-host';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { AGENT_SETTINGS } from '../shared/safety';
import { FISH_LIST_USD_PER_MILLION_BYTES, fishUsdPerMillionBytes } from '../shared/voice';
import { FISH_CAP_HINT, FISH_VOICE_INTRO } from '../src/voice/emotional-voice-text';
import { createAppTools } from '../electron/safety/agent-channel/app-tools';
import { SENSE_CARDS } from '../electron/senses/sense-cards';
import { twoPeopleNote } from '../shared/behaviors/pose-uses/lines';
import { CAPABILITIES } from '../shared/settings/capabilities';
import { CAMERA_POSE_HINT } from '../src/senses/CameraSharingPanel';
import { posePromptText } from '../src/senses/PoseSensingPanel';
import { playingTitlesOn, watchTogetherLook, WATCH_TOGETHER_TOOLTIPS } from '../shared/senses';
import { watchLine } from '../shared/unbound/sense-switches';
import { NowPlayingService } from '../electron/senses/now-playing/service';
import { wiringOption } from './helpers/wiring-source';
import { LISTEN_PLAYING_NOTE, listenSwitchStatus } from '../src/senses/ListenTogetherSwitch';
import { SCREEN_LOOK_HINT } from '../src/senses/ScreenSharingOptions';
import { MoodJudgeHost } from '../electron/mood/mood-judge/host';
import { MOOD_JUDGE_HINT } from '../src/mood/MoodJudgePanel';
import { REACTIONS_HINT } from '../src/mood/ReactionsPanel';
import { MOOD_JUDGE_KNOBS } from '../shared/behaviors/mood-judge/knobs';
import { REACTION_KNOBS } from '../shared/behaviors/reactions/knobs';
import { SELF_LOOK_KNOBS } from '../shared/behaviors/self-look/knobs';
import { settingDetail, type SettingExtras } from '../electron/safety/agent-channel/tools/setting-values';
import { setUiLanguage, uiCopy } from '../shared/foundation/ui-language';
import type { AgentSettingId, AgentSettingValue } from '../shared/safety';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** A confirm dialog's text in both languages. */
function dialog(id: AgentSettingId, value: AgentSettingValue, extras?: SettingExtras): { zh: string; en: string } {
  const zh = settingDetail(id, value, extras)!;
  setUiLanguage('en');
  try {
    const en = settingDetail(id, value, extras, uiCopy)!;
    assert.doesNotMatch(en, /[一-鿿]/, 'in English');
    return { zh, en };
  } finally { setUiLanguage('zh-CN'); }
}

test('where the voice goes: turning voice input on says so for the recognizer in use; thinking early says it needs the one on this computer', () => {
  const here = dialog('voice_input', true, { voiceEngine: 'local' }), away = dialog('voice_input', true, { voiceEngine: 'compatible' });
  assert.match(here.zh, /声音只在这台电脑上识别/); assert.match(here.en, /on this computer only/);
  assert.match(away.zh, /每段话会发到你填的识别服务地址/); assert.doesNotMatch(away.zh, /只在这台电脑/);
  assert.match(away.en, /sent to the recognition address you entered/); assert.doesNotMatch(away.en, /on this computer/);
  const early = dialog('call_early_think', true, { voiceEngine: 'compatible' });
  assert.match(early.zh, /只在用本机自带识别时起作用/); assert.match(early.en, /only with built-in recognition/);
});

/** The control window's settings page as it is written, in one language. */
async function settingsPage(language: 'zh-CN' | 'en'): Promise<string> {
  const built = await build({ stdin: { contents: "export { renderControls } from './src/settings/layout'; export { setUiLanguage } from './shared/foundation/ui-language';", resolveDir: ROOT, loader: 'ts' },
    bundle: true, write: false, platform: 'node', format: 'cjs', loader: { '.css': 'empty', '.svg': 'text', '.png': 'empty' }, logLevel: 'silent' });
  const module = { exports: {} as { renderControls(app: { innerHTML: string }): void; setUiLanguage(language: string): void } };
  new Function('module', 'exports', 'require', built.outputFiles[0]!.text)(module, module.exports, createRequire(import.meta.url));
  module.exports.setUiLanguage(language);
  const app = { innerHTML: '' };
  module.exports.renderControls(app);
  return app.innerHTML;
}

test('voice input: what you say while she answers is sent too, the settings page and the README say so (r33-continuous-voice.test.ts plays it)', async () => {
  const zh = await settingsPage('zh-CN'), en = await settingsPage('en');
  for (const [where, text] of [['settings', zh], ['README', await readFile(path.join(ROOT, 'README.md'), 'utf8')]] as const) {
    assert.doesNotMatch(text, /回复期间识别到的文字会保留在输入框|当前正在回复时，识别文字先留在输入框|在空闲时发送/, where);
    assert.doesNotMatch(text, /[Dd]uring a reply, (?:it|transcribed text) stays in the input box/, where);
    assert.match(text, /她回答时你接着说的，会并进这次回答/, where);
  }
  assert.match(zh, /录音会发到你填的识别服务地址，应用不保存/);
  assert.doesNotMatch(en, /reply, it stays in the input box|sent when idle/);
  assert.equal(en.match(/What you go on to say while she answers/g)?.length, 2);
});

test('deleting the screenshots at once: the English dialog does not teach an English sentence that does nothing', () => {
  const { zh, en } = dialog('delete_shots_on_share_off', true);
  const deletes = (words: string) => { const looks = new LookTurns(); let no = 0; looks.onNo = () => { no++; }; looks.decide({ text: words }, { screen: true, camera: false, scope: 's' }); return no; };
  assert.equal(deletes(/说「([^」]+)」/.exec(zh)![1]!), 1, 'the words the Chinese dialog gives work');
  for (const [, said] of en.matchAll(/“([^”]+)”/g)) assert.equal(deletes(said!), 1, said);
  assert.match(en, /telling her not to look \(she understands this in Chinese only\)/);
});

test('Drama 3\'s monthly limit: the reply being read is finished, and every place that names the limit says so', async () => {
  const budget = new FishBudget({ directory: () => 'C:/not-written', now: () => new Date('2026-12-10T10:00:00Z'), read: () => { throw Object.assign(new Error('no file'), { code: 'ENOENT' }); }, write: async () => {} });
  const cap = 1, over = Math.ceil(1_000_000 / fishUsdPerMillionBytes(new Date('2026-12-10T10:00:00Z')));
  budget.charge(over, cap, 'reply-1')!.settle();
  assert.equal(budget.usedUp(cap), true);
  assert.equal(budget.admit(cap, 'reply-1'), true, 'its next sentence still goes to Drama 3');
  assert.equal(budget.admit(cap, 'reply-2'), false);
  const ZH = /正在念的这条会念完，所以可能比上限多一点/, EN = /the reply being read is finished, so it may go a little over the limit/i;
  const provider = dialog('voice_provider', 'fish');
  assert.match(provider.zh, ZH); assert.match(provider.en, EN);
  const view = drama3View({ ...DEFAULT_SETTINGS, tts: { ...DEFAULT_SETTINGS.tts!, fishMonthlyCapUsd: 10 } }, { month: '2026-12', bytes: 0, spentMicroUsd: 0 }, new Date('2026-12-10T10:00:00Z'));
  const limit = () => monthlyLimitConfirmation(0, 10, view, new Date('2026-12-10T10:00:00Z')).detail + drama3LimitLine(view);
  assert.equal(limit().match(new RegExp(ZH, 'g'))?.length, 2);
  setUiLanguage('en');
  try { assert.equal(limit().match(new RegExp(EN, 'gi'))?.length, 2); assert.match(uiCopy(FISH_CAP_HINT), EN); } finally { setUiLanguage('zh-CN'); }
  assert.match(FISH_CAP_HINT, ZH);
  assert.match(AGENT_SETTINGS.find(spec => spec.id === 'drama3_monthly_limit')!.description, ZH);
  const start = await readFile(path.join(ROOT, 'START-HERE.md'), 'utf8');
  assert.match(start, ZH); assert.match(start, EN);
  assert.doesNotMatch(start, /这个月额度用完，她会自动改用系统声音|switches to the system voice/, 'since I-288 it is her own instrument voice');
});

test('pose sensing: the picture stays here, and every place says that what it recognised is told to her (someone beside you, too)', async () => {
  assert.match(twoPeopleNote(), /还有一个人/); assert.match(twoPeopleNote('en'), /one more person/); // what goes out with your next message
  const ZH = /画面(?:和坐标)?只在(?:这台|你的)电脑上算，不保存、不上传；认出来的结果会用一句话告诉她.*比如你挥手了、旁边还有别人；她问你时你点头或摇头，会当成你的回答发出去.*体验记录/;
  const EN = /not saved and not uploaded; what was recognised is told to her in one sentence.*someone else is beside you.*experience log/;
  const perception = createAppTools({} as never).find(tool => tool.name === 'set_perception')!;
  const confirm = () => perception.confirmation!({ kind: 'camera_pose', enabled: true, purposes: [] }).detail;
  const card = SENSE_CARDS.find(one => one.id === 'sense_camera')!.choices.find(one => one.value === 'pose')!.detail;
  const question = () => posePromptText({ phase: 'not-installed', prompt: true, downloadBytes: 170_000_000, installedBytes: 0, progress: null, route: null, level: null, componentVersion: 1, notice: '' });
  const places = { panel: CAMERA_POSE_HINT, question: question(), confirm: confirm(), card, handbook: CAPABILITIES.find(entry => entry.id === 'camera_pose')!.description };
  for (const [where, text] of Object.entries(places)) { assert.match(text, ZH, where); assert.match(text, /画面里有几个人/, where); }
  setUiLanguage('en');
  try { for (const [where, text] of Object.entries({ panel: uiCopy(CAMERA_POSE_HINT), question: question(), confirm: confirm(), card: uiCopy(card) })) assert.match(text, EN, where); } finally { setUiLanguage('zh-CN'); }
});

test('the title of what is playing is read exactly when a switch that says so shows on: 和她一起听 with words, or 和她一起看; both sides say it', async () => {
  const wired = new Function('playingTitlesOn', 'audioReading', 'media', `return (${wiringOption('listenTogether', 'titles')});`) as (on: unknown, view: unknown, media: unknown) => () => boolean;
  for (let bits = 0; bits < 16; bits++) {
    const [music, movie, screen, dance] = [1, 2, 4, 8].map(bit => (bits & bit) !== 0) as [boolean, boolean, boolean, boolean];
    const view = { sources: { 'system-audio': { capture: { phase: 'ready' }, music: { intent: music }, movie: { intent: movie } } } } as never;
    const listen = listenSwitchStatus({ view, systemDance: dance, danceActive: dance }), shown = !/^关着|^只听得到节奏/.test(listen) || watchTogetherLook({ screen, view }).on;
    let reads = 0; const service = new NowPlayingService({ listening: wired(playingTitlesOn, { getView: () => view }, { state: { screenSharing: screen } }), read: async () => { reads++; return null; } });
    await service.poll(); await service.poll();
    assert.equal(reads, shown ? 2 : 0, `music ${music}, dialogue ${movie}, screen ${screen}, rhythm ${dance}: "${listen}"`);
  }
  const sides = { listen: LISTEN_PLAYING_NOTE, watch: SCREEN_LOOK_HINT };
  for (const [side, text] of Object.entries(sides)) {
    assert.match(text, /正在播放/, side);
    assert.match(text, /「和她一起听」（听得到歌词和对白时）和「和她一起看」有一个开着就会读；只听得到节奏时不读，两个都关掉就不再读/, side);
    assert.doesNotMatch(text, /关掉开关就不再读/, side);
  }
  for (const text of [WATCH_TOGETHER_TOOLTIPS.off, watchLine({ ...watchTogetherLook({ screen: false, view: null }), why: null, broughtScreen: false } as never, false)]) assert.match(text, /正在播放的标题/);
  setUiLanguage('en');
  try {
    for (const [side, text] of Object.entries(sides)) assert.match(uiCopy(text), /while either Listen with her \(with lyrics and dialogue\) or Watch with her is on; not while only the rhythm is heard, and no longer once both are off/, side);
    assert.match(uiCopy(WATCH_TOGETHER_TOOLTIPS.off), /title of what is playing/);
  } finally { setUiLanguage('zh-CN'); }
});

test('the mood adjuster still reads the last few chat lines when something like a head pat happens: both switches say so', async () => {
  let clock = 1_000_000, timers: { at: number; run: () => void }[] = []; const prompts: string[] = [], five = (O: number) => ({ D: 0, O, E: 0, N: 0, C: 0, A: 0, B: 0, M: 0 });
  const judge = new MoodJudgeHost({ ask: async prompt => { prompts.push(prompt); return '{}'; }, store: { enabled: true, today: () => 0, noteCall: () => 1 },
    now: () => ({ characterId: 'gene', persona: '', personality: { playful: 1, close: 1, comfortable: 1, cautious: 1 }, values: five(50), baseline: five(50), sensitivity: five(1), label: '平静', fatigue: '清醒', doing: '', at: clock }) as never,
    quiet: () => null, busy: () => false, apply: () => {}, developerMode: () => false, clock: () => clock, skipMessages: () => true, recentChat: () => '用户：我今天有点累',
    timers: { set: (run, ms) => { const timer = { at: clock + ms, run }; timers.push(timer); return timer; }, clear: handle => { timers = timers.filter(timer => timer !== handle); } } });
  judge.userText('m1', '我今天有点累'); // left alone: the new way of reacting reads it
  assert.equal(timers.length, 0);
  judge.noteMood({ characterId: 'gene', type: 'rua', id: 'p1', session: 's', effectiveMs: 400, applied: five(2) } as never);
  for (let step = 0; step < 60; step++) { clock += 10_000; for (const due of timers.filter(timer => timer.at <= clock)) { timers = timers.filter(timer => timer !== due); due.run(); } await Promise.resolve(); }
  judge.dispose();
  assert.equal(prompts.length, 1); assert.match(prompts[0]!, /最近聊过】用户：我今天有点累/, 'the premise');
  const reacting = dialog('new_reactions', true), mood = dialog('mood_judge', true);
  for (const text of [reacting.zh, REACTIONS_HINT, AGENT_SETTINGS.find(item => item.id === 'new_reactions')!.description]) {
    assert.match(text, /不再单独看你的每条消息；摸头、喂食这类事发生时，它还会带上最近几句聊天/); assert.doesNotMatch(text, /不再重复看/);
  }
  for (const text of [mood.zh, MOOD_JUDGE_HINT]) assert.match(text, /会带上最近几句聊天；不发图片/);
  setUiLanguage('en');
  try {
    for (const text of [reacting.en, uiCopy(REACTIONS_HINT)]) assert.match(text, /when something like a pat or a snack happens, it still takes the last few chat lines along/);
    for (const text of [mood.en, uiCopy(MOOD_JUDGE_HINT)]) assert.match(text, /The last few chat lines go along/);
  } finally { setUiLanguage('zh-CN'); }
});

test('the numbers in the money sentences are the numbers the program uses', () => {
  const mood = dialog('mood_judge', true), reacting = dialog('new_reactions', true), fish = dialog('voice_provider', 'fish'), look = dialog('self_look', true);
  const catalog = (id: string) => AGENT_SETTINGS.find(item => item.id === id)!.description;
  for (const text of [mood.zh, catalog('mood_judge')]) assert.equal(Number(/每天最多 (\d+) 次/.exec(text)?.[1]), MOOD_JUDGE_KNOBS.callsPerDayMax);
  for (const text of [reacting.zh, catalog('new_reactions')]) assert.equal(Number(/每天最多 (\d+) 次/.exec(text)?.[1]), REACTION_KNOBS.callsPerDayMax);
  assert.equal(Number(/at most (\d+) a day/.exec(mood.en)?.[1]), MOOD_JUDGE_KNOBS.callsPerDayMax);
  assert.equal(Number(/once a line and (\d+) times a day/.exec(reacting.en)?.[1]), REACTION_KNOBS.callsPerDayMax);
  assert.match(catalog('mood_judge'), /默认开；/, 'on by default since 2026-11-07 (electron/mood/mood-judge/store.ts)');
  const prices = [fishUsdPerMillionBytes(new Date('2026-11-29T00:00:00Z')), FISH_LIST_USD_PER_MILLION_BYTES];
  for (const [text, pattern] of [[fish.zh, /约 (\d+) 美元，之后约 (\d+) 美元/], [FISH_VOICE_INTRO, /约 (\d+) 美元，之后约 (\d+) 美元/], [fish.en, /\$(\d+)[^$]*\$(\d+)/]] as const) assert.deepEqual(pattern.exec(text)?.slice(1).map(Number), prices);
  assert.equal(Number(/留 (\d+) 分钟/.exec(look.zh)?.[1]) * 60_000, SELF_LOOK_KNOBS.lineTtlMs);
  assert.match(look.zh, /大约每分钟一次/); assert.equal(SELF_LOOK_KNOBS.tickMs, 60_000);
});

test('the limit dialog says "already spent" by the exact amount, like the host that stops her, not by the rounded one', () => {
  const at = new Date('2026-12-10T10:00:00Z'), settings = { ...DEFAULT_SETTINGS, tts: { ...DEFAULT_SETTINGS.tts!, fishMonthlyCapUsd: 5 } };
  for (const [spentMicroUsd, reached] of [[995_000, false], [996_000, false], [999_999, false], [1_000_000, true], [1_004_000, true]] as const) {
    const budget = { month: '2026-12', bytes: 1, spentMicroUsd }, detail = monthlyLimitConfirmation(5, 1, drama3View(settings, budget, at), at).detail;
    assert.equal(detail.includes('本月已经花到 1 美元以上'), reached, String(spentMicroUsd)); assert.equal(fishBudgetExhausted(budget, 1, at), reached);
  }
});
