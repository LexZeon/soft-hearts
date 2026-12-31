// Codex T-1874's set, rebuilt by structure (names and parents only): a right hand like tests/helpers/hand-release-run.ts releaseRig's (index,
// middle, ring, little 1–3 under 右手首), plus a bone B beside the real joint A in the same hand, for the ring root (joint 1) and the index's
// second joint. Kinds: 旁支 B alone on the wrist; 中介 spacers above A and above the next joint; 缺末 A's finger lost its last joint;
// 双链 B heads a whole chain of its own (English names); 残主完整辅 both; 同根分叉 (index 2 only) B on A's index root. Names: 主别辅正 A English,
// B standard; 主正辅别 A standard, B English; 唯一 B named aux; 完全重名 both standard. 26 groups; the reader asked is what the clip players
// bind (HandOwnership.finger with the exact name). ui-zh-ok: test labels and MMD bone names, as Codex wrote them
export type Node = { name: string; parent: Node | null };
export interface SameWristGroup { label: string; target: string; a: Node; b: Node; bones: Node[] }

export function sameWristGroups(): SameWristGroup[] {
  const out: SameWristGroup[] = [];
  for (const [finger, en, j] of [['薬指', 'Ring', 1], ['人指', 'Index', 2]] as const) // ui-zh-ok
    for (const kind of ['旁支', '中介', '缺末', '双链', '残主完整辅', ...(j === 2 ? ['同根分叉'] : [])]) // ui-zh-ok
      for (const variant of ['主别辅正', '主正辅别', ...(kind === '旁支' ? ['唯一', '完全重名'] : [])]) { // ui-zh-ok
        const bones: Node[] = [];
        const add = (name: string, parent: Node | null) => { const b = { name, parent }; bones.push(b); return b; };
        const chest = add('上半身', null), wrist = add('右手首', add('右ひじ', add('右腕', chest))); // ui-zh-ok
        for (const f of ['人', '中', '薬', '小']) { let p = wrist; for (const d of ['１', '２', '３']) p = add(`右${f}指${d}`, p); } // ui-zh-ok
        const digit = '０１２３', name = `右${finger}${digit[j]}`, alias = `Right${en}${j}`; // ui-zh-ok
        const joint = (n: number) => bones.find(q => q.name === `右${finger}${digit[n]}`)!; // ui-zh-ok
        const a = joint(j), end = joint(3), b = add('aux', wrist);
        if (variant === '完全重名') b.name = name; // ui-zh-ok
        if (variant === '主正辅别') b.name = alias; // ui-zh-ok
        if (variant === '主别辅正') { a.name = alias; b.name = name; } // ui-zh-ok
        if (kind === '中介') for (const q of [a, j === 2 ? end : joint(2)]) { const mid = add(`spacer-${bones.length}`, q.parent); q.parent = mid; } // ui-zh-ok
        if (kind === '缺末' || kind === '残主完整辅') bones.splice(bones.indexOf(end), 1); // ui-zh-ok
        if (kind === '双链' || kind === '残主完整辅') { // ui-zh-ok
          let prev: Node = wrist;
          for (let k = 1; k <= 3; k++) { if (k === j) { b.parent = prev; prev = b; } else prev = add(`Right${en}${k}`, prev); }
        }
        if (kind === '同根分叉') b.parent = joint(1); // ui-zh-ok
        out.push({ label: `${finger}${j} ${kind} ${variant}`, target: name, a, b, bones });
      }
  return out;
}
