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
  readUsp,
  verdictFrom,
} from "../src/core/consent-records.ts";
import { receiptsFile } from "../src/core/export.ts";
import {
  DAY_MILLISECONDS,
  MOST_RECEIPTS_PER_SITE,
  pruneSites,
  recordCheck,
  type SitesStore,
  siteFromHostname,
} from "../src/core/receipts.ts";
import { DEFAULT_SETTINGS, isPaused, settingsFrom } from "../src/core/settings.ts";
import { pausedMatchPatterns, signalRules } from "../src/core/signal-rules.ts";
import type { Finding, PageCheck } from "../src/core/types.ts";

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
    expect(readGpp({ parsedSections: { usca: { SaleOptOut: 2, SharingOptOut: 2 } } })?.says).toBe(
      "not-opted-out",
    );
    expect(readGpp({ parsedSections: { uspv1: { OptOutSale: "Y" } } })?.says).toBe("opted-out");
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
    expect(readUsp(undefined)).toBeUndefined();
  });
});

describe("OneTrust's cookie", () => {
  const consent = (fields: string): string =>
    `OptanonConsent=${encodeURIComponent(fields)}; other=1`;
  it("reads a recorded signal as listened", () => {
    expect(readOneTrust(consent("isGpcEnabled=1&groups=C0001:1,C0004:0"), undefined)?.says).toBe(
      "opted-out",
    );
  });
  it("reads advertising on, with no signal recorded, as not opted out", () => {
    const found = readOneTrust(consent("isGpcEnabled=0&groups=C0001:1,C0002:1,C0004:1"), undefined);
    expect(found?.says).toBe("not-opted-out");
    expect(found?.raw).toContain("C0004:1");
  });
  it("reads the sale group of OneTrust's US template", () => {
    expect(readOneTrust(consent("isGpcEnabled=0&groups=C0001:1,SPD_BG:1"), undefined)?.says).toBe(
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
  it("ignores a missing object", () => {
    expect(readCookiebot(undefined)).toBeUndefined();
    expect(readCookiebot({})).toBeUndefined();
  });
});

describe("all records together", () => {
  it("reads the usprivacy cookie when the page has no API", () => {
    const findings = readFindings({ cookies: "a=1; usprivacy=1YNN" });
    expect(findings.map((found) => found.source)).toEqual(["usp"]);
  });
  it("splits cookies on the first equals sign", () => {
    expect(cookiesByName("a=b=c; d=e").get("a")).toBe("b=c");
  });
  it("never calls a site ignored while any of its records shows the opt-out", () => {
    const findings = readFindings({
      cookies: "",
      uspString: "1YNN",
      gppPing: gppPing({ SaleOptOut: 1 }),
    });
    expect(verdictFrom(findings)).toBe("listened");
  });
  it("puts the person's own choice ahead of a record that says not opted out", () => {
    const findings = readFindings({
      cookies: "",
      uspString: "1YNN",
      cookiebot: { hasResponse: true, consent: { marketing: true, method: "explicit" } },
    });
    expect(verdictFrom(findings)).toBe("you-chose");
  });
  it("says no record when nothing is found", () => {
    expect(verdictFrom(readFindings({ cookies: "session=abc" }))).toBe("no-record");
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

/** A final check of a site. */
function check(site: string, findings: Finding[], declaresSupport = false): PageCheck {
  return { site, findings, chromeSendsSignal: false, declaresSupport, final: true };
}

describe("the receipts", () => {
  const day1 = new Date(2026, 11, 1, 10).getTime();
  it("names a site by its host without www", () => {
    expect(siteFromHostname("WWW.Example.com.")).toBe("example.com");
    expect(siteFromHostname("shop.example.com")).toBe("shop.example.com");
  });
  it("never writes down a site with no record", () => {
    expect(recordCheck({}, check("quiet.example", []), day1)).toEqual({});
  });
  it("keeps one receipt a day for a site that didn't listen", () => {
    let store: SitesStore = {};
    store = recordCheck(store, check("shop.example", [IGNORED]), day1);
    store = recordCheck(store, check("shop.example", [IGNORED]), day1 + 60_000);
    store = recordCheck(store, check("shop.example", [IGNORED]), day1 + DAY_MILLISECONDS);
    const record = store["shop.example"];
    expect(record?.verdict).toBe("didnt-listen");
    expect(record?.receipts).toHaveLength(2);
    expect(record?.firstChecked).toBe(day1);
  });
  it("keeps at most twenty receipts", () => {
    let store: SitesStore = {};
    for (let day = 0; day < 30; day += 1) {
      store = recordCheck(store, check("shop.example", [IGNORED]), day1 + day * DAY_MILLISECONDS);
    }
    expect(store["shop.example"]?.receipts).toHaveLength(MOST_RECEIPTS_PER_SITE);
  });
  it("notes when a site that didn't listen starts to, and keeps its old receipts", () => {
    let store = recordCheck({}, check("shop.example", [IGNORED]), day1);
    store = recordCheck(store, check("shop.example", [HONORED]), day1 + DAY_MILLISECONDS);
    expect(store["shop.example"]?.verdict).toBe("listened");
    expect(store["shop.example"]?.fixedAt).toBe(day1 + DAY_MILLISECONDS);
    expect(store["shop.example"]?.receipts).toHaveLength(1);
    store = recordCheck(store, check("shop.example", [IGNORED]), day1 + 2 * DAY_MILLISECONDS);
    expect(store["shop.example"]?.fixedAt).toBeUndefined();
  });
  it("forgets sites not checked within the kept days", () => {
    let store = recordCheck({}, check("old.example", [HONORED]), day1);
    store = recordCheck(store, check("new.example", [HONORED]), day1 + 40 * DAY_MILLISECONDS);
    expect(Object.keys(pruneSites(store, day1 + 40 * DAY_MILLISECONDS, 30))).toEqual([
      "new.example",
    ]);
  });
  it("exports every receipt with its raw record", () => {
    const store = recordCheck({}, check("shop.example", [IGNORED], true), day1);
    const file = JSON.parse(receiptsFile(Object.values(store), day1)) as {
      sites: Array<{ receipts: Array<{ records: Finding[] }> }>;
    };
    expect(file.sites[0]?.receipts[0]?.records[0]?.raw).toBe("usprivacy=1YNN");
  });
});

describe("the complaint", () => {
  const day1 = new Date(2026, 11, 1, 15, 14).getTime();
  let store = recordCheck({}, check("shop.example", [IGNORED], true), day1);
  store = recordCheck(store, check("shop.example", [IGNORED], true), day1 + 2 * DAY_MILLISECONDS);
  store = recordCheck(store, check("news.example", [IGNORED]), day1);
  const sites = Object.values(store);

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
      "shop.example did not honor my Global Privacy Control opt-out",
    );
    expect(complaintSubject(sites)).toBe(
      "2 websites did not honor my Global Privacy Control opt-out",
    );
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
    expect(draft).toContain("my state’s privacy law");
  });
  it("words the evidence in the first person", () => {
    expect(evidenceSentence(IGNORED)).toBe(
      "Its US Privacy consent string showed me as not opted out of the sale or sharing of my data (usprivacy=1YNN).",
    );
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
    expect(pausedMatchPatterns(settings)).toEqual(["*://bank.example/*", "*://*.bank.example/*"]);
  });
  it("adds Sec-GPC: 1 to every request but the paused sites', and nothing when off", () => {
    const [rule] = signalRules({ ...DEFAULT_SETTINGS, pausedSites: ["bank.example"] });
    expect(rule?.action.requestHeaders).toEqual([
      { header: "Sec-GPC", operation: "set", value: "1" },
    ]);
    expect(rule?.condition.excludedRequestDomains).toEqual(["bank.example"]);
    expect(rule?.condition.resourceTypes).toContain("main_frame");
    expect(signalRules({ ...DEFAULT_SETTINGS, sendSignal: false })).toEqual([]);
  });
});
