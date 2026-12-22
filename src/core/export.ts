/**
 * The receipts as files the person downloads: JSON to keep, with a line at the top saying what it is,
 * and plain text to attach to a complaint, which whoever reads the complaint can open.
 */
import { complaintDate, evidenceSentence } from "./complaint.ts";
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

/** The receipts of some sites as plain text: every receipt, with its records as read. */
export function receiptsText(sites: readonly SiteRecord[], now: number): string {
  const lines = [
    "Opt-Out Receipts",
    "Each site’s own consent record, read in the browser while the Global Privacy Control signal was on.",
    `Saved ${complaintDate(now)}.`,
  ];
  for (const record of sites) {
    lines.push("", record.site);
    for (const receipt of record.receipts) {
      lines.push(`  ${complaintDate(receipt.checkedAt)}`);
      for (const found of receipt.findings) lines.push(`    ${evidenceSentence(found)}`);
      if (receipt.declaresSupport) {
        lines.push(
          "    The site also states, in its /.well-known/gpc.json file, that it honors the signal.",
        );
      }
    }
  }
  return `${lines.join("\n")}\n`;
}

/** The file's name, such as `opt-out-receipts-2026-12-19.json`. */
export function receiptsFileName(now: number, extension: "json" | "txt" = "json"): string {
  return `opt-out-receipts-${new Date(now).toISOString().slice(0, 10)}.${extension}`;
}
