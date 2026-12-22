/**
 * The toolbar popup, in the family's order: the signal's switch, the verdict for the site in the
 * current tab with a link to its receipt, and the switch that turns the extension off there.
 */
import { verdictFrom } from "./core/consent-records.ts";
import { countByVerdict, siteFromHostname } from "./core/receipts.ts";
import { isPaused, isSiteName } from "./core/settings.ts";
import type { PageCheck, Verdict } from "./core/types.ts";
import { askForCheck, type CheckAnswer } from "./messages.ts";
import { requiredElement } from "./page/dom.ts";
import { VERDICT_SYMBOLS, verdictHeadline, verdictReason } from "./page/verdict-view.ts";
import { changeSettings, loadSettings, loadSites } from "./storage.ts";

/** How often the popup asks again while a check is still coming, in milliseconds. */
const ASK_AGAIN_MILLISECONDS = 1_000;

/** The one website Chrome keeps every extension off. */
const CHROME_WEB_STORE = "chromewebstore.google.com";

const verdictBox = requiredElement("verdict");
const mark = requiredElement("mark");
const headline = requiredElement("headline");
const reason = requiredElement("reason");
const seeReceipt = requiredElement<HTMLAnchorElement>("see-receipt");
const reloadButton = requiredElement<HTMLButtonElement>("reload");
const signalSwitch = requiredElement<HTMLButtonElement>("signal");
const signalNote = requiredElement("signal-note");
const siteSection = requiredElement("site-section");
const siteLabel = requiredElement("site-label");
const siteSwitch = requiredElement<HTMLButtonElement>("site-switch");
const receiptsLink = requiredElement<HTMLAnchorElement>("all-receipts");

/** Show a verdict box: its mark, headline and reason. */
function showVerdict(
  verdict: Verdict | "none",
  markText: string,
  title: string,
  line: string,
): void {
  verdictBox.dataset.verdict = verdict;
  mark.textContent = markText;
  headline.textContent = title;
  reason.textContent = line;
}

/** The tab the popup is about, and its site. */
interface CurrentTab {
  readonly tabId: number;
  readonly site: string;
}

/**
 * The current tab's site, or undefined where the extension can't run. `popup.html?tab=<id>` shows
 * another tab instead, so the store pictures can show the popup over a page.
 */
async function currentTab(): Promise<CurrentTab | undefined> {
  const shownTab = Number(new URLSearchParams(location.search).get("tab"));
  const [tab] =
    shownTab > 0
      ? [await chrome.tabs.get(shownTab)]
      : await chrome.tabs.query({ active: true, currentWindow: true });
  // Chrome leaves the address out for its own pages, and for a new tab it is empty.
  if (tab?.id === undefined || !tab.url) return undefined;
  const address = new URL(tab.url);
  if (address.protocol !== "http:" && address.protocol !== "https:") return undefined;
  return { tabId: tab.id, site: siteFromHostname(address.hostname) };
}

/** Set a switch to On or Off. */
function setSwitch(element: HTMLButtonElement, on: boolean): void {
  element.setAttribute("aria-checked", String(on));
  element.textContent = on ? "On" : "Off";
}

/** Whether a switch was used, so an answer still on its way doesn't cover what it said. */
let switched = false;

/** Say what a switch changed, and offer to reload the page when there is one. */
function showSwitched(on: boolean, title: string, canReload: boolean): void {
  switched = true;
  showVerdict(
    "none",
    on ? "…" : "‖",
    title,
    canReload ? "Reload the page to see the change." : "This applies to every page you open next.",
  );
  seeReceipt.hidden = true;
  reloadButton.hidden = !canReload;
}

/** Turn the signal on or off everywhere. */
async function toggleSignal(tab: CurrentTab | undefined): Promise<void> {
  const { sendSignal } = await changeSettings((settings) => ({ sendSignal: !settings.sendSignal }));
  setSwitch(signalSwitch, sendSignal);
  showSwitched(sendSignal, sendSignal ? "The signal is on" : "The signal is off", !!tab);
}

/** Pause or resume the extension on a site. */
async function togglePause(site: string): Promise<void> {
  const settings = await changeSettings((stored) => ({
    pausedSites: isPaused(stored, site)
      ? stored.pausedSites.filter((item) => item !== site && !site.endsWith(`.${item}`))
      : [...stored.pausedSites, site],
  }));
  const on = !isPaused(settings, site);
  setSwitch(siteSwitch, on);
  showSwitched(on, on ? `On for ${site}` : `Off for ${site}`, true);
}

