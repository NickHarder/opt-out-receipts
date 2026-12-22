/**
 * The extension end to end, as built in `dist/`, in Playwright's Chromium, on made-up shops served
 * by a local server (Chromium maps every `*.example` host to it):
 *
 * - the signal reaches the server as `Sec-GPC: 1` and the page sees
 *   `navigator.globalPrivacyControl === true`;
 * - a shop that honors the header (its US Privacy string turns to `1YYN`) is "listened", one that
 *   doesn't (`1YNN`, though its `gpc.json` says it honors the signal) gets a receipt, one where the
 *   person answered the banner is "you chose", and one with no record is never written down;
 * - a Shopify store's own privacy record is read, and the frames inside a page see the signal, unless
 *   a site is paused, when a frame could be on it;
 * - the toolbar badge shows ✓ and ✕;
 * - a paused site gets neither the header nor the check;
 * - a link from a paused site, a page that changes its own address, tabs that finish together, a
 *   page that fakes the check's event and a browser that sends no signal are all handled;
 * - the receipts page lists the sites, and the complaint page drafts a complaint naming them.
 */
import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  badgeFor,
  closeBrowser,
  context,
  extensionId,
  FINAL_CHECK_WAIT,
  keptSites,
  openBrowser,
  openPopup,
  pageRequestSignals,
  worker,
} from "./extension-browser.ts";

beforeAll(openBrowser);
afterAll(closeBrowser);

describe("the shops", () => {
  const pages: Record<string, Page> = {};

  beforeAll(async () => {
    // Opened together, so their final checks arrive together.
    await Promise.all(
      [
        "listens.example",
        "ignores.example",
        "chose.example",
        "quiet.example",
        "paused.example",
        "flips.example",
        "forger.example",
        "store.example",
      ].map(async (host) => {
        const page = await context.newPage();
        await page.goto(`http://${host}/`);
        pages[host] = page;
      }),
    );
    const linked = await context.newPage();
    await linked.goto("http://paused.example/");
    await linked.getByRole("link", { name: "Go" }).click();
    await linked.waitForURL("http://linked.example/");
    pages["linked.example"] = linked;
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

  it("reads a Shopify store's own record", async () => {
    expect((await keptSites())["store.example"]?.verdict).toBe("listened");
  });

  it("tells a site opened from a link on a paused one", () => {
    expect(pageRequestSignals.get("linked.example")).toBe("1");
  });

  it("keeps the badge and the popup's answer when a page changes its own address", async () => {
    const page = pages["listens.example"] as Page;
    await page.evaluate(() => history.pushState({}, "", "/next"));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await badgeFor(page)).toBe("✓");
    const popup = await openPopup(page);
    await popup.getByText("listens.example has you opted out").waitFor();
    await popup.close();
  });

  it("keeps its own event from a page that listens for it", async () => {
    expect(await (pages["quiet.example"] as Page).title()).toBe("quiet.example");
  });

  it("waits for the final check before it says a site didn't listen", async () => {
    expect((await keptSites())["flips.example"]?.verdict).toBe("listened");
    expect((await keptSites())["flips.example"]?.receipts).toEqual([]);
  });

  it("lets a page that fakes the check speak only for itself, once", async () => {
    const sites = await keptSites();
    expect(sites["victim.example"]).toBeUndefined();
    expect(sites["forger.example"]?.receipts).toHaveLength(1);
  });

  it("offers to reload a page that was open before the extension could check it", async () => {
    const page = pages["paused.example"] as Page;
    const popup = await openPopup(page);
    await popup.getByRole("switch", { name: "Use on paused.example" }).click();
    await popup.getByText("On for paused.example").waitFor();
    await popup.reload();
    await popup.getByText("Not checked yet: paused.example").waitFor();
    const loaded = page.waitForEvent("load");
    await popup.getByRole("button", { name: "Reload the page" }).click();
    await loaded;
    expect(pageRequestSignals.get("paused.example")).toBe("1");
  });

  it("sets the signal in a page's frames, but only while no site is paused", async () => {
    const framesSignals = async (): Promise<unknown[]> => {
      const page = await context.newPage();
      await page.goto("http://store.example/");
      const signals = await Promise.all(
        page
          .frames()
          .map((frame) =>
            frame.evaluate(
              () =>
                (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl ?? "not set",
            ),
          ),
      );
      await page.close();
      return signals;
    };
    const pause = async (pausedSites: string[]): Promise<void> => {
      await worker.evaluate(async (sites) => {
        const { settings } = await chrome.storage.local.get("settings");
        await chrome.storage.local.set({
          settings: { ...(settings as object), pausedSites: sites },
        });
      }, pausedSites);
      await new Promise((resolve) => setTimeout(resolve, 500));
    };
    await pause(["other.example"]);
    expect(await framesSignals()).toEqual([true, "not set", "not set"]);
    await pause([]);
    expect(await framesSignals()).toEqual([true, true, true]);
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
    expect(await receipts.locator("#summary").textContent()).toContain(" listened, ");
    await receipts.getByRole("button", { name: "Didn’t listen" }).click();
    expect(await receipts.locator(".site").count()).toBe(3);
    expect(await receipts.getByRole("button", { name: /Show more/ }).isVisible()).toBe(false);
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
      "ignores.example did not record my opt-out signal",
    );
    const settings = await worker.evaluate(
      async () => (await chrome.storage.local.get("settings")).settings,
    );
    expect((settings as { state?: string }).state).toBe("CA");
    await receipts.close();
  });
});
