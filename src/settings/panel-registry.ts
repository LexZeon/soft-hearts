// I-264 part B: the control window's structure, as data. A page of the sidebar and a section on it are entries here and nothing else:
// the sidebar, the section strip, the home page's search and the compatibility with the old page and leaf ids all read this one list.
// English for every title and hint: shared/foundation/ui-copy.panel.en.ts. How to add one: docs/ui/adding-to-the-panel.md. The old tree (control-navigation-state.ts) stays as the address book that the take-me-there
// places, the internal channel's open_control_page, the smoke scripts and the tests use; every old leaf resolves to exactly one entry below.
import { EDITION, editionHas, type Edition, type LackableFeature } from '../../shared/foundation/edition.mjs';
import keywordTable from './panel-keywords.json';
import { CONTROL_NAVIGATION, isNavigationGroup, type ControlNavigationLeaf, type ControlNavigationNode, type ControlPage } from './control-navigation-state';

export type PanelPageId = 'home' | 'her' | 'chat-memory' | 'voice-senses' | 'more';

export interface PanelPage {
  readonly id: PanelPageId;
  /** Chinese source; shown through uiText. */
  readonly title: string;
  /** One line under the page's name on the home page. */
  readonly hint: string;
  /** A glyph name from src/foundation/icons.ts. */
  readonly glyph: string;
  readonly order: number;
}

export interface PanelSection {
  readonly id: string;
  readonly page: PanelPageId;
  /** Chinese source; shown through uiText. */
  readonly title: string;
  readonly order: number;
  /** The page of the old layout (a `tab-<id>` panel) the markup of this section lives in. */
  readonly tab: ControlPage;
  /** Element ids shown when this section is opened; everything else in that panel is put away. Empty with `whole`. */
  readonly show: readonly string[];
  /** Element ids that count as this section for the old leaf ids (take-me-there, the internal channel, tests). Defaults to `show`. */
  readonly owns?: readonly string[];
  /** Show the whole old panel (the chat and the task page are not made of sections). */
  readonly whole?: boolean;
  /** The id of the button that unfolds what this section is about (the button says whether it is unfolded): opening the section from this window unfolds it, leaving folds it. */
  readonly unfolds?: string;
  /** Extra words that find it in the search (either language). */
  readonly keywords?: readonly string[];
  /** The edition may lack the feature (shared/foundation/edition-features.mjs). */
  readonly needs?: LackableFeature;
  /** Left out of the strip while every element of `show` is hidden by its own panel (the moving memory, the developer sections). */
  readonly hideWhenEmpty?: boolean;
}

export const PANEL_PAGES: readonly PanelPage[] = Object.freeze([
  { id: 'home', title: '首页', hint: '想改什么，直接对 Claude 说', glyph: 'spark', order: 0 },
  { id: 'her', title: '她', hint: '角色、模型、动作、表情、心情', glyph: 'heart', order: 10 },
  { id: 'chat-memory', title: '聊天与记忆', hint: '对话、称呼、记忆和你们的小东西', glyph: 'chat', order: 20 },
  { id: 'voice-senses', title: '声音与感知', hint: '朗读、听你说话、麦克风屏幕摄像头', glyph: 'eye', order: 30 },
  { id: 'more', title: '更多', hint: 'Claude 任务、内部通道、语言、数据和备份', glyph: 'sliders', order: 40 },
]);

const section = (id: string, page: PanelPageId, order: number, title: string, tab: ControlPage, show: readonly string[], more: Partial<PanelSection> = {}): PanelSection =>
  ({ id, page, order, title, tab, show, keywords: (keywordTable as Record<string, string[]>)[id], ...more });

