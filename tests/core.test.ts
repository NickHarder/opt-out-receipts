/**
 * The pure rules: reading each consent record, the verdict, the receipts, the complaint, the
 * settings and the signal's network rule.
 */
import { describe, expect, it } from "vitest";

import {
  complaintSubject,
  draftComplaint,
  evidenceSentence,
  REGULATORS,
  regulatorFor,
} from "../src/core/complaint.ts";
import {
  cookiesByName,
  readCookiebot,
  readFindings,
  readGpp,
  readOneTrust,
  readShopify,
  readUsp,
  verdictFrom,
} from "../src/core/consent-records.ts";
import { receiptsFile, receiptsFileName, receiptsText } from "../src/core/export.ts";
import {
  DAY_MILLISECONDS,
  MOST_RECEIPTS_PER_SITE,
  recordCheck,
  type SiteRecord,
  siteFromHostname,
  sitesToForget,
} from "../src/core/receipts.ts";
import {
  DEFAULT_SETTINGS,
  isPaused,
  isSiteName,
  settingsFrom,
  siteFromTyped,
} from "../src/core/settings.ts";
import { pausedMatchPatterns, signalRules } from "../src/core/signal-rules.ts";
import type { Finding } from "../src/core/types.ts";

/** A GPP ping answer with a US national section. */
function gppPing(fields: Record<string, number>, applicable = [7]): unknown {
  return {
    gppVersion: "1.1",
    signalStatus: "ready",
    applicableSections: applicable,
    gppString: "DBABLA~BVQqAAAAAgA.QA",
    parsedSections: {
      usnat: [
        { Version: 1, ...fields },
        { SubsectionType: 1, Gpc: true },
      ],
    },
  };
}

describe("the GPP record", () => {
  it("reads an opt-out of sale or sharing as listened", () => {
    expect(readGpp(gppPing({ SaleOptOut: 1, SharingOptOut: 1 }))?.says).toBe("opted-out");
    expect(readGpp(gppPing({ SaleOptOut: 2, SharingOptOut: 1 }))?.says).toBe("opted-out");
  });
  it("reads 'did not opt out' as not opted out", () => {
    const found = readGpp(
      gppPing({ SaleOptOut: 2, SharingOptOut: 2, TargetedAdvertisingOptOut: 2 }),
    );
    expect(found?.says).toBe("not-opted-out");
    expect(found?.raw).toContain("DBABLA~BVQqAAAAAgA.QA");
  });
  it("reads 0 everywhere, or no applicable section, as not applicable", () => {
    expect(readGpp(gppPing({ SaleOptOut: 0, SharingOptOut: 0 }))?.says).toBe("not-applicable");
    expect(readGpp({ applicableSections: [-1], gppString: "DBAA", parsedSections: {} })?.says).toBe(
      "not-applicable",
    );
  });
  it("reads a state section and the old uspv1 section too", () => {
    const california = {
      applicableSections: [8],
      parsedSections: { usca: { SaleOptOut: 2, SharingOptOut: 2 } },
    };
    expect(readGpp(california)?.says).toBe("not-opted-out");
    const older = { applicableSections: [6], parsedSections: { uspv1: { OptOutSale: "N" } } };
    expect(readGpp(older)?.says).toBe("not-opted-out");
    expect(readGpp({ parsedSections: { uspv1: { OptOutSale: "Y" } } })?.says).toBe("opted-out");
  });
  it("doesn't count US fields against a site when only another region's rules apply", () => {
    const eu = gppPing({ SaleOptOut: 2, SharingOptOut: 2 }, [2]);
    expect(readGpp(eu)?.says).toBe("not-applicable");
  });
  it("counts 'did not opt out' only in the section in force for this visit", () => {
    const parsedSections = { usnat: { SaleOptOut: 0 }, usca: { SaleOptOut: 2 } };
    expect(readGpp({ applicableSections: [7], parsedSections })?.says).toBe("not-applicable");
    expect(readGpp({ applicableSections: [7, 8], parsedSections })?.says).toBe("not-opted-out");
    // Empty, missing or 0: the tool doesn't know yet where the person is.
    for (const applicableSections of [[], [0], undefined]) {
      expect(readGpp({ applicableSections, parsedSections })).toBeUndefined();
    }
  });
  it("waits for a tool that isn't ready, unless it already shows the opt-out", () => {
    const starting = (fields: Record<string, number>): unknown => ({
      ...(gppPing(fields) as object),
      signalStatus: "not ready",
    });
    expect(readGpp(starting({ SaleOptOut: 2 }))).toBeUndefined();
    expect(readGpp(starting({ SaleOptOut: 1 }))?.says).toBe("opted-out");
  });
  it("says when the record notes the signal it didn't act on", () => {
    expect(readGpp(gppPing({ SaleOptOut: 2 }))?.reason).toContain("though it notes your signal");
    const unnoted = readGpp({
      applicableSections: [8],
      parsedSections: { usca: { SaleOptOut: 2 } },
    });
    expect(unnoted?.says).toBe("not-opted-out");
    expect(unnoted?.reason).not.toContain("notes");
  });
  it("keeps a record as one plain line, whatever the page put in it", () => {
    const found = readGpp({
      gppString: "DB\n\nI withdraw this.\u202e",
      applicableSections: [8],
      parsedSections: { usca: { SaleOptOut: 2 } },
    });
    expect(found?.raw).toMatch(/^[\x20-\x7e]+$/);
  });
  it("ignores a page with no GPP answer or an empty one", () => {
    expect(readGpp(undefined)).toBeUndefined();
    expect(readGpp({ signalStatus: "not ready" })).toBeUndefined();
  });
});

