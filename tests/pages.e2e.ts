/**
 * The extension's own pages end to end: undo, drafts, settings changed in two places, a browser
 * with the signal off, the move from version 0.1's storage, and no axe-core violations on any
 * page, light and dark.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  closeBrowser,
  context,
  extensionId,
  FINAL_CHECK_WAIT,
  keptSites,
  openBrowser,
  openPopup,
  worker,
} from "./extension-browser.ts";

/** axe-core's script, run in each extension page for the accessibility checks. */
const AXE_SOURCE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

beforeAll(openBrowser);
afterAll(closeBrowser);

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

describe("the pages", () => {
  /** A site that didn't listen, as it is kept. */
  const seed = async (site: string): Promise<void> => {
    await worker.evaluate(async (name) => {
      const findings = [
        { source: "usp", says: "not-opted-out", reason: "It says no.", raw: "usprivacy=1YNN" },
      ];
      const now = Date.now();
      await chrome.storage.local.set({
        [`site:${name}`]: {
          site: name,
          verdict: "didnt-listen",
          findings,
          firstChecked: now,
          lastChecked: now,
          declaresSupport: false,
          receipts: [{ checkedAt: now, findings, declaresSupport: false }],
        },
      });
    }, site);
  };

  it("undoes a delete, and keeps open evidence and the focus when a receipt arrives", async () => {
    await seed("undo.example");
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/receipts.html#undo.example`);
    await page.getByRole("button", { name: "Delete undo.example" }).click();
    await page.getByRole("heading", { name: "undo.example" }).waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Undo" }).click();
    await page.getByRole("heading", { name: "undo.example" }).waitFor();
    const pick = page.getByRole("checkbox", { name: "Pick undo.example for a complaint" });
    await pick.focus();
    await seed("arrives.example");
    await page.getByRole("heading", { name: "arrives.example" }).waitFor();
    expect(await pick.evaluate((box) => box === document.activeElement)).toBe(true);
    expect(
      await page.locator('[id="site-undo.example"] details').evaluate((details) => {
        return (details as HTMLDetailsElement).open;
      }),
    ).toBe(true);
    expect(await axeViolations(page)).toEqual([]);
    await page.close();
  });

  it("lets the person edit the draft first and pick the state after", async () => {
    await seed("edited.example");
    await worker.evaluate(() => chrome.storage.local.remove("settings"));
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/complaint.html?sites=edited.example`);
    const copy = page.getByRole("button", { name: "Copy and open the form" });
    await page.getByLabel("Complaint").fill("My own words.");
    expect(await copy.isDisabled()).toBe(true);
    await page.getByLabel("State").selectOption("TX");
    expect(await copy.isDisabled()).toBe(false);
    expect(await page.getByLabel("Complaint").inputValue()).toBe("My own words.");
    await page.close();
  });

  it("keeps a site the popup paused when the open settings page saves something else", async () => {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/options.html`);
    await worker.evaluate(() =>
      chrome.storage.local.set({ settings: { pausedSites: ["bank.example"] } }),
    );
    await page.getByLabel("Show ✓ or ✕ on the toolbar button").click();
    await page.getByText("Saved.").waitFor();
    const settings = await worker.evaluate(
      async () => (await chrome.storage.local.get("settings")).settings,
    );
    expect(settings).toMatchObject({ pausedSites: ["bank.example"], showBadge: false });
    await page.close();
  });

  it("makes no receipt when nothing sends the signal", async () => {
    await worker.evaluate(() => chrome.storage.local.set({ settings: { sendSignal: false } }));
    await new Promise((resolve) => setTimeout(resolve, 500));
    const page = await context.newPage();
    await page.goto("http://unsignalled.example/");
    const popup = await openPopup(page);
    await popup.getByText("The opt-out signal is off").waitFor();
    expect(await axeViolations(popup)).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, FINAL_CHECK_WAIT));
    expect((await keptSites())["unsignalled.example"]).toBeUndefined();
    await popup.close();
    await page.close();
  });

  it("moves the receipts version 0.1 kept", async () => {
    await worker.evaluate(async () => {
      const old = (await chrome.storage.local.get("site:undo.example"))["site:undo.example"];
      await chrome.storage.local.set({
        sites: { "old.example": { ...(old as object), site: "old.example" } },
      });
    });
    const id = extensionId;
    const page = await context.newPage();
    await page.goto(`chrome-extension://${id}/options.html`);
    await worker.evaluate(() =>
      (chrome.runtime.onInstalled as unknown as { dispatch(details: object): void }).dispatch({
        reason: "update",
      }),
    );
    await expect.poll(async () => (await keptSites())["old.example"]?.verdict).toBe("didnt-listen");
    await page.close();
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
