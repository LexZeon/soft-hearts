// I-314: her in the REAL app, in the small window and in full screen, cross, sad and startled, with 「不高兴和惊讶一眼看得出」 opened by its row in the register
// (no test override). Isolated: a cached test build of a commit, a throw-away profile, a fake Claude; nothing is spent and no user profile is touched. No voice,
// or with --voice her own instrument (free, on this computer) with the app's sound muted: everything runs as when it is heard.
// --file <a.vrm|.pmx|.pmd>: a model of your own on her instead, put on through the page the user uses (I-318); keep such files out of the repository.
// How she gets there: her saved mood in the throw-away profile is replaced while the app is closed; she then loads and shows it by herself. The surprise is
// one word at the head of a reply of hers (「边说边演」), the way it comes in daily use: the fake Claude writes it, she says it.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/negative-looks/real.ts --out <folder> [--commit <id>] [--models gene,one,mumi] [--moods angry,sad,surprise] [--full] [--off]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createMoodState, serializeMoodState } from '../../../shared/foundation/mood';
import { moodPresetValues } from '../../../shared/foundation/mood-presets';
import { CARD_DRAFT_FIELDS } from '../../../shared/cards/card-fields';
import { cardOf, type HurtModel } from '../i263-hurt/scenes';

const js = (file: string): Promise<Record<string, any>> => import(new URL(file, import.meta.url).href);
const { gateHeavy } = await js('../presence.mjs');
const { launchPretrialApp } = await js('../../pretrial/launcher.mjs');
const { sleep } = await js('../../pretrial/helpers.mjs');
const { addOccupancy, formatOccupancyLine, otherOccupants, removeOccupancy } = await js('../../pretrial/files.mjs');
const { localStamp } = await js('../../pretrial/run.mjs');
const { loadModel } = await js('../../model-shots/vrm-real-shots.mjs');
const { OCCUPANCY_FILE } = await js('../../test-env/lib.mjs');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const { values } = parseArgs({ options: { out: { type: 'string' }, commit: { type: 'string' }, models: { type: 'string', default: 'gene,one,mumi' }, moods: { type: 'string', default: 'angry,sad,surprise' }, full: { type: 'boolean' }, off: { type: 'boolean' }, voice: { type: 'boolean' }, file: { type: 'string' }, shots: { type: 'string', default: '6' } } });
if (!values.out) { console.log('real.ts --out <folder> [--commit <id>] [--models ...] [--moods ...] [--full] [--off]'); process.exit(0); }
const out = path.resolve(values.out), commit = values.commit ?? execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const NAME: Record<HurtModel, RegExp> = { gene: /gene/i, one: /^one\b/i, mumi: /mumi/i }, LEVELS: Record<string, Record<string, number>> = { angry: { C: 78, N: 80, D: 22, O: 34, E: 28 }, sad: { D: 22, O: 42, E: 24, N: 36, C: 52 }, surprise: {} };
fs.mkdirSync(out, { recursive: true });
const result: Record<string, unknown> = { commit };

