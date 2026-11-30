// no-pet-ok-file: checks the small window's CSS file and class names, which carry the old word
/** I-258: the call button and call hints in the small window are not squeezed to 30x30 and sit on a solid card (rule-level check on pet.css). */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const css = readFileSync(new URL('../src/stage/pet.css', import.meta.url), 'utf8');

/** Declarations of every rule whose selector list contains `selector` exactly, merged in file order (later wins). */
function declarationsFor(selector: string): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const match of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!match[1].split(',').map(part => part.trim()).includes(selector)) continue;
    for (const declaration of match[2].split(';')) {
      const at = declaration.indexOf(':');
      if (at > 0) merged[declaration.slice(0, at).trim()] = declaration.slice(at + 1).trim();
    }
  }
  return merged;
}

test('call buttons and hint buttons in the small window take their own width', () => {
  for (const selector of ['.pet-chat .voice-action-slot .voice-call-button', '.pet-chat .voice-action-slot .voice-call-devices button']) {
    const rule = declarationsFor(selector);
    assert.equal(rule.width, 'auto', `${selector} must override the 30px of .pet-chat button`);
    assert.equal(rule.height, 'auto', selector);
    assert.equal(rule['white-space'], 'nowrap', `${selector}: a label never breaks inside the pill`);
  }
  assert.equal(declarationsFor('.pet-chat button').width, '30px', 'the toolbar buttons stay square');
});

test('the hint card has a solid dark background and its lines wrap instead of overlapping', () => {
  const card = declarationsFor('.pet-chat .voice-action-slot .voice-call-devices');
  const background = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(card.background ?? '');
  assert.ok(background, 'a hex background');
  assert.ok(parseInt(background[2] ?? 'ff', 16) >= 0xe6, 'opaque enough that words behind the transparent window do not show through');
  const channels = [0, 2, 4].map(at => parseInt(background[1].slice(at, at + 2), 16));
  assert.ok(Math.max(...channels) < 0x60, 'dark');
  const line = declarationsFor('.pet-chat .voice-action-slot .voice-call-devices p');
  assert.equal(line.display, 'flex');
  assert.equal(line['flex-wrap'], 'wrap');
});

test('hanging up stays red in the small window', () => {
  const on = declarationsFor('.pet-chat .voice-action-slot .voice-call-button.is-on');
  assert.equal(on.background, '#6b2e2e');
});