/** The single list of sections. Order is per page; ties keep the order written. */
export const PANEL_SECTIONS: readonly PanelSection[] = Object.freeze([
  // 首页: the Claude assistant, opened from the box at the top of the home page.
  section('assistant', 'home', 10, 'Claude 助手', 'assistant', [], { whole: true, owns: ['assistant-input'], needs: 'assistant' }),

  // 她
  section('her-characters', 'her', 10, '角色', 'characters', ['character-page'], { owns: ['character-wall', 'character-add'] }),
  section('her-card', 'her', 20, '人设与心情模板', 'characters', ['character-cards']),
  section('her-model', 'her', 30, '模型与动作', 'appearance', ['appearance-model-section', 'motion-library'], { owns: ['import-model', 'use-bundled-model', 'appearance-motion', 'motion-library'] }),
  // I-024 这个模型能做什么 (mounted after the character cards): its own section since 12-06; the one-section view had put it away for good.
  section('her-checkup', 'her', 35, '这个模型能做什么', 'characters', ['model-capabilities']),
  section('her-camera', 'her', 40, '镜头与物理', 'appearance', ['camera-section', 'model-physics-controls'], { owns: ['camera-edit', 'camera-section', 'frame-full', 'physics-hair-enabled', 'physics-chest-enabled', 'physics-quality', 'model-physics-controls'] }),
  // 「软软的」 (2026-12-01): the soft layer, 「碰了才软」 (moved from 还在试用的功能) and 待着时头动得多少 (moved from 镜头与物理): all about how she gives and moves.
  section('her-soft', 'her', 45, '软软的', 'appearance', ['soft-layer-setting', 'soft-touch-gate', 'head-rhythm-setting'], { owns: ['soft-layer-setting', 'soft-layer-enabled', 'soft-touch-gate', 'channel-gate-touch-soft', 'head-rhythm-setting'] }),
  section('her-emoji', 'her', 50, '表情与贴纸', 'appearance', ['single-emoji-controls']),
  section('her-natural', 'her', 60, '自然表现', 'appearance', ['appearance-natural'], { owns: ['follow-mouse', 'smile-eyes-on-return', 'easy-stand', 'ground-shadow', 'breath', 'pet-fps', 'appearance-natural'] }), // no-pet-ok: the old element id of the frame-rate control
  section('her-mood', 'her', 70, '心情与反应', 'characters', ['mood-started-over', 'character-response-controls', 'blush-calibration', 'reaction-dispositions']),
  section('her-reactions', 'her', 80, '新的反应方式', 'privacy', ['reactions']),
  section('her-mood-judge', 'her', 90, '心情调整员', 'privacy', ['mood-judge']),

  // 聊天与记忆
  section('chat-now', 'chat-memory', 10, '当前对话', 'chat', [], { whole: true, owns: ['messages', 'new-chat', 'chat-input', 'attach-screen', 'attach-camera'] }),
  section('chat-profile', 'chat-memory', 20, '画像与称呼', 'chat', [], { whole: true, owns: ['user-profile-toggle'], unfolds: 'user-profile-toggle' }),
  section('chat-model', 'chat-memory', 30, '聊天模型', 'providers', ['agent-key', 'providers-connection'], { owns: ['provider-model', 'providers-connection'] }),
  section('memory', 'chat-memory', 40, '记忆', 'memory', ['memory-panel'], { owns: ['memory-query', 'memory-list', 'memory-detail', 'memory-parameters'] }),
  section('her-folder', 'chat-memory', 50, '她的文件夹', 'memory', ['her-folder']),
  section('her-own-time', 'chat-memory', 60, '她自己的时间', 'memory', ['her-own-time']),
  // I-287 她的一天: left out of the strip, the search and the sidebar while the host says the page is not for this build (the panel hides itself: src/memory/HerDayPanel.ts).
  section('her-day', 'chat-memory', 65, '她的一天', 'memory', ['her-day'], { hideWhenEmpty: true }),
  section('moving-memory', 'chat-memory', 70, '最打动她的一件事', 'memory', ['moving-memory'], { hideWhenEmpty: true }),
  section('our-things', 'chat-memory', 80, '我们的小东西', 'memory', ['our-things']),
  section('people-things', 'chat-memory', 90, '你生活里的人和事', 'memory', ['people-things']),

  // 声音与感知
  section('voice-out', 'voice-senses', 10, '朗读与试听', 'providers', ['providers-voice', 'emotional-voice'], { owns: ['providers-voice', 'system-voice-options', 'emotional-voice', 'speech-beats-switch'] }),
  section('her-voice', 'voice-senses', 20, '她的声音', 'characters', ['character-voice-controls']),
  section('voice-in', 'voice-senses', 30, '语音输入', 'providers', ['providers-asr'], { owns: ['providers-asr', 'local-asr', 'voiceprint'] }),
  section('senses', 'voice-senses', 40, '麦克风、屏幕和摄像头', 'privacy', ['privacy-card', 'privacy-sharing'], { owns: ['runtime-voice', 'runtime-screen', 'delete-shots-on-share-off', 'runtime-camera', 'privacy-sharing'] }),
  section('face-check', 'voice-senses', 50, '认出是不是你', 'privacy', ['face-check']),
  section('pose-sensing', 'voice-senses', 60, '姿态与视线感知', 'privacy', ['pose-sensing']),
  section('user-activity', 'voice-senses', 70, '知道你是不是在忙', 'privacy', ['user-activity']),
  section('window-places', 'voice-senses', 75, '知道你别的程序的窗口在哪', 'privacy', ['window-places']),
  section('feed-recognition', 'voice-senses', 80, '喂食认图', 'privacy', ['feed-recognition']),
  section('proactive', 'voice-senses', 90, '她主动找你说话', 'privacy', ['proactive-talk-section'], { owns: ['proactive-talk-section'] }),

  // 更多
  section('agent', 'more', 10, 'Claude 任务', 'agent', [], { whole: true, owns: ['codex-task-switch', 'codex-task-list', 'codex-task-form', 'codex-task-consent', 'codex-task-progress', 'codex-task-approvals'], needs: 'tasks' }),
  section('agent-channel', 'more', 20, 'Claude 内部通道', 'privacy', ['agent-channel']),
  section('experimental', 'more', 30, '还在试用的功能', 'privacy', ['channel-gates', 'voice-keep'], { owns: ['channel-gates', 'voice-keep'] }),
  section('language', 'more', 40, '语言与外观', 'privacy', ['interface-language', 'theme-setting'], { owns: ['interface-language', 'theme-setting'] }),
  section('companion-window', 'more', 50, '桌宠窗口', 'privacy', ['privacy-window']),
  section('region', 'more', 60, '所在地区', 'privacy', ['crisis-region-section']),
  section('journal', 'more', 70, '体验记录', 'privacy', ['experience-journal']),
  section('data', 'more', 80, '数据、备份与退出', 'privacy', ['privacy-data', 'about'], { owns: ['privacy-data'] }),
  section('developer', 'more', 90, '开发者入口', 'privacy', ['privacy-developer']),
]);


