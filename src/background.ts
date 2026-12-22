/**
 * The service worker: it keeps the signal in step with the settings (the network rules and the
 * page-world scripts), takes the checks pages send, shows the verdict on the toolbar icon, and
 * writes final checks into the kept sites. It opens the welcome page once, on install.
 */
import { verdictFrom } from "./core/consent-records.ts";
import { recordCheck, siteFromHostname, sitesToForget } from "./core/receipts.ts";
import { isPaused, type Settings, settingsFrom } from "./core/settings.ts";
import { pausedMatchPatterns, signalRules } from "./core/signal-rules.ts";
import type { PageCheck, Verdict } from "./core/types.ts";
import { isPageCheckMessage } from "./messages.ts";
import {
  forgetSites,
  loadSettings,
  loadSite,
  loadSites,
  moveOldStore,
  SETTINGS_KEY,
  saveSite,
} from "./storage.ts";

/** The ids of the registered scripts. */
const PAGE_SCRIPT_ID = "page-world";
const CONTENT_SCRIPT_ID = "content-script";
const FRAMES_SCRIPT_ID = "frames-script";

/** The badge for each verdict that shows one: its text, colour and words for the title. */
const BADGES: Partial<Record<Verdict, { text: string; color: string; title: string }>> = {
  listened: { text: "✓", color: "#1f6f43", title: "has you opted out" },
  "didnt-listen": { text: "✕", color: "#a8322d", title: "didn’t record your opt-out" },
};

/** The last piece of work in the queue. */
let lastInQueue: Promise<void> = Promise.resolve();

/**
 * Run work after everything queued before it. Tabs finish together and settings change quickly, and
 * two runs that read, change and write the same thing at once would lose one of the changes.
 */
function inQueue(work: () => Promise<void>): void {
  lastInQueue = lastInQueue.then(work).catch((error: unknown) => {
    console.warn("Opt-Out Receipts:", error);
  });
}

/** Make the network rules and the registered scripts match the settings. */
async function applySettings(): Promise<void> {
  const settings = await loadSettings();
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: existing.map((rule) => rule.id),
    addRules: signalRules(settings),
  });
  await chrome.scripting.unregisterContentScripts();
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
    ...(settings.sendSignal && excludeMatches.length === 0
      ? [
          {
            ...common,
            id: FRAMES_SCRIPT_ID,
            js: ["page-signal-in-frames.js"],
            world: "MAIN" as const,
            allFrames: true,
            // Frames the page writes itself have no address of their own.
            matchOriginAsFallback: true,
          },
        ]
      : []),
  ]);
}

/** Forget the sites the settings no longer keep. */
async function forgetOldSites(): Promise<void> {
  const { keepDays } = await loadSettings();
  await forgetSites(sitesToForget(await loadSites(), Date.now(), keepDays));
}

/** Show a tab's verdict on the toolbar icon. Chrome clears it when the tab goes to another page. */
async function showBadge(tabId: number, site: string, verdict: Verdict): Promise<void> {
  const badge = BADGES[verdict];
  await Promise.all([
    chrome.action.setBadgeText({ tabId, text: badge?.text ?? "" }),
    chrome.action.setTitle({
      tabId,
      title: badge ? `Opt-Out Receipts: ${site} ${badge.title}` : "Opt-Out Receipts",
    }),
    ...(badge
      ? [
          chrome.action.setBadgeBackgroundColor({ tabId, color: badge.color }),
          chrome.action.setBadgeTextColor({ tabId, color: "#ffffff" }),
        ]
      : []),
  ]);
}

/** Take the badge off every tab, when the person turns it off. */
async function clearBadges(): Promise<void> {
  const tabs = await chrome.tabs.query({});
  await Promise.all(
    tabs.map(({ id }) => id && chrome.action.setBadgeText({ tabId: id, text: "" })),
  );
}

/** Take a page's check: show it on its tab, and write a final one into the kept sites. */
async function takeCheck(check: PageCheck, tab: chrome.tabs.Tab, address: string): Promise<void> {
  const site = siteFromHostname(new URL(address).hostname);
  const settings = await loadSettings();
  if (isPaused(settings, site)) return;
  if (settings.showBadge && tab.id !== undefined) {
    // The tab may have closed since.
    await showBadge(tab.id, site, verdictFrom(check.findings)).catch(() => undefined);
  }
  // A private window leaves nothing behind.
  if (!check.final || tab.incognito) return;
  const previous = await loadSite(site);
  const record = recordCheck(previous, site, check, Date.now());
  if (record === undefined) return;
  await saveSite(record);
  if (previous === undefined) await forgetOldSites();
}

chrome.runtime.onInstalled.addListener((details) => {
  inQueue(moveOldStore);
  inQueue(applySettings);
  if (details.reason === "install") {
    void chrome.tabs.create({ url: chrome.runtime.getURL("welcome.html") });
  }
});

chrome.runtime.onStartup.addListener(() => {
  inQueue(applySettings);
  inQueue(forgetOldSites);
});

chrome.storage.onChanged.addListener((changes, area) => {
  const change = changes[SETTINGS_KEY];
  if (area !== "local" || change === undefined) return;
  const before = settingsFrom(change.oldValue);
  const after = settingsFrom(change.newValue);
  const signalPart = ({ sendSignal, pausedSites }: Settings): string =>
    JSON.stringify([sendSignal, pausedSites]);
  if (signalPart(before) !== signalPart(after)) inQueue(applySettings);
  if (before.keepDays !== after.keepDays) inQueue(forgetOldSites);
  if (before.showBadge && !after.showBadge) inQueue(clearBadges);
});

chrome.runtime.onMessage.addListener((message: unknown, sender) => {
  const { tab, url } = sender;
  if (!isPageCheckMessage(message) || tab === undefined || url === undefined) return;
  if (sender.frameId !== 0 || sender.id !== chrome.runtime.id) return;
  // The site is named from the address Chrome gives for the page that sent this, never from what
  // the page said or from the tab, which may have gone on to another site.
  inQueue(() => takeCheck(message.check, tab, url));
});
