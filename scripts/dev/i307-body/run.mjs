// I-307: plays the sheet of ./stage-page.ts to the real window stage, per model and per set of switches.
//   node scripts/dev/heavy.mjs --label i307 -- node scripts/dev/i307-body/run.mjs <out folder> <jobs.json> [extra model folder]
// jobs: [{ name, model: gene|mumi|one|synthetic, card, flags, physics, seconds, shots: [t…] }]. Writes <out>/<name>.json and <name>-NN.jpg.
import fs from 'node:fs';
import path from 'node:path';
import { openPage, ORIGIN, SOURCES } from './page.mjs';

const out = path.resolve(process.argv[2]), jobs = JSON.parse(fs.readFileSync(process.argv[3], 'utf8')), extra = process.argv[4] ?? null;
fs.mkdirSync(out, { recursive: true });
for (const job of jobs) {
  const { page, close } = await openPage('stage-page.ts', extra);
  const url = job.model === 'synthetic' ? `${ORIGIN}/extra/synthetic.vrm` : `${ORIGIN}/${SOURCES[job.model]}`;
  try {
    const started = Date.now();
    const result = await page.evaluate(ask => window.i307(ask), { fps: 30, physics: true, shots: [], seconds: 140, card: job.model === 'synthetic' ? 'one' : job.model, ...job, url });
    result.shots.forEach((s, i) => fs.writeFileSync(path.join(out, `${job.name}-${String(i).padStart(2, '0')}.jpg`), Buffer.from(s.image, 'base64')));
    fs.writeFileSync(path.join(out, `${job.name}.json`), JSON.stringify({ job, info: result.info, rows: result.rows }));
    console.log(job.name, result.rows.length, 'frames', Date.now() - started, 'ms', JSON.stringify(result.info.notes), JSON.stringify(result.info.errors).slice(0, 300), 'hairBones', result.info.hairBones);
  } catch (error) { console.log(job.name, 'FAILED', String(error).slice(0, 600)); }
  finally { await close(); }
}
process.exit(0);
