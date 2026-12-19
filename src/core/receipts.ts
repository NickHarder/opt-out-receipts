/**
 * The receipts: what Opt-Out Receipts keeps about each site whose consent record it read. Pure:
 * `recordCheck` takes the stored sites and a page's final check and returns the new sites, so the
 * rules (one receipt a day, a fix noted, old sites forgotten) are tested without a browser.
 *
 * Only sites with a consent record are kept. A site with none is never written down, so the list
 * is not a history of everywhere the person goes.
 */
import { verdictFrom } from "./consent-records.ts";
import type { Finding, PageCheck, Verdict } from "./types.ts";

/** One time a site's record showed it didn't listen. */
export interface Receipt {
  /** When, in milliseconds since 1970. */
  readonly checkedAt: number;
  /** Every record read on that check, with its raw text. */
  readonly findings: readonly Finding[];
  /** Whether the site declared, in its `gpc.json`, that it honors the signal. */
  readonly declaresSupport: boolean;
}

/** What is kept about one site. */
export interface SiteRecord {
  readonly site: string;
  readonly verdict: Verdict;
  /** The findings of the last check. */
  readonly findings: readonly Finding[];
  readonly firstChecked: number;
  readonly lastChecked: number;
  readonly declaresSupport: boolean;
  /** The times it didn't listen, oldest first. */
  readonly receipts: readonly Receipt[];
  /** When a site that didn't listen was first seen listening, if it has since. */
  readonly fixedAt?: number;
}

/** Every kept site, by name. */
export type SitesStore = Readonly<Record<string, SiteRecord>>;

/** A day, in milliseconds. */
export const DAY_MILLISECONDS = 24 * 60 * 60 * 1000;

/** The most receipts kept for one site; the oldest go first. */
export const MOST_RECEIPTS_PER_SITE = 20;

/** The most sites kept; those checked longest ago go first. */
export const MOST_SITES = 2000;

/** The name a site is kept under: its host name in lower case, without `www.`. */
export function siteFromHostname(hostname: string): string {
  return hostname
    .toLowerCase()
    .replace(/\.$/, "")
    .replace(/^www\./, "");
}

/** Whether two times fall on the same calendar day, in the computer's time zone. */
function sameDay(first: number, second: number): boolean {
  return new Date(first).toDateString() === new Date(second).toDateString();
}

/** The store with one page's final check written in. */
export function recordCheck(store: SitesStore, check: PageCheck, now: number): SitesStore {
  const verdict = verdictFrom(check.findings);
  const previous = store[check.site];
  if (verdict === "no-record" && previous === undefined) return store;
  let receipts = previous?.receipts ?? [];
  let fixedAt = previous?.fixedAt;
  if (verdict === "didnt-listen") {
    const last = receipts.at(-1);
    const receipt: Receipt = {
      checkedAt: now,
      findings: check.findings,
      declaresSupport: check.declaresSupport,
    };
    receipts =
      last !== undefined && sameDay(last.checkedAt, now)
        ? [...receipts.slice(0, -1), receipt]
        : [...receipts, receipt];
    receipts = receipts.slice(-MOST_RECEIPTS_PER_SITE);
    fixedAt = undefined;
  } else if (verdict === "listened" && receipts.length > 0 && fixedAt === undefined) {
    fixedAt = now;
  }
  const record: SiteRecord = {
    site: check.site,
    verdict,
    findings: check.findings,
    firstChecked: previous?.firstChecked ?? now,
    lastChecked: now,
    declaresSupport: check.declaresSupport,
    receipts,
    ...(fixedAt === undefined ? {} : { fixedAt }),
  };
  return { ...store, [check.site]: record };
}

/** The store without sites last checked more than `keepDays` ago, and at most `MOST_SITES`. */
export function pruneSites(store: SitesStore, now: number, keepDays: number): SitesStore {
  const oldestKept = now - keepDays * DAY_MILLISECONDS;
  const kept = Object.values(store)
    .filter((record) => record.lastChecked >= oldestKept)
    .sort((first, second) => second.lastChecked - first.lastChecked)
    .slice(0, MOST_SITES);
  return Object.fromEntries(kept.map((record) => [record.site, record]));
}

/** The sites, newest check first. */
export function sitesNewestFirst(store: SitesStore): SiteRecord[] {
  return Object.values(store).sort((first, second) => second.lastChecked - first.lastChecked);
}

/** How many kept sites have each verdict. */
export function countByVerdict(store: SitesStore): Record<Verdict, number> {
  const counts: Record<Verdict, number> = {
    listened: 0,
    "didnt-listen": 0,
    "you-chose": 0,
    "not-applicable": 0,
    "no-record": 0,
  };
  for (const record of Object.values(store)) counts[record.verdict] += 1;
  return counts;
}

/** Whether a value read from storage looks like a site record. */
function isSiteRecord(value: unknown): value is SiteRecord {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.site === "string" &&
    typeof record.verdict === "string" &&
    Array.isArray(record.findings) &&
    Array.isArray(record.receipts) &&
    typeof record.lastChecked === "number" &&
    typeof record.firstChecked === "number"
  );
}

/** The store from whatever was in storage, dropping anything that isn't a site record. */
export function sitesFrom(stored: unknown): SitesStore {
  if (typeof stored !== "object" || stored === null) return {};
  return Object.fromEntries(
    Object.entries(stored as Record<string, unknown>).filter(
      (entry): entry is [string, SiteRecord] => isSiteRecord(entry[1]),
    ),
  );
}
