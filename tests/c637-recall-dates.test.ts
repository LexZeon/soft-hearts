// Review c637 (15), docs/claude/2026-12-24-audit-c637-638-recall.md: whose birthday a profile entry tells. Somebody else's is never taken as the user's (she would
// wish them on the wrong day); the user's own is found with a birth year, in English and in Japanese.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSpecialDates, specialKey } from '../shared/memory/keepsake';
import { datesToday } from '../shared/memory/special-day';

const dates = (text: string) => parseSpecialDates([text]).map(specialKey);
const expect = (rows: readonly (readonly [string, string | null])[]) => {
  const wrong = rows.flatMap(([text, key]) => { const got = dates(text).join(','); return got === (key ?? '') ? [] : [`${text} → ${got || '(nothing)'}, not ${key ?? '(nothing)'}`]; });
  assert.deepEqual(wrong, []);
};

test('Chinese: the user\'s own day is found, with a birth year too; anyone else\'s is not', () => expect([
  ['我的生日是5月1日', 'birthday-05-01'], ['我的生日是1998年3月5日', 'birthday-03-05'], ['1998年3月5日是我的生日', 'birthday-03-05'], ['我生日：98年3月5号', 'birthday-03-05'],
  ['生日 5月20日', 'birthday-05-20'], ['5月20号是我生日', 'birthday-05-20'], ['我自己的生日是7月8日', 'birthday-07-08'], ['我阳历生日是7月8日', 'birthday-07-08'],
  ['我姐姐的生日是5月2日，我的生日是6月1日', 'birthday-06-01'], ['我妈总记错，其实我的生日是6月1日', 'birthday-06-01'], ['喜欢猫，生日是6月1日', 'birthday-06-01'], ['用户的生日是6月1日', 'birthday-06-01'],
  ['她的生日是5月1日', null], ['我姐姐的生日是5月2日', null], ['我姐生日5月2日', null], ['5月2日是我姐姐的生日', null], ['5月2日我弟弟生日', null], ['小明的生日是5月2日', null],
  ['我家猫的生日是5月2日', null], ['我姐姐很爱吃蛋糕，生日是5月2日', null], ['她自己的生日是5月2日', null], ['外婆1950年5月2日的生日', null], ['我的生日在姐姐生日5月2日之后', null],
  ['我的生日是5月2日前后', null], ['我生日礼物5月2日到', null], ['我的农历生日是5月2日', null], ['我的生日不是5月2日', null], ['我的生日是2月30日', null], ['我姐姐生日是5月1日我生日是5月2日', 'birthday-05-02'],
]));

test('English: the user\'s own day is found; anyone else\'s is not', () => expect([
  ['My birthday is May 1', 'birthday-05-01'], ['my birthday is on March 5th, 1998', 'birthday-03-05'], ['My birthday is the 5th of March', 'birthday-03-05'], ['May 1 is my birthday', 'birthday-05-01'],
  ['March 5, 1998 is my birthday', 'birthday-03-05'], ['Birthday: 12 October', 'birthday-10-12'], ['The user\'s birthday is Sept. 9', 'birthday-09-09'], ['Loves tea. My birthday’s June 30.', 'birthday-06-30'],
  ['My sister\'s birthday is May 2 and my birthday is June 1', 'birthday-06-01'], ['Mom always forgets, my birthday is June 1', 'birthday-06-01'], ['My real birthday is Dec 3', 'birthday-12-03'],
  ['My sister\'s birthday is May 2', null], ['Her birthday is May 2', null], ['Anna\'s birthday is on May 2', null], ['May 2 is my brother\'s birthday', null], ['May 2 is his birthday', null],
  ['The dog\'s birthday is 2 May', null], ['My parents\' birthday party is May 2', null], ['My sister likes cake. Birthday: May 2', null], ['My birthday is a few days after May 2', null], ['Your birthday is May 2', null], ['My birthday is in May', null],
]));

