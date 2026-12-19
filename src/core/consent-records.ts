/**
 * Reading a site's own consent records: what the page's consent tools say about the person's
 * opt-out. Pure: the page script gathers the raw values (`PageObservations`) and these functions
 * read them, so every rule is tested without a browser.
 *
 * The four records, and where their formats are written down:
 *
 * - the IAB Global Privacy Platform's `__gpp("ping")` answer, whose US sections carry
 *   `SaleOptOut`, `SharingOptOut` and `TargetedAdvertisingOptOut` (0 not applicable, 1 opted out,
 *   2 did not opt out);
 * - the IAB US Privacy string (`__uspapi` or the `usprivacy` cookie), four characters whose third
 *   says whether the person opted out of sale (`1YYN`) or not (`1YNN`);
 * - OneTrust's `OptanonConsent` cookie, a query string with `isGpcEnabled` and `groups`;
 * - Cookiebot's `Cookiebot.consent` object.
 */
import { type Finding, RECORD_SOURCE_NAMES, type RecordSays, type Verdict } from "./types.ts";

/** What the page script gathers, raw, for the readers. */
export interface PageObservations {
  /** The answer to `__gpp("ping")`, if the page has a GPP API. */
  readonly gppPing?: unknown;
  /** The US Privacy string from `__uspapi("getUSPData")`, if the page has that API. */
  readonly uspString?: string;
  /** `document.cookie`. */
  readonly cookies: string;
  /** `window.OnetrustActiveGroups`, if OneTrust is on the page. */
  readonly oneTrustActiveGroups?: string;
  /** `window.Cookiebot`, reduced to the fields read, if Cookiebot is on the page. */
  readonly cookiebot?: unknown;
}

/** OneTrust's groups that mean selling or sharing for advertising, by their usual ids. */
const ONETRUST_SALE_GROUPS: readonly string[] = ["C0004", "SPD_BG", "SSPD_BG"];

/** The GPP fields that record an opt-out of sale, sharing or targeted advertising. */
const GPP_OPT_OUT_FIELDS: readonly string[] = [
  "SaleOptOut",
  "SharingOptOut",
  "TargetedAdvertisingOptOut",
];

/** The longest raw record kept as evidence, in characters. */
const LONGEST_RAW_RECORD = 600;

/** Whether a value is a plain object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A raw record shortened to what a receipt keeps. */
function keptRaw(raw: string): string {
  return raw.length > LONGEST_RAW_RECORD ? `${raw.slice(0, LONGEST_RAW_RECORD)}…` : raw;
}

/** A finding, with the raw record shortened. */
function finding(
  source: Finding["source"],
  says: RecordSays,
  reason: string,
  raw: string,
): Finding {
  return { source, says, reason, raw: keptRaw(raw) };
}

/** The cookies of `document.cookie`, by name (the first of each name). */
export function cookiesByName(cookieText: string): Map<string, string> {
  const cookies = new Map<string, string>();
  for (const part of cookieText.split(";")) {
    const separator = part.indexOf("=");
    if (separator <= 0) continue;
    const name = part.slice(0, separator).trim();
    if (!cookies.has(name)) cookies.set(name, part.slice(separator + 1).trim());
  }
  return cookies;
}

/** One GPP section's fields, merged when the section is a list of subsections (as `usnat` is). */
function sectionFields(section: unknown): Record<string, unknown> {
  if (Array.isArray(section)) {
    return Object.assign({}, ...section.filter(isRecord)) as Record<string, unknown>;
  }
  return isRecord(section) ? section : {};
}

/** Read the GPP `ping` answer: its US sections' opt-out fields. */
export function readGpp(ping: unknown): Finding | undefined {
  if (!isRecord(ping)) return undefined;
  const gppString = typeof ping.gppString === "string" ? ping.gppString : "";
  const raw = `gppString=${gppString}; applicableSections=${JSON.stringify(ping.applicableSections ?? [])}`;
  const parsedSections = isRecord(ping.parsedSections) ? ping.parsedSections : {};
  const values: number[] = [];
  let usSectionFound = false;
  for (const [name, section] of Object.entries(parsedSections)) {
    const fields = sectionFields(section);
    if (name === "uspv1") {
      const optOutSale = String(fields.OptOutSale ?? "").toUpperCase();
      if (optOutSale === "Y") values.push(1);
      if (optOutSale === "N") values.push(2);
      usSectionFound = true;
      continue;
    }
    if (!name.startsWith("us")) continue;
    usSectionFound = true;
    for (const field of GPP_OPT_OUT_FIELDS) {
      const value = fields[field];
      if (typeof value === "number") values.push(value);
    }
  }
  const applicable = Array.isArray(ping.applicableSections) ? ping.applicableSections : [];
  if (values.includes(1)) {
    return finding(
      "gpp",
      "opted-out",
      "Its Global Privacy Platform record says you opted out of the sale or sharing of your data.",
      raw,
    );
  }
  if (values.includes(2)) {
    return finding(
      "gpp",
      "not-opted-out",
      "Its Global Privacy Platform record says you did not opt out of the sale or sharing of your data.",
      raw,
    );
  }
  if (usSectionFound || applicable.includes(-1) || Object.keys(parsedSections).length > 0) {
    return finding(
      "gpp",
      "not-applicable",
      "Its Global Privacy Platform record says US opt-out rules don’t apply to this visit.",
      raw,
    );
  }
  return undefined;
}

