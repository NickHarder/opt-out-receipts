# Opt-Out Receipts: Chrome Web Store listing

## Name

Opt-Out Receipts

## Summary (117 characters; the manifest's description)

Tells sites not to sell your data and keeps a receipt when one doesn’t listen. Nothing about you leaves your browser.

## Description

Tells every site you visit not to sell or share your data, checks whether each one recorded that, and keeps a receipt when it didn't.

- Sends Global Privacy Control, the opt-out signal that California, Colorado, Connecticut and several other states say sites must honor. If your browser already sends it, Opt-Out Receipts leaves it alone and checks.
- About ten seconds after a page loads, it reads the site's own consent record (the IAB Global Privacy Platform and US Privacy records, OneTrust, Cookiebot and Shopify) and shows ✓ or ✕ on the toolbar button.
- Keeps a receipt for each site that didn't record your opt-out: the date, the site and its record, exactly as read.
- Never counts an old cookie against a site: if an ad blocker stops the site's consent tool, you see "no record", not ✕.
- Drafts a short, factual complaint to your state's privacy regulator from your receipts, with a plain-text file to attach. You read it, change it if you like, and send it yourself on the regulator's site.
- Turn it off for any site with one switch.

It reports what each site's own record says. It never says a site broke the law, and when a record shows you answered the site's banner yourself, that is never counted against the site. A site can record your opt-out and still track you; Opt-Out Receipts can't see that.

No account, no analytics. Nothing about you leaves your browser.

## Category

Privacy & Security.

## Single purpose

Sends the Global Privacy Control opt-out signal to websites and shows whether each site's own
consent record honored it, keeping receipts the person can use in a complaint.

## Permission justifications

- **Host access to all sites** and **declarativeNetRequest**: to add the `Sec-GPC: 1` header to
  every request, which is how the signal reaches each site. The signal has to reach every site to
  work.
- **scripting**: to register the scripts that set `navigator.globalPrivacyControl` (the signal's
  script form) and read each site's consent record in the page, on every site but the ones the
  person turned it off for.
- **storage**: keeps the settings and, for sites that have a consent record, the verdict and the
  receipts, in the browser's local storage for the extension.

## Remote code

No. Every script and rule is in the package.

## Data usage (privacy practices tab)

Chrome asks for data that is read or kept to be disclosed even when it never leaves the browser, so
tick these three. None of it is sent anywhere: it is kept only in the extension's local storage, and
never synced.

- **Website content**: each site's own consent record, as read. It is kept for sites that have one.
- **Web history**: the names of those sites, with the dates of their checks and receipts, and the
  sites the person turned the extension off for. Sites without a consent record, and checks
  made in Incognito windows, are never written down.
- **Location**: only the US state the person picks for a complaint, kept so it is picked next time.
  The extension never works out where the person is.

Leave the rest unticked. The complaint draft is not kept: it is copied when the person asks.

- Certify: not sold to third parties; not used or transferred for purposes unrelated to the single
  purpose; not used for creditworthiness or lending.

## Privacy policy URL

https://nickharder.github.io/plot-armor-site/opt-out-receipts/privacy.html (a copy of
`src/privacy.html`, with an "Opt-Out Receipts" section on `support.html`).

## Images and video

Made from the built extension on made-up shops (`store/demo-shop.html`), in the family's frames
(`tools/store-frames.ts`), by `node tools/make-store-images.ts` and `node tools/make-promo-videos.ts`
after `npm run build`. The closing line is "Nothing about you leaves your browser.", since the
extension makes requests of its own.

| File | What it shows |
|---|---|
| `store/images/screenshot-1-effect.png` | "See which sites ignore your opt-out." The popup over a made-up shop that didn't record it. |
| `store/images/screenshot-2-before-after.png` | "One signal to every site, checked." The popup on a shop that listened and one that didn't. |
| `store/images/screenshot-3-receipts.png` | "A receipt for every site that didn't listen." The receipts page with the evidence open. |
| `store/images/screenshot-4-control.png` | "Send them to your state's regulator." The first lines of the complaint draft. |
| `store/images/screenshot-5-privacy.png` | "Nothing about you leaves your browser." Four facts: no account, no analytics, receipts stay in the browser, the person sends every complaint. |
| `store/images/promo-tile-440x280.png` | Small promo tile: icon and name, full bleed in indigo. |
| `store/images/marquee-tile-1400x560.png` | Marquee tile, in indigo: icon, name, "An extension by Nick Harder" and a verdict from the popup. |
| `store/promo-trailer.mp4` | 30 seconds, 1920x1080, with music, one shop all the way through: "You tell a shop: Don't sell my data.", "Did it listen? You can't tell.", "Opt-Out Receipts checks for you." (the family's blade cuts the question mark in two), "This one didn't. You get a receipt.", the end card. |
| `store/promo-video.mp4` | 15 seconds, 1280x720, with music, for X and LinkedIn: what you tell the shop, "Opt-Out Receipts checks if it listened.", the verdict, the end card. |
| `store/promo-short.mp4` | The same 15 seconds upright, 1080x1920, for Shorts, Reels and TikTok. |

The verdicts, the receipt's record and the complaint in the pictures are what the extension itself
found and wrote on the made-up shops. The captions are drafts for the owner's review.
