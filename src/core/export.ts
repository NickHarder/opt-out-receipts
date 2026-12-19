/**
 * The receipts as a file the person downloads, to attach to a complaint or keep: JSON, with a line
 * at the top saying what it is.
 */
import type { SiteRecord } from "./receipts.ts";

/** The file's contents for some sites. */
export function receiptsFile(sites: readonly SiteRecord[], now: number): string {
  return `${JSON.stringify(
    {
      about:
        "Opt-Out Receipts: each site's own consent record, read in the browser while the Global Privacy Control signal was on.",
      exportedAt: new Date(now).toISOString(),
      sites: sites.map((record) => ({
        site: record.site,
        verdict: record.verdict,
        firstChecked: new Date(record.firstChecked).toISOString(),
        lastChecked: new Date(record.lastChecked).toISOString(),
        declaresSupport: record.declaresSupport,
        ...(record.fixedAt === undefined
          ? {}
          : { fixedAt: new Date(record.fixedAt).toISOString() }),
        receipts: record.receipts.map((receipt) => ({
          checkedAt: new Date(receipt.checkedAt).toISOString(),
          declaresSupport: receipt.declaresSupport,
          records: receipt.findings,
        })),
      })),
    },
    null,
    2,
  )}\n`;
}

/** The file's name, such as `opt-out-receipts-2026-12-19.json`. */
export function receiptsFileName(now: number): string {
  return `opt-out-receipts-${new Date(now).toISOString().slice(0, 10)}.json`;
}
