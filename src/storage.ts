/**
 * Where Opt-Out Receipts keeps things: `chrome.storage.local`, on this computer, never synced. The
 * settings are under one key and each kept site under its own, so a check reads and writes one site
 * rather than all of them.
 */
import { isSiteRecord, type SiteRecord, type SitesStore } from "./core/receipts.ts";
import { type Settings, settingsFrom } from "./core/settings.ts";

/** The settings' storage key. */
export const SETTINGS_KEY = "settings";

/** What a kept site's storage key starts with, before its name. */
export const SITE_KEY_PREFIX = "site:";

/** The key version 0.1 kept every site under. */
const OLD_SITES_KEY = "sites";

/** Read the settings. */
export async function loadSettings(): Promise<Settings> {
  const stored = await chrome.storage.local.get(SETTINGS_KEY);
  return settingsFrom(stored[SETTINGS_KEY]);
}

/** Change some settings, on top of what is stored now, and return them all. */
export async function changeSettings(
  change: (settings: Settings) => Partial<Settings>,
): Promise<Settings> {
  const settings = await loadSettings();
  const changed = settingsFrom({ ...settings, ...change(settings) });
  await chrome.storage.local.set({ [SETTINGS_KEY]: changed });
  return changed;
}

/** Read one kept site. */
export async function loadSite(site: string): Promise<SiteRecord | undefined> {
  const key = SITE_KEY_PREFIX + site;
  const record = (await chrome.storage.local.get(key))[key];
  return isSiteRecord(record) ? record : undefined;
}

/** Read every kept site. */
export async function loadSites(): Promise<SitesStore> {
  const stored = await chrome.storage.local.get(null);
  const sites = new Map<string, SiteRecord>();
  for (const [key, value] of Object.entries(stored)) {
    if (key.startsWith(SITE_KEY_PREFIX) && isSiteRecord(value)) sites.set(value.site, value);
  }
  return sites;
}

/** Write kept sites. */
export async function saveSite(...records: readonly SiteRecord[]): Promise<void> {
  await chrome.storage.local.set(
    Object.fromEntries(records.map((record) => [SITE_KEY_PREFIX + record.site, record])),
  );
}

/** Forget sites and their receipts. */
export async function forgetSites(sites: readonly string[]): Promise<void> {
  if (sites.length > 0) {
    await chrome.storage.local.remove(sites.map((site) => SITE_KEY_PREFIX + site));
  }
}

/** Give each site version 0.1 kept its own key. */
export async function moveOldStore(): Promise<void> {
  const old = (await chrome.storage.local.get(OLD_SITES_KEY))[OLD_SITES_KEY];
  if (typeof old !== "object" || old === null) return;
  await saveSite(
    ...Object.values(old)
      .filter(isSiteRecord)
      .filter((record) => record.verdict !== "no-record"),
  );
  await chrome.storage.local.remove(OLD_SITES_KEY);
}
