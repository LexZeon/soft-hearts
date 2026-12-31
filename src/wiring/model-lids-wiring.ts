/**
 * What the stage tells the page when the model's lids view changes (a model loaded, or cleared): T-719 ends the old model's try
 * replies first (previewFeedback.change(), so a late success from the old model cannot cover the new one's result), then the page keeps
 * the view and the character page's 闭眼修整 row (I-281 step 2) gets it. Pulled out of stage-wiring.ts so a test can call it.
 */
import { previewFeedback } from '../stage/preview-feedback';
import type { ModelLidsView } from '../../shared/stage';

export function modelLidsLink(deps: { keep(view: ModelLidsView | null): void; panel(): { setLids(view: ModelLidsView | null): void } | null | undefined }): (view: ModelLidsView | null) => void {
  return view => { previewFeedback.change(); deps.keep(view); deps.panel()?.setLids(view); };
}
