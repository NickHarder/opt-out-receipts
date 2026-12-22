/**
 * The complaint: the regulators a person can send their receipts to, by state, and the draft
 * Opt-Out Receipts writes for them to edit. Pure. The extension never sends a complaint: the
 * person copies the draft into the regulator's own form.
 *
 * The draft only reports what the site's own records showed. It never says a site broke the law;
 * the regulator decides that.
 */
import type { SiteRecord } from "./receipts.ts";
import type { Finding } from "./types.ts";

/** A state whose regulator takes complaints about ignored opt-out signals. */
export interface Regulator {
  /** The state's two-letter code. */
  readonly state: string;
  /** The state's name. */
  readonly stateName: string;
  /** Who takes the complaint. */
  readonly name: string;
  /** Where the complaint is made. */
  readonly address: string;
  /** The law, named the way the regulator names it. */
  readonly law: string;
  /** What the law lets a person opt out of with the signal, in its own words. */
  readonly optOutOf: string;
  /** What helps with this regulator's form, if anything does. */
  readonly tip?: string;
}

/** What the state laws other than California's let a person opt out of with the signal. */
const SALE_AND_TARGETED_ADVERTISING =
  "the sale of my personal data and its use for targeted advertising";

/**
 * States whose privacy laws make an opt-out signal a way to opt out, each with the page where a person makes a complaint: the states whose regulators joined the 2025 or
 * 2026 sweeps on it, and Texas. Addresses last checked in December 2026.
 */
export const REGULATORS: readonly Regulator[] = [
  {
    state: "CA",
    stateName: "California",
    name: "the California Privacy Protection Agency (CalPrivacy)",
    address: "https://cppa.ca.gov/webapplications/complaint",
    law: "the California Consumer Privacy Act and its regulations (Cal. Code Regs. tit. 11, § 7025)",
    optOutOf: "the sale and sharing of my personal information",
    tip: "The form asks which right it’s about: pick the right to opt out of sale and sharing.",
  },
  {
    state: "CO",
    stateName: "Colorado",
    name: "the Colorado Attorney General",
    address: "https://coag.gov/file-complaint/",
    law: "the Colorado Privacy Act",
    optOutOf: SALE_AND_TARGETED_ADVERTISING,
  },
  {
    state: "CT",
    stateName: "Connecticut",
    name: "the Connecticut Attorney General",
    address: "https://portal.ct.gov/ag/common/complaint-form-landing-page",
    law: "the Connecticut Data Privacy Act",
    optOutOf: SALE_AND_TARGETED_ADVERTISING,
  },
  {
    state: "DE",
    stateName: "Delaware",
    name: "the Delaware Department of Justice",
    address: "https://attorneygeneral.delaware.gov/fraud/privacy-complaint-form/",
    law: "the Delaware Personal Data Privacy Act",
    optOutOf: SALE_AND_TARGETED_ADVERTISING,
  },
  {
    state: "MD",
    stateName: "Maryland",
    name: "the Maryland Attorney General",
    address: "https://oag.maryland.gov/i-need-to/Pages/business-complaints.aspx",
    law: "the Maryland Online Data Privacy Act",
    optOutOf: SALE_AND_TARGETED_ADVERTISING,
  },
  {
    state: "MN",
    stateName: "Minnesota",
    name: "the Minnesota Attorney General",
    address: "https://www.ag.state.mn.us/data-privacy/Complaint/",
    law: "the Minnesota Consumer Data Privacy Act",
    optOutOf: SALE_AND_TARGETED_ADVERTISING,
  },
  {
    state: "NH",
    stateName: "New Hampshire",
    name: "the New Hampshire Attorney General",
    address: "https://doj.nh.gov/consumer/complaints",
    law: "New Hampshire’s consumer data privacy law (RSA 507-H)",
    optOutOf: SALE_AND_TARGETED_ADVERTISING,
  },
  {
    state: "NJ",
    stateName: "New Jersey",
    name: "the New Jersey Division of Consumer Affairs",
    address: "https://njconsumeraffairs.nj.gov/file-a-complaint/",
    law: "the New Jersey Data Privacy Act",
    optOutOf: SALE_AND_TARGETED_ADVERTISING,
  },
  {
    state: "OR",
    stateName: "Oregon",
    name: "the Oregon Department of Justice",
    // The form that the Oregon Department of Justice's privacy page links to.
    address: "https://app.smartsheetgov.com/b/form/02fff1dd26bd4dc19a7297e83012eb4e",
    law: "the Oregon Consumer Privacy Act",
    optOutOf: SALE_AND_TARGETED_ADVERTISING,
  },
  {
    state: "TX",
    stateName: "Texas",
    name: "the Texas Attorney General",
    address: "https://www.texasattorneygeneral.gov/consumer-protection/file-consumer-complaint",
    law: "the Texas Data Privacy and Security Act",
    optOutOf: SALE_AND_TARGETED_ADVERTISING,
  },
];

