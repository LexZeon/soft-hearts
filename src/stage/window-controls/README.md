<!-- no-pet-ok-file: names the existing element ids and class names of the small window (pet-toolbar, pet-camera-sharing, ...) -->
# src/stage/window-controls: the small window's controls (I-259, interface B 「上看下说」)

The small window is the companion window (not the full-screen Unbound). This folder holds how its controls are listed, laid out and
folded. Plan and decisions: `docs/claude/2026-11-28-i259-window-b-plan.md`; what was built and how it was checked:
`docs/claude/2026-11-28-i259-round1.md` (steps 0-3) and `docs/claude/2026-11-28-i259-round2.md` (steps 4-7).

**This is the default and only interface (I-264 part C, 2026-11-30, owner: "新ui没问题。" "做好启动直接以新的ui启动。只备份老版本。").** All seven steps are always on; there is no switch, no settings section and no old code path (the old interface, its seven switches and `legacy-toolbar.ts` were deleted on 2026-11-30). Nothing reads the page-storage key an old developer section wrote (`soft-hearts.window-ui.v1`), so a profile that still holds it starts in the new interface; the key is left where it is. The seven names below stay as the names of the parts of the code and the tests. The old interface is backed up by git (tag `ui-before-rewrite-2026-11-29`). Records: `docs/claude/2026-11-30-i264-c-window-default.md`, `docs/claude/2026-11-30-old-window-ui-removed.md`.

| step | name | what it does | needs |
| --- | --- | --- | --- |
| 0 | 登记表 | every control is one row of `registry.ts`; the toolbar, the strip and the panel are generated from the table | |
| 1 | 底栏 | phone, talk box, send or stop on one line; the call status is the talk box's placeholder; 「在这里和她说话」 the first time; the stop key shows by itself while she speaks | 0 |
| 2 | 感知条 | camera, screen, watch together, listen together at the top right with an "on" dot; a sense that is on keeps a small icon you cannot click | 0 |
| 3 | 「更多」和全部收起 | ten less-used buttons in the 「更多」 panel (Esc closes it); 「收起这排按钮」 hides everything but her | 2 |
| 4 | 面板瘦身 (slimPanels) | camera, screen-sharing options, listen-together, profile, full reply and the ▾ source lists rise from just above the talk bar, at most 33.3vh, Esc closes only the panel, one at a time; the camera panel's long notes fold behind 「长说明 ▸」 | 3 |
| 5 | 提示位置 (hintAbove) | the call's one hint (I-258 queue, untouched) sits just above the talk bar, solid, in sight while it has something to say; the voice level line (「音量偏低，请靠近麦克风」, `#pet-voice-state`) is moved into the same row and the two take turns, the hint first (round 3) | 1 |
| 6 | 窄窗口折叠 (narrowFold) | a strip too narrow for its keys folds the less important off-keys into 「更多」 (registry `order`, bigger folds first); a sense that is on never folds. Round 3: the talk box keeps at least 76 px (`narrow-bar.ts`): the look keys fold into 「更多」 (「让她看看我」 first), then the phone and send keys shrink (never fold), the placeholder takes a shorter wording that fits; the strip's tooltips keep the width their words need | 3 |

## Files

