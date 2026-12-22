/**
 * Reading a site's own consent records: what the page's consent tools say about the person's
 * opt-out. Pure: the page script gathers what the consent tools answer (`ConsentToolAnswers`) and
 * these functions read that and the page's cookies, so every rule is tested without a browser.
 *
 * The five records, and where their formats are written down:
 *
 * - the IAB Global Privacy Platform's `__gpp("ping")` answer, whose US sections carry
 *   `SaleOptOut`, `SharingOptOut` and `TargetedAdvertisingOptOut` (0 not applicable, 1 opted out,
 *   2 did not opt out);
 * - the IAB US Privacy string (`__uspapi` or the `usprivacy` cookie), four characters whose third
 *   says whether the person opted out of sale (`1YYN`) or not (`1YNN`);
 * - OneTrust's `OptanonConsent` cookie, a query string with `isGpcEnabled` and `groups`;
 * - Cookiebot's `Cookiebot.consent` object;
 * - Shopify's Customer Privacy API, `Shopify.customerPrivacy`
 *   (https://shopify.dev/docs/api/customer-privacy).
 */
import type { Finding, RecordSays, Verdict } from "./types.ts";

/** What the page's consent tools answered, raw, for the readers. */
export interface ConsentToolAnswers {
  /** The fields read of the answer to `__gpp("ping")`, if the page has a GPP API. */
  readonly gppPing?: unknown;
  /** The US Privacy string from `__uspapi("getUSPData")`, if the page has that API. */
  readonly uspString?: string;
  /** `window.OnetrustActiveGroups`, if OneTrust is on the page. */
  readonly oneTrustActiveGroups?: string;
  /** `window.Cookiebot`, reduced to the fields read, if Cookiebot is on the page. */
  readonly cookiebot?: unknown;
  /** What `window.Shopify.customerPrivacy` answers, if the site is a Shopify store. */
  readonly shopify?: {
    readonly saleOfDataAllowed: unknown;
    readonly saleOfDataRegion: unknown;
    readonly visitorSaleOfData: unknown;
  };
}

/** OneTrust's groups that mean selling or sharing for advertising, by their usual ids. */
const ONETRUST_SALE_GROUPS: readonly string[] = ["C0004", "SPD_BG", "SSPD_BG"];

/** The GPP fields that record an opt-out of sale, sharing or targeted advertising. */
const GPP_OPT_OUT_FIELDS: readonly string[] = [
  "SaleOptOut",
  "SharingOptOut",
  "TargetedAdvertisingOptOut",
];

/** The GPP section numbers of the US national and state sections: 6 (`uspv1`) and up. */
const FIRST_US_GPP_SECTION = 6;

/** OneTrust's `intType` when the last change was the signal's, not the person's. */
const ONETRUST_SIGNAL_INTERACTION = "7";

/** The longest raw record kept as evidence, in characters. */
const LONGEST_RAW_RECORD = 600;

/** Whether a value is a plain object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * A raw record as a receipt keeps it: one line of plain ASCII, as every real record is, and short.
 * The page wrote it and a complaint quotes it, so it can't be let add lines or hidden characters.
 */
