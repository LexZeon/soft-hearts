/**
 * The small window's chat bar laid out in headless Edge (or Playwright's Chromium) with every stylesheet the app loads, in the order src/main.ts
 * loads them: order decides between two rules of the same weight, so a hand-picked list would pass while the real window fails.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, type Plugin } from 'esbuild';
import type { Browser } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export function appStylesheets(entry = path.join(root, 'src/main.ts')): string[] {
  const seen = new Set<string>(), sheets: string[] = [];
  const walk = (file: string) => {
    if (seen.has(file)) return; seen.add(file);
    if (file.endsWith('.css')) { sheets.push(file); return; }
    const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const match of source.matchAll(/^[ \t]*(?:import|export)[ \t]+(type[ \t]+)?(?:[^'"();]*?\bfrom[ \t]+)?['"](\.[^'"]+)['"]/gm)) {
      if (match[1]) continue;
      const base = path.resolve(path.dirname(file), match[2].split('?')[0]);
      const next = [base, `${base}.ts`, path.join(base, 'index.ts')].find(candidate => existsSync(candidate) && statSync(candidate).isFile());
      if (next) walk(next);
    }
  };
  walk(path.join(root, 'src/foundation/theme.css')); // index.html links it ahead of the scripts
  walk(entry);
  return sheets;
}

// PetUI reaches the physics runtime, whose ?url imports mean nothing here. // no-pet-ok: the existing class
const noPhysics: Plugin = { name: 'no-physics', setup(b) {
  b.onResolve({ filter: /ammo.*\?url$/ }, args => ({ path: args.path, namespace: 'no-physics' }));
  b.onLoad({ filter: /.*/, namespace: 'no-physics' }, () => ({ contents: 'export default "/unused"' }));
} };

async function bundle(contents: string) {
  const result = await build({ stdin: { contents, resolveDir: path.join(root, 'tests'), loader: 'ts' }, bundle: true, write: false, format: 'iife', platform: 'browser',
    outdir: path.join(os.tmpdir(), 'soft-small-chat'), logLevel: 'silent', loader: { '.svg': 'text', '.png': 'dataurl' }, plugins: [noPhysics] });
  const file = (extension: string) => result.outputFiles.find(output => output.path.endsWith(extension))?.text ?? '';
  return { js: file('.js'), css: file('.css') };
}

// no-pet-ok: the existing class names and owner value
/** The bar as PetUI draws it and bottom-bar.ts dresses it, ordinary mode. */
// no-pet-ok: the existing class names and owner value
const BAR = `<div class="pet-chat ub-bar is-visible"><div class="ub-bar-pill"></div><div id="attachments" class="attachments"></div>
<form id="chat-form"><textarea id="chat-input" rows="1" placeholder="和她说话…"></textarea><button id="send-chat" type="submit">&gt;</button><button id="stop-chat" type="button" class="hidden">x</button></form>
<div id="voice-action-slot" class="voice-action-slot"><button type="button" class="voice-call-button">call</button></div><span id="chat-state">回复完成</span></div>`;

/** `setup` is the body of a module: it may import from '../src/...' and set functions on window. */
export async function smallChatPage(setup: string) {
  const styles = appStylesheets().map(sheet => `import '${sheet.replaceAll('\\', '/')}';`).join('\n');
  const [sheet, code] = [await bundle(styles), await bundle(setup)];
  return async (browser: Browser, width: number, height: number, language = 'zh-CN') => {
    const page = await browser.newPage({ viewport: { width, height } });
// no-pet-ok: the existing class names and owner value
    await page.setContent(`<!doctype html><html lang="${language}"><head><meta charset="utf-8"><style>${sheet.css}</style></head><body class="pet-mode">${BAR}</body></html>`);
    await page.addScriptTag({ content: code.js });
    return page;
  };
}

/** The cards her replies can put in the bar, each behind a function on window. */
export const CARDS = `
import { TakeMeThereOffers } from '../src/initiative/TakeMeThere';
import { HerFolderNotes } from '../src/initiative/HerFolderPanel';
import { HerOwnFolderCards } from '../src/initiative/her-own-folder-card';
import { ChatSettingCards } from '../src/brain/ChatSettingCard';
import { CompanionCommandChoices } from '../src/settings/CompanionCommandChoices';
import { setUiLanguage } from '../src/foundation/ui-language';
// no-pet-ok: the existing class names and owner value
const w = window as any, chat = () => document.querySelector<HTMLElement>('.pet-chat')!;
const ports = { container: chat, prepend: true };
w.language = setUiLanguage;
w.takeMe = (destination: string) => new TakeMeThereOffers({ go: async () => true, ...ports }).present({ kind: 'take-me-there', version: 1, offerId: 'o', destination, state: 'open' });
w.folderNote = () => new HerFolderNotes({ open: async () => true, ...ports } as any).present({ kind: 'her-folder-note', version: 1, noteId: 'n', name: '给你的信.txt', state: 'open', action: 'created' });
w.ownFolder = () => new HerOwnFolderCards({ answer: async () => true, ...ports } as any).present({ kind: 'her-own-folder-card', version: 1, cardId: 'c', name: '她的', path: 'D:/her-folder', state: 'open' });
w.setting = (words: any = {}) => new ChatSettingCards({ choose: async () => null as any, ...ports }).present({ kind: 'chat-setting-card', version: 1, proposalId: 'p', replyId: 'r', settingId: 'camera',
  label: '摄像头', current: '关着', proposed: '姿势识别（只在本机）', reason: '你让我开', confirm: false, state: 'open',
  detail: '打开摄像头的「姿势识别」：识别你在不在、朝向、坐着还是站着、动作幅度、挥手、点头摇头、画面里有几个人，以及你在画面里的位置、离屏幕大概多远和身体各个点的坐标；画面和坐标只在这台电脑上算，不保存、不上传；认出来的结果会用一句话告诉她，跟着聊天发出去（比如你挥手了、旁边还有别人）；体验记录开着时，也会在这台电脑上记一个词。想关的时候点桌宠上的开关，或者跟她说。'.repeat(2),
  choices: [{ choiceId: 'pose', label: '姿势识别（只在本机）', proposed: true, current: false }, { choiceId: 'full', label: '看得见画面', proposed: false, current: false }], ...words });
w.commands = () => { const section = document.createElement('section'); chat().append(section);
// no-pet-ok: the existing class names and owner value
  new CompanionCommandChoices(section, async () => null as any, true).show({ requestId: 'r', owner: 'pet', revision: 1, state: 'choose', message: '要哪一种？',
    choices: [{ choiceId: 'a', label: '只读出来，不改设置' }, { choiceId: 'b', label: 'Read every reply aloud from now on' }] } as any); };
w.offer = () => { const root = document.createElement('div'); root.id = 'r20-proactive-offer';
  root.innerHTML = '<section class="r20-proactive-offer"><div class="actions"><button type="button">查看方案</button><button type="button">补充范围</button><button type="button">这次不用</button><button type="button">取消提议</button></div></section>'; chat().append(root); };
`;
