/**
 * The words Opt-Out Receipts uses for what it finds on a site: the consent records it reads, what
 * each one says about the opt-out, and the verdict for the site.
 */

/** The consent records Opt-Out Receipts reads in a page. */
export const RECORD_SOURCES = ["gpp", "usp", "onetrust", "cookiebot"] as const;

/** One consent record. */
export type RecordSource = (typeof RECORD_SOURCES)[number];

/** The names people see for each record. */
export const RECORD_SOURCE_NAMES: Readonly<Record<RecordSource, string>> = {
  gpp: "Global Privacy Platform record",
  usp: "US privacy record",
  onetrust: "OneTrust consent cookie",
  cookiebot: "Cookiebot consent",
};

/**
 * What one record says about the person's opt-out:
 *
 * - `opted-out`: the site recorded that it may not sell or share the person's data;
 * - `not-opted-out`: the site recorded that it may;
 * - `person-chose`: the person made a choice in the site's own banner, so the record is theirs;
 * - `not-applicable`: the site says US opt-out rules don't apply to this visit.
 */
export type RecordSays = "opted-out" | "not-opted-out" | "person-chose" | "not-applicable";

/** One record read in a page, and what it says. */
export interface Finding {
  readonly source: RecordSource;
  readonly says: RecordSays;
  /** One plain sentence on why, for the popup and the receipt. */
  readonly reason: string;
  /** The record exactly as read, for the receipt's evidence. */
  readonly raw: string;
}

/** The verdict for a site, from all its findings. */
export type Verdict = "listened" | "didnt-listen" | "you-chose" | "not-applicable" | "no-record";

/** Every verdict, in the order the receipts page lists its filters. */
export const VERDICTS: readonly Verdict[] = [
  "didnt-listen",
  "listened",
  "you-chose",
  "not-applicable",
  "no-record",
];

/** The short names of the verdicts, for filters and badges' titles. */
export const VERDICT_NAMES: Readonly<Record<Verdict, string>> = {
  listened: "Listened",
  "didnt-listen": "Didn’t listen",
  "you-chose": "You chose",
  "not-applicable": "Doesn’t apply",
  "no-record": "No record",
};

/** What a page reports after a check. */
export interface PageCheck {
  /** The site, as `siteFromHostname` names it. */
  readonly site: string;
  /** The findings, one per record found. */
  readonly findings: readonly Finding[];
  /** Whether Chrome itself was already sending the signal. */
  readonly chromeSendsSignal: boolean;
  /** Whether the site declares, in `/.well-known/gpc.json`, that it honors the signal. */
  readonly declaresSupport: boolean;
  /** Whether this is the last check on the page (taken ten seconds after it loaded). */
  readonly final: boolean;
}