/** Read a US Privacy string, such as `1YNN`. */
export function readUsp(uspString: string | undefined): Finding | undefined {
  if (uspString === undefined) return undefined;
  const value = uspString.trim().toUpperCase();
  if (!/^1[YN-]{3}$/.test(value)) return undefined;
  const raw = `usprivacy=${value}`;
  switch (value[2]) {
    case "Y":
      return finding("usp", "opted-out", "Its US privacy record says you opted out of sale.", raw);
    case "N":
      return finding(
        "usp",
        "not-opted-out",
        "Its US privacy record says you have not opted out of sale.",
        raw,
      );
    default:
      return finding(
        "usp",
        "not-applicable",
        "Its US privacy record says US opt-out rules don’t apply to this visit.",
        raw,
      );
  }
}

/** The state of each OneTrust group in a `groups` field, such as `C0001:1,C0004:0`. */
function oneTrustGroups(groupsField: string): Map<string, boolean> {
  const groups = new Map<string, boolean>();
  for (const entry of groupsField.split(",")) {
    const [id, state] = entry.split(":");
    if (id && (state === "0" || state === "1")) groups.set(id.trim(), state === "1");
  }
  return groups;
}

/** Read OneTrust's consent cookie, or its active groups when no cookie is set yet. */
export function readOneTrust(
  cookieText: string,
  activeGroups: string | undefined,
): Finding | undefined {
  const cookies = cookiesByName(cookieText);
  const consentCookie = cookies.get("OptanonConsent");
  const bannerClosed = cookies.has("OptanonAlertBoxClosed");
  if (consentCookie !== undefined) {
    let decoded = consentCookie;
    try {
      decoded = decodeURIComponent(consentCookie);
    } catch {
      // A cookie that isn't valid percent-encoding is read as it is.
    }
    const fields = new URLSearchParams(decoded);
    const raw = `OptanonConsent: isGpcEnabled=${fields.get("isGpcEnabled") ?? "(none)"}; groups=${fields.get("groups") ?? "(none)"}${bannerClosed ? "; banner closed by you" : ""}`;
    if (fields.get("isGpcEnabled") === "1") {
      return finding(
        "onetrust",
        "opted-out",
        "Its OneTrust cookie records your Global Privacy Control signal.",
        raw,
      );
    }
    if (bannerClosed) {
      return finding(
        "onetrust",
        "person-chose",
        "You made a choice in this site’s cookie banner, so its record shows your choice.",
        raw,
      );
    }
    const groups = oneTrustGroups(fields.get("groups") ?? "");
    const saleGroups = ONETRUST_SALE_GROUPS.filter((id) => groups.has(id));
    if (saleGroups.some((id) => groups.get(id) === true)) {
      return finding(
        "onetrust",
        "not-opted-out",
        "Its OneTrust cookie has advertising cookies turned on and doesn’t record your signal.",
        raw,
      );
    }
    if (saleGroups.length > 0) {
      return finding(
        "onetrust",
        "opted-out",
        "Its OneTrust cookie has advertising cookies turned off.",
        raw,
      );
    }
    return undefined;
  }
  if (activeGroups !== undefined && !bannerClosed) {
    const active = activeGroups.split(",").map((id) => id.trim());
    if (ONETRUST_SALE_GROUPS.some((id) => active.includes(id))) {
      return finding(
        "onetrust",
        "not-opted-out",
        "Its OneTrust settings have advertising cookies turned on.",
        `OnetrustActiveGroups=${activeGroups}`,
      );
    }
  }
  return undefined;
}

/** Read Cookiebot's consent object. */
export function readCookiebot(cookiebot: unknown): Finding | undefined {
  if (!isRecord(cookiebot) || !isRecord(cookiebot.consent)) return undefined;
  const consent = cookiebot.consent;
  const method = typeof consent.method === "string" ? consent.method : "none";
  const raw = `Cookiebot.consent: marketing=${String(consent.marketing)}; method=${method}`;
  if (cookiebot.hasResponse === true && method === "explicit") {
    return finding(
      "cookiebot",
      "person-chose",
      "You made a choice in this site’s cookie banner, so its record shows your choice.",
      raw,
    );
  }
  if (consent.marketing === false) {
    return finding(
      "cookiebot",
      "opted-out",
      "Its Cookiebot consent has marketing turned off.",
      raw,
    );
  }
  if (consent.marketing === true) {
    return finding(
      "cookiebot",
      "not-opted-out",
      "Its Cookiebot consent has marketing turned on without your choice.",
      raw,
    );
  }
  return undefined;
}

/** Every record found in a page, read. */
export function readFindings(observations: PageObservations): Finding[] {
  const cookies = cookiesByName(observations.cookies);
  let uspString = observations.uspString;
  if (uspString === undefined) {
    const cookieValue = cookies.get("usprivacy");
    uspString = cookieValue === undefined ? undefined : decodeURIComponent(cookieValue);
  }
  const findings = [
    readGpp(observations.gppPing),
    readUsp(uspString),
    readOneTrust(observations.cookies, observations.oneTrustActiveGroups),
    readCookiebot(observations.cookiebot),
  ];
  return findings.filter((found): found is Finding => found !== undefined);
}

/**
 * The verdict for a site from its findings. A record that shows the opt-out wins over one that
 * doesn't, so a site is never said to have ignored the signal while any record of its own shows
 * it listened; and a choice the person made in the site's banner is theirs, never a failure.
 */
export function verdictFrom(findings: readonly Finding[]): Verdict {
  const says = new Set(findings.map((found) => found.says));
  if (says.has("opted-out")) return "listened";
  if (says.has("person-chose")) return "you-chose";
  if (says.has("not-opted-out")) return "didnt-listen";
  if (says.has("not-applicable")) return "not-applicable";
  return "no-record";
}

/** The names of the records a set of findings came from, for one line of text. */
export function recordNames(findings: readonly Finding[]): string {
  return findings.map((found) => RECORD_SOURCE_NAMES[found.source]).join(", ");
}
