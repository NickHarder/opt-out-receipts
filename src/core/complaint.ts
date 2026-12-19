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
}

/**
 * The states whose privacy laws require sites to honor an opt-out signal and whose regulator
 * joined the 2025 or 2026 sweeps on it, each with the page where a person makes a complaint.
 */
export const REGULATORS: readonly Regulator[] = [
  {
    state: "CA",
    stateName: "California",
    name: "the California Privacy Protection Agency (CalPrivacy)",
    address: "https://cppa.ca.gov/webapplications/complaint",
    law: "the California Consumer Privacy Act and its regulations (Cal. Code Regs. tit. 11, § 7025)",
  },
  {
    state: "CO",
    stateName: "Colorado",
    name: "the Colorado Attorney General",
    address: "https://coag.gov/file-complaint/",
    law: "the Colorado Privacy Act",
  },
  {
    state: "CT",
    stateName: "Connecticut",
    name: "the Connecticut Attorney General",
    address: "https://portal.ct.gov/ag/common/complaint-form-landing-page",
    law: "the Connecticut Data Privacy Act",
  },
  {
    state: "DE",
    stateName: "Delaware",
    name: "the Delaware Department of Justice",
    address: "https://attorneygeneral.delaware.gov/fraud/personal-data-privacy-portal/consumer",
    law: "the Delaware Personal Data Privacy Act",
  },
  {
    state: "MD",
    stateName: "Maryland",
    name: "the Maryland Attorney General",
    address: "https://oag.maryland.gov/resources-info/Pages/data-privacy.aspx",
    law: "the Maryland Online Data Privacy Act",
  },
  {
    state: "MN",
    stateName: "Minnesota",
    name: "the Minnesota Attorney General",
    address: "https://www.ag.state.mn.us/data-privacy/Complaint/",
    law: "the Minnesota Consumer Data Privacy Act",
  },
  {
    state: "NJ",
    stateName: "New Jersey",
    name: "the New Jersey Division of Consumer Affairs",
    address: "https://njconsumeraffairs.gov/ocp/Pages/NJ-Data-Privacy-Law-FAQ.aspx",
    law: "the New Jersey Data Privacy Act",
  },
  {
    state: "OR",
    stateName: "Oregon",
    name: "the Oregon Department of Justice",
    address:
      "https://www.doj.state.or.us/consumer-protection/id-theft-data-breaches/privacy/privacy-law-faqs-for-consumers/",
    law: "the Oregon Consumer Privacy Act",
  },
];

/** Where a person in any other state finds their attorney general. */
export const FIND_YOUR_ATTORNEY_GENERAL = "https://www.naag.org/find-my-ag/";

/** The regulator for a state code, if the state is listed. */
export function regulatorFor(state: string): Regulator | undefined {
  return REGULATORS.find((regulator) => regulator.state === state);
}

/** What a finding showed, in the person's own voice, for the complaint. */
export function evidenceSentence(found: Finding): string {
  const record = {
    gpp: "Its Global Privacy Platform consent record",
    usp: "Its US Privacy consent string",
    onetrust: "Its OneTrust consent cookie",
    cookiebot: "Its Cookiebot consent record",
  }[found.source];
  switch (found.says) {
    case "not-opted-out":
      return `${record} showed me as not opted out of the sale or sharing of my data (${found.raw}).`;
    case "opted-out":
      return `${record} showed me as opted out (${found.raw}).`;
    case "person-chose":
      return `${record} showed a choice I made in the site’s banner (${found.raw}).`;
    default:
      return `${record} said the opt-out rules did not apply (${found.raw}).`;
  }
}

/** A date and time the way a complaint states it, such as "December 18, 2026, 3:14 PM". */
export function complaintDate(milliseconds: number): string {
  return new Date(milliseconds).toLocaleString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** The complaint's subject line. */
export function complaintSubject(sites: readonly SiteRecord[]): string {
  const names = sites.map((record) => record.site);
  if (names.length === 1) return `${names[0]} did not honor my Global Privacy Control opt-out`;
  return `${names.length} websites did not honor my Global Privacy Control opt-out`;
}

/** The draft of a complaint about sites that didn't listen, for the person to edit. */
export function draftComplaint(
  regulator: Regulator | undefined,
  sites: readonly SiteRecord[],
): string {
  const residence = regulator ? `I live in ${regulator.stateName}. ` : "";
  const law = regulator ? regulator.law : "my state’s privacy law";
  const lines: string[] = [
    `${residence}My browser sends the Global Privacy Control signal (the “Sec-GPC: 1” header), which ${law} requires businesses to treat as a request to opt out of the sale and sharing of my personal information.`,
    "",
    "The websites below did not record that opt-out. The evidence is each site’s own consent record, read in my browser while the signal was on and before I made any choice in the site’s cookie banner.",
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
    "I recorded these with Opt-Out Receipts, a browser extension that reads each site’s consent record in the page. I ask you to look into whether these businesses honor opt-out preference signals as the law requires.",
  );
  return lines.join("\n");
}
