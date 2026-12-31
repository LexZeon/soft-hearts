/**
 * 乐器声 (I-288 batch 1): she says one fixed line in her own instrument voice (the program-made notes that will become her read-aloud
 * voice), so the sound and her mouth can be tried before any setting exists. Square (the 8-bit voice) is the default; the ocarina and the
 * hum are said by name. Developer mode only, as every test command. The effect goes to every window; only the companion window plays it
 * (src/wiring/instrument-test-wiring.ts). Kept out of entries.ts, which is over the size. English copy: shared/foundation/ui-copy.instrument.en.ts.
 */
import { t } from '../../../shared/foundation/ui-language';
import type { InstrumentTestKind } from '../../../shared/safety/test-command';
import type { TestEntry } from './entries';

export interface InstrumentTestDeps {
  /** Her instrument voice says the fixed line with this instrument (the closed-set test effects 'instrument-square' ...). */
  instrument: { say(kind: InstrumentTestKind): void };
}

const NOTES: Readonly<Record<InstrumentTestKind, string>> = Object.freeze({
  square: '（测试：已请她用 8bit 方波说一句固定的话：嘴会跟着音动。声音全部是程序现合成的，没有声音文件；音量比云端朗读低一点。想换一种乐器，说“测试：乐器声陶笛”或“测试：乐器声哼哼”。）',
  ocarina: '（测试：已请她用陶笛说一句固定的话：嘴会跟着音动。声音全部是程序现合成的，没有声音文件；音量比云端朗读低一点。想换一种乐器，说“测试：乐器声”（方波）或“测试：乐器声哼哼”。）',
  cello: '（测试：已请她用大提琴说一句固定的话：嘴会跟着音动。声音全部是程序现合成的，没有声音文件；音量比云端朗读低一点。想换一种乐器，说“测试：乐器声”（方波）、“测试：乐器声陶笛”或“测试：乐器声哼哼”。）',
  hum: '（测试：已请她用哼哼说一句固定的话：嘴会跟着音动，带一点元音的嘴形。声音全部是程序现合成的，没有声音文件；音量比云端朗读低一点。想换一种乐器，说“测试：乐器声”（方波）或“测试：乐器声陶笛”。）',
});

// The English notes tell the user to keep the prefix and type "instrument voice ocarina" after it, so those English phrases are aliases too (tests/i288-batch3-english.test.ts types them back).
export function instrumentEntries(deps: InstrumentTestDeps): TestEntry[] {
  const entry = (kind: InstrumentTestKind, name: string, aliases: string[], summary: string): TestEntry => ({
    id: `INSTRUMENT.${kind}`, name, aliases, summary,
    run: () => { deps.instrument.say(kind); return t(NOTES[kind]); },
  });
  return [
    entry('square', '乐器声', ['乐器声方波', '方波乐器声', '方波声', '8bit声', '8bit乐器声', 'instrument voice', 'instrument voice square'], '她用 8bit 方波乐器声说一句固定的话（程序现合成，不念字），嘴跟着音动'),
    entry('ocarina', '乐器声陶笛', ['陶笛乐器声', '陶笛声', '乐器声 陶笛', 'instrument voice ocarina'], '她用陶笛乐器声说一句固定的话（程序现合成，不念字），嘴跟着音动'),
    entry('hum', '乐器声哼哼', ['哼哼乐器声', '哼哼声', '乐器声 哼哼', 'instrument voice hum'], '她用哼哼乐器声说一句固定的话（程序现合成，不念字），嘴跟着音动，带一点元音的嘴形'),
    entry('cello', '乐器声大提琴', ['大提琴乐器声', '大提琴声', '乐器声 大提琴', 'instrument voice cello'], '她用大提琴乐器声说一句固定的话（程序现合成，不念字），嘴跟着音动'),
  ];
}

