/**
 * A second spelling of a number, for comparing one clip with her words ONLY.
 * Keep digits together (including leading zeroes), and require an exact stretch:
 * applying edit distance to "325块" and "326块" after conversion would score .75
 * and eat a correction. No conversion of the recognizer's text, counts or offsets.
 */
const DIGIT = /[0-9０-９]/;
const ZH = '零一二三四五六七八九';
const UNITS = new Map([['十', 10], ['百', 100], ['千', 1000], ['万', 10000]]);
const SMALL = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
type Read = { value: string; next: number };

function chinese(word: string): string | undefined {
  if (!/^[〇零一二两三四五六七八九十百千万]/.test(word)) return;
  let high = 0, group = 0, last = 10000, digits = '';
  for (const ch of word) {
    const unit = UNITS.get(ch);
    if (!unit) { digits += ch === '〇' ? 0 : ch === '两' ? 2 : ZH.indexOf(ch); continue; }
    if (digits.length > 4) return;
    if (unit === 10000) {
      if (high || (!group && !digits)) return;
      high = (group + Number(digits)) * unit;
      group = 0; last = 10000;
    } else {
      if (unit >= last || (!digits && (unit !== 10 || group))) return;
      group += Number(digits || 1) * unit;
      last = unit;
    }
    digits = '';
  }
  if (!high && !group) return digits || undefined;
  // Do not guess the missing unit in 一万二 / 三百五.
  if (digits.length > 4) return;
  if (digits && !digits.startsWith('0') && last > 10 && digits.length === 1) return;
  return String(high + group + Number(digits));
}

function small(words: string[], i: number): Read | undefined {
  const n = SMALL.indexOf(words[i]);
  if (n >= 0) return { value: String(n), next: i + 1 };
  const tens = TENS.indexOf(words[i]);
  if (tens < 0) return;
  const j = i + (words[i + 1] === '-' ? 2 : 1), ones = SMALL.indexOf(words[j]);
  if (ones > 0 && ones < 10) return { value: String((tens + 2) * 10 + ones), next: j + 1 };
  return { value: String((tens + 2) * 10), next: i + 1 };
}

function integer(w: string[], i: number): Read | undefined {
  if (!w[i]) return;
  const digits = /^\d+$/.test(w[i]) ? w[i] : chinese(w[i]);
  if (digits) return { value: digits, next: i + 1 };
  const part = small(w, i);
  if (!part) return;
  let { value, next } = part;
  if (w[next] === 'thousand' || w[next] === 'hundred') {
    let total = 0;
    for (const [unit, scale] of [['thousand', 1000], ['hundred', 100]] as const) {
      if (w[next] !== unit) continue;
      total += Number(value) * scale;
      next++;
      const tail = small(w, w[next] === 'and' ? next + 1 : next);
      if (!tail) return { value: String(total), next };
      ({ value, next } = tail);
    }
    return { value: String(total + Number(value)), next };
  }
  // Digit dictation, or a year pronounced as two pairs.
  if (value.length === 1) {
    for (let d; (d = SMALL.indexOf(w[next])) >= 0 && d < 10; next++) value += d;
  } else if (value === '20' || value === '19') {
    const pair = small(w, next);
    if (pair?.value.length === 2) { value += pair.value; next = pair.next; }
  }
  return { value, next };
}

function clock(w: string[], hour: string, i: number, daypart: string): Read | undefined {
  if (hour.length > 2 || Number(hour) > 23) return;
  if (w[i] === ':') {
    if (/^[0-5]\d$/.test(w[i + 1]) && w[i + 2] !== ':') return { value: w[i + 1], next: i + 2 };
    return;
  }
  if (w[i] !== '点' && w[i] !== '时') return;
  const part = w[i + 1];
  if (part === '半') return { value: '30', next: i + 2 };
  if (part === '整' || part === '钟') return { value: '00', next: i + 2 };
  const min = integer(w, i + 1);
  if (!min) return daypart && Number(hour) <= 12 ? { value: '00', next: i + 1 } : undefined;
  if (w[min.next] === '刻' && (min.value === '1' || min.value === '3')) return { value: min.value === '1' ? '15' : '45', next: min.next + 1 };
  const fen = w[min.next] === '分';
  if ((fen || w[i + 1].includes('十')) && /^[0-5]?\d$/.test(min.value))
    return { value: min.value.padStart(2, '0'), next: min.next + Number(fen) };
}

function spelling(text: string): string {
  // A forward cursor; bounded look-ahead. Keep : . % until the quantity is complete.
  const w = text.normalize('NFKC').toLowerCase().match(/\d+|[〇零一二两三四五六七八九十百千万]+|[\p{Script=Latin}]+|[^\s]/gu) ?? [];
  const out: string[] = [];
  for (let i = 0; i < w.length;) {
    const minus = ['-', '−', '负', 'minus', 'negative'].includes(w[i]);
    let j = minus ? i + 1 : i;
    const percent = w[j] === '百' && w[j + 1] === '分' && w[j + 2] === '之';
    if (percent) j += 3;
    const num = integer(w, j);
    if (!num) {
      const word = w[i++];
      if (/[\p{L}\p{N}]/u.test(word)) out.push(/^\p{Script=Latin}/u.test(word) ? '[' + word + ']' : word);
      continue;
    }
    let { value, next } = num;
    const cue = (out.at(-2) ?? '') + (out.at(-1) ?? '');
    const daypart = ['上午', '早上', '下午', '晚上'].includes(cue) ? cue : '';
    const time = !percent && !minus && clock(w, value, next, daypart);
    if (time) {
      let h = Number(value);
      if (daypart && h > 0 && h < 12) {
        out.length -= 2;
        if (daypart === '下午' || daypart === '晚上') h += 12;
      }
      out.push('#t' + h + ':' + time.value + '#');
      i = time.next;
      continue;
    }
    let fraction = '';
    if (w[next] === '.' || w[next] === '点' || w[next] === 'point') {
      const tail = integer(w, next + 1);
      if (tail) { fraction = tail.value; next = tail.next; }
    }
    if (w[next] === '万' && fraction.length <= 4) {
      value += fraction.padEnd(4, '0');
      fraction = ''; next++;
    }
    let unit = '';
    if (percent) unit = '%';
    else if (w[next] === '%' || w[next] === 'percent') { unit = '%'; next++; }
    else if (w[next] === '元' || w[next] === '块') {
      unit = w[next++];
      const tail = !fraction && integer(w, next);
      if (tail && /^0?\d$/.test(tail.value) && ['毛', '角', '分'].includes(w[tail.next])) {
        unit = '元';
        fraction = (w[tail.next] === '分' ? '0' : '') + tail.value.at(-1);
        next = tail.next + 1;
      }
    }
    let end = fraction.length;
    while (end && fraction[end - 1] === '0') end--;
    fraction = fraction.slice(0, end);
    out.push('#' + (minus ? '-' : '') + value + (fraction ? '.' + fraction : '') + unit + '#');
    i = next;
  }
  return out.join('');
}

export function numberEcho(clip: string, hers: string, maxClip: number, maxHers: number): boolean {
  if (typeof clip !== 'string' || typeof hers !== 'string' || !clip || !hers || clip.length > maxClip || hers.length > maxHers || (!DIGIT.test(clip) && !DIGIT.test(hers))) return false;
  const key = spelling(clip);
  return key.includes('#') && spelling(hers).includes(key);
}
