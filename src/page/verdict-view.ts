/**
 * The verdict as the pages say it: one headline per verdict, the reason under it, the pill on the
 * receipts page, and dates in the person's own format.
 */
import { type Finding, RECORD_SOURCE_NAMES, VERDICT_NAMES, type Verdict } from "../core/types.ts";
import { makeElement } from "./dom.ts";

/** The headline for a site's verdict, with a hyphen in "opt‑out" that never ends a line. */
export function verdictHeadline(site: string, verdict: Verdict): string {
  switch (verdict) {
    case "listened":
      return `${site} has you opted out`;
    case "didnt-listen":
      return `${site} didn’t record your opt‑out`;
    case "you-chose":
      return `${site} has your own choice`;
    case "not-applicable":
      return `${site} says the opt‑out doesn’t apply`;
    default:
      return `No consent record on ${site}`;
  }
}

/** The records that don't say who set them: the site, or the person in its cookie banner. */
const RECORDS_WITHOUT_AUTHOR: ReadonlySet<Finding["source"]> = new Set(["gpp", "usp"]);

/** The words under the headline: the reason from the deciding record, and what it can't tell. */
export function verdictReason(verdict: Verdict, findings: readonly Finding[]): string {
  const deciding: Partial<Record<Verdict, Finding["says"]>> = {
    listened: "opted-out",
    "didnt-listen": "not-opted-out",
    "you-chose": "person-chose",
    "not-applicable": "not-applicable",
  };
  const says = deciding[verdict];
  const found = findings.find((item) => item.says === says);
  if (found && says === "not-opted-out" && RECORDS_WITHOUT_AUTHOR.has(found.source)) {
    return `${found.reason} If you accepted its cookies, that may be why.`;
  }
  if (found) return found.reason;
  return "Nothing to check. That’s normal on small sites, or if an ad blocker stops the site’s consent tool.";
}

/** The small symbol of each verdict, beside its words. */
export const VERDICT_SYMBOLS: Readonly<Record<Verdict, string>> = {
  listened: "✓",
  "didnt-listen": "✕",
  "you-chose": "•",
  "not-applicable": "–",
  "no-record": "–",
};

/** The verdict's pill: its symbol and short name, in its colour. */
export function verdictPill(verdict: Verdict): HTMLElement {
  return makeElement("span", { className: `verdict verdict-${verdict}` }, [
    makeElement("span", { text: VERDICT_SYMBOLS[verdict], attributes: { "aria-hidden": "true" } }),
    VERDICT_NAMES[verdict],
  ]);
}

/** The evidence list: each record's reason, with the record as read beneath. */
export function evidenceList(findings: readonly Finding[]): HTMLElement {
  return makeElement(
    "ul",
    { className: "evidence" },
    findings.map((found) =>
      makeElement("li", {}, [
        makeElement("strong", { text: `${RECORD_SOURCE_NAMES[found.source]}: ` }),
        found.reason,
        makeElement("br"),
        makeElement("code", { text: found.raw }),
      ]),
    ),
  );
}

/** A date the way the pages show it, such as "Dec 18, 2026". */
export function shortDate(milliseconds: number): string {
  return new Date(milliseconds).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}
