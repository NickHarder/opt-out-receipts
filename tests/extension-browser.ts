/**
 * What both end-to-end tests run on: the extension as built in `dist/`, in Playwright's Chromium,
 * and made-up shops served by a local server (Chromium maps every `*.example` host to it).
 */
import { mkdtempSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { type BrowserContext, chromium, type Page, type Worker } from "playwright";

/** The built extension, which `npm run e2e` writes before this test runs. */
const BUILT_EXTENSION_FOLDER = join(import.meta.dirname, "..", "dist");

/** How long after load the final check runs, with room to spare, in milliseconds. */
export const FINAL_CHECK_WAIT = 12_000;

/** A shop page whose US Privacy API answers with a string. */
function uspPage(title: string, uspString: string, extraScript = ""): string {
  return `<!doctype html><html lang="en"><head><title>${title}</title></head><body>
<h1>${title}</h1><p>Products.</p>
<script>
  window.__uspapi = (command, version, callback) => {
    if (command === "getUSPData") callback({ version: 1, uspString: ${JSON.stringify(uspString)} }, true);
  };
  ${extraScript}
</script></body></html>`;
}

/** The page each made-up host serves, given the request (for its Sec-GPC header). */
function pageFor(request: IncomingMessage): { body: string; type: string } | undefined {
  const host = (request.headers.host ?? "").split(":")[0] ?? "";
  const path = request.url ?? "/";
  const signal = request.headers["sec-gpc"] === "1";
  if (path === "/headers") {
    return {
      body: JSON.stringify({ secGpc: request.headers["sec-gpc"] ?? null }),
      type: "application/json",
    };
  }
  if (path === "/.well-known/gpc.json") {
    if (host === "ignores.example") {
      return {
        body: JSON.stringify({ gpc: true, lastUpdate: "2026-01-01" }),
        type: "application/json",
      };
    }
    return undefined;
  }
  switch (host) {
    case "listens.example":
      // An honest shop: it reads the header and records the opt-out.
      return { body: uspPage("Listens", signal ? "1YYN" : "1YNN"), type: "text/html" };
    case "ignores.example":
    case "linked.example":
    case "unsignalled.example":
      return { body: uspPage("Ignores", "1YNN"), type: "text/html" };
    case "chose.example":
      return {
        body: uspPage(
          "Chose",
          "1YNN",
          `window.Cookiebot = { hasResponse: true, consent: { marketing: true, method: "explicit" } };`,
        ),
        type: "text/html",
      };
    case "flips.example":
      // A consent tool that starts at "not opted out" and catches up before the final check.
      return {
        body: uspPage(
          "Flips",
          "1YNN",
          `setTimeout(() => { window.__uspapi = (command, version, callback) => callback({ version: 1, uspString: "1YYN" }, true); }, 6000);`,
        ),
        type: "text/html",
      };
    case "forger.example":
      return {
        body: uspPage(
          "Forger",
          "1YNN",
          `for (let i = 0; i < 200; i += 1) document.dispatchEvent(new CustomEvent("opt-out-receipts:answers", { detail: JSON.stringify({ site: "victim.example", answers: { uspString: "1YNN" }, signalOn: true, final: true }) }));`,
        ),
        type: "text/html",
      };
    case "store.example":
      // A Shopify store as live ones answer: the sale is off once the header arrives.
      return {
        body: `<!doctype html><title>${host}</title><script>
          window.Shopify = { customerPrivacy: {
            saleOfDataAllowed: () => ${!signal}, saleOfDataRegion: () => true,
            currentVisitorConsent: () => ({ sale_of_data: ${signal ? '"no"' : '""'} }),
          } };
        </script><iframe src="http://framed.example/"></iframe><iframe srcdoc="<p>Written by the page</p>"></iframe>`,
        type: "text/html",
      };
    case "framed.example":
      return { body: `<!doctype html><title>${host}</title>`, type: "text/html" };
    case "paused.example":
      return {
        body: `<!doctype html><title>${host}</title><a href="http://linked.example/">Go</a>`,
        type: "text/html",
      };
    case "quiet.example":
      // A site that listens for the extension's own event, to tell who uses it.
      return {
        body: `<!doctype html><title>${host}</title><h1>${host}</h1><script>
          window.addEventListener("opt-out-receipts:answers", () => { document.title = "seen"; }, true);
          document.addEventListener("opt-out-receipts:answers", () => { document.title = "seen"; });
        </script>`,
        type: "text/html",
      };
    default:
      return undefined;
  }
}

/** The headers each host's page request arrived with, for the signal checks. */
export const pageRequestSignals = new Map<string, string | undefined>();

let server: Server;

/** The browser, the extension's service worker and its id, once `openBrowser` has run. */
export let context: BrowserContext;
export let worker: Worker;
export let extensionId: string;

/** Start the shops and the browser, and pause `paused.example`. */
export async function openBrowser(): Promise<void> {
  server = createServer((request, response) => {
    const host = (request.headers.host ?? "").split(":")[0] ?? "";
    if (request.url === "/") {
      pageRequestSignals.set(host, request.headers["sec-gpc"] as string | undefined);
    }
    const page = pageFor(request);
    if (page === undefined) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "content-type": page.type }).end(page.body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "oor-e2e-")), {
    channel: "chromium",
    locale: "en-US",
    permissions: ["clipboard-read", "clipboard-write"],
    args: [
      `--disable-extensions-except=${BUILT_EXTENSION_FOLDER}`,
      `--load-extension=${BUILT_EXTENSION_FOLDER}`,
      `--host-resolver-rules=MAP *.example 127.0.0.1:${port}`,
    ],
  });
  worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  extensionId = new URL(worker.url()).host;
  // The welcome page opens on install; wait for it, so the scripts are registered, then close it.
  for (
    let wait = 0;
    wait < 50 && !context.pages().some((page) => page.url().includes("welcome.html"));
    wait += 1
  ) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  for (const page of context.pages()) {
    if (page.url().includes("welcome.html")) await page.close();
  }
  await worker.evaluate(async () => {
    for (let wait = 0; wait < 50; wait += 1) {
      const scripts = await chrome.scripting.getRegisteredContentScripts();
      if (scripts.length === 3) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error("the page scripts were never registered");
  });
  // Pause one site through the settings, as the popup does.
  await worker.evaluate(async () => {
    await chrome.storage.local.set({ settings: { pausedSites: ["paused.example"] } });
  });
  await new Promise((resolve) => setTimeout(resolve, 500));
}

