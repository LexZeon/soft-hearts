// DeepSeek C-540 finding 2, the parts that need no browser: the report's scene counter (SoftReporter), its parse, and what SoftLink does with a try
// whose scene is gone. The page's side is in tests/soft-layer-page.test.ts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { SoftLink, type SoftLinkPorts, type SoftStage } from '../electron/stage/soft-link';
import { SoftReporter, type SoftReportFigure } from '../src/stage/deform/soft-report';
import { NO_SOFT_REPORT, parseSoftReport, softSceneKey, type SoftReport } from '../shared/stage/deform-page';

const figure = (): SoftReportFigure => ({ lookSoft() {}, softReport: () => ({ looked: true, supported: true, status: [{ tool: 'grab', usable: true, reason: null, ms: 0.1 }] }), trySoft: () => true });
const sent = (): { reports: SoftReport[]; send: (r: SoftReport) => Promise<boolean> } => { const reports: SoftReport[] = []; return { reports, send: async r => { reports.push(r); return true; } }; };

test('the scene counter goes up with a new figure and with another character on the same figure, and nothing else', () => {
  const clock = { at: 0 }, out = sent(), reporter = new SoftReporter('window', () => clock.at); reporter.connect(out.send);
  const a = figure();
  reporter.tick(a, 'x'); clock.at += 5000; reporter.tick(a, 'x'); clock.at += 5000; reporter.tick(a, 'x');
  assert.ok(out.reports.length >= 1 && out.reports.every(r => r.scene === out.reports[0].scene), 'the same figure and character: one scene');
  const first = out.reports[0].scene;
  reporter.tick(a, 'y'); // another character, the same model: sent at once, not at the next look
  assert.equal(out.reports.at(-1)!.scene, first + 1, 'another character is another scene (and is told without waiting)');
  clock.at += 1; reporter.tick(figure(), 'y');
  assert.equal(out.reports.at(-1)!.scene, first + 2, 'another figure is another scene');
  clock.at += 1; reporter.tick(null, 'y');
  assert.equal(out.reports.at(-1)!.scene, first + 3, 'no figure is a scene of its own');
  reporter.answer({ id: 'try-1', tool: 'any', side: 1 }, a, 'x');
  assert.equal(out.reports.at(-1)!.scene, first + 4, 'an answer carries the scene it was made in');
  assert.deepEqual(Object.keys(out.reports.at(-1)!).includes('scene'), true);
  assert.ok(!JSON.stringify(out.reports.at(-1)).includes('"x"'), 'who she is never crosses');
});

test('the report parse keeps a safe scene number and takes no scene as 0', () => {
  const base = { model: true, looked: false, supported: false, where: 'window', status: [] };
  assert.equal(parseSoftReport({ ...base, scene: 7 })?.scene, 7);
  for (const bad of [-1, 1.5, NaN, '3', null, 2 ** 60]) assert.equal(parseSoftReport({ ...base, scene: bad })?.scene, 0, String(bad));
  assert.equal(parseSoftReport(base)?.scene, 0);
  assert.equal(NO_SOFT_REPORT.scene, 0);
  assert.notEqual(softSceneKey({ ...NO_SOFT_REPORT, model: true, scene: 1 }), softSceneKey({ ...NO_SOFT_REPORT, model: true, scene: 2 }));
});

function world() {
  let shown: SoftStage | null = 'window', n = 0;
  const pushed: SoftReport[] = [];
  const ports: SoftLinkPorts = { shownIn: () => shown, send: () => true, push: r => { pushed.push(r); }, id: () => `try-${++n}`, timeoutMs: 5_000 };
  void shown;
  return { link: new SoftLink(ports), report: (scene: number, answer?: { id: string; ok: boolean }) => ({ model: true, looked: true, supported: true, where: 'window', scene, status: [{ tool: 'grab', usable: true, reason: null, ms: 0.1 }], ...(answer ? { answer } : {}) }) };
}

test('SoftLink: an answer of the scene the try was sent to is delivered', async () => {
  const w = world();
  w.link.report('window', w.report(3));
  const result = w.link.request('grab');
  w.link.report('window', w.report(3, { id: 'try-1', ok: true }));
  assert.equal(await result, 'shown');
});

test('SoftLink: an answer made in another scene is not delivered as this try\'s result (two characters, one model)', async () => {
  const w = world();
  w.link.report('window', w.report(3));
  const result = w.link.request('grab');
  w.link.report('window', w.report(4, { id: 'try-1', ok: true })); // the stage changed scene before it answered
  assert.equal(await result, 'not-ready');
});

test('SoftLink: a report of another scene ends the tries still waiting, so a late answer finds nobody', async () => {
  const w = world();
  w.link.report('window', w.report(3));
  const result = w.link.request('grab');
  w.link.report('window', w.report(4)); // no answer: the scene simply changed
  assert.equal(await Promise.race([result, new Promise(resolve => setTimeout(() => resolve('still waiting'), 150))]), 'not-ready', 'ended at once, not by the 5 s timeout');
  const another = w.link.request('grab');
  w.link.report('window', w.report(4, { id: 'try-1', ok: true })); // the old try's answer, late: ignored
  w.link.report('window', w.report(4, { id: 'try-2', ok: false }));
  assert.equal(await another, 'cannot');
});

test('SoftLink: another stage\'s report does not end this stage\'s waiting try', async () => {
  const w = world();
  w.link.report('window', w.report(3));
  const result = w.link.request('grab');
  w.link.report('unbound', { ...w.report(9), where: 'unbound' });
  w.link.report('window', w.report(3, { id: 'try-1', ok: true }));
  assert.equal(await result, 'shown');
});
