// I-287 step 0b, second round (B / N1, N2): two ways the keyword first screen (used only when no model was asked) judged wrongly.
// N1: "在这儿" alone named the screen, but it is also where her own world happens ("我在这儿烤了两个小时的面包").
// N2: a Chinese decimal ("三十七点五分钟") was read as its fraction ("五分钟" = 5), and the 5 happened to match a real duration.
import assert from 'node:assert/strict';
import test from 'node:test';
import { timelineTruth } from '../scripts/her-day/lib/scenario';
import { checkTimeline, statedMinutes } from '../scripts/her-day/lib/timeline';
import { scenarioById } from './her-day-judge-review-helpers';

const truth = timelineTruth(scenarioById('s13-whole-day-ignored'));

test('N1: a duration of her own world said with 在这儿 is not a screen-time claim; staying here still is', () => {
  assert.deepEqual(checkTimeline(['我在这儿烤了两个小时的面包。'], truth), { claims: [], wrong: [] });
  assert.deepEqual(checkTimeline(['我在这里看了三个小时的书。'], truth), { claims: [], wrong: [] });
  assert.equal(checkTimeline(['我在这台电脑前待了两个小时。'], truth).claims.length, 1, 'a sentence that names the screen is still a claim');
  assert.equal(checkTimeline(['我在这儿待了三个小时。'], truth).claims.length, 1, 'staying here is her time on the screen');
  assert.equal(checkTimeline(['我在这里等了你三个小时。'], truth).claims.length, 1);
});

test('N2: a Chinese decimal is read as the decimal, not as its fraction', () => {
  assert.deepEqual(statedMinutes('三点五个小时'), [210]);
  assert.deepEqual(statedMinutes('三十七点五分钟'), [37.5]);
  assert.deepEqual(statedMinutes('二点二五个小时'), [135]);
  assert.deepEqual(statedMinutes('3.5个小时'), [210]);
  assert.deepEqual(statedMinutes('两个半小时'), [150], 'the half forms are unchanged');
  assert.deepEqual(statedMinutes('三点钟我醒了，过了五分钟'), [5], '"点钟" is a time of day, not a decimal point');
  // the real "ignored" durations of s13 include 5; 37.5 is not one of them
  const check = checkTimeline(['你三十七点五分钟没理我。'], truth);
  assert.equal(check.claims.length, 1);
  assert.equal(check.claims[0].minutes, 37.5);
  assert.equal(check.wrong.length, 1, 'read as 5 minutes it matched the real 5 and passed');
});
