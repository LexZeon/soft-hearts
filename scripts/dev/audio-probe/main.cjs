// Real Chromium probe (see run.mjs): electron main.cjs <bundle.js> <scenario.js> <result.json>
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), path = require('path'), os = require('os');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'sh-probe-')));
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  await win.loadURL('about:blank');
  const ob = fs.readFileSync(process.argv[2], 'utf8');
  const scenario = fs.readFileSync(process.argv[3], 'utf8');
  try {
    const out = await win.webContents.executeJavaScript(ob + '\n;(async()=>{' + scenario + '})()');
    fs.writeFileSync(process.argv[4], JSON.stringify(out, null, 1));
  } catch (e) { fs.writeFileSync(process.argv[4], JSON.stringify({ error: String(e && e.message) })); }
  app.exit(0);
});
