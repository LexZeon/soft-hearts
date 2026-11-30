import test from 'node:test';
import assert from 'node:assert/strict';
import type { ProviderConfig } from '../shared/foundation/settings';
import { chatModelTakesPictures, claudeModelSupportsVision, codexCatalogSupportsVision, VisionProviderSupport } from '../electron/senses/vision-support';
import { SLOT_AGENTS } from '../shared/foundation/edition.mjs';
import { parseModels } from '../shared/foundation/edition-features.mjs';
import { skipUnlessClaudeCode } from './helpers/edition-skips';

const catalog = (models: unknown[]) => JSON.stringify({ models });
const model = (slug: string, modalities: string[] = ['text', 'image']) => ({ slug, input_modalities: modalities });

test('Codex image support comes only from the selected model exact catalog metadata', () => {
  const raw = catalog([model('vision'), model('text-only', ['text'])]);
  assert.equal(codexCatalogSupportsVision(raw, 'vision'), true);
  assert.equal(codexCatalogSupportsVision(raw, ' vision '), true);
  assert.equal(codexCatalogSupportsVision(raw, 'text-only'), false);
  assert.equal(codexCatalogSupportsVision(raw, 'Vision'), false);
  assert.equal(codexCatalogSupportsVision(raw, 'unlisted-image-model'), false);
});

test('blank Codex model fails closed unless every possible catalog candidate confirms image input', () => {
  assert.equal(codexCatalogSupportsVision(catalog([model('one'), model('two')]), ''), true);
  assert.equal(codexCatalogSupportsVision(catalog([model('one'), model('two', ['text'])]), ''), false);
  assert.equal(codexCatalogSupportsVision(catalog([model('one'), { slug: 'missing' }]), ''), false);
  assert.equal(codexCatalogSupportsVision(catalog([]), ''), false);
});

test('malformed, missing and ambiguous selected-model capability metadata never grants image access', () => {
  for (const raw of ['', '{broken', 'null', '[]', '{}', '{"models":{}}',
    catalog([null]), catalog([{ slug: 'vision' }]), catalog([{ slug: 'vision', input_modalities: 'image' }]),
    catalog([{ slug: 'vision', input_modalities: [] }]), catalog([model('vision'), model('vision', ['text'])])])
    assert.equal(codexCatalogSupportsVision(raw, 'vision'), false);
});

test('an unrecognized Claude model name stays unverified until an ordinary host image request succeeds', async () => {
  const support = new VisionProviderSupport(), signal = new AbortController().signal;
  const provider: ProviderConfig = { kind: 'claude', baseUrl: 'http://127.0.0.1:1/v1', model: 'my-claude-vision' }; // I-222: a Claude-looking name it cannot read (a non-Claude name now runs on Opus)
  assert.equal(await support.supports(provider, signal), false);
  support.noteImageSuccess(provider);
  assert.equal(await support.supports(provider, signal), true);
});

test('successful image evidence is isolated by stored connection and exact model', async () => {
  const support = new VisionProviderSupport(), signal = new AbortController().signal;
  const provider: ProviderConfig = { kind: 'claude', baseUrl: 'http://127.0.0.1:1/v1', model: 'audited-claude' };
  support.noteImageSuccess(provider);
  for (const next of [{ ...provider, baseUrl: 'http://127.0.0.1:2/v1' }, { ...provider, model: 'other-claude' }])
    assert.equal(await support.supports(next, signal), false);
  assert.equal(await new VisionProviderSupport().supports(provider, signal), false);
});

test('aborted capability checks cannot reuse even verified evidence or launch a Codex subprocess', async () => {
  const support = new VisionProviderSupport();
  const provider: ProviderConfig = { kind: 'claude', baseUrl: 'http://127.0.0.1:1/v1', model: 'audited-claude' };
  support.noteImageSuccess(provider); const controller = new AbortController(); controller.abort();
  await assert.rejects(support.supports(provider, controller.signal), { name: 'AbortError' });
  await assert.rejects(support.supports({ ...provider, model: 'haiku' }, controller.signal), { name: 'AbortError' });
});