function keptRaw(rawRecord: string): string {
  const raw = rawRecord.replace(/[^\x20-\x7e]+/g, "?");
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

/** A cookie's value with its percent-encoding undone, or as it is if that isn't valid. */
function decodedCookie(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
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
  const applicable: unknown[] = Array.isArray(ping.applicableSections)
    ? ping.applicableSections
    : [];
  const usRulesApply =
    applicable.length === 0 ||
    applicable.some((section) => typeof section === "number" && section >= FIRST_US_GPP_SECTION);
  const values: number[] = [];
  let signalNoted = false;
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
    if (fields.Gpc === true) signalNoted = true;
    for (const field of GPP_OPT_OUT_FIELDS) {
      const value = fields[field];
      if (typeof value === "number") values.push(value);
    }
  }
  if (values.includes(1)) {
    return finding(
      "gpp",
      "opted-out",
      "Its Global Privacy Platform record says you opted out of the sale or sharing of your data.",
      raw,
    );
  }
  // Until the tool says it is ready, its record is a placeholder.
  if (ping.signalStatus === "not ready") return undefined;
  if (usRulesApply && values.includes(2)) {
    return finding(
      "gpp",
      "not-opted-out",
      `Its Global Privacy Platform record says you did not opt out of the sale or sharing of your data${signalNoted ? ", though it notes your signal" : ""}.`,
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
export function readUsp(uspString: string): Finding | undefined {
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

/**
 * Read OneTrust's consent cookie, or its active groups when no cookie is set yet. Two things it does
 * that its field names don't say, as seen on live sites: it marks its banner closed by itself when
 * it applies the signal (`intType` is then 7), and it goes on noting the signal after the person
 * turns the cookies back on.
 */
export function readOneTrust(
  cookieText: string,
  activeGroups: string | undefined,
): Finding | undefined {
  const cookies = cookiesByName(cookieText);
  const consentCookie = cookies.get("OptanonConsent");
  const bannerClosed = cookies.has("OptanonAlertBoxClosed");
  if (consentCookie !== undefined) {
    const fields = new URLSearchParams(decodedCookie(consentCookie));
    const rawFields = ["isGpcEnabled", "browserGpcFlag", "intType", "groups"]
      .filter((name) => fields.has(name))
      .map((name) => `${name}=${fields.get(name)}`);
    const raw = `OptanonConsent: ${rawFields.join("; ")}${bannerClosed ? "; OptanonAlertBoxClosed is set" : ""}`;
    const personChose = bannerClosed && fields.get("intType") !== ONETRUST_SIGNAL_INTERACTION;
    const signalNoted = fields.get("isGpcEnabled") === "1";
    const groups = oneTrustGroups(fields.get("groups") ?? "");
    const saleGroups = ONETRUST_SALE_GROUPS.filter((id) => groups.has(id));
    const saleOn = saleGroups.some((id) => groups.get(id) === true);
    if (personChose && (saleOn || !signalNoted)) {
      return finding(
        "onetrust",
        "person-chose",
        "You made a choice in this site’s cookie banner, so its record shows your choice.",
        raw,
      );
    }
    if (signalNoted) {
      return finding(
        "onetrust",
        "opted-out",
        "Its OneTrust cookie records your Global Privacy Control signal.",
        raw,
      );
    }
    if (saleOn) {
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

/**
 * Read what a Shopify store says about the sale of the person's data. A store turns the opt-out on
 * for the places its owner picked; elsewhere it doesn't act on the signal, and says so.
 */
export function readShopify(answer: unknown): Finding | undefined {
  if (!isRecord(answer) || typeof answer.saleOfDataAllowed !== "boolean") return undefined;
  const { saleOfDataAllowed: allowed, saleOfDataRegion: region, visitorSaleOfData } = answer;
  const visitor = typeof visitorSaleOfData === "string" ? visitorSaleOfData : "";
  const raw = `Shopify.customerPrivacy: saleOfDataAllowed=${allowed}; saleOfDataRegion=${String(region)}; sale_of_data=${visitor || "(none)"}`;
  if (!allowed) {
    return finding(
      "shopify",
      "opted-out",
      "Its Shopify privacy record has the sale of your data turned off.",
      raw,
    );
  }
  if (visitor === "yes") {
    return finding(
      "shopify",
      "person-chose",
      "You made a choice in this site’s privacy settings, so its record shows your choice.",
      raw,
    );
  }
  if (region === true) {
    return finding(
      "shopify",
      "not-opted-out",
      "Its Shopify privacy record says your data may be sold, where it offers an opt-out.",
      raw,
    );
  }
  if (region !== false) return undefined;
  return finding(
    "shopify",
    "not-applicable",
    "Its Shopify privacy settings don’t offer a sale opt-out where you are.",
    raw,
  );
}

/** Every record found in a page, read. */
export function readFindings(answers: ConsentToolAnswers, cookieText: string): Finding[] {
  const uspString =
    typeof answers.uspString === "string"
      ? answers.uspString
      : decodedCookie(cookiesByName(cookieText).get("usprivacy") ?? "");
  const activeGroups = answers.oneTrustActiveGroups;
  const findings = [
    readGpp(answers.gppPing),
    readUsp(uspString),
    readOneTrust(cookieText, typeof activeGroups === "string" ? activeGroups : undefined),
    readCookiebot(answers.cookiebot),
    readShopify(answers.shopify),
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
