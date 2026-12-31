/** 贴 v2 B: the glass fog of the press's 「试一下」 over her nose and mouth (press-fog-view.ts), kept off window-stage.ts; wiped when the model changes or she is not shown. */
import type { PerspectiveCamera } from 'three';
import { PressFogView } from '../press-fog-view';
import type { WindowBody } from './window-body';

export class WindowFog {
  private fog: PressFogView | null = null;
  private of: WindowBody | null = null;
  constructor(private readonly container: HTMLElement) {}
  frame(delta: number, body: WindowBody | null, camera: PerspectiveCamera, shown: boolean): void {
    this.fog ??= new PressFogView(this.container);
    if (body !== this.of) { this.fog.clear(); this.of = body; }
    this.fog.frame(delta, body?.figure.softPressFog() ?? null, camera, this.container.clientWidth, this.container.clientHeight, false, shown);
  }
  dispose(): void { this.fog?.dispose(); this.fog = null; }
}
