// Can her mood be seen on her? The photo booth: the three bundled characters in the REAL companion window, eight states each, one sheet per
// state (8 whole-body pictures over 12 seconds, 8 of her face), and every drawn frame's numbers. docs/claude/2026-12-23-mood-you-can-see.md
//
//   node node_modules/tsx/dist/cli.mjs scripts/dev/mood-see/booth.ts --out <folder> [--commit <id>] [--models one,gene,mumi] [--states calm,happy,...] [--free-life] [--show]
//   node scripts/dev/mood-see/blind.mjs <that folder> <folder for set-NN.png> <answers.json>        sheets under random names, the answers elsewhere
//   node scripts/dev/mood-see/report.mjs <that folder>                                              the table: each state against calm
//
// Writes <out>/<model>-<state>.png, <model>-<state>.json (rows, her mood as the app read it) and run.json.
// Isolated: a cached test build, a throw-away profile (its own first start), a fake Claude that never answers, no voice, nothing spent. The
// pictures are drawn from her scene alone (./in-page.js), so nothing else on the screen can be in them. About 9 minutes a character: her
// boredom has to grow (4.5 minutes at the fastest rate the app's own mood panel allows).
// Held the same in every state so that only the mood differs: the cursor is not followed, her own activity is 陪着你 (--free-life: hers to pick).
// --shade <colour>: what is behind her in the pictures (a light one: how she stands over a light desktop).
// --show: 心情看得出来 on (off by default; docs/claude/2026-12-23-mood-show.md), so one build gives before and after.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createMoodState, serializeMoodState, type MoodState } from '../../../shared/foundation/mood';
import { setHurtFeelings } from '../../../shared/foundation/mood-hurt';
import { moodPresetValues } from '../../../shared/foundation/mood-presets';
import { hurtState } from '../../../tests/helpers/hurt-scene';
import { cardOf } from '../i263-hurt/scenes';
import { SEE_MODELS, SEE_STATES, type SeeModel, type SeeState } from './states';

const js = (file: string): Promise<Record<string, any>> => import(new URL(file, import.meta.url).href);
const { launchPretrialApp } = await js('../../pretrial/launcher.mjs');
const { setDeveloperMode, sleep, testCommand } = await js('../../pretrial/helpers.mjs');

const here = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(here, '../../..');
const { values: args } = parseArgs({ options: { out: { type: 'string' }, commit: { type: 'string' }, models: { type: 'string' }, states: { type: 'string' }, seconds: { type: 'string', default: '12' }, 'free-life': { type: 'boolean', default: false }, show: { type: 'boolean', default: false }, shade: { type: 'string', default: '#8898a6' } } });
if (!args.out) { console.log('booth.ts --out <folder> [--commit <id>] [--models one,gene,mumi] [--states ...] [--free-life]'); process.exit(0); }
const out = path.resolve(args.out), seconds = Number(args.seconds), SHOTS = 8, SETTLE_S = 9;
const commit = args.commit ?? execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const models = (args.models?.split(',') ?? [...SEE_MODELS]) as SeeModel[], states = SEE_STATES.filter(s => !args.states || args.states.split(',').includes(s.id));
const NAME: Record<SeeModel, RegExp> = { gene: /gene/i, one: /^one\b/i, mumi: /mumi/i }, IN_PAGE = fs.readFileSync(path.join(here, 'in-page.js'), 'utf8'), SHEET = fs.readFileSync(path.join(here, 'sheet-in-page.js'), 'utf8');
fs.mkdirSync(out, { recursive: true });
// A folder may be filled in several runs (one character or one state again): what is already in it stays listed.
const earlier: { states?: { id: string }[] } = fs.existsSync(path.join(out, 'run.json')) ? JSON.parse(fs.readFileSync(path.join(out, 'run.json'), 'utf8')) : {};
const run: Record<string, unknown> = { commit, seconds, freeLife: args['free-life'], show: args.show, states: [...(earlier.states ?? []).filter(s => !states.some(now => now.id === s.id)), ...states.map(({ id, name, note }) => ({ id, name, note }))] };

