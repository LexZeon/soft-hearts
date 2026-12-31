# src/settings: the control window's frame

Home page plus four pages (I-264 part B). The list of pages and sections is `panel-registry.ts`; how to add one: `docs/ui/adding-to-the-panel.md`.

- A hint that says where to go (「声音与感知 → 语音输入」) names the pages and sections of `panel-registry.ts`; `tests/ui-place-names.test.ts` checks every such hint, its English and the shipped manuals
- `panel-registry.ts` pages, sections, the compatibility map from the old ids, English for the new words
- `panel-view.ts` the sidebar (five entries), the strip of sections, one section at a time (`panel-focus.ts`)
- `panel-search.ts` the home page's search over names, keywords and old leaf names
- `home.ts`, `home-cards.ts`, `home.css` the home page: the Claude assistant box first, the 常用 cards, 全部设置
- `control-navigation-state.ts`, `ControlNavigation.ts` the old tree, kept as the address book (take-me-there, open_control_page, scripts, tests)
- `layout.ts` the markup of the window (I-298: `callHangUpField()` is the 「通话多久没人说话就挂断」 select under the 语音输入 switch; its options come from `shared/foundation/call-hang-up.ts`); `style.css`, `control-navigation.css` its looks (`style.css` ends with the Windows high-contrast rules: native tick boxes, a focus ring; a panel that redraws itself keeps the keyboard through `src/foundation/keep-focus.ts`)
- `control-fit.css` 默认和宽窗口里某一行放不下时才换排法（按那一行自己的宽度，不按窗口）：下拉框要显示得下整个选项；最小窗口的规则仍在 `home.css`
- `readable.css` 设置页（记忆、角色、外观、连接、Claude 任务、隐私、用户画像这几块）的字号下限、说明字颜色、滑块颜色和挤坏的行；只作用于这几块，聊天页、首页、小窗、全屏不受影响。设置页里不许有小于 12px 的字（`tests/settings-type-floor.test.ts`）：别处要保留小字就在那一行写 `/* small-ok: 理由 */`
- `early-features-panel.ts` I-307「实验功能」（在 `channel-gates-panel.ts` 下面，开发版、稳定版和公开版出现；公开版和稳定版默认只开 `ON_IN_RELEASE`；级别在 `early-levels.ts`，别处开关旁的小标签由 `experimental-tag.ts` 挂，搜索用的元素编号在 `early-ids.ts`）。登记表 `shared/foundation/early-features.ts`，主进程接线 `electron/wiring/early-features*.ts`：新的默认关功能在登记表加一行、在开关旁读 `earlyOn(编号)`；会多用用户 Claude 用量的那几行用 `spending(row(…))` 包起来（内部通道的 early_feature 只能关它们，测试配置的「全开」也不带它们，一句话里写清多用多少），缺了前提就不起作用的由它那一部分报 `earlyWaitsFor`
- `soft-layer-page.ts`, `soft-save-queue.ts` 「软软的」页；开发模式的通知值没变时整页不重画（有滑杆带着焦点、写值被跳过时例外，失焦后的下一条通知要把它写回，Codex T-945）；保存逻辑（已确认的值叠上还没回执的编辑，全部回执才报结果，有保存没回时「试一下」关着）在 `soft-save-queue.ts`，不用浏览器就能测