const edition = (): Edition => EDITION;
export const sectionAvailable = (entry: PanelSection, forEdition: Edition = edition()): boolean => !entry.needs || editionHas(entry.needs, forEdition);
export const pageById = (id: PanelPageId): PanelPage => PANEL_PAGES.find(page => page.id === id)!;
export const sectionById = (id: string): PanelSection | undefined => PANEL_SECTIONS.find(entry => entry.id === id);
export const ownedIds = (entry: PanelSection): readonly string[] => entry.owns ?? entry.show;

/** The sections of one page in order, without those this edition lacks. */
export function sectionsOf(page: PanelPageId, forEdition: Edition = edition()): readonly PanelSection[] {
  return PANEL_SECTIONS.filter(entry => entry.page === page && sectionAvailable(entry, forEdition)).map((entry, index) => ({ entry, index }))
    .sort((a, b) => a.entry.order - b.entry.order || a.index - b.index).map(item => item.entry);
}

/** The old leaves of the tree, flat. */
export function legacyLeaves(nodes: readonly ControlNavigationNode[] = CONTROL_NAVIGATION): readonly ControlNavigationLeaf[] {
  return nodes.flatMap(node => isNavigationGroup(node) ? legacyLeaves(node.children) : [node]);
}

/** Which section an old (page, target) pair opens. A target nobody lists falls back to the first section of that old page, so an unknown address still lands somewhere. */
export function sectionForLocation(tab: ControlPage, target: string, forEdition: Edition = edition()): PanelSection | undefined {
  const here = PANEL_SECTIONS.filter(entry => entry.tab === tab && sectionAvailable(entry, forEdition));
  return here.find(entry => ownedIds(entry).includes(target)) ?? here.find(entry => entry.show.includes(target))
    ?? (target.startsWith('early-') ? here.find(entry => entry.show.includes('channel-gates')) : undefined); // one row of 「实验功能」 (early-ids.ts)
}

/** The compatibility map, written out: every old leaf id, and where it opens now. */
export function legacyMap(forEdition: Edition = edition()): readonly { leafId: string; tab: ControlPage; target: string; sectionId: string | null; page: PanelPageId | null }[] {
  return legacyLeaves().map(leaf => {
    const entry = sectionForLocation(leaf.page, leaf.target, forEdition);
    return { leafId: leaf.id, tab: leaf.page, target: leaf.target, sectionId: entry?.id ?? null, page: entry?.page ?? null };
  });
}

/** An old top-level page id (what `navigate('agent')` and the old take-me-there places say) and the section it opens now. */
export function sectionForLegacyPage(tab: ControlPage, forEdition: Edition = edition()): PanelSection | undefined {
  const first = legacyLeaves().find(leaf => leaf.page === tab);
  return first ? sectionForLocation(tab, first.target, forEdition) : undefined;
}
