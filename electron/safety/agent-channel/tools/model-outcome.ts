// load_model says "loaded" only when she stands there with it (docs/claude/2026-12-26-read2-models.md): what her window reported, for the user's Claude.
import type { MissingPictures, ModelLoadOutcome, ModelStageView } from '../../../../shared/foundation/model-shown';
import { unavailable } from './common';

/** What goes beside the loaded model's name; throws when she does not stand there with it (the model before it is back in the settings). */
export function loadedModelFacts(outcome: ModelLoadOutcome): { onStage?: false; note?: string; missingPictures?: MissingPictures } {
  if (outcome.state === 'replaced') throw unavailable('载入的时候又换了别的模型，这一个没有用上。');
  if (outcome.state === 'failed') throw unavailable(`「${outcome.name}」没能载入，文件可能坏了，或者不是能用的模型。${outcome.kept ? `舞台上还是原来的「${outcome.kept}」，` : ''}模型和角色都没有换。`);
  if (outcome.state === 'waiting') return { onStage: false, note: `「${outcome.name}」还在载入，没有确认她站上舞台，先不要说换好了。过一会儿用 get_status 看 model。` };
  const { missing } = outcome;
  return missing ? { missingPictures: missing, note: `模型载入了，但有 ${missing.count} 张贴图没读到（${missing.names.join('、')}${missing.count > missing.names.length ? ' 等' : ''}），那些地方会是白的或黑的。贴图要和模型放在原来的目录里。` } : {};
}

/** get_status: beside the model's name, when she does not stand there with it. */
export function stagedModelFacts(view: ModelStageView | undefined): { onStage?: false; note?: string } {
  return view?.state === 'failed' ? { onStage: false, note: view.other ? '这个模型文件没能载入，舞台上还是之前的样子。' : '这个模型文件没能载入，舞台上现在没有人。请用户在设置里重新选一个模型。' } : {};
}