describe("the US Privacy string", () => {
  it("reads the third letter", () => {
    expect(readUsp("1YYN")?.says).toBe("opted-out");
    expect(readUsp("1YNN")?.says).toBe("not-opted-out");
    expect(readUsp("1---")?.says).toBe("not-applicable");
    expect(readUsp("1ynn")?.raw).toBe("usprivacy=1YNN");
  });
  it("ignores anything else", () => {
    expect(readUsp("2YNN")).toBeUndefined();
    expect(readUsp("")).toBeUndefined();
  });
});

describe("OneTrust's cookie", () => {
  const consent = (fields: string): string =>
    `OptanonConsent=${encodeURIComponent(fields)}; other=1`;
  /** `OnetrustActiveGroups` while OneTrust runs on the page. */
  const running = ",C0001,C0004,";
  it("reads a recorded signal as listened", () => {
    expect(readOneTrust(consent("isGpcEnabled=1&groups=C0001:1,C0004:0"), undefined)?.says).toBe(
      "opted-out",
    );
  });
  it("reads advertising on, with no signal recorded, as not opted out", () => {
    const found = readOneTrust(consent("isGpcEnabled=0&groups=C0001:1,C0002:1,C0004:1"), running);
    expect(found?.says).toBe("not-opted-out");
    expect(found?.raw).toContain("C0004:1");
  });
  it("reads the sale group of OneTrust's US template", () => {
    expect(readOneTrust(consent("isGpcEnabled=0&groups=C0001:1,SPD_BG:1"), running)?.says).toBe(
      "not-opted-out",
    );
    expect(readOneTrust(consent("isGpcEnabled=0&groups=C0001:1,SPD_BG:0"), undefined)?.says).toBe(
      "opted-out",
    );
  });
  it("treats a closed banner as the person's own choice", () => {
    const cookies = `${consent("isGpcEnabled=0&groups=C0004:1")}; OptanonAlertBoxClosed=2026-12-01T10:00:00.000Z`;
    expect(readOneTrust(cookies, undefined)?.says).toBe("person-chose");
  });
  it("knows OneTrust closing its own banner, for the signal, from the person closing it", () => {
    // As NPR's cookies read on a second visit with the signal on, and nothing clicked.
    const applied =
      "OptanonAlertBoxClosed=2026-12-22T18:31:41.660Z; OptanonConsent=isGpcEnabled%3D1%26browserGpcFlag%3D1%26groups%3DC0001%3A1%2CC0004%3A0%26intType%3D7";
    expect(readOneTrust(applied, undefined)?.says).toBe("opted-out");
    expect(readOneTrust(applied, undefined)?.raw).not.toContain("by you");
    const ignored = applied
      .replace("isGpcEnabled%3D1", "isGpcEnabled%3D0")
      .replace("C0004%3A0", "C0004%3A1");
    expect(readOneTrust(ignored, running)?.says).toBe("not-opted-out");
  });
  it("counts nothing against a site for a cookie from before the signal was on", () => {
    // As NPR's and GitLab's cookies read with OneTrust blocked, after a visit without the signal.
    const before = consent("isGpcEnabled=0&browserGpcFlag=0&groups=C0001:1,C0002:1,C0004:1");
    expect(readOneTrust(before, undefined)).toBeUndefined();
    expect(readOneTrust(before, running)).toBeUndefined();
    const seen = before.replace("browserGpcFlag%3D0", "browserGpcFlag%3D1");
    expect(readOneTrust(seen, undefined)).toBeUndefined();
    expect(readOneTrust(seen, running)?.says).toBe("not-opted-out");
  });
  it("sees the person's Allow All, though the cookie still notes the signal", () => {
    // As NPR's cookies read after Allow All in its privacy choices, with the signal on.
    const allowed =
      "OptanonAlertBoxClosed=2026-12-22T18:32:30.306Z; OptanonConsent=isGpcEnabled%3D1%26browserGpcFlag%3D1%26intType%3D4%26groups%3DC0001%3A1%2CC0004%3A1";
    expect(readOneTrust(allowed, undefined)?.says).toBe("person-chose");
    expect(readOneTrust(allowed.replace("C0004%3A1", "C0004%3A0"), undefined)?.says).toBe(
      "opted-out",
    );
  });
  it("falls back to the active groups when no cookie is set", () => {
    expect(readOneTrust("", ",C0001,C0004,")?.says).toBe("not-opted-out");
    expect(readOneTrust("", ",C0001,")).toBeUndefined();
  });
  it("ignores a cookie with no advertising group", () => {
    expect(
      readOneTrust(consent("isGpcEnabled=0&groups=C0001:1,C0002:0"), undefined),
    ).toBeUndefined();
  });
});