test('Claude image support follows the model name: Claude Code aliases and Claude model ids, unknown names fail closed', { skip: skipUnlessClaudeCode('chat') }, async () => {
  const support = new VisionProviderSupport(), signal = new AbortController().signal;
  const claude = (model: string): ProviderConfig => ({ kind: 'claude', baseUrl: 'http://127.0.0.1:11434/v1', model });
  for (const model of ['', 'haiku', 'sonnet', 'opus', 'opus[1m]', 'claude-sonnet-5-5', 'us.anthropic.claude-haiku-5-5'])
    assert.equal(await support.supports(claude(model), signal), true, model);
  // I-222: a name that is not a Claude model never reaches --model; her chat runs on Opus, which takes pictures. So does the follow choice.
  for (const model of ['gpt-5', 'llava', 'my-model', 'haiku-ish', 'follow-default'])
    assert.equal(await support.supports(claude(model), signal), true, model);
  for (const model of ['claude', 'my-claude', 'not-a-claude-id'])
    assert.equal(await support.supports(claude(model), signal), false, model);
});

// I-246 shared pieces, item 5: the edition file's model table says which model names take pictures (agents.<id>.models.pictures).
test('pictures by the edition file\'s model table: the Claude edition answers as before, another agent only for the names it lists', { skip: skipUnlessClaudeCode('chat') }, () => {
  const names = ['', 'opus', 'Sonnet', 'haiku', 'opus[1m]', 'default', 'follow-default', 'claude-opus-5', 'gpt-5', 'claude', 'my-claude', 'mumi-large'];
  for (const model of names) assert.equal(chatModelTakesPictures(model), claudeModelSupportsVision(model) || model.toLowerCase() === 'sonnet', model);
  assert.deepEqual([...SLOT_AGENTS.chat.models.pictures], ['opus', 'sonnet', 'haiku']);
  for (const listed of SLOT_AGENTS.chat.models.pictures) assert.ok(claudeModelSupportsVision(listed), `${listed}: the table takes nothing the old rule did not`);
  const mumi = { id: 'mumi-direct', models: parseModels({ chat: 'mumi-large', chatLabel: 'Mumi Large', small: 'mumi-small', picture: 'mumi-small',
    choices: { 'mumi-mid': 'Mumi Mid' }, pictures: ['mumi-large', 'mumi-mid'] }, 'agents.mumi-direct.models') };
  for (const [model, takes] of [['mumi-large', true], ['MUMI-MID', true], ['mumi-small', false], ['opus', false], ['claude-opus-5', false], ['', false]] as const)
    assert.equal(chatModelTakesPictures(model, mumi), takes, model);
  assert.equal(chatModelTakesPictures('mumi-large', { ...mumi, models: parseModels({ chat: 'mumi-large', chatLabel: 'M', small: 'mumi-small', picture: 'mumi-small', choices: {} }, 'x') }), false,
    'no list: no pictures');
  assert.throws(() => parseModels({ chat: 'a', chatLabel: 'A', small: 'a', picture: 'a', choices: {}, pictures: ['b'] }, 'x'), /does not offer/);
  assert.throws(() => parseModels({ chat: 'a', chatLabel: 'A', small: 'a', picture: 'a', choices: {}, pictures: 'a' }, 'x'), /list/);
  assert.throws(() => parseModels({ chat: 'a', chatLabel: 'A', small: 'a', picture: 'a', choices: {}, pictures: ['a', 'A'] }, 'x'), /twice/);
});

test('another edition\'s VisionProviderSupport reads its own table (the model it is asked about is what the process runs)', { skip: skipUnlessClaudeCode('chat') }, async () => {
  const signal = new AbortController().signal;
  const mumi = { id: 'mumi-direct', models: parseModels({ chat: 'opus', chatLabel: 'Opus', small: 'haiku', picture: 'haiku', choices: {}, pictures: [] }, 'x') };
  assert.equal(await new VisionProviderSupport(mumi).supports({ kind: 'claude', baseUrl: '', model: 'opus' }, signal), false, 'listed nowhere: no pictures');
  assert.equal(await new VisionProviderSupport().supports({ kind: 'claude', baseUrl: '', model: 'opus' }, signal), true);
});
