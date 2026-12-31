// What a page says about a picked model (docs/claude/2026-12-26-read2-models.md): by who really stands on the stage, never by the file alone.
import type { AssetRef } from '../../shared/foundation/settings';
import type { MissingPictures, ModelLoadOutcome, ModelShown } from '../../shared/foundation/model-shown';
import { uiTemplate, uiText } from '../foundation/ui-language';

const names = (missing: MissingPictures): string => missing.names.join(uiText('、')) + (missing.count > missing.names.length ? '…' : '');

/** The sentence once a load the user asked for is over; null: another one was picked since, which has its own. */
export function modelLoadWords(outcome: ModelLoadOutcome): string | null {
  if (outcome.state === 'replaced') return null;
  if (outcome.state === 'waiting') return uiTemplate`「${outcome.name}」还在载入，她站上来以后角色卡会跟着换。`;
  if (outcome.state === 'failed') return outcome.kept
    ? uiTemplate`「${outcome.name}」没能载入，文件可能坏了，或者不是能用的模型。还是原来的「${outcome.kept}」，角色也没有换。`
    : uiTemplate`「${outcome.name}」没能载入，文件可能坏了，或者不是能用的模型。`;
  const { missing } = outcome;
  return missing ? uiTemplate`模型已载入，但有 ${missing.count} 张贴图没读到：${names(missing)}。贴图要和模型放在原来的目录里。` : uiText('模型已载入，贴图从原目录读取');
}

/** What the control window's page keeps saying about the model in the settings, as its own preview found it. `nobody`: the empty stage shows its way in. */
export function modelSummary(model: AssetRef | null | undefined, shown: ModelShown | null): { name: string; line: string; nobody: boolean } {
  if (!model) return { name: uiText('尚未载入模型'), line: uiText('等待载入模型'), nobody: true };
  const here = shown?.asked === model.url ? shown : null;
  if (here && here.on !== here.asked) { const line = uiTemplate`「${model.name}」没能载入`; return { name: line, line, nobody: !here.on }; }
  return { name: model.name, line: here?.missing ? uiTemplate`${model.name} · ${here.missing.count} 张贴图没读到：${names(here.missing)}` : uiTemplate`${model.name} · 本地模型`, nobody: false };
}

/**
 * The line under the stage in ordinary mode (developer mode shows the message itself). `empty`: a load failed and nobody stands there, which
 * the control window says instead of going on preparing; her own window says nothing.
 */
export function stageCaption(phase: 'loading' | 'ready' | 'empty' | undefined, companion: boolean): string {
  return phase === 'ready' ? uiText('模型已就绪') : phase === 'loading' ? uiText('正在准备角色…') : phase === 'empty' && !companion ? uiText('尚未载入模型') : '';
}

/** 「选模型文件」 outside the preview: picks one and waits until she stands there (her card follows then). null: nothing was picked. */
export async function pickModel(api: { selectAsset(kind: 'model'): Promise<AssetRef | null>; modelLoadOutcome(url: string): Promise<ModelLoadOutcome> }): Promise<{ words: string } | null> {
  const asset = await api.selectAsset('model');
  return asset && { words: modelLoadWords(await api.modelLoadOutcome(asset.url)) ?? '' };
}