const app = await launchPretrialApp({ commit, windowTimeoutMs: 240_000, mode: 'relay', respond: () => 'none', firstStart: true, firstLanguage: 'zh-CN', log: (line: string) => console.error(line),
  // no-pet-ok: `pet` is the launcher's and the settings' own name for her window
  settings: { pet: { followMouse: false, fps: 60 }, voice: { enabled: false }, waitForAnswer: false }, extraArgs: [...(args.show ? ['--pet-window-diagnostics'] : []), '--mute-audio', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const her = () => app.pet; // no-pet-ok: the launcher's field name
const desk = (fn: string, ...given: unknown[]) => app.controls.evaluate(({ fn, given }: { fn: string; given: unknown[] }) => (window as any).desktop[fn](...given), { fn, given });

/** A saved mood for this state (written while the app is closed). */
function savedState(model: SeeModel, state: SeeState): MoodState {
  const parameters = cardOf(model);
  if (state.hurt) { const made = hurtState({ on: true, parameters, kind: state.hurt, endsAt: Date.now() }); setHurtFeelings(true); try { return serializeMoodState(made.state); } finally { setHurtFeelings(false); } }
  const fresh = createMoodState(Date.now(), parameters);
  return serializeMoodState({ ...fresh, values: moodPresetValues({ levels: state.levels ?? {} } as never, parameters) });
}
/** The app closed through its own quit, her saved mood and what she is doing written, and opened again. */
async function reopen(cardId: string, state: MoodState | null): Promise<void> {
  await app.restart(async () => {
    const child = app.electron.process(), gone = new Promise<void>(done => child.once('exit', () => done()));
    await app.controls.evaluate(() => (window as any).desktop.quit()).catch(() => {}); await gone;
    if (state) { const file = path.join(app.profile, 'mood-state.json'), saved = JSON.parse(fs.readFileSync(file, 'utf8')); saved.profiles.find((p: any) => p.characterId === cardId).state = state; fs.writeFileSync(file, JSON.stringify(saved)); }
    // What the edition the user lives with opens early (I-307). Written here, not by the launcher: any .json in the folder makes the profile not a first start, and then only Gene is installed.
    fs.writeFileSync(path.join(app.profile, 'early-features.json'), JSON.stringify({ open: true }));
    if (args['free-life']) return;
    const life = path.join(app.profile, 'her-life.json'), rows = fs.existsSync(life) ? JSON.parse(fs.readFileSync(life, 'utf8')).characters : {};
    // `start`, not `return`: company kept because the user came back is over as soon as nobody types (shared/stage/her-life.ts stepHerLife).
    rows[cardId] = { record: { activity: 'company', since: Date.now(), until: Number.MAX_SAFE_INTEGER, source: 'start' }, log: [] };
    fs.writeFileSync(life, JSON.stringify({ version: 1, characters: rows }));
  });
  await setDeveloperMode(app, true); await eyes();
}
/** The booth's own part in her window. */
async function eyes(): Promise<void> {
  await her().evaluate(IN_PAGE);
  if (args.show && !await her().evaluate(() => { const trial = (window as any).__moodShowTrial; trial?.set(true); return trial?.on() === true; })) throw new Error('this build cannot show it (or the window has no diagnostics flag)');
  for (let i = 0; i < 100; i++) { if (await her().evaluate(() => (window as any).__see.ready())) return; await sleep(200); }
  throw new Error('her scene was not found');
}
const boredom = async (): Promise<number> => (await desk('getMood')).snapshot.boredom;
async function grow(level: number): Promise<void> {
  const view = await desk('getMood'), p = structuredClone(view.parameters); p.boredom.graceMs = 0; p.boredom.perMinute = 20;
  await desk('setMoodParameters', p, { characterId: view.characterId, token: view.token });
  const until = Date.now() + 7 * 60_000; while (await boredom() < level && Date.now() < until) await sleep(2_000);
  const now = await desk('getMood'); await desk('setMoodParameters', view.parameters, { characterId: now.characterId, token: now.token });
}
async function take(model: SeeModel, name: string): Promise<void> {
  const before = await desk('getMood'), shots: { w: number; h: number; body: string; face: string; shade?: string }[] = [];
  await her().evaluate(() => (window as any).__see.start());
  const from = Date.now();
  for (let i = 0; i < SHOTS; i++) {
    const at = from + (i + 0.5) / SHOTS * seconds * 1000; if (at > Date.now()) await sleep(at - Date.now());
    shots.push({ ...await her().evaluate((ask: object) => (window as any).__see.shoot(ask), { bodyH: 640, face: 320, shade: args.shade }), shade: args.shade });
  }
  await sleep(Math.max(0, from + seconds * 1000 - Date.now()));
  const rows = await her().evaluate(() => (window as any).__see.stop()), readouts = await her().evaluate(() => (window as any).__see.readouts()), after = await desk('getMood');
  const mood = (v: any) => ({ primary: v.snapshot.primary, companion: v.snapshot.companion, context: v.snapshot.context, values: v.snapshot.values, boredom: v.snapshot.boredom, longing: v.snapshot.longing, hurt: v.snapshot.hurt ? { kind: v.snapshot.hurt.kind, depth: v.snapshot.hurt.depth } : null, A: v.fatigue?.A, F: v.fatigue?.F, phase: v.fatigue?.phase });
  fs.writeFileSync(path.join(out, `${model}-${name}.json`), JSON.stringify({ model, state: name, baseline: before.parameters.baseline, intensity: before.parameters.intensity, before: mood(before), after: mood(after), readouts, rows }));
  const png = await app.controls.evaluate(`(${SHEET.slice(SHEET.indexOf('async'))})(${JSON.stringify(shots)})`);
  fs.writeFileSync(path.join(out, `${model}-${name}.png`), Buffer.from(png, 'base64'));
  console.error(model, name, JSON.stringify(mood(before)), rows.length, 'rows');
}

try {
  const list = (): Promise<{ id: string; name: string }[]> => app.controls.evaluate(async () => { const got = await (window as any).desktop.getCharacterCards(); return (Array.isArray(got) ? got : got.cards ?? got.items).map((c: any) => ({ id: c.id, name: c.card?.name ?? c.name })); });
  let cards = await list(); // a first start brings its cards one after another
  for (let i = 0; i < 60 && !models.every(model => cards.some(c => NAME[model].test(c.name))); i++) { await sleep(1_000); cards = await list(); }
  for (const model of models) {
    const card = cards.find(c => NAME[model].test(c.name)); if (!card) throw new Error(`no ${model} among ${cards.map(c => c.name).join(', ')}`);
    await desk('activateCharacterCard', card.id); await sleep(3_000);
    await reopen(card.id, null); await sleep(4_000);
    // Tired last: it ends her company (she turns drowsy, and picks something of her own after it).
    const commands = states.filter(s => s.by === 'command' && s.id !== 'sleepy'), tired = states.filter(s => s.id === 'sleepy'), calm = SEE_STATES[0];
    const commanded = async (list: readonly SeeState[]): Promise<void> => { for (const state of list) { await testCommand(app.controls, calm.command); await sleep(1_000); if (state !== calm) await testCommand(app.controls, state.command); await sleep(SETTLE_S * 1000); await take(model, state.id); } };
    await commanded(commands);
    // Calm twice more, so that "her ordinary small moves" are not one lucky 12 seconds.
    if (commands.includes(calm)) for (const again of ['calm-2', 'calm-3']) { await testCommand(app.controls, calm.command); await sleep(SETTLE_S * 1000); await take(model, again); }
    await commanded(tired);
    for (const state of states.filter(s => s.by === 'saved' && !s.boredom)) { await reopen(card.id, savedState(model, state)); await sleep(6_000); await take(model, state.id); }
    const bored = states.find(s => s.boredom);
    if (bored) { await testCommand(app.controls, calm.command); await grow(bored.boredom!); await sleep(3_000); await take(model, bored.id); }
  }
  run.pageErrors = [...new Set(app.pageErrors)];
} catch (error) { run.error = String((error as Error).stack ?? error); console.error(run.error); process.exitCode = 1; } finally { fs.writeFileSync(path.join(out, 'run.json'), JSON.stringify(run, null, 1)); await app.close().catch(() => {}); }
console.log(out); process.exit();