/** Where a person in any other state finds their attorney general. */
export const FIND_YOUR_ATTORNEY_GENERAL = "https://www.naag.org/find-my-ag/";

/** The regulator for a state code, if the state is listed. */
export function regulatorFor(state: string): Regulator | undefined {
  return REGULATORS.find((regulator) => regulator.state === state);
}

/** What each record shows when the opt-out isn't in it: no more than that record can say. */
const NOT_OPTED_OUT_EVIDENCE: Readonly<Record<Finding["source"], string>> = {
  gpp: "showed me as not opted out of the sale or sharing of my data",
  usp: "showed me as not opted out of the sale of my data",
  onetrust: "had advertising cookies turned on and did not record my signal",
  cookiebot: "had marketing cookies turned on, with no choice of mine recorded",
  shopify: "allowed the sale of my data, though it offers an opt-out where I am",
};

/** What a finding showed, in the person's own voice, for the complaint. */
export function evidenceSentence(found: Finding): string {
  const record = {
    gpp: "Its Global Privacy Platform consent record",
    usp: "Its US Privacy consent string",
    onetrust: "Its OneTrust consent cookie",
    cookiebot: "Its Cookiebot consent record",
    shopify: "Its Shopify privacy record",
  }[found.source];
  switch (found.says) {
    case "not-opted-out":
      return `${record} ${NOT_OPTED_OUT_EVIDENCE[found.source]} (${found.raw}).`;
    case "opted-out":
      return `${record} showed me as opted out (${found.raw}).`;
    case "person-chose":
      return `${record} showed a choice I made in the site’s banner (${found.raw}).`;
    default:
      return `${record} said the opt-out rules did not apply (${found.raw}).`;
  }
}

/** A date and time the way a complaint states it, such as "December 18, 2026 at 3:14 PM PST". */
export function complaintDate(milliseconds: number): string {
  return new Date(milliseconds).toLocaleString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

/** The complaint's subject line. */
export function complaintSubject(sites: readonly SiteRecord[]): string {
  const names = sites.map((record) => record.site);
  if (names.length === 1) return `${names[0]} did not record my opt-out signal`;
  return `${names.length} websites did not record my opt-out signal`;
}

/** The draft of a complaint about sites that didn't listen, for the person to edit. */
export function draftComplaint(
  regulator: Regulator | undefined,
  sites: readonly SiteRecord[],
): string {
  const residence = regulator ? `I live in ${regulator.stateName}. ` : "";
  // A state that isn't listed may not require anything of the site, so the draft only says what
  // the signal asks.
  const meaning = regulator
    ? `which is a way to opt out of ${regulator.optOutOf} under ${regulator.law}`
    : "which asks each site not to sell or share my personal information";
  const lines: string[] = [
    `${residence}My browser sends the Global Privacy Control signal (the “Sec-GPC: 1” header), ${meaning}.`,
    "",
    sites.length === 1
      ? "The website below did not record that opt-out. The evidence is the site’s own consent record, read in my browser while it was sending the signal."
      : "The websites below did not record that opt-out. The evidence is each site’s own consent record, read in my browser while it was sending the signal.",
  ];
  sites.forEach((record, index) => {
    const receipts = record.receipts;
    const latest = receipts.at(-1);
    lines.push("");
    lines.push(`${index + 1}. ${record.site}`);
    if (latest === undefined) return;
    const otherDays = receipts.length - 1;
    lines.push(
      `   Checked: ${complaintDate(latest.checkedAt)}${otherDays > 0 ? `, and on ${otherDays} earlier ${otherDays === 1 ? "day" : "days"} since ${complaintDate(receipts[0]?.checkedAt ?? latest.checkedAt)}` : ""}.`,
    );
    for (const found of latest.findings.filter((item) => item.says === "not-opted-out")) {
      lines.push(`   ${evidenceSentence(found)}`);
    }
    if (latest.declaresSupport) {
      lines.push(
        "   The site also states, in its /.well-known/gpc.json file, that it honors the signal.",
      );
    }
  });
  lines.push("");
  lines.push(
    `I recorded this with Opt-Out Receipts, a browser extension that reads a site’s consent record in the page. I ask you to look into whether ${sites.length === 1 ? "this business honors" : "these businesses honor"} opt-out preference signals.`,
  );
  return lines.join("\n");
}
