// Reading a card file's text, and the draft part of a stored or imported record (split out of character-cards.ts 2026-12-24; that file re-exports
// parseCharacterCardText). Which fields there are comes from the one list (shared/cards/card-fields.ts). Pure: no files, no store.
import { CARD_OPTIONAL_FIELDS, CARD_TEXT_FIELDS } from '../../shared/cards/card-fields';
import { CHARACTER_CARD_FORMAT, CHARACTER_CARD_VERSION, validateCharacterDraft, type CharacterDraft } from '../../shared/cards/character-cards';

export function cardFileObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("角色卡 JSON 格式不正确。");
  return value as Record<string, unknown>;
}
/** The draft in a record: every draft field it has (missing text reads as empty), validated; anything else in the record is left behind. */
export function draftFields(value: Record<string, unknown>): CharacterDraft {
  const text = Object.fromEntries(CARD_TEXT_FIELDS.map(key => [key, value[key] === undefined ? '' : value[key]]));
  return validateCharacterDraft({ ...text, ...Object.fromEntries(CARD_OPTIONAL_FIELDS.filter(key => Object.hasOwn(value, key)).map(key => [key, value[key]])) });
}
/** Fields a Tavern card may fill that are accepted and not used; the import says which (character-card-lint.ts). */
export function unusedCardFields(text: string): string[] {
  try {
    const parsed = cardFileObject(JSON.parse(text.replace(/^\uFEFF/, '')));
    if (parsed.format !== undefined) return [];
    const data = parsed.spec !== undefined ? cardFileObject(parsed.data) : parsed;
    return ['creator_notes', 'alternate_greetings', 'post_history_instructions'].filter(key => {
      const value = data[key];
      return Array.isArray(value) ? value.length > 0 : typeof value === 'string' && !!value.trim();
    });
  } catch { return []; }
}
export function knownFields(value: Record<string, unknown>, allowed: readonly string[], message: string): void {
  if (Object.keys(value).some(key => !allowed.includes(key))) throw new Error(message);
}
const textFields: readonly string[] = CARD_TEXT_FIELDS;
const tavernFields = [...textFields, 'first_mes', 'mes_example', 'system_prompt',
  'creator_notes', 'tags', 'creator', 'character_version', 'post_history_instructions', 'alternate_greetings', 'extensions'];
/**
 * Fields other card makers write that carry text or bookkeeping, not paths or permissions: still refused (only the basic text is read), but
 * said by name (2026-12-27). Anything else keeps the safety wording. Only these fixed names are ever repeated back from a file.
 */
const OTHER_TEXT_FIELDS: Readonly<Record<string, string>> = {
  character_book: '世界书', nickname: '昵称', creator_notes_multilingual: '多语言作者备注', group_only_greetings: '群聊开场白', creation_date: '创建日期', modification_date: '修改日期',
};
function refuseUnknownFields(data: Record<string, unknown>): void {
  const unknown = Object.keys(data).filter(key => !tavernFields.includes(key));
  if (!unknown.length) return;
  if (unknown.every(key => Object.hasOwn(OTHER_TEXT_FIELDS, key)))
    throw new Error(`没有导入：现在只支持基础文字，还不支持${unknown.map(key => OTHER_TEXT_FIELDS[key]).join('、')}。`); // the page puts it in its own language
  throw new Error('旧文字卡包含未支持字段；路径、连接、权限和运行数据不能导入。');
}
function legacyDraft(data: Record<string, unknown>): CharacterDraft {
  refuseUnknownFields(data);
  if (data.extensions !== undefined && Object.keys(cardFileObject(data.extensions)).length)
    throw new Error('没有导入：这张卡带有扩展（extensions），当前只支持基础文字。');
  return draftFields({
    name: data.name, description: data.description, personality: data.personality, scenario: data.scenario,
    greeting: data.greeting === undefined ? data.first_mes : data.greeting,
    examples: data.examples === undefined ? data.mes_example : data.examples,
    systemPrompt: data.systemPrompt === undefined ? data.system_prompt : data.systemPrompt,
  });
}
/** Which card file a text was: soft hearts v1 / v2 (v3 is unwrapped first, shared/cards/character-response-portable.ts), Tavern V2 or an older Tavern text card. */
export type CharacterCardTextFormat = 'soft-hearts-v1' | 'soft-hearts-v2' | 'tavern-v2' | 'tavern';
/**
 * The card importer's strict reading of a card file (no paths, links, permissions or private state), shared by
 * import (a new card) and C3's in-place update (the same card). Pure: no files, no store.
 */
export function parseCharacterCardText(text: string): { draft: CharacterDraft; format: CharacterCardTextFormat } {
  if (typeof text !== "string" || Buffer.byteLength(text, "utf8") > 1_000_000)
    throw new Error("导入角色卡必须是 1 MB 以内的 JSON 文字。");
  let parsed: Record<string, unknown>;
  try {
    parsed = cardFileObject(JSON.parse(text.replace(/^\uFEFF/, "")));
  } catch {
    throw new Error("角色卡 JSON 无法解析。");
  }
  if (parsed.format !== undefined) {
    knownFields(parsed, ['format', 'version', 'card'], '角色卡文件包含未知字段或私人运行数据。');
    if (parsed.format !== CHARACTER_CARD_FORMAT || ![1, CHARACTER_CARD_VERSION].includes(parsed.version as number))
      throw new Error("不支持此角色卡格式或版本。");
    const data = cardFileObject(parsed.card);
    // I-018: a version 2 card may carry its 理解说明 (persona text the user confirmed); version 1 never had it.
    knownFields(data, [...textFields, ...(parsed.version === CHARACTER_CARD_VERSION ? CARD_OPTIONAL_FIELDS : [])],'角色卡包含未知字段；不能导入路径、连接、权限或私人状态。');
    if (parsed.version === CHARACTER_CARD_VERSION && !Object.hasOwn(data, 'mood')) throw new Error('version 2 角色卡需要完整的 version 1 心情模板。');
    // F6: an exported card may say "更真实的情绪" is on, but a file never turns it on: it needs the user's own consent here.
    const { realerEmotions: _fromFile, ...draft } = draftFields(data);
    return { draft, format: parsed.version === CHARACTER_CARD_VERSION ? 'soft-hearts-v2' : 'soft-hearts-v1' };
  }
  if (parsed.spec !== undefined) {
    knownFields(parsed, ['spec', 'spec_version', 'data'], 'Tavern 文件包含未知字段。');
    if (parsed.spec !== "chara_card_v2" || parsed.spec_version !== "2.0")
      throw new Error(parsed.spec === 'chara_card_v3' ? '没有导入：这是 V3 角色卡（chara_card_v3），当前只支持 Tavern V2 JSON 文字卡。' : "只支持 Tavern V2 JSON 文字卡。");
    return { draft: legacyDraft(cardFileObject(parsed.data)), format: 'tavern-v2' };
  }
  return { draft: legacyDraft(parsed), format: 'tavern' };
}
