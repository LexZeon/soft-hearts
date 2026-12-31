// docs/claude/2026-12-25-reply-tail.md: on the way out the tray is destroyed while windows still report (desk:notePageHidden,
// desk:savePetView): the log said "Tray is destroyed". The real shell wiring with a stand-in Electron whose dead tray throws. // no-pet-ok: the existing handler name
import test from 'node:test';
import assert from 'node:assert/strict';
import module from 'node:module';

test('after the tray is released, what still wants to repaint it does nothing instead of throwing', async () => {
  const electron = new URL('./helpers/app-stand-in/electron.ts', import.meta.url).href;
  const hooks = module.registerHooks({ resolve: (specifier, context, next) => specifier === 'electron' ? { url: electron, shortCircuit: true } : specifier === 'original-fs' ? { url: 'node:fs', shortCircuit: true } : next(specifier, context) });
  try {
    (globalThis as Record<string, unknown>).__dirname ??= '.';
    const { Tray } = await import(electron) as { Tray: { prototype: Record<string, (this: { gone?: boolean }) => unknown> } };
    const dead = function (this: { gone?: boolean }) { if (this.gone) throw new Error('Tray is destroyed'); };
    Tray.prototype.setContextMenu = dead; Tray.prototype.setToolTip = dead; Tray.prototype.setImage = dead;
    Tray.prototype.destroy = function () { this.gone = true; };
    Tray.prototype.isDestroyed = function () { return this.gone === true; };
    const shell = await import('../electron/wiring/shell-wiring');
    shell.wireShell({} as never);
    shell.createTray(() => {});
    assert.ok(shell.liveTray());
    shell.releaseShell();
    assert.equal(shell.liveTray(), null);
    assert.doesNotThrow(() => shell.updateTray());
    assert.doesNotThrow(() => shell.syncTray());
  } finally { hooks.deregister(); }
});
