// no-pet-ok-file: the small window's class names carry the old word
/** docs/claude/2026-12-26-trial-fixes.md item 2: a tall setting card in the small window keeps its buttons in sight; only its words scroll. */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { testBrowser } from './helpers/test-browser';
import { CARDS, smallChatPage } from './helpers/small-chat-page';
import { ChatSettingProposals } from '../electron/brain/chat-settings';
import { AGENT_SETTINGS } from '../shared/safety';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { setUiLanguage } from '../shared/foundation/ui-language';

const browser = await testBrowser({ scrollbars: true });
after(() => browser?.close());
const skip = browser ? false : 'neither Edge nor Playwright Chromium could start on this machine';

const open = browser ? await smallChatPage(CARDS) : null;

async function on(width: number, height: number, language: string, run: string, check: (page: Page) => Promise<void>) {
  const page = await open!(browser!, width, height, language);
  try { await page.evaluate(`window.language(${JSON.stringify(language)}); ${run}`); await check(page); } finally { await page.close(); }
}

/** Every button of the card is in front at its own middle: in sight, and a click reaches it. */
const REACHED = () => [...document.querySelectorAll('.chat-setting-card button')].map(button => {
  const box = button.getBoundingClientRect(), at = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
  return !!at && (at === button || button.contains(at));
});
for (const [width, height, scrolls] of [[500, 700, false], [400, 560, false], [300, 420, true], [200, 280, true]] as const) {
  test(`${width}x${height}: a tall setting card shows all its buttons without scrolling; its words ${scrolls ? 'scroll' : 'are all in sight'}`, { skip }, async () => {
    await on(width, height, 'zh-CN', 'window.setting()', async page => {
      assert.deepEqual(await page.evaluate(REACHED), [true, true, true]);
      const seen = await page.evaluate(() => { const words = document.querySelector('.chat-setting-card__words'), card = document.querySelector('.chat-setting-card')!;
        return { words: !!words && words.scrollHeight > words.clientHeight && getComputedStyle(words).overflowY === 'auto', card: card.scrollHeight <= card.clientHeight + 1, top: card.getBoundingClientRect().top >= 0 }; });
      assert.deepEqual(seen, { words: scrolls, card: true, top: true });
    });
  });
}

// The walk of c2749 (docs/claude/2026-12-27-walk-c2749-fixes.md): at 200 x 200 only half the title and the buttons were seen; what it is now and what it would be were not.
const CALL = {
  'zh-CN': { label: '和她通话（麦克风一直听）', current: '没在通话', proposed: '开始通话（麦克风一直听）', detail: '通话时麦克风一直开着在听（不用按 T），你说完她就接。朗读用百炼或 Drama 3 时，通话会让朗读次数变多（会计费）。'.repeat(3) },
  en: { label: 'Call with her (the microphone keeps listening)', current: 'Not in a call', proposed: 'Start the call (the microphone keeps listening)', detail: 'During a call the microphone is on and listening all the time. With Bailian or Drama 3 a call means more reading, which is charged. '.repeat(4) },
} as const;
for (const [width, height] of [[200, 200], [320, 240], [200, 280], [260, 320], [400, 560]] as const) for (const language of ['zh-CN', 'en'] as const) {
  test(`${width}x${height} ${language}: 「现在 → 建议」 is whole at first sight, with the buttons and the input line, nothing under 12 px`, { skip }, async () => {
    const card = { ...CALL[language], choices: [{ choiceId: 'on', label: CALL[language].proposed, proposed: true, current: false }] };
    await on(width, height, language, `document.body.insertAdjacentHTML('afterbegin', '<div class="pet-toolbar is-visible"><button>x</button></div>'); window.setting(${JSON.stringify(card)})`, async page => {
      assert.deepEqual(await page.evaluate(REACHED), [true, true]);
      const seen = await page.evaluate(() => {
        const part = document.querySelector('.chat-setting-card__change')!, line = part.getBoundingClientRect(), list = document.querySelector<HTMLElement>('.chat-setting-card__words')!, words = list.getBoundingClientRect();
        const corners = [[line.left + 2, line.top + 2], [line.right - 14, line.top + 2], [line.left + 2, line.bottom - 2]].map(([x, y]) => document.elementFromPoint(x!, y!) === part);
        const input = document.querySelector('#chat-input')!, box = input.getBoundingClientRect();
        return { whole: line.top >= Math.max(0, words.top - 0.5) && line.bottom <= words.bottom + 0.5, corners, more: list.scrollHeight <= list.clientHeight + 1 || list.offsetWidth > list.clientWidth, input: document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === input,
          small: [...document.querySelectorAll('.chat-setting-card :is(p, button)')].filter(item => parseFloat(getComputedStyle(item).fontSize) < 12).length };
      });
      assert.deepEqual(seen, { whole: true, corners: [true, true, true], more: true, input: true, small: 0 });
    });
  });
}

