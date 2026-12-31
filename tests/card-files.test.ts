// DeepSeek review c638 items 9, 10, 12 and 13: what goes on around a card file in the control window. Made-up cards and temporary folders; no dialog, no voice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { MODEL_PREVIEW_LIMITS, cardExportFileName, importCardAfterCost, readModelPreview, type PaidImportQuestion } from '../electron/cards/card-files';
import { validateAvatarPng } from '../electron/cards/character-avatars';
import { IMPORTED_VOICE_COST, voiceCostLine } from '../shared/voice';
import { characterTools } from '../electron/safety/agent-channel/tools/characters';
import { fileVoiceCost } from '../src/cards/character-page-text';
import { defaultCharacterMoodTemplate } from '../shared/cards/character-cards';
import { setUiLanguage } from '../shared/foundation/ui-language';

const AT = new Date(Date.UTC(2026, 11, 24));
const card = (voice?: unknown, bom = '') => bom + JSON.stringify({ format: 'soft-hearts-character-card', version: 2, card: { name: '小满', description: '', personality: '', scenario: '', greeting: '', examples: '', systemPrompt: '', mood: defaultCharacterMoodTemplate(), ...(voice ? { voice } : {}) } });

test('importing a card with a paid voice asks first, in the channel\'s own words; 取消 imports nothing', async () => {
  for (const [voice, provider] of [[{ provider: 'fish', voiceId: 'madeupvoice1' }, 'fish'], [{ provider: 'bailian', voiceId: 'longanhuan_v3.1' }, 'bailian']] as const) for (const bom of ['', '\uFEFF']) {
    const asked: PaidImportQuestion[] = [], imported: string[] = [], text = card(voice, bom);
    const run = async (value: string) => { imported.push(value); return 'done'; };
    assert.equal(await importCardAfterCost(text, AT, async question => { asked.push(question); return question.cancelId; }, run), null);
    assert.deepEqual(imported, [], 'stopped: nothing came in');
    assert.equal(await importCardAfterCost(text, AT, async question => { asked.push(question); return 1; }, run), 'done');
    assert.deepEqual(imported, [text]);
    assert.equal(asked[0]!.message, '小满'); assert.equal(asked[0]!.detail, `${IMPORTED_VOICE_COST}\n\n${voiceCostLine(provider, AT)}`);
    assert.equal(asked[0]!.defaultId, 0, 'Enter does not agree to it');
  }
});

test('a card with a free voice, no voice, or that is no card at all is not held up', async () => {
  for (const text of [card(), card({ provider: 'system', voiceId: 'Made-up Voice' }), card({ provider: 'instrument', voiceId: '' }), 'not a card'])
    assert.equal(await importCardAfterCost(text, AT, async () => assert.fail('no question'), async value => value), text);
});

test('one set of words: the channel\'s import dialog, the control window\'s, and the update tile', () => {
  const tool = characterTools({ bridge: {}, platform: 'win32', now: () => AT } as never).find(item => item.name === 'import_character_card')!;
  assert.ok((tool.confirmation as (facts: unknown) => { detail: string })({ name: 'a.json', directory: 'C:/x', size: 1 }).detail.includes(IMPORTED_VOICE_COST));
  assert.equal(fileVoiceCost({ provider: 'fish', voiceId: 'x' } as never, AT.getTime()), voiceCostLine('fish', AT));
  assert.equal(fileVoiceCost({ provider: 'system', voiceId: 'x' } as never, AT.getTime()), '');
  setUiLanguage('en');
  try { for (const provider of ['fish', 'bailian'] as const) for (const at of [AT.getTime(), Date.UTC(2026, 10, 1)]) assert.doesNotMatch(fileVoiceCost({ provider, voiceId: 'x' } as never, at), /\p{Script=Han}/u); }
  finally { setUiLanguage('zh-CN'); }
});