async function shoot(model: HurtModel): Promise<void> {
  let asked = 0;
  // no-pet-ok: `pet` is the settings section's and the launcher's own name
  const app = await launchPretrialApp({ commit, mode: 'relay', respond: async () => { asked++; return '⟦surprise⟧诶，真的吗？你再说一遍。'; }, firstStart: true, firstLanguage: 'zh-CN', earlyFeatures: values.off ? ['mood-show'] : ['mood-show', 'negative-looks'], settings: { pet: { followMouse: false, fps: 60 }, voice: { enabled: values.voice === true, volume: 0.8 } }, extraArgs: ['--mute-audio'], quietVoice: true, log: (line: string) => console.error(line) });
  try {
    let id = await app.controls.evaluate(async (source: string) => {
      const got = await (window as any).desktop.getCharacterCards(), found = (Array.isArray(got) ? got : got.cards ?? got.items).find((c: any) => new RegExp(source, 'i').test(c.card?.name ?? c.name)); if (!found) return null;
      await (window as any).desktop.activateCharacterCard(found.id); return found.id;
    }, NAME[model].source);
    if (!id) throw new Error('no ' + model); await sleep(2500);
    if (values.file) { await loadModel(app, path.resolve(values.file)); await sleep(1500); id = await app.controls.evaluate(async ({ from, fields }: { from: string; fields: string[] }) => { // Gene's own card goes with her own body only: a copy of it, as the page's 「复制」 makes
      const d = (window as any).desktop, had = (await d.getCharacterCards()).cards, card = had.find((c: any) => c.id === from), ids = new Set(had.map((c: any) => c.id)); let mine = from;
      try { await d.bindCharacterModel(mine, true); } catch { mine = (await d.saveCharacterCard(Object.fromEntries(Object.entries({ ...card, name: `${card.name} 2` }).filter(([key]) => fields.includes(key))))).cards.find((c: any) => !ids.has(c.id)).id; await d.bindCharacterModel(mine, true); }
      await d.activateCharacterCard(mine); return mine; }, { from: id, fields: [...CARD_DRAFT_FIELDS] }); await sleep(3000); } // a body of one's own, her card: what is felt comes from the card
    for (const mood of values.moods!.split(',')) {
      await app.restart(async () => {
        const child = app.electron.process(), gone = new Promise<void>(done => child.once('exit', () => done()));
        await app.controls.evaluate(() => (window as any).desktop.quit()).catch(() => {}); await gone;
        const file = path.join(app.profile, 'mood-state.json'), saved = JSON.parse(fs.readFileSync(file, 'utf8')), mine = saved.profiles.find((p: any) => p.characterId === id), parameters = cardOf(model);
        mine.state = serializeMoodState({ ...createMoodState(Date.now(), parameters), values: moodPresetValues({ levels: LEVELS[mood] } as never, parameters) });
        fs.writeFileSync(file, JSON.stringify(saved));
        const life = path.join(app.profile, 'her-life.json'), rows: Record<string, unknown> = fs.existsSync(life) ? JSON.parse(fs.readFileSync(life, 'utf8')).characters : {};
        rows[id] = { record: { activity: 'company', since: Date.now(), until: Number.MAX_SAFE_INTEGER, source: 'return' }, log: [] }; fs.writeFileSync(life, JSON.stringify({ version: 1, characters: rows }));
      });
      await sleep(5000);
      if (values.full) { await app.controls.evaluate(() => (window as any).desktop.setUnbound({ active: true })); await sleep(9000); }
      const page = values.full ? app.electron.windows().find((w: any) => /unbound[\\/]index\.html/.test(w.url())) : app.pet; if (!page) throw new Error('full screen did not open'); // no-pet-ok: the launcher's field name
      if (mood === 'surprise') {
        const before = asked; await app.controls.evaluate(() => { (document.getElementById('chat-input') as HTMLInputElement).value = '我回来了，还带了蛋糕。'; (document.getElementById('chat-form') as HTMLFormElement).requestSubmit(); });
        for (let i = 0; i < 200 && asked === before; i++) await sleep(50); // a busy machine answers late: from when her words are on their way
      }
      const name = `${values.file ? path.parse(values.file).name + '-' : ''}${model}-${mood}-${values.full ? 'full' : 'small'}${values.off ? '-off' : ''}`;
      if (values.voice) for (const w of app.electron.windows()) await w.evaluate(() => { const g = window as any; if (g.__heard) return; g.__heard = []; for (const P of [AudioBufferSourceNode, AudioScheduledSourceNode, HTMLMediaElement] as any[]) { const k = P === HTMLMediaElement ? 'play' : 'start', was = P.prototype[k]; P.prototype[k] = function (...a: unknown[]) { g.__heard.push(Date.now()); return was.apply(this, a); }; } }).catch(() => {});
      const heard: number[] = [], shotAt: number[] = [];
      for (let i = 0; i < Number(values.shots); i++) { if (values.voice) { shotAt.push(Date.now()); heard.push((await Promise.all(app.electron.windows().map((w: any) => w.evaluate(() => ((window as any).__heard ?? []).length).catch(() => 0)))).reduce((a: number, b: number) => a + b, 0)); } await page.screenshot({ path: path.join(out, `${name}-${i}.png`), omitBackground: true }); await sleep(mood === 'surprise' ? 60 : 500); }
      result[name] = await app.controls.evaluate(async () => { const v = await (window as any).desktop.getMood?.().catch(() => null); return v ? { primary: v.snapshot?.primary, values: v.snapshot?.values } : null; }).catch(() => null);
      if (values.voice) result[`${name}-heard`] = heard;
      console.log(name, heard.join(' '), JSON.stringify(result[name]));
      if (values.full) { await app.controls.evaluate(() => (window as any).desktop.setUnbound({ active: false })); await sleep(1500); }
    }
    result[`${model}-pageErrors`] = [...new Set(app.pageErrors)];
  } finally { fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(result, null, 1)); await app.close().catch(() => {}); }
}

await gateHeavy('i314-real', { occupancy: false });
const sign = () => fs.existsSync(OCCUPANCY_FILE) ? fs.readFileSync(OCCUPANCY_FILE, 'utf8') : '';
const others = otherOccupants(sign()); if (others.length) { console.error(`真机占用.md lists someone else; try again later:\n  ${others.join('\n  ')}`); process.exit(2); }
const now = localStamp(), end = localStamp(new Date(Date.now() + 10 * 60_000));
const line = formatOccupancyLine({ who: 'Claude I-314 生气、难过、惊讶的样子（scripts/dev/negative-looks/real）', start: `${now.day} ${now.time} ${now.zone}`, end: `约 ${end.time} ${end.zone}`, purpose: '隔离临时配置启动，逐个角色拍照（窗口会出现几分钟）；不出声、不花钱；按用户的 I-030 排队' });
fs.writeFileSync(OCCUPANCY_FILE, addOccupancy(sign(), line), 'utf8');
const unregister = () => { try { fs.writeFileSync(OCCUPANCY_FILE, removeOccupancy(sign(), line), 'utf8'); } catch { /* best effort */ } };
process.once('exit', unregister);
let failed: unknown = null;
try { for (const model of values.models!.split(',') as HurtModel[]) await shoot(model); } catch (error) { failed = error; } finally { unregister(); }
if (failed) { console.error('real failed:', failed); process.exit(1); }
console.log(out); process.exit(0);
