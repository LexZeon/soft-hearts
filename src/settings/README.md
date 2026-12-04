# src/settings: the control window's frame

Home page plus four pages (I-264 part B). The list of pages and sections is `panel-registry.ts`; how to add one: `docs/ui/adding-to-the-panel.md`.

- `panel-registry.ts` pages, sections, the compatibility map from the old ids, English for the new words
- `panel-view.ts` the sidebar (five entries), the strip of sections, one section at a time (`panel-focus.ts`)
- `panel-search.ts` the home page's search over names, keywords and old leaf names
- `home.ts`, `home-cards.ts`, `home.css` the home page: the Claude assistant box first, the 常用 cards, 全部设置
- `control-navigation-state.ts`, `ControlNavigation.ts` the old tree, kept as the address book (take-me-there, open_control_page, scripts, tests)
- `layout.ts` the markup of the window; `style.css`, `control-navigation.css` its looks
