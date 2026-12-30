# Privacy Policy — Opt-Out Receipts

**Last updated:** December 30, 2026

Opt-Out Receipts runs entirely inside your browser. Nothing about you is collected, transmitted off-device, sold, or shared.

## Summary

- **No accounts, no analytics, no telemetry, no remote code, and no developer servers.**
- **Zero off-device transmission or sale of personal data.**
- **Local-only storage** in your browser's extension storage (not synced across devices).
- **Incognito windows are never recorded.**

## What the Extension Sends

- **Global Privacy Control (GPC) signal:** Adds the standard `Sec-GPC: 1` HTTP header to requests (`declarativeNetRequest`) and sets `navigator.globalPrivacyControl = true` in pages. This signal carries no personal information about you; it tells sites not to sell or share your data.
- **`/.well-known/gpc.json` check:** When a site's consent record does not reflect your opt-out, the extension requests that site's `/.well-known/gpc.json` file (without cookies) to check whether the site declares support for GPC.

No data is ever sent to the extension's developer or any third party.

## What the Extension Reads

A few seconds after a page loads, Opt-Out Receipts inspects only the site's own consent interfaces/records to determine whether your opt-out was recorded:

- IAB Global Privacy Platform (`__gpp`)
- IAB US Privacy (`__uspapi` / `usprivacy` cookie)
- OneTrust (`OptanonConsent` cookie)
- Cookiebot consent state
- Shopify Customer Privacy API

It reads nothing else on the page.

## What the Extension Stores Locally

All data is stored exclusively in Chrome's local extension storage (`chrome.storage.local`) on your device and is never synced to other devices:

- **Settings:** Global toggle, sites where you turned the extension off, retention period, and your selected state for complaint drafting.
- **Receipts (only for sites with a consent record):** The site hostname, check dates, latest verdict, and receipt entries (date and the consent record as read).

Sites without a consent record are never stored, and checks performed in Incognito windows are never stored. Stored sites are automatically removed after one year (or 30 / 90 days if configured). You can delete individual sites or clear all receipts at any time on the Receipts page, and uninstalling the extension deletes all stored data.

## Complaint Drafting

The Complaint page generates a factual draft locally in your browser. Opt-Out Receipts never submits or stores the draft; it only copies the text and opens the relevant regulator's website so you decide whether and what to submit.

## Permissions Justification

- **`declarativeNetRequest`** and **host permissions (`http://*/*`, `https://*/*`):** Required to attach the `Sec-GPC: 1` header to web requests and check `/.well-known/gpc.json` on sites whose consent records ignore the signal.
- **`scripting`:** Required to expose `navigator.globalPrivacyControl` and read supported consent records in the page context.
- **`storage`:** Required to save your settings and local receipts in your browser.

## Chrome Web Store User Data Policy

Opt-Out Receipts handles website data solely to provide its user-facing privacy opt-out and receipt features inside your browser. Data is never transferred, sold, shared, or used for advertising, profiling, or creditworthiness. Its use of information received from Chrome APIs adheres to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), including the Limited Use requirements.

## Contact

If you have questions about this privacy policy or want to report an issue:

- **Email:** me@nickharder.dev
- **GitHub Issues:** https://github.com/NickHarder/opt-out-receipts/issues