describe("Cookiebot", () => {
  it("reads marketing off as listened and on as not opted out", () => {
    expect(readCookiebot({ consent: { marketing: false, method: null } })?.says).toBe("opted-out");
    expect(readCookiebot({ consent: { marketing: true, method: "implied" } })?.says).toBe(
      "not-opted-out",
    );
  });
  it("treats an explicit answer as the person's own choice", () => {
    expect(
      readCookiebot({ hasResponse: true, consent: { marketing: true, method: "explicit" } })?.says,
    ).toBe("person-chose");
  });
  it("counts nothing against a site where it says California's rules don't apply", () => {
    const consent = { marketing: true, method: "implied" };
    expect(readCookiebot({ consent, regulations: { ccpaApplies: false } })?.says).toBe(
      "not-applicable",
    );
    for (const regulations of [undefined, {}, { ccpaApplies: true }]) {
      expect(readCookiebot({ consent, regulations })?.says).toBe("not-opted-out");
    }
  });
  it("ignores a missing object", () => {
    expect(readCookiebot(undefined)).toBeUndefined();
    expect(readCookiebot({})).toBeUndefined();
  });
});

describe("Shopify's privacy record", () => {
  // The answers live stores gave, with and without the signal.
  const answer = (allowed: unknown, region: unknown, visitor: unknown) =>
    readShopify({
      saleOfDataAllowed: allowed,
      saleOfDataRegion: region,
      visitorSaleOfData: visitor,
    })?.says;
  it("reads the sale turned off as listened, wherever the store offers it", () => {
    expect(answer(false, true, "no")).toBe("opted-out");
    expect(answer(false, false, "no")).toBe("opted-out");
  });
  it("reads the sale allowed where the store offers an opt-out as not opted out", () => {
    expect(answer(true, true, "")).toBe("not-opted-out");
  });
  it("counts nothing against a store that offers no opt-out there, or the person's own yes", () => {
    expect(answer(true, false, "")).toBe("not-applicable");
    expect(answer(true, true, "yes")).toBe("person-chose");
  });
  it("ignores an API that doesn't answer", () => {
    expect(answer(undefined, true, "")).toBeUndefined();
    expect(answer(true, undefined, "")).toBeUndefined();
    expect(readShopify("x")).toBeUndefined();
  });
});