/** Every card the catalog makes with a choice of settings, each value asked for once, with up to four of its choices on it (an outside review of the walk's fix, 5: the model's). */
function realCards(language: 'zh-CN' | 'en'): { where: string; card: unknown }[] {
  setUiLanguage(language);
  const cards: { where: string; card: unknown }[] = [];
  for (const spec of AGENT_SETTINGS) for (const { value } of spec.kind === 'number' || spec.chat === false || ['never', 'read'].includes(spec.tier as string) ? [] : spec.choices) {
    const others = spec.kind === 'number' ? [] : spec.choices.map(choice => choice.value).filter(other => other !== value), settings = structuredClone(DEFAULT_SETTINGS);
    if (spec.id === 'chat_model' && value === '') settings.provider.model = 'follow-default';
    const host = new ChatSettingProposals({ settings: () => settings, send: () => {} });
    host.connect(async () => ({ ok: true, result: {} }) as never, { extras: () => ({}) as never });
    const card = host.offer(host.beginTurn('设置').ticket, 1, 'reply', JSON.stringify({ id: spec.id, value, choices: [value, ...others].slice(0, 4) }));
    if (card) cards.push({ where: `${spec.id}=${String(value)}`, card });
  }
  setUiLanguage('zh-CN');
  return cards;
}
for (const [width, height] of [[200, 200], [200, 280], [260, 320], [200, 330], [320, 240]] as const) for (const language of ['zh-CN', 'en'] as const) {
  test(`${width}x${height} ${language}: every real card, four choices too, shows 「现在 → 建议」 whole at first sight; every button is there or a scroll away`, { skip }, async () => {
    const cards = realCards(language);
    assert.ok(cards.length > 60 && cards.some(item => item.where === 'chat_model='));
    await on(width, height, language, '', async page => {
      const wrong: string[] = [];
      for (const { where, card } of cards) {
        await page.evaluate(`document.querySelectorAll('.chat-setting-card').forEach(card => card.remove()); window.setting(${JSON.stringify(card)})`);
        const seen = await page.evaluate(() => {
          const line = document.querySelector('.chat-setting-card__change')!.getBoundingClientRect(), words = document.querySelector('.chat-setting-card__words')!.getBoundingClientRect(), actions = document.querySelector<HTMLElement>('.chat-setting-card__actions')!;
          const whole = line.top >= Math.max(0, words.top - 0.5) && line.bottom <= words.bottom + 0.5, scrolls = actions.scrollHeight > actions.clientHeight + 1;
          // The first is the suggested one: in sight as it is; the others may take a scroll.
          const reached = [...actions.querySelectorAll('button')].map((button, i) => { if (i) button.scrollIntoView({ block: 'nearest' }); const box = button.getBoundingClientRect(), hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2); return !!hit && button.contains(hit); });
          return { whole, inside: document.querySelector('.chat-setting-card')!.getBoundingClientRect().top >= 0, suggested: reached[0]!, bar: !scrolls || actions.offsetWidth > actions.clientWidth, reached: !reached.includes(false) };
        });
        if (Object.values(seen).includes(false)) wrong.push(`${where} ${JSON.stringify(seen)}`);
      }
      assert.deepEqual(wrong, []);
    });
  });
}