- `registry.ts`: the table (`CONTROLS`), the buttons that are not in the toolbar (`OTHER_BUTTONS`), the markup builders.
- `texts.ts`: the words and English the new interface adds. `window-controls.css`: every rule is under `body.pet-mode` (the small window's body; the control window never has it), the talk bar's `.ub-bar`, or the state class `ub-folded`.
- `bottom-bar.ts` (step 1), `senses-strip.ts` (step 2), `more-menu.ts` and `fold-all.ts` (step 3): pure decisions plus a thin DOM part.
- `panels.ts` (step 4: one at a time, Esc, the camera panel's folded notes), `hint-above.ts` (step 5: how much room the hint takes), `narrow-fold.ts`
  (step 6: which keys fold, and the DOM move). `window-panels.css` is the stylesheet of steps 4-6 (every rule under `body.pet-mode`); in a window lower than 290 px it also puts the setting card over the strip, with what is now and what is suggested first, and in every size keeps room for that line however many choices there are (`docs/claude/2026-12-27-walk-c2749-fixes.md`). `window-switches.css` draws the tick boxes inside those panels as switches (same scope).
- `narrow-bar.ts` (round 3, step 6): the talk bar in a narrow window: `planBar` (which look keys fold, whether phone and send shrink), `fitText` (the placeholder wording that fits), `NarrowBar` (moves the two look buttons into 「更多」 and home again). It runs at the end of `NarrowFold.layout`. Real widths: the small window is 200 px wide at the least (scale 0.5, or dragging), so 150 and 170 are a safety margin. Record: `docs/claude/2026-11-28-i259-round2.md`, 「收尾」.
- Wiring: `src/wiring/window-controls-wiring.ts` and `src/wiring/window-panels-wiring.ts` join them to the page (`renderPet` in `src/stage/PetUI.ts` draws the markup from the table).

Keyboard: Tab walks the bar as it is seen (phone, talk box, send), and what closes hands the focus back (`src/foundation/focus-back.ts`, the one rule).

## How to add a button

1. Add a row to `CONTROLS` in `registry.ts`: `id`, `zone` (`senses` = the top-right strip, `more` = the 「更多」 panel), `order`, `icon` (from
   `src/foundation/icons.ts`), `title` (the hover words) and `aria`, `moreLabel` for the panel. A control that touches a sense or privacy
   (camera, screen, microphone, watching, listening) must spread `SENSE`: it then has `dot`, `keepIcon` and `stateFrom`, lights an "on" dot and keeps a
   small icon (I-161). Put the id in the expected list in `tests/i259-window-registry.test.ts`.
   (A button that is not pressed while part of it is on sets `data-live="true"`: 「和她一起看」 with only its dialogue. The strip keeps its icon too.)
2. Give every Chinese text English: `shared/foundation/ui-copy.en.ts` or `texts.ts`. A test fails for a missing English.
3. Whatever the button does stays where it was (the button keeps its id; `src/stage/PetUI.ts` and `src/stage/companion-toolbar.ts` still wire it).
4. A new floating panel: list it in `src/stage/pet-popups.ts` and in `FOLDED_PARTS` (`fold-all.ts`) and in the folded rule of the stylesheet; to make it a slim panel add its key to `SLIM_PANELS` (`panels.ts`) and its selector to the slim rule in `window-panels.css`. A test fails otherwise.
5. A hint for the user does not get its own bar: it goes through the call hint queue (`src/voice/voice-call/call-bar-queue.ts`).
6. Run `node scripts/dev/test-affected.mjs`; a button nobody registered, a missing hover text or English, a sense without its dot, a part that
   is not hidden when folded all fail. Mutation checks for these: `node scripts/dev/mutate.mjs --part stage --id I259-1-sense-no-dot` (ids `I259-*`).

## Each sense that is on shows in one place (I-161)

The strip out: its lit key. The strip not showing: its small icon at the top right (not clickable). The strip folded to its ">" key (step 2 without 3): the
small icons stay. Folded away (「收起这排按钮」): nothing. The call's green point (`.voice-call-dot`) is not drawn with the strip on: the microphone has its own small
icon and the dot on 「更多」. 「给她看看屏幕」 / 「让她看看我」 are buttons that do something, not signs: they have their own slots in the bar. Tests: `tests/i259-window-one-place.test.ts`.

## Rules this keeps (the plan's section seven)

Click-through (W1, W1b) is unchanged: the bars only move controls. A hidden part is `opacity:0` or `display:none`, the small icons have
`pointer-events:none`, the talk bar's background is a real element so its gaps do not leak clicks (`tests/i259-window-geometry.test.ts`).
Folding only draws less: nothing that is on stops (I-028); a click on her brings it back and is not a touch on her (I-194).

**One exception, the call dot (I-298, decided 12-19):** only while a voice call is open, 「收起这排按钮」 leaves one small dot (`#ub-call-dot`, one colour, top right) so the open call and microphone stay in sight; a click on it brings the buttons back (nothing else changes). With no call open nothing stays. `fold-all.ts` decides (`callDotShown`, `FoldAll.setInCall`), `window-controls-wiring.ts` feeds it from the call bar's state (`callBarState`) and sets `body.ub-call-dot-on`, the stylesheet draws it only with that class; it is listed in `OTHER_BUTTONS` and `FOLDED_EXEMPT`. Tests: `tests/i298-call-dot.test.ts`.
