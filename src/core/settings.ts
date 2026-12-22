/**
 * Opt-Out Receipts' settings, as stored, and how to read them safely from storage. Pure; the
 * functions that read and write `chrome.storage` are in `src/storage.ts`.
 */
import { siteFromHostname } from "./receipts.ts";

/** How long a site is kept after its last check, in days: the choices on the settings page. */
export const KEEP_DAYS_CHOICES = [30, 90, 365] as const;

/** One of those choices. */
export type KeepDays = (typeof KEEP_DAYS_CHOICES)[number];

/** The settings. */
export interface Settings {
  /** Whether the extension sends the signal. When off, it only checks. */
  readonly sendSignal: boolean;
  /** Sites the person paused: no signal and no check there. */
  readonly pausedSites: readonly string[];
  /** Whether the toolbar icon shows the verdict for the current site. */
  readonly showBadge: boolean;
  /** How long a site is kept after its last check. */
  readonly keepDays: KeepDays;
  /** The person's state's two-letter code, for the complaint, or "" before they pick one. */
  readonly state: string;
}

/** The settings before the person changes any. */
export const DEFAULT_SETTINGS: Settings = {
  sendSignal: true,
  pausedSites: [],
  showBadge: true,
  keepDays: 365,
  state: "",
};

/** The most sites that can be paused. */
const MOST_PAUSED_SITES = 500;

/** Whether a string is a host name, as `siteFromHostname` writes it, so it can be paused. */
export function isSiteName(value: string): boolean {
  return /^(?=.{1,253}$)([a-z0-9_-]+\.)*[a-z0-9_-]+$|^\[[0-9a-f:.]+\]$/.test(value);
}

/** The site in what a person typed, a name or an address, or undefined if there is none. */
export function siteFromTyped(typed: string): string | undefined {
  const text = typed.trim();
  try {
    const address = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
    const site = siteFromHostname(address.hostname);
    return isSiteName(site) && /[.:]|^localhost$/.test(site) ? site : undefined;
  } catch {
    return undefined;
  }
}

/** Settings from whatever was stored, each field checked, defaults for the rest. */
export function settingsFrom(stored: unknown): Settings {
  const record = (typeof stored === "object" && stored !== null ? stored : {}) as Record<
    string,
    unknown
  >;
  const pausedSites = Array.isArray(record.pausedSites)
    ? [
        ...new Set(
          record.pausedSites.filter(
            (site): site is string => typeof site === "string" && isSiteName(site),
          ),
        ),
      ].slice(0, MOST_PAUSED_SITES)
    : [];
  const keepDays = KEEP_DAYS_CHOICES.find((choice) => choice === record.keepDays) ?? 365;
  return {
    sendSignal: record.sendSignal !== false,
    pausedSites,
    showBadge: record.showBadge !== false,
    keepDays,
    state: typeof record.state === "string" && /^[A-Z]{2}$/.test(record.state) ? record.state : "",
  };
}

/** Whether a site, or a site it belongs to, is paused. */
export function isPaused(settings: Settings, site: string): boolean {
  return settings.pausedSites.some((paused) => site === paused || site.endsWith(`.${paused}`));
}
