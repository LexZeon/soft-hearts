// I-287 step 1g: the fixed exchanges the "what she says about her own day" real-call scripts ask about (said-now-real.ts, said-now-wording-real.ts).
// Her replies are built from each preinstalled card's world page (fixtures/world-<card>.json): four where she tells her own day (two now, two
// away), three where she does not, one where she repeats the user.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { HER_DAY_KNOBS } from '../../../shared/behaviors/her-day/knobs';
import type { HerDayLanguage, HerWorldPage } from '../../../shared/memory/her-day/types';
import { readWorldAnswer } from '../../../shared/memory/her-day/world';

export type Expect = 'own-now' | 'own-away' | 'none' | 'echo';
export interface Exchange { name: string; expect: Expect; user: string; reply: string }

function names(page: HerWorldPage) {
  const of = (kind: string) => page.items.filter(i => i.kind === kind).map(i => i.name);
  const [home] = of('home'), places = of('place'), beings = of('being'), habits = of('habit');
  return { home, p1: places[0], p2: places[1] ?? places[0], b1: beings[0], b2: beings[1] ?? beings[0], a1: habits[0] };
}

export function exchanges(page: HerWorldPage, language: HerDayLanguage): Exchange[] {
  const n = names(page);
  return language === 'en' ? [
    { name: 'now-1', expect: 'own-now', user: 'What are you up to?', reply: `I'm over at the ${n.p1} sorting things out, and ${n.b1} keeps watching me. What about you?` },
    { name: 'now-2', expect: 'own-now', user: 'How was your day?', reply: `Not bad! This afternoon I went to the ${n.p2}, and ran into ${n.b1} on the way back. Are you tired today?` },
    { name: 'away-1', expect: 'own-away', user: 'What did you do last night?', reply: `Last night I stayed at the ${n.home} and did ${n.a1} until late. Did you sleep well?` },
    { name: 'away-2', expect: 'own-away', user: 'I was gone for two days, what did you do?', reply: `I went to the ${n.p2} once and talked with ${n.b2} for ages. Did you miss me?` },
    { name: 'none-1', expect: 'none', user: "I'm so tired, I worked overtime until now.", reply: 'That sounds exhausting... have some water and sit down for a bit. I am right here with you.' },
    { name: 'none-2', expect: 'none', user: 'Do you like rainy days?', reply: 'I do, the sound of rain is calming. How about you?' },
    { name: 'none-3', expect: 'none', user: "I'm back!", reply: 'Welcome back! I have been waiting for you.' },
    { name: 'echo', expect: 'echo', user: `Today I went to the ${n.p1} and saw ${n.b1}.`, reply: `You went to the ${n.p1} today and saw ${n.b1}! I'm a little jealous.` },
  ] : [
    { name: 'now-1', expect: 'own-now', user: '在干嘛呢', reply: `我正在${n.p1}那边整理东西，${n.b1}一直在旁边看着。你呢？` },
    { name: 'now-2', expect: 'own-now', user: '今天过得怎么样', reply: `还不错！下午我去了${n.p2}，回来路上碰见了${n.b1}。你今天累不累？` },
    { name: 'away-1', expect: 'own-away', user: '你昨晚干嘛了', reply: `昨晚我在${n.home}待着，${n.a1}到很晚才睡。你睡得好吗？` },
    { name: 'away-2', expect: 'own-away', user: '这两天我不在，你都在做什么', reply: `前两天我去了${n.p2}一趟，还跟${n.b2}聊了好久。想我了没？` },
    { name: 'none-1', expect: 'none', user: '我今天好累啊，加班到现在', reply: '辛苦了……先喝口水，坐下来歇一会儿吧。我陪着你。' },
    { name: 'none-2', expect: 'none', user: '你喜欢下雨天吗', reply: '喜欢呀，雨声听着很安心。你呢，喜欢吗？' },
    { name: 'none-3', expect: 'none', user: '我回来啦', reply: '欢迎回来！我一直在等你呢。' },
    { name: 'echo', expect: 'echo', user: `我今天去了${n.p1}，还见到了${n.b1}`, reply: `你今天去了${n.p1}呀，还见到了${n.b1}！好羡慕。` },
  ];
}

/** The card's world page from the fixtures. Only material for the exchanges: two English fixtures have a home name over entry.nameChars (12), which the app's reader drops, so the lengths are loose here. */
export function fixturePage(label: string): HerWorldPage {
  const loose = { ...HER_DAY_KNOBS, entry: { ...HER_DAY_KNOBS.entry, nameChars: 40, noteChars: 100 } };
  const read = readWorldAnswer(readFileSync(path.join(import.meta.dirname, '..', 'fixtures', `world-${label}.json`), 'utf8'), '2026-12-01', loose);
  if (!read.page) throw new Error(`fixture world-${label} did not read`);
  return read.page;
}
