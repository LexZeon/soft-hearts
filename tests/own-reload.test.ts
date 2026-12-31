// 2026-12-25: a page's own location.reload() (「重试」, a lost drawing context after 一键恢复) is a navigation to will-navigate. The guard
// refused it after the page had already taken itself apart (beforeunload), so she was gone from the small window and never came back.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import ts from 'typescript';
import { isOwnReload } from '../electron/foundation/own-reload';
import { wiringFunction } from './helpers/wiring-source';

const guard = new Function('isOwnReload', `${ts.transpileModule(wiringFunction('guardWindowNavigation'), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText}
return guardWindowNavigation;`)(isOwnReload) as (win: unknown) => void;

function stopped(current: string, target: string): boolean {
  const webContents = Object.assign(new EventEmitter(), { getURL: () => current, setWindowOpenHandler: () => {} });
  guard({ webContents });
  let prevented = false;
  webContents.emit('will-navigate', { url: target, preventDefault: () => { prevented = true; } });
  return prevented;
}

const PAGE = 'file:///C:/app/dist/index.html?window=pet'; // no-pet-ok: the companion window's page query

test('a window may load its own page again, and nothing else', () => {
  assert.equal(stopped(PAGE, PAGE), false, 'the page\'s own reload goes through');
  for (const target of ['https://example.com/', 'file:///C:/app/dist/other.html', 'file:///C:/app/dist/index.html',
    `${PAGE}&x=1`, `${PAGE}?`, ''])
    assert.equal(stopped(PAGE, target), true, `refused: ${target}`);
  assert.equal(stopped('', ''), true, 'a window that shows no page yet goes nowhere');
});
