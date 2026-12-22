/**
 * How the signal is sent, from the settings: the network rules that add `Sec-GPC: 1` to requests,
 * and the match patterns that keep the page script off paused sites. Pure, so the rules are
 * tested without a browser.
 */
import type { Settings } from "./settings.ts";

/** What a page asks for once it's open: every kind of request but the page itself. */
const PAGE_CONTENT_TYPES: `${chrome.declarativeNetRequest.ResourceType}`[] = [
  "sub_frame",
  "stylesheet",
  "script",
  "image",
  "font",
  "object",
  "xmlhttprequest",
  "ping",
  "csp_report",
  "media",
  "websocket",
  "webtransport",
  "webbundle",
  "other",
];

/**
 * The network rules for the settings, or none when sending is off. A page is judged by its own
 * address alone, so a link from a paused site still tells the next site; what a page asks for is
 * also judged by the page asking, so a paused site's page sends no signal to anyone.
 */
export function signalRules(settings: Settings): chrome.declarativeNetRequest.Rule[] {
  if (!settings.sendSignal) return [];
  const paused = settings.pausedSites.map((site) => site.replace(/^\[|\]$/g, ""));
  const action: chrome.declarativeNetRequest.Rule["action"] = {
    type: "modifyHeaders",
    requestHeaders: [{ header: "Sec-GPC", operation: "set", value: "1" }],
  };
  const excludedRequest = paused.length > 0 ? { excludedRequestDomains: paused } : {};
  const excludedInitiator = paused.length > 0 ? { excludedInitiatorDomains: paused } : {};
  return [
    { id: 1, action, condition: { resourceTypes: ["main_frame"], ...excludedRequest } },
    {
      id: 2,
      action,
      condition: { resourceTypes: PAGE_CONTENT_TYPES, ...excludedRequest, ...excludedInitiator },
    },
  ];
}

/** The match patterns the page scripts skip: each paused site, with its subdomains. */
export function pausedMatchPatterns(settings: Settings): string[] {
  // `*.` also matches the site itself; an IPv6 address has no subdomains and can't take it.
  return settings.pausedSites.map((site) => `*://${site.startsWith("[") ? "" : "*."}${site}/*`);
}