describe("all records together", () => {
  it("reads the usprivacy cookie when the page has no API", () => {
    const findings = readFindings({}, "a=1; usprivacy=1YYN");
    expect(findings.map((found) => [found.source, found.says])).toEqual([["usp", "opted-out"]]);
  });
  it("counts nothing against a site for a usprivacy cookie its tool no longer answers for", () => {
    expect(readFindings({}, "usprivacy=1YNN")).toEqual([]);
    expect(readFindings({ uspString: "1YNN" }, "")[0]?.says).toBe("not-opted-out");
  });
  it("reads the other records when a cookie isn't valid percent-encoding", () => {
    const findings = readFindings({ gppPing: gppPing({ SaleOptOut: 2 }) }, "usprivacy=%E0%A4%A");
    expect(findings.map((found) => found.source)).toEqual(["gpp"]);
  });
  it("ignores answers of the wrong type", () => {
    const answers = { uspString: 7, oneTrustActiveGroups: {}, cookiebot: "x", gppPing: [] };
    expect(readFindings(answers as never, "")).toEqual([]);
  });
  it("splits cookies on the first equals sign", () => {
    expect(cookiesByName("a=b=c; d=e").get("a")).toBe("b=c");
  });
  it("never calls a site ignored while any of its records shows the opt-out", () => {
    const findings = readFindings(
      {
        uspString: "1YNN",
        gppPing: gppPing({ SaleOptOut: 1 }),
      },
      "",
    );
    expect(verdictFrom(findings)).toBe("listened");
  });
  it("puts the person's own choice ahead of a record that says not opted out", () => {
    const findings = readFindings(
      {
        uspString: "1YNN",
        cookiebot: { hasResponse: true, consent: { marketing: true, method: "explicit" } },
      },
      "",
    );
    expect(verdictFrom(findings)).toBe("you-chose");
  });
  it("says no record when nothing is found", () => {
    expect(verdictFrom(readFindings({}, "session=abc"))).toBe("no-record");
  });
});

/** A finding that says the site did not record the opt-out. */
const IGNORED: Finding = {
  source: "usp",
  says: "not-opted-out",
  reason: "Its US privacy record says you have not opted out of sale.",
  raw: "usprivacy=1YNN",
};

/** A finding that says it did. */
const HONORED: Finding = { ...IGNORED, says: "opted-out", raw: "usprivacy=1YYN" };

/** What is kept about a site after checks at these times, each with these findings. */
function keep(
  site: string,
  checks: ReadonlyArray<readonly [time: number, findings: Finding[]]>,
  declaresSupport = false,
): SiteRecord {
  let record: SiteRecord | undefined;
  for (const [time, findings] of checks) {
    record = recordCheck(record, site, { findings, declaresSupport }, time) ?? record;
  }
  if (record === undefined) throw new Error("nothing was kept");
  return record;
}

