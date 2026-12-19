/**
 * The toolbar popup: the verdict for the site in the current tab, a link to its receipt, a switch
 * to pause the extension there, how many sites didn't listen, and where the signal comes from.
 */
import { countByVerdict, siteFromHostname } from "./core/receipts.ts";
import { isPaused, type Settings } from "./core/settings.ts";
import type { Verdict } from "./core/types.ts";
import { requiredElement } from "./page/dom.ts";
import { verdictHeadline, verdictReason } from "./page/verdict-view.ts";
import { loadSettings, loadSites, loadTabState, saveSettings } from "./storage.ts";

/** The mark beside each verdict. */
const MARKS: Readonly<Record<Verdict, string>> = {
  listened: "✓",
  "didnt-listen": "✕",
  "you-chose": "•",
  "not-applicable": "–",
  "no-record": "–",
};

const verdictBox = requiredElement("verdict");
const mark = requiredElement("mark");
const headline = requiredElement("headline");
const reason = requiredElement("reason");
const seeReceipt = requiredElement<HTMLAnchorElement>("see-receipt");
const pauseButton = requiredElement<HTMLButtonElement>("pause");
const tally = requiredElement("tally");
const signalLine = requiredElement("signal");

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

/**
 * The current tab's site, or undefined where the extension can't run. `popup.html?tab=<id>` shows
 * another tab instead, so the store pictures can show the popup over a page.
 */
async function currentTab(): Promise<{ tabId: number; site: string } | undefined> {
  const shownTab = Number(new URLSearchParams(location.search).get("tab"));
  const [tab] =
    shownTab > 0
      ? [await chrome.tabs.get(shownTab)]
      : await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined || tab.url === undefined) return undefined;
  const address = new URL(tab.url);
  if (address.protocol !== "http:" && address.protocol !== "https:") return undefined;
  return { tabId: tab.id, site: siteFromHostname(address.hostname) };
}

/** Pause or resume the extension on a site, and close the popup so the person can reload. */
async function togglePause(settings: Settings, site: string): Promise<void> {
  const paused = isPaused(settings, site);
  const pausedSites = paused
    ? settings.pausedSites.filter((item) => item !== site && !site.endsWith(`.${item}`))
    : [...settings.pausedSites, site];
  await saveSettings({ ...settings, pausedSites });
  showVerdict(
    "none",
    paused ? "…" : "‖",
    paused ? `Resumed on ${site}` : `Paused on ${site}`,
    "Reload the page for the change to take effect.",
  );
  pauseButton.hidden = true;
  seeReceipt.hidden = true;
}

/** Fill the popup. */
async function render(): Promise<void> {
  const [settings, sites, tab] = await Promise.all([loadSettings(), loadSites(), currentTab()]);
  const ignored = countByVerdict(sites)["didnt-listen"];
  if (ignored > 0) {
    const link = tally.querySelector("a");
    if (link)
      link.textContent = `${ignored} ${ignored === 1 ? "site" : "sites"} didn’t listen. See the receipts`;
  }
  if (tab === undefined) {
    showVerdict("none", "–", "Nothing to check here", "Opt-Out Receipts works on websites.");
    return;
  }
  pauseButton.hidden = false;
  if (isPaused(settings, tab.site)) {
    showVerdict(
      "none",
      "‖",
      `Paused on ${tab.site}`,
      "No signal is sent here and nothing is checked.",
    );
    pauseButton.textContent = "Resume on this site";
  } else {
    const state = await loadTabState(tab.tabId);
    if (state === undefined) {
      showVerdict(
        "none",
        "…",
        `Checking ${tab.site}`,
        "The answer comes a few seconds after the page loads. If it doesn’t, reload the page.",
      );
    } else {
      showVerdict(
        state.verdict,
        MARKS[state.verdict],
        verdictHeadline(state.site, state.verdict),
        verdictReason(state.verdict, state.findings),
      );
      if (state.verdict === "didnt-listen" || sites[state.site] !== undefined) {
        seeReceipt.href = `receipts.html#${encodeURIComponent(state.site)}`;
        seeReceipt.textContent =
          state.verdict === "didnt-listen" ? "See the receipt" : "See the record";
        seeReceipt.hidden = state.verdict !== "didnt-listen" && !state.final;
      }
      if (state.chromeSendsSignal) {
        signalLine.textContent = "Chrome itself is telling sites not to sell or share your data.";
      }
    }
  }
  if (!settings.sendSignal) {
    signalLine.textContent =
      "Sending is off in Settings, so this only checks. Chrome may be sending the signal itself.";
  }
  pauseButton.addEventListener("click", () => void togglePause(settings, tab.site));
}

render().catch(() => {
  showVerdict("none", "–", "Something went wrong", "Close this and try again.");
});