/** Close the browser and the shops. */
export async function closeBrowser(): Promise<void> {
  await context?.close();
  await new Promise((resolve) => server?.close(resolve));
}

/** The toolbar badge of the tab showing a page. */
export async function badgeFor(page: Page): Promise<string> {
  return worker.evaluate(async (address) => {
    const tabs = await chrome.tabs.query({ url: address });
    const tab = tabs.sort((first, second) => (second.id ?? 0) - (first.id ?? 0))[0];
    if (tab?.id === undefined) throw new Error(`no tab at ${address}`);
    return chrome.action.getBadgeText({ tabId: tab.id });
  }, page.url());
}

/** The kept sites. */
export async function keptSites(): Promise<
  Record<string, { verdict: string; receipts: unknown[] }>
> {
  return worker.evaluate(async () => {
    const stored = await chrome.storage.local.get(null);
    return Object.fromEntries(
      Object.entries(stored)
        .filter(([key]) => key.startsWith("site:"))
        .map(([key, site]) => [key.slice("site:".length), site]),
    ) as Record<string, { verdict: string; receipts: unknown[] }>;
  });
}

/** Open the popup for the tab showing a page. */
export async function openPopup(page: Page): Promise<Page> {
  const tabId = await worker.evaluate(
    async (address) => (await chrome.tabs.query({ url: address }))[0]?.id,
    page.url(),
  );
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html?tab=${tabId}`);
  return popup;
}