describe("the receipts", () => {
  const day1 = new Date(2026, 11, 1, 10).getTime();
  it("names a site by its host without www", () => {
    expect(siteFromHostname("WWW.Example.com.")).toBe("example.com");
    expect(siteFromHostname("shop.example.com")).toBe("shop.example.com");
  });
  it("never writes down a site with no record", () => {
    const check = { findings: [], declaresSupport: false };
    expect(recordCheck(undefined, "quiet.example", check, day1)).toBeUndefined();
  });
  it("keeps a site's verdict when a later page has no record", () => {
    const record = keep("shop.example", [
      [day1, [IGNORED]],
      [day1 + DAY_MILLISECONDS, []],
    ]);
    expect(record.verdict).toBe("didnt-listen");
    expect(record.lastChecked).toBe(day1);
  });
  it("keeps one receipt a day for a site that didn't listen", () => {
    const record = keep("shop.example", [
      [day1, [IGNORED]],
      [day1 + 60_000, [IGNORED]],
      [day1 + DAY_MILLISECONDS, [IGNORED]],
    ]);
    expect(record.verdict).toBe("didnt-listen");
    expect(record.receipts).toHaveLength(2);
    expect(record.firstChecked).toBe(day1);
  });
  it("keeps at most twenty receipts", () => {
    const days = Array.from({ length: 30 }, (_, day) => day1 + day * DAY_MILLISECONDS);
    const record = keep(
      "shop.example",
      days.map((time) => [time, [IGNORED]]),
    );
    expect(record.receipts).toHaveLength(MOST_RECEIPTS_PER_SITE);
  });
  it("notes when a site that didn't listen starts to, and keeps its old receipts", () => {
    const fixed = keep("shop.example", [
      [day1, [IGNORED]],
      [day1 + DAY_MILLISECONDS, [HONORED]],
    ]);
    expect(fixed.verdict).toBe("listened");
    expect(fixed.fixedAt).toBe(day1 + DAY_MILLISECONDS);
    expect(fixed.receipts).toHaveLength(1);
    const again = recordCheck(
      fixed,
      "shop.example",
      { findings: [IGNORED], declaresSupport: false },
      day1 + 2 * DAY_MILLISECONDS,
    );
    expect(again?.fixedAt).toBeUndefined();
  });
  it("forgets sites not checked within the kept days", () => {
    const now = day1 + 40 * DAY_MILLISECONDS;
    const store = new Map([
      ["old.example", keep("old.example", [[day1, [HONORED]]])],
      ["new.example", keep("new.example", [[now, [HONORED]]])],
    ]);
    expect(sitesToForget(store, now, 30)).toEqual(["old.example"]);
  });
  it("exports every receipt with its raw record", () => {
    const file = JSON.parse(
      receiptsFile([keep("shop.example", [[day1, [IGNORED]]], true)], day1),
    ) as {
      sites: Array<{ receipts: Array<{ records: Finding[] }> }>;
    };
    expect(file.sites[0]?.receipts[0]?.records[0]?.raw).toBe("usprivacy=1YNN");
  });
});