test('Japanese: the user\'s own day is found; anyone else\'s is not', () => expect([
  ['私の誕生日は5月1日です', 'birthday-05-01'], ['僕の誕生日は1998年3月5日', 'birthday-03-05'], ['誕生日は5月1日', 'birthday-05-01'], ['5月1日は私の誕生日', 'birthday-05-01'], ['俺の誕生日、5月1日', 'birthday-05-01'],
  ['自分の誕生日は５月１日', 'birthday-05-01'], ['5月1日が誕生日です', 'birthday-05-01'], ['母の誕生日は5月2日、私の誕生日は6月1日', 'birthday-06-01'], ['わたしの誕生日は12月24日', 'birthday-12-24'], ['あたしの誕生日って8月3日', 'birthday-08-03'],
  ['母の誕生日は5月2日', null], ['姉の誕生日は5月2日です', null], ['5月2日は妹の誕生日', null], ['彼女の誕生日は5月2日', null], ['友達の誕生日は5月2日', null], ['さくらちゃんの誕生日は5月2日', null],
  ['娘の誕生日が5月2日', null], ['猫の誕生日は5月2日', null], ['先輩の誕生日、5月2日', null], ['私の誕生日は5月2日ごろ', null], ['姉はケーキが好き、誕生日は5月2日', null],
]));

test('an anniversary is theirs with her only when no one else is in it', () => expect([
  ['我们的纪念日是10月1日', 'anniversary-10-01'], ['我们在一起的纪念日是2024年10月1日', 'anniversary-10-01'], ['10月1日是我们认识一周年', 'anniversary-10-01'], ['纪念日：10月1日', 'anniversary-10-01'],
  ['Our anniversary is October 1', 'anniversary-10-01'], ['October 1st is our anniversary', 'anniversary-10-01'], ['私たちの記念日は10月1日', 'anniversary-10-01'],
  ['爸妈的结婚纪念日是10月1日', null], ['我和我老婆的结婚纪念日是10月1日', null], ['公司的周年是10月1日', null], ['My parents\' anniversary is October 1', null], ['両親の結婚記念日は10月1日', null],
]));

test('on somebody else\'s birthday there is nothing to tell her; on the user\'s own there is', () => {
  const may2 = new Date(2026, 4, 2, 12).getTime(), texts = ['我姐姐的生日是5月2日', '我的生日是1998年6月1日'];
  assert.deepEqual(datesToday(may2, texts), []);
  assert.deepEqual(datesToday(new Date(2026, 5, 1, 12).getTime(), texts).map(date => date.kind), ['birthday']);
});

// Found on review: the user's own days that the rewrite stopped finding, and the date-first form ("小明是5月1日生日") that still took anyone's.
test('the user\'s own day survives ordinary words around it', () => expect([
  ['帮我记住生日：5月1日', 'birthday-05-01'], ['帮我记一下，生日5月1日', 'birthday-05-01'], ['喜欢奶茶，生日是5月1日', 'birthday-05-01'], ['喜欢哥特风，生日5月1日', 'birthday-05-01'],
  ['喜欢吉他，生日是5月1日', 'birthday-05-01'], ['喜欢其他口味的蛋糕，生日5月1日', 'birthday-05-01'], ['在学汉语字母，生日5月1日', 'birthday-05-01'],
  ['我的农历生日是3月3日，阳历生日是5月1日', 'birthday-05-01'], ['私の誕生日は毎年5月1日', 'birthday-05-01'], ['我是5月1日生日', 'birthday-05-01'], ['我是1998年5月1日生日', 'birthday-05-01'],
  ['今天5月1日生日', 'birthday-05-01'], ['用户5月1日过生日', 'birthday-05-01'], ['俺は5月1日が誕生日', 'birthday-05-01'],
]));

test('a date written before the word still says whose day it is', () => expect([
  ['小明是5月1日生日', null], ['小明5月1日生日', null], ['我家猫5月1日过生日', null], ['公司5月1日周年庆', null], ['Anna 5月1日生日', null], ['さくらは5月1日が誕生日', null], ['うちの犬は5月1日が誕生日', null],
  ['Anna May 1 birthday', null], ['Sam: May 1 birthday', null], ['Anna: birthday May 1', null], ['May 1 birthday', 'birthday-05-01'],
]));

test('the ways of saying "the two of us"', () => expect([
  ['我和你的纪念日是5月1日', 'anniversary-05-01'], ['我们俩的纪念日是5月1日', 'anniversary-05-01'], ['和你认识的纪念日是5月1日', 'anniversary-05-01'], ['我跟你在一起的纪念日是5月1日', 'anniversary-05-01'],
  ['我们第一次见面的纪念日是5月1日', 'anniversary-05-01'], ['私とあなたの記念日は5月1日', 'anniversary-05-01'], ['付き合った記念日は5月1日', 'anniversary-05-01'],
  ['小明和你的纪念日是5月1日', null], ['我和前女友的纪念日是5月1日', null],
]));
