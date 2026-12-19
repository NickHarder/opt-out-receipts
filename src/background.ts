/**
 * The service worker: it keeps the signal in step with the settings (the network rule and the
 * page-world scripts), takes each page's check, shows the verdict on the toolbar icon, and writes
 * final checks into the kept sites. It opens the welcome page once, on install.
 */

import type { PageCheckMessage } from "./content-script.ts";
import { verdictFrom } from "./core/consent-records.ts";
import { pruneSites, recordCheck, siteFromHostname } from "./core/receipts.ts";
import { isPaused, type Settings } from "./core/settings.ts";
import { pausedMatchPatterns, signalRules } from "./core/signal-rules.ts";
import type { PageCheck, Verdict } from "./core/types.ts";
import {
  loadSettings,
  loadSites,
  SETTINGS_KEY,
  saveSites,
  type TabState,
  tabStateKey,
} from "./storage.ts";

/** The ids of the registered scripts. */
const PAGE_SCRIPT_ID = "page-world";
const CONTENT_SCRIPT_ID = "content-script";

/** The badge for each verdict that shows one: its text, colour and words for the title. */
const BADGES: Partial<Record<Verdict, { text: string; color: string; title: string }>> = {
  listened: { text: "✓", color: "#1f6f43", title: "recorded your opt-out" },
  "didnt-listen": { text: "✕", color: "#a8322d", title: "didn’t record your opt-out" },
};

/** Make the network rule and the registered scripts match the settings. */
async function applySettings(settings: Settings): Promise<void> {
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: existing.map((rule) => rule.id),
    addRules: signalRules(settings),
  });
  const registered = await chrome.scripting.getRegisteredContentScripts();
  if (registered.length > 0) {
    await chrome.scripting.unregisterContentScripts({ ids: registered.map((script) => script.id) });
  }
  const excludeMatches = pausedMatchPatterns(settings);
  const common = {
    matches: ["http://*/*", "https://*/*"],
    ...(excludeMatches.length > 0 ? { excludeMatches } : {}),
    runAt: "document_start" as const,
    allFrames: false,
    persistAcrossSessions: true,
  };
  await chrome.scripting.registerContentScripts([
    {
      ...common,
      id: PAGE_SCRIPT_ID,
      js: [settings.sendSignal ? "page-send-and-check.js" : "page-check.js"],
      world: "MAIN",
    },
    { ...common, id: CONTENT_SCRIPT_ID, js: ["content-script.js"], world: "ISOLATED" },
  ]);
}

/** Show a tab's verdict on the toolbar icon, or clear it. */
async function showBadge(tabId: number, site: string, verdict: Verdict | undefined): Promise<void> {
  const settings = await loadSettings();
  const badge = verdict === undefined || !settings.showBadge ? undefined : BADGES[verdict];
  await chrome.action.setBadgeText({ tabId, text: badge?.text ?? "" });
  if (badge) {
    await chrome.action.setBadgeBackgroundColor({ tabId, color: badge.color });
    await chrome.action.setBadgeTextColor({ tabId, color: "#ffffff" });
  }
  await chrome.action.setTitle({
    tabId,
    title: badge ? `Opt-Out Receipts: ${site} ${badge.title}` : "Opt-Out Receipts",
  });
}

/** Take a page's check: keep it for the tab, show it, and write a final one into the sites. */
async function takeCheck(check: PageCheck, tabId: number, pageAddress: string): Promise<void> {
  // The site is named from the tab's own address, never from what the page said.
  const site = siteFromHostname(new URL(pageAddress).hostname);
  const settings = await loadSettings();
  if (isPaused(settings, site)) return;
  const trusted: PageCheck = { ...check, site };
  const verdict = verdictFrom(trusted.findings);
  const state: TabState = {
    site,
    verdict,
    findings: trusted.findings,
    chromeSendsSignal: trusted.chromeSendsSignal,
    declaresSupport: trusted.declaresSupport,
    final: trusted.final,
  };
  await chrome.storage.session.set({ [tabStateKey(tabId)]: state });
  await showBadge(tabId, site, verdict);
  if (!trusted.final) return;
  const now = Date.now();
  const sites = pruneSites(recordCheck(await loadSites(), trusted, now), now, settings.keepDays);
  await saveSites(sites);
}

/** Whether a message is a page check. */
function isPageCheckMessage(message: unknown): message is PageCheckMessage {
  return (
    typeof message === "object" &&
    message !== null &&
    (message as { type?: unknown }).type === "page-check" &&
    typeof (message as { check?: unknown }).check === "object"
  );
}

chrome.runtime.onInstalled.addListener((details) => {
  void loadSettings().then(applySettings);
  if (details.reason === "install") {
    void chrome.tabs.create({ url: chrome.runtime.getURL("welcome.html") });
  }
});

chrome.runtime.onStartup.addListener(() => {
  void loadSettings().then(applySettings);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && SETTINGS_KEY in changes) {
    void loadSettings().then(applySettings);
  }
});

chrome.runtime.onMessage.addListener((message: unknown, sender) => {
  const tabId = sender.tab?.id;
  const address = sender.tab?.url ?? sender.url;
  if (!isPageCheckMessage(message) || tabId === undefined || address === undefined) return;
  if (sender.frameId !== 0 || sender.id !== chrome.runtime.id) return;
  void takeCheck(message.check, tabId, address);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status !== "loading") return;
  void chrome.storage.session.remove(tabStateKey(tabId));
  void showBadge(tabId, "", undefined);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void chrome.storage.session.remove(tabStateKey(tabId));
});