/** Say that a check is still coming. */
function showChecking(site: string): void {
  showVerdict(
    "none",
    "…",
    `Checking ${site}`,
    "The answer comes ten seconds after the page loads.",
  );
}

/** Show a page's check. */
function showCheck(site: string, check: PageCheck): void {
  if (!check.signalOn) {
    showVerdict(
      "none",
      "–",
      `Not checked: ${site}`,
      "The opt-out signal is off, so there’s nothing to check.",
    );
    return;
  }
  const verdict = verdictFrom(check.findings);
  if (!check.final && verdict !== "listened") {
    showChecking(site);
    return;
  }
  showVerdict(
    verdict,
    VERDICT_SYMBOLS[verdict],
    verdictHeadline(site, verdict),
    verdictReason(verdict, check.findings),
  );
  if (check.browserSendsSignal) {
    signalNote.textContent = "Your browser tells them too.";
    signalNote.hidden = false;
  }
}

/** Offer the site's receipt, or its record, once it is written down. */
async function offerReceipt(site: string): Promise<void> {
  const record = (await loadSites()).get(site);
  if (record === undefined) return;
  seeReceipt.href = `receipts.html#${encodeURIComponent(site)}`;
  seeReceipt.textContent = record.verdict === "didnt-listen" ? "See the receipt" : "See the record";
  seeReceipt.hidden = false;
}

/** Whether a page's check is finished. */
function isFinished(answer: CheckAnswer | undefined): boolean {
  return answer === undefined || (answer !== "checking" && answer.final);
}

/** Ask the page for its check and show it, again each second until the final one. */
async function followCheck({ tabId, site }: CurrentTab): Promise<void> {
  for (;;) {
    const answer = await askForCheck(tabId);
    if (switched) return;
    if (answer === undefined) {
      showVerdict("none", "–", `Not checked yet: ${site}`, "Reload the page to check it.");
      reloadButton.hidden = false;
      return;
    }
    if (answer === "checking") showChecking(site);
    else showCheck(site, answer);
    if (isFinished(answer)) {
      await offerReceipt(site);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, ASK_AGAIN_MILLISECONDS));
  }
}

/** Say why there is no website to check here. */
async function showNoSite(): Promise<void> {
  const everySite = await chrome.permissions.contains({ origins: ["http://*/*", "https://*/*"] });
  if (everySite) {
    showVerdict("none", "–", "Nothing to check here", "Opt-Out Receipts works on websites.");
  } else {
    showVerdict(
      "none",
      "–",
      "Site access is limited",
      "In Chrome’s settings for Opt-Out Receipts, allow all sites.",
    );
  }
}

/** Fill the popup. */
async function render(): Promise<void> {
  const [settings, sites, tab] = await Promise.all([loadSettings(), loadSites(), currentTab()]);
  const ignored = countByVerdict(sites)["didnt-listen"];
  if (ignored > 0) {
    receiptsLink.textContent = `${ignored} ${ignored === 1 ? "site" : "sites"} didn’t listen`;
  }
  setSwitch(signalSwitch, settings.sendSignal);
  signalSwitch.addEventListener("click", () => void toggleSignal(tab));
  if (tab === undefined) {
    await showNoSite();
    return;
  }
  const { site, tabId } = tab;
  if (site === CHROME_WEB_STORE) {
    showVerdict("none", "–", "Nothing to check here", "Chrome keeps extensions off this site.");
    return;
  }
  reloadButton.addEventListener("click", () => {
    void chrome.tabs.reload(tabId).then(() => window.close());
  });
  siteLabel.textContent = `Use on ${site}`;
  siteSwitch.addEventListener("click", () => void togglePause(site));
  siteSection.hidden = !isSiteName(site);
  if (isPaused(settings, site)) {
    setSwitch(siteSwitch, false);
    showVerdict("none", "‖", `Off for ${site}`, "No signal is sent here and nothing is checked.");
    return;
  }
  await followCheck(tab);
}

render().catch(() => {
  showVerdict("none", "–", "Something went wrong", "Close this and try again.");
});
