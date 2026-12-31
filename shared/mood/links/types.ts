/**
 * 行为和心情的登记册（I-306，docs/claude/2026-12-22-mood-register.md）的形状。每个行为一条：它在哪、读她哪几个数、写回哪几个数、
 * 对着什么读；不读或不写的要写原因。纯数据，应用运行时不用它；tests/mood-links.test.ts 守着。
 */

/** D O E N C 激素，A 困，B 无聊，M 想念，H 委屈（shared/foundation/mood-hurt.ts，默认关），W 在意（shared/foundation/mood-wants.ts，默认关）。 */
export type MoodKey = 'D' | 'O' | 'E' | 'N' | 'C' | 'A' | 'B' | 'M' | 'H' | 'W';
/** label：只看心情名字、话题情境或倾向；personality：只看卡上的性格。 */
export type MoodRead = MoodKey | 'label' | 'personality';
/**
 * baseline：相对这张卡自己的基线；centre：以固定 50 为中心（基线也影响气质）；raw：原始值（和基线一起给模型看也算这类）；
 * weak：只看名字、情境、倾向或性格，没有读激素的高低（这类的数量只许减少）；none：不读。
 */
export type MoodScale = 'baseline' | 'centre' | 'raw' | 'weak' | 'none';

export interface MoodLink {
  readonly id: string;
  readonly name: string;
  /** 仓库里的文件夹或文件（相对仓库根）。 */
  readonly at: readonly string[];
  readonly reads: readonly MoodRead[];
  readonly writes: readonly MoodKey[];
  readonly scale: MoodScale;
  /** reads 或 writes 为空时必填。 */
  readonly why?: string;
  /** 读心情但还没有走应用接线的探针：写原因。这样的条目只许减少。 */
  readonly unprobed?: string;
  /** 写回走的心情时刻（shared/foundation/mood-moments.ts）。测试真的记一次，看改了哪几个数。 */
  readonly moments?: readonly string[];
  /** 不走时刻的写回：一条现有测试（文件和标题），它从行为本身走到心情数值。两样都没写的，tests/mood-links.test.ts 里要有它的写回探针。 */
  readonly provedBy?: { readonly file: string; readonly title: string };
}
