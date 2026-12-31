/**
 * 分级倾听（T-790 原型）的接口：谁告诉它什么，它每帧交出什么。
 *
 *  - 线索（ListenCue）只来自已经有的信号，不看字的内容、不读角色卡：聊天框的按键和清空、发出去的消息、麦克风的"像有人在说话"、
 *    打断判定（shared/behaviors/interrupt/judge.ts，I-204）放行的一句 / 拦下的一段、回复开始和结束、取消、换角色换模型、窗口藏起来。
 *    接线在 src/wiring/listening-wiring.ts，舞台那一侧在 src/unbound/window-mode/window-listening.ts。
 *  - 每帧交出 ListenFrame：现在是第几级、眼睛和上身各转过来多少、她手上动作的时钟倍率（1 = 照常，0 = 停在原地）。
 *    时钟倍率乘在她正在做的动作自己的时钟上（待机、站姿循环、待机小动作、跟着音乐跳、她自己的生活），所以停住就是停在当时的样子，
 *    接回去就是从停下的地方接着走。说话的嘴、眨眼、呼吸、物理、她回答时的聊天手势不受它管。
 *  - 不写心情、不写激素；姿势、手势、表情三个通道各自照旧。
 */

export type ListenCue =
  /** 她聊天框里的一次按键（框里有字）。第一级；一直打下去会升到第二级。 */
  | 'typing'
  /** 聊天框被清空了，没发出去。 */
  | 'typing-cleared'
  /** 麦克风听到像是有人在说话（语音活动），或识别出的草稿在冒。第一级。 */
  | 'voice-possible'
  /** 打断判定拦下的一段（"嗯""啊"这类声音、半个词、她自己的回声），或者听到了却没认出字。最多第一级。 */
  | 'voice-held'
  /** 识别出的一句过了打断判定（I-204：至少 minChars 个字，不是回声）：确实在跟她说。第二级。 */
  | 'voice-turn'
  /** 打字的消息发出去了。第二级。 */
  | 'sent'
  /** 她的回复开始了（等第一个字、或字在出）。 */
  | 'reply-start'
  /** 她的回复的字都到了（声音可能还在念，舞台自己看）。 */
  | 'reply-done'
  /** 回复被停下或取消。 */
  | 'cancel'
  /** 换了角色、模型或对话：很快地放手（动作在零点几秒内接回正常速度）。 */
  | 'reset';

export type ListenPhase = 'idle' | 'glance' | 'pending' | 'attend' | 'answering' | 'after' | 'resume';

/** 舞台每帧告诉它的：她有多投入（0..1，absorbed.ts 从她正在做的事算出来），她是不是正在回答（等第一个字、字在出、声音在响）。 */
export interface ListenSense {
  absorbed: number;
  answering: boolean;
  /** Another owner has her body now (pulled, asleep, a game, the camera being adjusted): listening lets go quickly and starts nothing. */
  blocked?: boolean;
}

export interface ListenFrame {
  /** 0 没在听；1 瞥一眼；2 放下手里的事；3 回答完还看着你。 */
  level: 0 | 1 | 2 | 3;
  phase: ListenPhase;
  /** 眼睛（和随之而来的一点头）转向你多少，0..1。 */
  eyes: number;
  /** 上身转向你、往前倾多少，0..1。 */
  body: number;
  /** 她手上正在做的动作的时钟倍率，0..1（1 = 照常）。 */
  rate: number;
}

/** 没在听：舞台什么都不改（同一个对象）。 */
export const NOT_LISTENING: Readonly<ListenFrame> = Object.freeze({ level: 0, phase: 'idle', eyes: 0, body: 0, rate: 1 });

/** 她正在做的事（舞台每帧读到的，没有关键词）。absorbed.ts 把它变成"有多投入"。 */
export interface ListenActivity {
  /** 跟着音乐跳（舞在身上，或者还在收）。 */
  dancing: boolean;
  /** 只跟着点头（没跳）。 */
  nodding: boolean;
  /** 惊喜 / 害羞的演出正在演。 */
  showing: boolean;
  /** 她自己的生活这会儿在做什么（shared/stage/her-life.ts 的活动；null：没有）。 */
  herLife: string | null;
  /** 应主机的要求在做一个身体动作（她的动作 T-211）。 */
  acting: boolean;
}
