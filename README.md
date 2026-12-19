# Opt-Out Receipts

A Chrome extension that tells every site not to sell or share your data, checks whether each one
recorded that, and keeps a receipt when it didn't. Nothing about you leaves your browser.

Part of Nick's family of extensions. The plan it carries out is "Plan: Opt-Out Receipts" in the
project's docs.

- **The signal.** Global Privacy Control, in both forms its spec defines: a `Sec-GPC: 1` header on
  every request (a `declarativeNetRequest` rule, `src/core/signal-rules.ts`) and
  `navigator.globalPrivacyControl === true` in every page (`src/page-world/send-signal.ts`). Where
  Chrome already sends it (Chrome 157's setting), the page script leaves Chrome's value alone and
  the popup says Chrome is sending it. It can be turned off in the settings, and paused per site.
- **The check.** Three and ten seconds after a page loads, a script in the page's own world
  (`src/page-world/check.ts`) gathers the site's consent records: the IAB Global Privacy Platform's
  `__gpp("ping")`, the IAB US Privacy string (`__uspapi` or the `usprivacy` cookie), OneTrust's
  `OptanonConsent` cookie and Cookiebot's consent. `src/core/consent-records.ts` reads them into
  findings and a verdict: **listened**, **didn't listen**, **you chose** (the person answered the
  site's banner), **doesn't apply**, or **no record**. A record that shows the opt-out always wins,
  so a site is never said to have ignored the signal while any of its own records shows it
  listened. The content script also reads the site's `/.well-known/gpc.json`.
- **The badge.** ✓ or ✕ on the toolbar button for the current tab, with the verdict in its title.
- **Receipts** (`receipts.html`). Every site with a consent record, newest first, with filters,
  search, the evidence (each record's reason and the record as read), download as JSON, print and
  delete. Sites with no record are never written down. One receipt a day per site, at most twenty;
  a site that starts listening is marked with the date; sites are forgotten after a year (or 30 or
  90 days).
- **Complaint** (`complaint.html`). Pick a state and the sites; the extension drafts a short,
  factual complaint quoting each record, copies it and opens the regulator's complaint page
  (CalPrivacy for California, the attorneys general of Colorado, Connecticut, Delaware, Maryland,
  Minnesota, New Jersey and Oregon, or a finder for any other state). It never sends anything.

Not built yet: watching which ad trackers a page still loads after the opt-out; records kept only
on a site's server; Firefox.

## Commands

```bash
npm install
npm run typecheck && npm run lint && npm test   # strict tsc, Biome, the core rules' unit tests
npm run e2e                                     # build, then the extension in Chromium on made-up shops
npm run build                                   # dist/, to load unpacked at chrome://extensions
npm run package                                 # opt-out-receipts-<version>.zip for the Web Store
node tools/make-icons.ts                        # redraw the PNG icons from src/icons/*.svg
node tools/make-store-images.ts                 # after a build: the store screenshots and tiles
node tools/make-promo-videos.ts                 # after a build: the trailer, the 15-second cut and the upright short
```

## Layout

| Path | What it is |
|---|---|
| `src/core/` | The pure rules: reading consent records, verdicts, receipts, the complaint and its regulators, the settings, the signal's network rule, the export file. |
| `src/page-world/`, `src/page-send-and-check.ts`, `src/page-check.ts` | What runs in the page's own world: setting the signal and gathering the records. |
| `src/content-script.ts` | The isolated-world script that reads the records and sends the check to the service worker. |
| `src/background.ts` | The service worker: keeps the rule and the registered scripts in step with the settings, takes checks, sets the badge, writes receipts. |
| `src/popup.*`, `src/receipts.*`, `src/complaint.*`, `src/options.*`, `src/welcome.html`, `src/privacy.html` | The family's popup and the extension's pages. |
| `store/`, `docs/store/listing.md` | The store images, the made-up shops they're taken on, and the listing's text. |
