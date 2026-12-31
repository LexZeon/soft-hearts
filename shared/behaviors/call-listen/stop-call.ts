/**
 * The few words that mean "stop" while she is speaking (I-250 step 3, decision 2-9: they stop her at once, one or two
 * characters are enough). Only the whole line, or a line that begins with one: "停", "等等", "等一下我说". A word inside a longer line is not
 * looked for ("公交停在那边" reaches her as a line anyway, by its length). Never read while she is silent. Pure.
 */
const WHOLE = new Set(['停', '停停', '停下', '停一下', '打住', '等等', '等下', '等一下', '等会', '等会儿', '别说', '别说了', '先别说', '不说了', '好了好了', '闭嘴', '安静', '安静点', '够了', '行了', '行了行了', '先停', '慢着', '잠깐', '그만',
  'stop', 'wait', 'hold on', 'hang on', 'shut up', 'pause']);
const BEGINS = ['停一下', '停停', '打住', '等等', '等一下', '等会儿', '别说了', '先别说'];
const BEGINS_LATIN = ['stop', 'wait', 'hold on', 'hang on'];
/** Softeners a recognizer or a speaker puts around them. */
const TAIL = /[啊呀哦吧嘛呢了]+$/u;
const HEAD = /^[诶欸哎喂啊呃嗯]+/u;

/** The stop word is all of it: nothing else was said to anybody. */
export const isStopOnly = (text: unknown): boolean => stops(text, true);
export const isStopCall = (text: unknown): boolean => stops(text, false);

function stops(text: unknown, alone: boolean): boolean {
  if (typeof text !== 'string' || text.length > 200) return false;
  const line = text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!line) return false;
  if (/^[a-z ]+$/.test(line)) return WHOLE.has(line) || !alone && BEGINS_LATIN.some(word => line.startsWith(`${word} `));
  const said = line.replace(/\s/g, '').replace(HEAD, '');
  return WHOLE.has(said) || WHOLE.has(said.replace(TAIL, '')) || !alone && BEGINS.some(word => said.startsWith(word));
}