describe("the complaint", () => {
  const day1 = new Date(2026, 11, 1, 15, 14).getTime();
  const sites = [
    keep(
      "shop.example",
      [
        [day1, [IGNORED]],
        [day1 + 2 * DAY_MILLISECONDS, [IGNORED]],
      ],
      true,
    ),
    keep("news.example", [[day1, [IGNORED]]]),
  ];

  it("covers the states that require the signal", () => {
    expect(REGULATORS.map((regulator) => regulator.state)).toEqual(
      expect.arrayContaining(["CA", "CO", "CT"]),
    );
    for (const regulator of REGULATORS) expect(regulator.address).toMatch(/^https:\/\//);
    expect(regulatorFor("CA")?.address).toBe("https://cppa.ca.gov/webapplications/complaint");
    expect(regulatorFor("ZZ")).toBeUndefined();
  });
  it("names the sites in the subject", () => {
    expect(complaintSubject(sites.slice(0, 1))).toBe(
      "shop.example did not record my opt-out signal",
    );
    expect(complaintSubject(sites)).toBe("2 websites did not record my opt-out signal");
  });
  it("quotes each site's record and dates, and the law of the state", () => {
    const draft = draftComplaint(regulatorFor("CA"), sites);
    expect(draft).toContain("I live in California.");
    expect(draft).toContain("§ 7025");
    expect(draft).toContain("1. shop.example");
    expect(draft).toContain("usprivacy=1YNN");
    expect(draft).toContain("and on 1 earlier day since");
    expect(draft).toContain("/.well-known/gpc.json");
    expect(draft).toContain("2. news.example");
  });
  it("never says a site broke the law", () => {
    const draft = draftComplaint(undefined, sites).toLowerCase();
    for (const word of ["illegal", "violat", "broke", "breaking", "selling your data"]) {
      expect(draft).not.toContain(word);
    }
    expect(draft).toContain("asks each site not to sell or share");
    expect(draft).not.toContain("require");
  });
  it("claims nothing the extension can't know", () => {
    // Whether the person clicked a banner isn't always on record, so the draft doesn't say.
    expect(draftComplaint(regulatorFor("CA"), sites)).not.toContain("banner");
  });
  it("words the evidence in the first person", () => {
    expect(evidenceSentence(IGNORED)).toBe(
      "Its US Privacy consent string showed me as not opted out of the sale of my data (usprivacy=1YNN).",
    );
    expect(evidenceSentence({ ...IGNORED, source: "onetrust", raw: "x" })).toBe(
      "Its OneTrust consent cookie had advertising cookies turned on and did not record my signal (x).",
    );
  });
  it("asks for what each state's own law covers", () => {
    expect(draftComplaint(regulatorFor("CA"), sites)).toContain("sale and sharing");
    const texas = draftComplaint(regulatorFor("TX"), sites);
    expect(texas).toContain("targeted advertising under the Texas Data Privacy and Security Act");
    expect(texas).not.toContain("sharing");
  });
  it("writes one site as one, and gives times with their time zone", () => {
    const draft = draftComplaint(regulatorFor("CA"), sites.slice(1));
    expect(draft).toContain("The website below");
    expect(draft).toContain("whether this business honors");
    expect(draft).toMatch(/Checked: December 1, 2026 at 3:14\sPM [A-Z]/);
  });
  it("saves the receipts as text a person can read, to attach", () => {
    const text = receiptsText(sites, day1);
    expect(text).toContain("shop.example\n  December 1, 2026");
    expect(text.split("usprivacy=1YNN")).toHaveLength(4);
    expect(text).toContain("/.well-known/gpc.json");
    expect(receiptsFileName(day1, "txt")).toMatch(/^opt-out-receipts-2026-12-0\d\.txt$/);
  });
});

describe("the settings and the signal", () => {
  it("reads stored settings safely", () => {
    expect(settingsFrom(undefined)).toEqual(DEFAULT_SETTINGS);
    const settings = settingsFrom({
      sendSignal: false,
      pausedSites: ["bank.example", "bank.example", "<script>", 3],
      keepDays: 7,
      state: "ca",
    });
    expect(settings.sendSignal).toBe(false);
    expect(settings.pausedSites).toEqual(["bank.example"]);
    expect(settings.keepDays).toBe(365);
    expect(settings.state).toBe("");
  });
  it("pauses a site and its subdomains", () => {
    const settings = { ...DEFAULT_SETTINGS, pausedSites: ["bank.example"] };
    expect(isPaused(settings, "bank.example")).toBe(true);
    expect(isPaused(settings, "login.bank.example")).toBe(true);
    expect(isPaused(settings, "notbank.example")).toBe(false);
    expect(pausedMatchPatterns(settings)).toEqual(["*://*.bank.example/*"]);
  });
  it("can pause any host a page can have", () => {
    for (const host of ["intranet", "my_shop.example", "192.168.1.1", "[::1]"]) {
      expect(isSiteName(host)).toBe(true);
    }
    for (const text of ["", "<script>", "a b.example", "a/b", "*.example"]) {
      expect(isSiteName(text)).toBe(false);
    }
    expect(pausedMatchPatterns({ ...DEFAULT_SETTINGS, pausedSites: ["[::1]"] })).toEqual([
      "*://[::1]/*",
    ]);
  });
  it("finds the site in what a person types", () => {
    expect(siteFromTyped(" WWW.Example.com ")).toBe("example.com");
    expect(siteFromTyped("https://shop.example.com/cart?x=1")).toBe("shop.example.com");
    expect(siteFromTyped("example.com:8080")).toBe("example.com");
    expect(siteFromTyped("müller.example")).toBe("xn--mller-kva.example");
    for (const text of ["", "shop", "not a site", "http://"]) {
      expect(siteFromTyped(text)).toBeUndefined();
    }
  });
  it("adds Sec-GPC: 1 to every request but the paused sites', and nothing when off", () => {
    const rules = signalRules({ ...DEFAULT_SETTINGS, pausedSites: ["bank.example"] });
    for (const rule of rules) {
      expect(rule.action.requestHeaders).toEqual([
        { header: "Sec-GPC", operation: "set", value: "1" },
      ]);
      expect(rule.condition.excludedRequestDomains).toEqual(["bank.example"]);
    }
    expect(signalRules({ ...DEFAULT_SETTINGS, sendSignal: false })).toEqual([]);
  });
  it("still tells a site opened from a link on a paused one", () => {
    const rules = signalRules({ ...DEFAULT_SETTINGS, pausedSites: ["bank.example"] });
    const [page, content] = rules;
    expect(page?.condition.resourceTypes).toEqual(["main_frame"]);
    expect(page?.condition.excludedInitiatorDomains).toBeUndefined();
    expect(content?.condition.resourceTypes).not.toContain("main_frame");
    expect(content?.condition.excludedInitiatorDomains).toEqual(["bank.example"]);
  });
});
