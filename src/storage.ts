/**
 * Where Opt-Out Receipts keeps things, all on this computer:
 *
 * - `chrome.storage.local`: the settings and the kept sites with their receipts, never synced;
 * - `chrome.storage.session`: the last check of each open tab, in memory until Chrome closes.
 */
import { type SitesStore, sitesFrom } from "./core/receipts.ts";
import { type Settings, settingsFrom } from "./core/settings.ts";
import type { Finding, Verdict } from "./core/types.ts";

/** The settings' storage key. */
export const SETTINGS_KEY = "settings";

/** The kept sites' storage key. */
export const SITES_KEY = "sites";

/** The last check of a tab, for the popup and the badge. */
export interface TabState {
  readonly site: string;
  readonly verdict: Verdict;
  readonly findings: readonly Finding[];
  readonly chromeSendsSignal: boolean;
  readonly declaresSupport: boolean;
  readonly final: boolean;
}

/** The session storage key of a tab's state. */
export function tabStateKey(tabId: number): string {
  return `tab:${tabId}`;
}

/** Read the settings. */
export async function loadSettings(): Promise<Settings> {
  const stored = await chrome.storage.local.get(SETTINGS_KEY);
  return settingsFrom(stored[SETTINGS_KEY]);
}

/** Write the settings. */
export async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set({ [SETTINGS_KEY]: settingsFrom(settings) });
}

/** Read the kept sites. */
export async function loadSites(): Promise<SitesStore> {
  const stored = await chrome.storage.local.get(SITES_KEY);
  return sitesFrom(stored[SITES_KEY]);
}

/** Write the kept sites. */
export async function saveSites(sites: SitesStore): Promise<void> {
  await chrome.storage.local.set({ [SITES_KEY]: sites });
}

/** Read a tab's last check, if it has one. */
export async function loadTabState(tabId: number): Promise<TabState | undefined> {
  const key = tabStateKey(tabId);
  const stored = await chrome.storage.session.get(key);
  return stored[key] as TabState | undefined;
}
