/**
 * The extension end to end, as built in `dist/`, in Playwright's Chromium, on made-up shops served
 * by a local server (Chromium maps every `*.example` host to it):
 *
 * - the signal reaches the server as `Sec-GPC: 1` and the page sees
 *   `navigator.globalPrivacyControl === true`;
 * - a shop that honors the header (its US Privacy string turns to `1YYN`) is "listened", one that
 *   doesn't (`1YNN`, though its `gpc.json` says it honors the signal) gets a receipt, one where the
 *   person answered the banner is "you chose", and one with no record is never written down;
 * - the toolbar badge shows ✓ and ✕;
 * - a paused site gets neither the header nor the check;
 * - the receipts page lists the sites, and the complaint page drafts a complaint naming them;
 * - axe-core finds no violations on any of the extension's pages, light and dark.
 */
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { type BrowserContext, chromium, type Page, type Worker } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** axe-core's script, run in each extension page for the accessibility checks. */
const AXE_SOURCE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

/** The built extension, which `npm run e2e` writes before this test runs. */
const BUILT_EXTENSION_FOLDER = join(import.meta.dirname, "..", "dist");

/** How long after load the final check runs, with room to spare, in milliseconds. */
const FINAL_CHECK_WAIT = 12_000;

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
    case "quiet.example":
    case "paused.example":
      return { body: `<!doctype html><title>${host}</title><h1>${host}</h1>`, type: "text/html" };
    default:
      return undefined;
  }
}

/** The headers each host's page request arrived with, for the signal checks. */
const pageRequestSignals = new Map<string, string | undefined>();

let server: Server;
let context: BrowserContext;
let worker: Worker;
let extensionId: string;

beforeAll(async () => {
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
      if (scripts.length === 2) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error("the page scripts were never registered");
  });
  // Pause one site through the settings, as the popup does.
  await worker.evaluate(async () => {
    await chrome.storage.local.set({ settings: { pausedSites: ["paused.example"] } });
  });
  await new Promise((resolve) => setTimeout(resolve, 500));
}, 60_000);

afterAll(async () => {
  await context?.close();
  await new Promise((resolve) => server?.close(resolve));
});

/** The toolbar badge of the tab showing a page. */
async function badgeFor(page: Page): Promise<string> {
  return worker.evaluate(async (address) => {
    const tabs = await chrome.tabs.query({ url: address });
    const tab = tabs.sort((first, second) => (second.id ?? 0) - (first.id ?? 0))[0];
    if (tab?.id === undefined) throw new Error(`no tab at ${address}`);
    return chrome.action.getBadgeText({ tabId: tab.id });
  }, page.url());
}

/** The kept sites. */
async function keptSites(): Promise<Record<string, { verdict: string; receipts: unknown[] }>> {
  return worker.evaluate(async () => {
    const stored = await chrome.storage.local.get("sites");
    return (stored.sites ?? {}) as Record<string, { verdict: string; receipts: unknown[] }>;
  });
}

/** Run axe on a page and return its violations' ids and nodes. */
async function axeViolations(page: Page): Promise<string[]> {
  await page.evaluate(AXE_SOURCE);
  return page.evaluate(async () => {
    const axe = (
      window as unknown as {
        axe: {
          run: () => Promise<{ violations: Array<{ id: string; nodes: Array<{ html: string }> }> }>;
        };
      }
    ).axe;
    const result = await axe.run();
    return result.violations.map(
      (violation) => `${violation.id}: ${violation.nodes.map((node) => node.html).join(" | ")}`,
    );
  });
}

describe("the shops", () => {
  const pages: Record<string, Page> = {};

  beforeAll(async () => {
    for (const host of [
      "listens.example",
      "ignores.example",
      "chose.example",
      "quiet.example",
      "paused.example",
    ]) {
      const page = await context.newPage();
      await page.goto(`http://${host}/`);
      pages[host] = page;
    }
    await new Promise((resolve) => setTimeout(resolve, FINAL_CHECK_WAIT));
  }, 90_000);

  it("sends Sec-GPC: 1 and sets navigator.globalPrivacyControl", async () => {
    expect(pageRequestSignals.get("listens.example")).toBe("1");
    const page = pages["listens.example"] as Page;
    expect(
      await page.evaluate(
        () => (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl,
      ),
    ).toBe(true);
    const fetched = await page.evaluate(async () => (await fetch("/headers")).json());
    expect(fetched).toEqual({ secGpc: "1" });
  });

  it("sends nothing to a paused site", async () => {
    expect(pageRequestSignals.get("paused.example")).toBeUndefined();
    const page = pages["paused.example"] as Page;
    expect(
      await page.evaluate(
        () => (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl,
      ),
    ).not.toBe(true);
  });

  it("gives each site its verdict and badge", async () => {
    const sites = await keptSites();
    expect(sites["listens.example"]?.verdict).toBe("listened");
    expect(sites["ignores.example"]?.verdict).toBe("didnt-listen");
    expect(sites["ignores.example"]?.receipts).toHaveLength(1);
    expect(sites["chose.example"]?.verdict).toBe("you-chose");
    expect(sites["quiet.example"]).toBeUndefined();
    expect(sites["paused.example"]).toBeUndefined();
    expect(await badgeFor(pages["listens.example"] as Page)).toBe("✓");
    expect(await badgeFor(pages["ignores.example"] as Page)).toBe("✕");
    expect(await badgeFor(pages["quiet.example"] as Page)).toBe("");
  });

  it("lists the sites on the receipts page and drafts a complaint", async () => {
    const receipts = await context.newPage();
    await receipts.goto(`chrome-extension://${extensionId}/receipts.html#ignores.example`);
    await receipts.getByRole("heading", { name: "ignores.example" }).waitFor();
    expect(await receipts.locator("#summary").textContent()).toContain("1 listened, 1 didn’t");
    await receipts.getByRole("button", { name: "Didn’t listen" }).click();
    expect(await receipts.locator(".site").count()).toBe(1);
    const draft = receipts.getByRole("button", { name: "Draft a complaint (1)" });
    await draft.click();
    await receipts.waitForURL(/complaint\.html/);
    await receipts.getByLabel("State").selectOption("CA");
    const body = await receipts.getByLabel("Complaint").inputValue();
    expect(body).toContain("I live in California.");
    expect(body).toContain("1. ignores.example");
    expect(body).toContain("usprivacy=1YNN");
    expect(body).toContain("/.well-known/gpc.json");
    expect(await receipts.getByLabel("Subject").inputValue()).toBe(
      "ignores.example did not honor my Global Privacy Control opt-out",
    );
    const settings = await worker.evaluate(
      async () => (await chrome.storage.local.get("settings")).settings,
    );
    expect((settings as { state?: string }).state).toBe("CA");
    await receipts.close();
  });
});

describe("accessibility", () => {
  for (const scheme of ["light", "dark"] as const) {
    for (const pageName of [
      "popup.html",
      "receipts.html",
      "complaint.html",
      "options.html",
      "welcome.html",
      "privacy.html",
    ]) {
      it(`${pageName} has no axe violations (${scheme})`, async () => {
        const page = await context.newPage();
        await page.emulateMedia({ colorScheme: scheme });
        await page.goto(`chrome-extension://${extensionId}/${pageName}`);
        await page.waitForLoadState("load");
        await new Promise((resolve) => setTimeout(resolve, 300));
        expect(await axeViolations(page)).toEqual([]);
        await page.close();
      });
    }
  }
});
