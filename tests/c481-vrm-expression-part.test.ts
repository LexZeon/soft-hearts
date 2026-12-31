// C-481: the rule the VRM custom-expression step uses to try part-specific aliases first (brow_sad before sad). It reads
// the part words the alias table itself uses: brow/brw, 眉/まゆ; eye/lid, 目/眼; mouth/mth, 口/嘴; cheek, 頬.
import test from 'node:test';
import assert from 'node:assert/strict';
import { expressionPartOfName } from '../shared/foundation/universal-skeleton';

test('C-481: a name that says which face part it moves', () => {
  // The table's Japanese, Chinese and English names, also with the case, spaces, "_" and "-" variants it normalizes.
  for (const name of ['眉上げ', '眉上', 'まゆ上', 'brow_sad', 'Fcl_BRW_Sorrow', 'browinnerup']) assert.equal(expressionPartOfName(name), 'brow', name);
  for (const name of ['半目', 'じと目', 'fcl_eye_joy', 'eye_smile', 'happy-eyes', 'eyeblinkleft', '閉じ目']) assert.equal(expressionPartOfName(name), 'eye', name);
  for (const name of ['口すぼめ', '口角上げ', '嘴角上扬', 'fcl_mth_fun', 'mouth_pucker', 'Mouth Smile']) assert.equal(expressionPartOfName(name), 'mouth', name);
  for (const name of ['頬照り', '頬染め', 'cheek_blush', 'CHEEKBLUSH']) assert.equal(expressionPartOfName(name), 'cheek', name);
});

test('C-481: a generic name names no part (it is tried after the part-specific ones, never skipped)', () => {
  for (const name of ['sad', '困る', '悲しい', '笑い', 'にこにこ', '上', 'half_closed', 'blush', 'shy', '', '   '])
    assert.equal(expressionPartOfName(name), null, name);
});
