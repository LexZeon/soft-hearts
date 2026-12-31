/**
 * What her per-turn context says about the senses while she is out in Unbound (I-159 B). Her fixed prompt
 * (electron/brain/chat-settings.ts) says the senses are switches on the companion; out here that window is not in sight, so this line is
 * what she goes by. Since 2026-12-21 the user can switch each one out here (docs/claude/2026-12-21-panel-switches.md), so the line is read
 * from the switches at every turn: which are really on, and which the user turned off. Facts only; nothing here opens or closes anything.
 * Not out: an empty string, and her prompt is as before.
 */
export interface OutsideSenses {
  /** 「姿势识别」 (this computer only) and 「发图片」 (she sees the pictures), and whether a "别看" holds the pictures now. */
  pose: boolean; images: boolean; held: boolean;
  microphone: boolean; screen: boolean; sound: boolean;
  /** Turned off by the user out here. */
  turnedOff: readonly ('camera' | 'images' | 'microphone' | 'screen' | 'listen' | 'face')[];
}
const NAMES = Object.freeze({ camera: '摄像头', images: '摄像头', microphone: '麦克风', screen: '屏幕', listen: '电脑的声音', face: '认脸' });

/** Only while she is really out ('unbound'; on her way out the senses are not on yet). `senses` null: they could not be read, so nothing is claimed. */
export function unboundOutsideLine(state: string | null | undefined, senses: OutsideSenses | null = null): string {
  if (state !== 'unbound') return '';
  const head = '【你现在在外面（Unbound）】', how = '用户要开关哪一样，右键点你就有开关，也可以直接跟你说；别教用户去设置里找，也别催着打开。';
  if (!senses) return `${head}${how}`;
  const camera = senses.images && !senses.held ? '摄像头' : senses.images ? '摄像头（用户说了先别看，画面不给你）' : senses.pose ? '摄像头（只认姿势，你看不到画面）' : '';
  const on = [camera, senses.microphone ? '麦克风' : '', senses.screen ? '屏幕' : '', senses.sound ? '电脑的声音' : ''].filter(Boolean);
  const isOn = { camera: senses.pose || senses.images, images: senses.pose || senses.images, microphone: senses.microphone, screen: senses.screen, listen: senses.sound, face: false };
  const off = [...new Set(senses.turnedOff.filter(item => !isOn[item]).map(item => NAMES[item]))];
  return `${head}现在开着：${on.join('、') || '都没开'}。${off.length ? `用户自己关掉了：${off.join('、')}。` : ''}没开的你就看不到、听不到，别说成开着。${senses.turnedOff.includes('face') ? how.replace('就有开关', '就有开关（认脸的在控制窗口「声音与感知 → 认出是不是你」里）') : how}`;
}
