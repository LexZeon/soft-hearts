// What she is told while something still hurts: as shipped not one byte moves, and the wordings that wait for the user's choice put the
// user's ease first and still say that she is hurt (docs/claude/2026-12-23-hurt-reassure.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { HURT_PLAIN, HURT_WORDINGS, hurtWordingAsked, hurtWords, type HurtWording } from '../electron/mood/hurt-words';
import { moodNumbersText } from '../electron/mood/mood-numbers-text';
import { applyMoodEvent, createMoodState, DEFAULT_MOOD_PARAMETERS, getMoodSnapshot } from '../shared/foundation/mood';
import { setHurtFeelings } from '../shared/foundation/mood-hurt';

const cross = { kind: 'cross', depth: 50, minutes: 0, coaxed: 0, cause: '被嫌烦' } as const, sad = { ...cross, kind: 'sad', minutes: 20, coaxed: 1 } as const;
const NEW = ['ease', 'care', 'brief'] as const;
const withEnv = <T>(value: string | undefined, run: () => T): T => {
  const before = process.env.SOFT_HEARTS_HURT_WORDS;
  if (value === undefined) delete process.env.SOFT_HEARTS_HURT_WORDS; else process.env.SOFT_HEARTS_HURT_WORDS = value;
  try { return run(); } finally { if (before === undefined) delete process.env.SOFT_HEARTS_HURT_WORDS; else process.env.SOFT_HEARTS_HURT_WORDS = before; }
};

test('as shipped: when the user is unsure she puts them at ease first (the wording the user chose)', () => withEnv(undefined, () => {
  const tail = '。怎么表现按你的性格；用户没底时，先让用户安心，再说你的';
  assert.equal(hurtWords(cross), '刚才的事让你不高兴（缘由见最近原因），还没哄好' + tail);
  assert.equal(hurtWords(sad), '前一阵的事让你难过（缘由见最近原因），用户哄过你，心里的这一下在慢慢过去' + tail);
}));

test('`now` asks for exactly what she read before there was a choice', () => withEnv('now', () => {
  const tail = '。这是你心里的感受，怎么表现按你的性格，不用硬装没事，也不用故意为难用户；该听的、该答的照样认真';
  assert.equal(hurtWords(cross), '刚才的事让你不高兴（缘由见最近原因），还没哄好' + tail);
  assert.equal(hurtWords(sad), '前一阵的事让你难过（缘由见最近原因），用户哄过你，心里的这一下在慢慢过去' + tail);
}));

test('the switch: one wording, answers kept to the point, both; anything unknown is as shipped', () => {
  const asked = (value: string) => { const { wording, plain } = hurtWordingAsked({ SOFT_HEARTS_HURT_WORDS: value }, 'now'); return `${wording} ${plain}`; };
  assert.deepEqual(['', 'now', 'off', 'EASE', 'ease', 'care', 'brief', 'plain', 'brief+plain'].map(asked),
    ['now false', 'now false', 'now false', 'now false', 'ease false', 'care false', 'brief false', 'now true', 'brief true']);
});

test('once a wording is chosen as the default, an empty or mistyped switch keeps the chosen one, and today\'s can still be asked for', () => {
  const asked = (value: string | undefined, shipped: string) => { const { wording, plain } = hurtWordingAsked({ SOFT_HEARTS_HURT_WORDS: value }, shipped); return `${wording} ${plain}`; };
  for (const value of [undefined, '', 'breif']) { assert.equal(asked(value, 'brief'), 'brief false'); assert.equal(asked(value, 'brief+plain'), 'brief true'); }
  assert.equal(asked('now', 'brief+plain'), 'now false');
});

test('every new wording says she is hurt, puts the user\'s ease before her own, and forbids nothing', () => {
  const easeFirst: Record<Exclude<HurtWording, 'now'>, [string, string]> = { ease: ['准话', '再轻轻说你的'], care: ['先稳住', '自己的那点'], brief: ['先让用户安心', '再说你的'] };
  for (const wording of NEW) for (const hurt of [cross, sad]) {
    const text = hurtWords(hurt, { wording, plain: false }), [ease, own] = easeFirst[wording];
    assert.match(text, hurt === cross ? /让你不高兴.*还没哄好/u : /让你难过.*哄过你/u, wording);
    assert.ok(text.indexOf(ease) > 0 && text.indexOf(ease) < text.indexOf(own), `${wording}: ${text}`);
    assert.match(text, /按你的性格/u, 'how it shows is still the card\'s');
    assert.doesNotMatch(HURT_WORDINGS[wording] + HURT_PLAIN, /不要|不能|不许|不准|不用|禁止|别(?!的)/u);
  }
  assert.ok(HURT_WORDINGS.brief.length < HURT_WORDINGS.now.length);
});

test('from her mood to the words: nothing at her usual, whichever wording is asked for; hurt, each reads differently', () => {
  setHurtFeelings(true);
  try {
    const T0 = 1_800_000_000_000, p = DEFAULT_MOOD_PARAMETERS;
    const calm = createMoodState(T0, p);
    const hurt = applyMoodEvent(applyMoodEvent(calm, { type: 'chat', id: 'm', reason: '收到用户聊天' }, T0 + 1000, p),
      { type: 'appraisal', id: 'appraisal-m', responseTo: 'm', context: 'offense', delta: { C: 4, O: -3 }, reason: '被嫌烦' }, T0 + 2000, p);
    const read = (state: typeof calm, value: string) => withEnv(value, () => moodNumbersText(getMoodSnapshot(state, T0 + 3000, p), '', ''));
    const all = ['now', ...NEW, 'plain', 'brief+plain'];
    assert.equal(new Set(all.map(value => read(calm, value))).size, 1);
    assert.equal(new Set(all.map(value => read(hurt, value))).size, all.length);
  } finally { setHurtFeelings(false); }
});
