import assert from 'node:assert/strict';
import { _electron as electron } from 'playwright';
import { openChatPanel } from './lib/control-navigation.mjs';
import { foldAll, openMoreMenu, showSenseStrip } from './lib/ui-drive.mjs';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { createClaudeIsolation } from './lib/claude-smoke-fixture.mjs';

// I-264: the small window's old toolbar fold (the ">" key) is 「收起这排按钮」 now (src/stage/window-controls/fold-all.ts): it hides the strip, the talk bar and
// every panel and leaves only her; a click on her brings it back. This smoke keeps what the old one checked: the start is unfolded, folding removes the
// controls from layout, hit testing and Tab order, nothing the user set changes (draft, model, bounds, settings, media), hide/show keeps the fold,
// and a restart starts unfolded. Public Gene and a disposable profile only; no chat, network service, capture, user profile or desktop image.
const workspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appDirectory = path.resolve(process.env.MMD_TEST_APP_DIR || workspace);
const output = path.join(workspace, '.local/toolbar-collapse-smoke');
const temporary = await mkdtemp(path.join(os.tmpdir(), 'soft-toolbar-collapse-'));
const profile = path.join(temporary, 'profile');
await mkdir(profile); await mkdir(output, { recursive: true });
const checks = [], errors = [], geometry = [], processIds = [];
let instance, pet, controls, report, phase = 'launch', closedInstances = 0, claude;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const check = name => { checks.push(name); console.log(`PASS ${name}`); };
async function poll(predicate, label, timeout = 20000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { if (await predicate()) return; await pause(60); }
  throw new Error(`Timed out: ${label}`);
}
async function launch() {
  claude ??= await createClaudeIsolation();
  const env = claude.environment({ ...process.env, MMD_DESK_USER_DATA: profile });
  for (const key of ['ELECTRON_RUN_AS_NODE', 'VITE_DEV_SERVER_URL', 'MMD_TEST_CODEX', 'MMD_TEST_LOCAL_URL', 'MMD_TEST_LOCAL_MODEL']) delete env[key];
  instance = await electron.launch({ ...(process.env.MMD_TEST_EXE ? {
    executablePath: path.resolve(process.env.MMD_TEST_EXE), args: [`--user-data-dir=${profile}`],
  } : { args: [appDirectory, `--user-data-dir=${profile}`] }), cwd: appDirectory, env });
  processIds.push(instance.process().pid);
  await instance.firstWindow();
  assert.equal(path.resolve(await instance.evaluate(({ app }) => app.getPath('userData'))), path.resolve(profile));
  await instance.evaluate(({ session }) => {
    globalThis.__toolbarNetwork = []; globalThis.__toolbarPermissions = [];
    globalThis.fetch = () => { globalThis.__toolbarNetwork.push('host fetch'); return Promise.reject(Error('Toolbar fixture blocks remote requests.')); };
    session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_details, callback) => {
      globalThis.__toolbarNetwork.push('renderer request'); callback({ cancel: true });
    });
    session.defaultSession.setPermissionRequestHandler((_web, permission, callback) => { globalThis.__toolbarPermissions.push(permission); callback(false); });
  });
  await poll(() => {
    pet = instance.windows().find(page => /index\.html(?:\?|$)/.test(page.url()) && new URL(page.url()).searchParams.has('pet'));
    controls = instance.windows().find(page => /index\.html(?:\?|$)/.test(page.url()) && !new URL(page.url()).searchParams.has('pet'));
    return pet && controls;
  }, 'trusted pet and controls windows');
  for (const page of instance.windows()) page.on('pageerror', error => errors.push(error.message));
  await pet.waitForSelector('#ub-more', { state: 'attached' }); // no-pet-ok: an existing element id or the script variable of the companion window
  await openChatPanel(controls); // I-264: the control window opens on the home page
  await controls.evaluate(() => window.desktop.useBundledModel());
  await poll(() => pet.evaluate(() => /模型已就绪|VMD 播放中/.test(document.getElementById('pet-status').textContent)), 'Gene rendered', 30000);
}
async function close() {
  if (!instance) return;
  const owned = instance, child = owned.process(); instance = null;
  await owned.close();
  if (child.exitCode === null) await new Promise(resolve => child.once('exit', resolve));
  closedInstances++;
}
const folded = expected => poll(() => pet.evaluate(value => document.body.classList.contains('ub-folded') === value, expected), expected ? 'folded interface' : 'unfolded interface'); // no-pet-ok: an existing element id or the script variable of the companion window
async function clickHer() {
  const box = await pet.locator('#stage').boundingBox(); assert.ok(box); // no-pet-ok: an existing element id or the script variable of the companion window
  await pet.mouse.click(box.x + box.width / 2, box.y + box.height / 2); // no-pet-ok: an existing element id or the script variable of the companion window
}
async function state() {
  const settings = await pet.evaluate(async () => {
    const [value, runtime, audio] = await Promise.all([window.desktop.getSettings(), window.desktop.getRuntimeState(), window.desktop.getSystemAudioState()]);
    const asset = item => item ? { path: item.path, name: item.name } : null;
    return { model: asset(value.model), motion: asset(value.motion), layers: value.motionLayers ? { gesture: asset(value.motionLayers.gesture), expression: asset(value.motionLayers.expression) } : null,
      camera: value.camera, pet: value.pet, provider: value.provider, persona: value.persona, voice: value.voice, agent: value.agent, tts: value.tts, runtime, audio };
  });
  const bounds = await instance.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(win => /index\.html(?:\?|$)/.test(win.webContents.getURL()) && new URL(win.webContents.getURL()).searchParams.has('pet')).getBounds());
  return { settings, bounds };
}
async function safe() {
  const value = await state();
  assert.equal(value.settings.runtime.voiceInput, false); assert.equal(value.settings.runtime.screenSharing, false); assert.equal(value.settings.runtime.cameraSharing, false); assert.equal(value.settings.audio.active, false);
  assert.deepEqual(await instance.evaluate(() => globalThis.__toolbarNetwork), []);
  assert.deepEqual(await instance.evaluate(() => globalThis.__toolbarPermissions), []);
}
const PARTS = ['#pet-toolbar', '.pet-chat', '#ub-more-panel', '#ub-sense-dots']; // no-pet-ok: an existing element id or the script variable of the companion window
try {
  await writeFile(path.join(profile, 'settings.json'), JSON.stringify({ version: 1, model: null, motion: null,
    provider: { kind: 'claude', model: '' }, persona: 'Public toolbar fixture.', // Never chats: Claude Code is an inert placeholder here.
    pet: { visible: true, alwaysOnTop: true, clickThrough: false, followMouse: false, scale: 1, fps: 24 },
    voice: { enabled: false, voiceURI: '', rate: 1, volume: 0 }, tts: { provider: 'system', apiHost: '', apiKey: '', introduced: true } }));
  await launch(); await folded(false); await showSenseStrip(pet); await safe(); // no-pet-ok: an existing element id or the script variable of the companion window
  const more = pet.locator('#ub-more'); // no-pet-ok: an existing element id or the script variable of the companion window
  await more.hover();
  await poll(() => pet.evaluate(() => !document.getElementById('pet-tooltip').classList.contains('hidden') && /更多/.test(document.getElementById('pet-tooltip').textContent)), 'the 「更多」 key tooltip'); // no-pet-ok: an existing element id or the script variable of the companion window
  const initial = await state();
  const expanded = await pet.locator('#pet-toolbar').boundingBox(); assert.ok(expanded && expanded.width > 100);
  await pet.locator('#pet-toolbar').screenshot({ path: path.join(output, 'toolbar-expanded.png') });
  check('startup is unfolded, the sense strip shows and the 「更多」 key has its hover words');
  phase = 'fold';
  await foldAll(pet); await folded(true); // no-pet-ok: an existing element id or the script variable of the companion window
  const hidden = await pet.evaluate(parts => parts.map(selector => { // no-pet-ok: an existing element id or the script variable of the companion window
    const node = document.querySelector(selector);
    if (node && (getComputedStyle(node).display !== 'none' || node.getClientRects().length)) throw Error(`Folded part remains in layout: ${selector}`);
    return selector;
  }), PARTS);
  geometry.push({ expanded: { width: expanded.width, height: expanded.height }, hidden });
  const point = { x: expanded.x + 12, y: expanded.y + 18 };
  assert.equal(await pet.evaluate(p => Boolean(document.elementFromPoint(p.x, p.y)?.closest('#pet-toolbar, .pet-chat')), point), false, 'no transparent bar intercepts the model'); // no-pet-ok: an existing element id or the script variable of the companion window
  await pet.mouse.move(point.x, point.y); await pause(1100); await folded(true); // no-pet-ok: an existing element id or the script variable of the companion window
  check('folding removes the strip, the talk bar and 「更多」 from layout and hit testing; pointer motion does not bring them back');
  phase = 'keyboard';
  await pet.evaluate(() => document.activeElement?.blur()); // no-pet-ok: an existing element id or the script variable of the companion window
  for (let index = 0; index < 12; index++) {
    await pet.keyboard.press('Tab');
    assert.equal(await pet.evaluate(() => Boolean(document.activeElement?.closest('#pet-toolbar, .pet-chat, #ub-more-panel'))), false, 'Tab cannot focus a folded control'); // no-pet-ok: an existing element id or the script variable of the companion window
  }
  check('folded controls leave the Tab order');
  phase = 'unfold-by-her';
  await clickHer(); await folded(false);
  assert.equal(await pet.evaluate(() => document.activeElement?.id), 'chat-input', 'the click on her only opens the talk box'); // no-pet-ok: an existing element id or the script variable of the companion window
  check('a click on her brings the interface back and focuses the talk box');
  phase = 'state-preservation';
  await pet.locator('#chat-input').fill('未发送的工具栏测试草稿');
  await foldAll(pet); await folded(true); // no-pet-ok: an existing element id or the script variable of the companion window
  assert.equal(await pet.locator('#chat-input').inputValue(), '未发送的工具栏测试草稿');
  assert.deepEqual(await state(), initial); await safe();
  check('folding preserves draft, model, camera, native bounds, settings and all disabled media');
  phase = 'hide-show';
  for (const visible of [false, true]) {
    await instance.evaluate(({ BrowserWindow }, show) => {
      const owner = BrowserWindow.getAllWindows().find(win => /index\.html(?:\?|$)/.test(win.webContents.getURL()) && new URL(win.webContents.getURL()).searchParams.has('pet'));
      show ? owner.showInactive() : owner.hide();
    }, visible);
    await poll(() => instance.evaluate(({ BrowserWindow }, show) => BrowserWindow.getAllWindows().find(win => /index\.html(?:\?|$)/.test(win.webContents.getURL()) && new URL(win.webContents.getURL()).searchParams.has('pet')).isVisible() === show, visible), 'native visibility'); // no-pet-ok: an existing element id or the script variable of the companion window
  }
  await folded(true); await safe();
  assert.equal(await pet.locator('#chat-input').inputValue(), '未发送的工具栏测试草稿');
  check('hide and show keep the folded state and the draft');
  phase = 'restart'; await close(); await launch(); await folded(false); await openMoreMenu(pet); await safe(); // no-pet-ok: an existing element id or the script variable of the companion window
  assert.deepEqual(errors, []);
  check('a full restart with the same disposable profile starts unfolded; no preference is persisted');
  report = { ok: true };
} catch (error) { report = { ok: false, phase, failure: error.stack ?? String(error) }; console.error(error); process.exitCode = 1; }
finally {
  await close().catch(error => { errors.push(`owned close: ${error.message}`); process.exitCode = 1; });
  Object.assign(report ??= { ok: false }, { checks, errors, geometry, processIds, closedInstances,
    applicationMode: process.env.MMD_TEST_EXE ? 'packaged' : 'source',
    limits: ['Controlled Electron/CDP keyboard and mouse input is not physical input acceptance.', 'All media remained disabled; no capture, cloud, normal profile or desktop screenshots were used.'] });
  await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  const resolved = path.resolve(temporary); assert.equal(path.dirname(resolved), path.resolve(os.tmpdir())); assert.ok(path.basename(resolved).startsWith('soft-toolbar-collapse-'));
  await rm(resolved, { recursive: true, force: true });
}
