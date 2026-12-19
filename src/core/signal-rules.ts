/**
 * How the signal is sent, from the settings: the network rule that adds `Sec-GPC: 1` to requests,
 * and the match patterns that keep the page script off paused sites. Pure, so the rules are
 * tested without a browser.
 */
import type { Settings } from "./settings.ts";

/** The id of the one network rule. */
export const SIGNAL_RULE_ID = 1;

/** Every kind of request the header is added to. */
const ALL_RESOURCE_TYPES: `${chrome.declarativeNetRequest.ResourceType}`[] = [
  "main_frame",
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

/** The network rules for the settings: one that adds the header, or none when it's off. */
export function signalRules(settings: Settings): chrome.declarativeNetRequest.Rule[] {
  if (!settings.sendSignal) return [];
  const paused = [...settings.pausedSites];
  return [
    {
      id: SIGNAL_RULE_ID,
      priority: 1,
      action: {
        type: "modifyHeaders",
        requestHeaders: [
          {
            header: "Sec-GPC",
            operation: "set",
            value: "1",
          },
        ],
      },
      condition: {
        resourceTypes: ALL_RESOURCE_TYPES,
        ...(paused.length > 0
          ? { excludedRequestDomains: paused, excludedInitiatorDomains: paused }
          : {}),
      },
    },
  ];
}

/** The match patterns the page scripts skip: each paused site and its subdomains. */
export function pausedMatchPatterns(settings: Settings): string[] {
  return settings.pausedSites.flatMap((site) => [`*://${site}/*`, `*://*.${site}/*`]);
}
