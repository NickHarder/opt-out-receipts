# Opt-Out Receipts: instructions for coding agents

Read `README.md` first. Before a commit: `npm run typecheck && npm run lint && npm test`, and
`npm run e2e` when anything outside `src/core/` or the manifest changes.

- Strict TypeScript, Biome, `.ts` suffixes on relative imports. Names say what the thing is; a doc
  comment on every module, class, function and exported constant.
- Test first under `tests/` with vitest. Never weaken a test to make it pass.
- `src/core/` is pure: no `chrome`, no DOM, no network. Every rule about what a consent record
  means, what a receipt keeps and what a complaint says lives there and is unit tested.
- The page is hostile: the page-world script only reads, and the service worker names the site from
  the address Chrome gives for the page that sent the check, never from what the page says. Pages build DOM with
  `src/page/dom.ts`, never with HTML strings.
- Nothing about the person leaves the browser: no server, no analytics, no remote code. The only
  requests the extension makes itself are the signal and one `gpc.json` from a visited site whose
  record shows no opt-out. A new permission needs the owner's say and a line in `docs/store/listing.md`.
- Wording: the extension reports what a site's own record says. It never says a site broke the
  law or sells data, and a choice the person made in a site's banner is never counted against the
  site. `tests/core.test.ts` checks the complaint for accusing words.
- Wording follows the family's brand guide: "your browser", one-line popup instructions, no
  exclamation marks, no "AI", "powerful", "seamless" or "simply" in the extension's own words.
- Conventional Commits. Work on a branch and open a pull request; never push to `main`.