test('the name an exported card is offered under is one Windows can write', () => {
  assert.equal(cardExportFileName('小满'), '小满.json');
  assert.equal(cardExportFileName('Gene (English)'), 'Gene (English).json');
  assert.equal(cardExportFileName('a/b:c?'), 'a_b_c_.json');
  for (const name of ['CON', 'nul', 'Com1', 'LPT¹', 'aux.v2', 'CON .v2']) assert.equal(cardExportFileName(name), `_${name}.json`);
  assert.equal(cardExportFileName('console'), 'console.json');
  assert.equal(cardExportFileName('小\u202E满\n '), '小满.json');
  assert.equal(cardExportFileName('..小满. .'), '小满.json');
  for (const name of ['...', ' ', '\u200B']) assert.equal(cardExportFileName(name), '角色卡.json');
  const long = cardExportFileName('😀'.repeat(120)); assert.equal([...long].length, 75); assert.doesNotMatch(long, /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/u, 'no half character');
});

function chunk(type: string, data: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]), out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4); return out;
}
const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
function png(width: number, height: number, extra: Buffer[] = [], rows = deflateSync(Buffer.alloc(width > 600 ? 1 : (width * 4 + 1) * height))): Buffer {
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 6;
  return Buffer.concat([SIGNATURE, chunk('IHDR', header), ...extra, chunk('IDAT', rows), chunk('IEND', Buffer.alloc(0))]);
}
test('an avatar has to be a whole PNG: cut, damaged or without image data it is refused; what a browser writes beside the picture is fine', () => {
  const good = png(8, 8, [chunk('sRGB', Buffer.of(0)), chunk('iCCP', Buffer.from('p\0\0x')), chunk('tEXt', Buffer.from('a\0b'))]);
  assert.deepEqual(validateAvatarPng(good), { width: 8, height: 8 });
  const flipped = Buffer.from(png(8, 8)); flipped[flipped.length - 20]! ^= 0xff;
  const header = Buffer.alloc(13); header.writeUInt32BE(8, 0); header.writeUInt32BE(8, 4);
  for (const [what, bytes] of [['cut', png(8, 8).subarray(0, -14)], ['one byte wrong', flipped], ['no image data', Buffer.concat([SIGNATURE, chunk('IHDR', header), chunk('IEND', Buffer.alloc(0))])],
    ['a header of another length', Buffer.concat([SIGNATURE, chunk('IHDR', Buffer.concat([header, Buffer.of(0)])), png(8, 8).subarray(33)])], ['a length past the end', Buffer.concat([png(8, 8).subarray(0, 33), Buffer.from([0xff, 0xff, 0xff, 0xff, 0x49, 0x44, 0x41, 0x54, 0, 0, 0, 0])])]] as const)
    assert.throws(() => validateAvatarPng(bytes), /不完整/, what);
});

test('a model folder\'s own picture: read whole; a link, a picture that claims to be enormous or is no picture is left alone', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'soft-model-preview-'));
  try {
    const at = (name: string) => path.join(folder, name);
    await writeFile(at('preview.png'), png(32, 32)); assert.deepEqual(await readModelPreview(at('preview.png')), await readFile(at('preview.png')));
    await writeFile(at('huge.png'), png(7_000, 7_000)); assert.equal(await readModelPreview(at('huge.png')), null);
    await writeFile(at('long.png'), png(MODEL_PREVIEW_LIMITS.side + 1, 1)); assert.equal(await readModelPreview(at('long.png')), null);
    await writeFile(at('text.png'), 'not a picture, only named like one'); assert.equal(await readModelPreview(at('text.png')), null);
    await writeFile(at('big.png'), Buffer.concat([png(8, 8), Buffer.alloc(4_100_000)])); assert.equal(await readModelPreview(at('big.png')), null);
    assert.equal(await readModelPreview(folder), null); assert.equal(await readModelPreview(at('gone.png')), null);
    let linked = false;
    try { await symlink(at('preview.png'), at('link.png'), 'file'); linked = true; } catch { /* Windows without the right to make links: nothing to follow either */ }
    if (linked) assert.equal(await readModelPreview(at('link.png')), null);
  } finally { await rm(folder, { recursive: true, force: true }); }
});
