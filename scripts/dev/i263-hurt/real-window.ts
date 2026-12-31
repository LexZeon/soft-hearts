// I-263: her in the REAL companion window after a harsh line and after being coaxed twice, with the hurt switch off and on. Isolated: a cached
// test build, a throw-away profile (its own first start: the six bundled cards), a fake Claude, no voice; nothing is spent, no user profile.
// How she gets there: the mood engine plays the made-up events on her own card (tests/helpers/hurt-scene.ts hurtState), and her saved mood in
// the throw-away profile (mood-state.json) is replaced while the app is closed; the app then loads and shows it by itself.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/i263-hurt/real-window.ts --out <folder> [--commit <id>] [--models gene,one,mumi] [--moments hurt,coaxed] [--on 0,1]
// Writes <out>/<model>-<moment>-<on|off>-NN.png (a picture every 0.7 s) and <out>/result.json.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { serializeMoodState } from '../../../shared/foundation/mood';
import { setHurtFeelings } from '../../../shared/foundation/mood-hurt';
import { hurtState } from '../../../tests/helpers/hurt-scene';
import { cardOf, MOMENTS, type HurtModel } from './scenes';

const js = (file: string): Promise<Record<string, any>> => import(new URL(file, import.meta.url).href);
const { gateHeavy } = await js('../presence.mjs');
const { launchPretrialApp } = await js('../../pretrial/launcher.mjs');
const { sleep } = await js('../../pretrial/helpers.mjs');
const { addOccupancy, formatOccupancyLine, otherOccupants, removeOccupancy } = await js('../../pretrial/files.mjs');
const { localStamp } = await js('../../pretrial/run.mjs');
const { OCCUPANCY_FILE } = await js('../../test-env/lib.mjs');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const { values } = parseArgs({ options: { out: { type: 'string' }, commit: { type: 'string' }, models: { type: 'string', default: 'gene,one,mumi' }, moments: { type: 'string', default: 'hurt,coaxed' }, on: { type: 'string', default: '0,1' }, shots: { type: 'string', default: '12' } }, strict: true });
if (!values.out) { console.log('real-window.ts --out <folder> [--commit <id>] [--models ...] [--moments ...] [--on 0,1]'); process.exit(0); }
const out = path.resolve(values.out), commit = values.commit ?? execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const models = values.models!.split(',') as HurtModel[], moments = values.moments!.split(','), NAME: Record<HurtModel, RegExp> = { gene: /gene/i, one: /^one\b/i, mumi: /mumi/i };
fs.mkdirSync(out, { recursive: true });
const result: Record<string, unknown> = { commit };

async function shoot(on: boolean): Promise<void> {
  process.env.SOFT_HEARTS_HURT = on ? '1' : '0'; // the prototype's only switch; the launcher passes the environment on
  // no-pet-ok: `pet` is the settings section's own name
  const app = await launchPretrialApp({ commit, mode: 'relay', respond: () => 'none', firstStart: true, firstLanguage: 'zh-CN', settings: { pet: { followMouse: false, fps: 60 }, voice: { enabled: false } }, log: (line: string) => console.error(line) });
  try {
    const cards: { id: string; name: string }[] = await app.controls.evaluate(async () => {
      const desk = (window as any).desktop, got = await desk.getCharacterCards();
      return (Array.isArray(got) ? got : got.cards ?? got.items).map((c: any) => ({ id: c.id, name: c.card?.name ?? c.name }));
    });
    result.cards = cards;
    for (const model of models) {
      const card = cards.find(c => NAME[model].test(c.name)); if (!card) throw new Error(`no ${model} card among ${cards.map(c => c.name).join(', ')}`);
      await app.controls.evaluate((id: string) => (window as any).desktop.activateCharacterCard(id), card.id); await sleep(2500);
      for (const moment of moments) {
        await app.restart(async () => {
          const child = app.electron.process(), gone = new Promise<void>(done => child.once('exit', () => done()));
          await app.controls.evaluate(() => (window as any).desktop.quit()).catch(() => {}); await gone;
          const file = path.join(app.profile, 'mood-state.json'), saved = JSON.parse(fs.readFileSync(file, 'utf8')), mine = saved.profiles.find((p: any) => p.characterId === card.id);
          const made = hurtState({ on, parameters: cardOf(model), ...MOMENTS[moment], endsAt: Date.now() });
          setHurtFeelings(on); mine.state = serializeMoodState(made.state); setHurtFeelings(false); // a hurt is written only with the switch on
          fs.writeFileSync(file, JSON.stringify(saved));
          // Her own-life held pose ("想事情", a hand to her chin) is picked at random whenever a new profile reads as "away": hold her to 陪着你 so
          // the two sides of a pair differ only by the hurt.
          const life = path.join(app.profile, 'her-life.json'), rows: Record<string, unknown> = fs.existsSync(life) ? JSON.parse(fs.readFileSync(life, 'utf8')).characters : {};
          rows[card.id] = { record: { activity: 'company', since: Date.now(), until: Number.MAX_SAFE_INTEGER, source: 'return' }, log: [] };
          fs.writeFileSync(life, JSON.stringify({ version: 1, characters: rows }));
        });
        await sleep(6000);
        const name = `${model}-${moment}-${on ? 'on' : 'off'}`, shots = Number(values.shots);
        for (let i = 0; i < shots; i++) { await app.pet.screenshot({ path: path.join(out, `${name}-${String(i).padStart(2, '0')}.png`), omitBackground: true }); await sleep(400); } // no-pet-ok: the launcher's field name
        result[name] = await app.controls.evaluate(async () => { const v = await (window as any).desktop.getMood?.().catch(() => null); return v ? { characterId: v.characterId, primary: v.snapshot?.primary, hurt: v.snapshot?.hurt ?? null, values: v.snapshot?.values } : null; }).catch(() => null);
        console.error(name, JSON.stringify(result[name]));
      }
    }
    result[`pageErrors-${on ? 'on' : 'off'}`] = [...new Set(app.pageErrors)];
  } finally { fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(result, null, 1)); await app.close().catch(() => {}); }
}

await gateHeavy('i263-real-window', { occupancy: false });
const sign = () => fs.existsSync(OCCUPANCY_FILE) ? fs.readFileSync(OCCUPANCY_FILE, 'utf8') : '';
const others = otherOccupants(sign()); if (others.length) { console.error(`真机占用.md lists someone else; try again later:\n  ${others.join('\n  ')}`); process.exit(2); }
const now = localStamp(), end = localStamp(new Date(Date.now() + 8 * 60_000));
const line = formatOccupancyLine({ who: 'Claude I-263 闹别扭真窗口（scripts/dev/i263-hurt/real-window）', start: `${now.day} ${now.time} ${now.zone}`, end: `约 ${end.time} ${end.zone}`, purpose: '隔离临时配置启动，逐个角色拍照（窗口会出现几分钟）；不出声、不花钱；按用户的 I-030 排队' });
fs.writeFileSync(OCCUPANCY_FILE, addOccupancy(sign(), line), 'utf8');
const unregister = () => { try { fs.writeFileSync(OCCUPANCY_FILE, removeOccupancy(sign(), line), 'utf8'); } catch { /* best effort */ } };
process.once('exit', unregister);
let failed: unknown = null;
try { for (const on of values.on!.split(',')) await shoot(on === '1'); } catch (error) { failed = error; } finally { unregister(); }
if (failed) { console.error('real-window failed:', failed); process.exit(1); }
console.log(out); process.exit(0);
