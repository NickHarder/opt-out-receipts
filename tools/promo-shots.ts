/**
 * The pictures Opt-Out Receipts' store images and promo videos are made of, taken from the real,
 * built extension in Chromium on made-up shops (`store/demo-shop.html`, no real site's name or
 * look) served by a local server that Chromium reaches for every `*.example` host. Two shops
 * ignore the signal (their US Privacy string stays `1YNN`), three honor it (the server answers
 * `1YYN` when the request carries `Sec-GPC: 1`), so the verdicts, the receipts and the complaint
 * are the extension's own. The popup is opened as `popup.html?tab=<id>` to show a shop's tab.
 */
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { chromium, type Page, type Worker } from "playwright";

/** The repository's root, one folder above this tool. */
const REPOSITORY_ROOT = join(import.meta.dirname, "..");

/** A made-up shop: its host, its words, its colours and whether it honors the signal. */
interface DemoShop {
  readonly host: string;
  readonly name: string;
  readonly headline: string;
  readonly line: string;
  readonly items: readonly [string, string, string];
  readonly background: string;
  readonly head: string;
  readonly honors: boolean;
}

/** The shop the pictures are about, which ignores the signal. */
export const IGNORING_SHOP: DemoShop = {
  host: "fernwood-supply.example",
  name: "Fernwood Supply",
  headline: "Made for the long haul",
  line: "Field goods for cold mornings. Free shipping over $75.",
  items: ["Waxed canvas tote", "Enamel camp mug", "Wool trail socks"],
  background: "#f4efe6",
  head: "#3e4a3d",
  honors: false,
};

/** The shop that honors it. */
export const HONORING_SHOP: DemoShop = {
  host: "larkspur-books.example",
  name: "Larkspur Books",
  headline: "This week’s staff picks",
  line: "An independent bookshop, shipping anywhere.",
  items: ["The Quiet Harbor", "Notes on Rivers", "A Field Guide to Moths"],
  background: "#f6f2ec",
  head: "#6a3b2e",
  honors: true,
};

/** Every shop visited, so the receipts page has a few sites. */
const SHOPS: readonly DemoShop[] = [
  { ...HONORING_SHOP, host: "tidewater-tea.example", name: "Tidewater Tea" },
  { ...IGNORING_SHOP, host: "brightline-deals.example", name: "Brightline Deals" },
  { ...HONORING_SHOP, host: "copperleaf-kitchen.example", name: "Copperleaf Kitchen" },
  HONORING_SHOP,
  IGNORING_SHOP,
];

/** A shop's page from the template. */
function shopPage(shop: DemoShop, signal: boolean): string {
  const template = readFileSync(join(REPOSITORY_ROOT, "store/demo-shop.html"), "utf8");
  return template
    .replaceAll("{{NAME}}", shop.name)
    .replaceAll("{{HEADLINE}}", shop.headline)
    .replaceAll("{{LINE}}", shop.line)
    .replaceAll("{{ITEM1}}", shop.items[0])
    .replaceAll("{{ITEM2}}", shop.items[1])
    .replaceAll("{{ITEM3}}", shop.items[2])
    .replaceAll("{{BG}}", shop.background)
    .replaceAll("{{HEAD}}", shop.head)
    .replaceAll("{{USP}}", shop.honors && signal ? "1YYN" : "1YNN");
}

/** Every picture the store images and videos use. */
export interface Shots {
  /** The ignoring shop's page, 1060x640. */
  readonly shop: Buffer;
  /** The popup down to its verdict, over the ignoring shop and over the honoring one, 320 wide. */
  readonly popupIgnored: Buffer;
  readonly popupListened: Buffer;
  /** Only the verdict of each popup, down to its receipt link, 320 wide. */
  readonly verdictIgnored: Buffer;
  readonly verdictListened: Buffer;
  /** The receipts page from its summary to the ignoring shop's open evidence. */
  readonly receipts: Buffer;
  /** The complaint page, California picked: the subject and the draft's first lines. */
  readonly complaint: Buffer;
  /** The same in a window 520 wide, down past the end of the draft's first sentence, for a video. */
  readonly complaintNarrow: Buffer;
}

/** Wait for a tab's final check, which runs ten seconds after load. */
async function waitForFinalCheck(worker: Worker, host: string): Promise<void> {
  await worker.evaluate(async (site) => {
    for (let wait = 0; wait < 150; wait += 1) {
      const key = `site:${site}`;
      if ((await chrome.storage.local.get(key))[key]) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`no check of ${site}`);
  }, host);
}

/** The id of the tab showing a host. */
async function tabIdOf(worker: Worker, host: string): Promise<number> {
  return worker.evaluate(async (address) => {
    const [tab] = await chrome.tabs.query({ url: address });
    if (tab?.id === undefined) throw new Error(`no tab at ${address}`);
    return tab.id;
  }, `http://${host}/`);
}

/** Take the pictures. */
export async function takeShots(): Promise<Shots> {
  const server = createServer((request, response) => {
    const host = (request.headers.host ?? "").split(":")[0];
    const shop = SHOPS.find((item) => item.host === host);
    if (shop === undefined || request.url !== "/") {
      response.writeHead(404).end();
      return;
    }
    response
      .writeHead(200, { "content-type": "text/html; charset=utf-8" })
      .end(shopPage(shop, request.headers["sec-gpc"] === "1"));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  const extensionFolder = join(REPOSITORY_ROOT, "dist");
  const context = await chromium.launchPersistentContext(
    mkdtempSync(join(tmpdir(), "opt-out-receipts-profile-")),
    {
      channel: "chromium",
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 2,
      colorScheme: "light",
      locale: "en-US",
      permissions: ["clipboard-read", "clipboard-write"],
      args: [
        `--disable-extensions-except=${extensionFolder}`,
        `--load-extension=${extensionFolder}`,
        `--host-resolver-rules=MAP *.example 127.0.0.1:${port}`,
      ],
    },
  );
  try {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
    const extensionId = new URL(worker.url()).host;
    await new Promise((resolve) => setTimeout(resolve, 1500));
    for (const page of context.pages()) if (page.url().includes("welcome")) await page.close();

    const pages: Page[] = [];
    for (const shop of SHOPS) {
      const page = await context.newPage();
      await page.setViewportSize({ width: 1060, height: 640 });
      await page.goto(`http://${shop.host}/`);
      pages.push(page);
    }
    for (const shop of SHOPS) await waitForFinalCheck(worker, shop.host);
    const shopPageView = pages[SHOPS.indexOf(IGNORING_SHOP)] as Page;
    await shopPageView.bringToFront();
    const shop = await shopPageView.screenshot();

    const popupOf = async (host: string): Promise<{ popup: Buffer; verdict: Buffer }> => {
      const popupPage = await context.newPage();
      await popupPage.setViewportSize({ width: 320, height: 500 });
      await popupPage.goto(
        `chrome-extension://${extensionId}/popup.html?tab=${await tabIdOf(worker, host)}`,
      );
      const receiptLink = popupPage.getByRole("link", { name: /^See the/ });
      await receiptLink.waitFor();
      const box = await receiptLink.boundingBox();
      if (box === null) throw new Error("the popup shows no receipt link");
      const height = Math.round(box.y + box.height + 14);
      const popup = await popupPage.screenshot({ clip: { x: 0, y: 0, width: 320, height } });
      const section = await popupPage.locator("section", { hasText: "See the" }).boundingBox();
      if (section === null) throw new Error("the popup shows no verdict");
      const top = Math.ceil(section.y) + 1;
      const verdict = await popupPage.screenshot({
        clip: { x: 0, y: top, width: 320, height: height - top },
      });
      await popupPage.close();
      return { popup, verdict };
    };
    const ignored = await popupOf(IGNORING_SHOP.host);
    const listened = await popupOf(HONORING_SHOP.host);

    const receiptsPage = await context.newPage();
    await receiptsPage.setViewportSize({ width: 640, height: 900 });
    await receiptsPage.goto(
      `chrome-extension://${extensionId}/receipts.html#${IGNORING_SHOP.host}`,
    );
    const evidence = receiptsPage.locator(`[id="site-${IGNORING_SHOP.host}"]`);
    await evidence.waitFor();
    await receiptsPage.evaluate(() => window.scrollTo(0, 0));
    const summaryBox = await receiptsPage.locator("#summary").boundingBox();
    const evidenceBox = await evidence.boundingBox();
    if (summaryBox === null || evidenceBox === null) throw new Error("the receipts page is empty");
    const receipts = await receiptsPage.screenshot({
      clip: {
        x: 0,
        y: summaryBox.y - 14,
        width: 640,
        height: evidenceBox.y + evidenceBox.height + 14 - (summaryBox.y - 14),
      },
    });

    await receiptsPage.getByRole("button", { name: /Draft a complaint/ }).click();
    await receiptsPage.waitForURL(/complaint/);
    await receiptsPage.getByLabel("State").selectOption("CA");
    await receiptsPage.setViewportSize({ width: 560, height: 1600 });
    await receiptsPage.waitForTimeout(200);
    const subjectBox = await receiptsPage.getByText("Subject", { exact: true }).boundingBox();
    if (subjectBox === null) throw new Error("the complaint page has no subject");
    const complaint = await receiptsPage.screenshot({
      clip: { x: 0, y: subjectBox.y - 14, width: 560, height: 300 },
    });
    await receiptsPage.setViewportSize({ width: 520, height: 1800 });
    await receiptsPage.waitForTimeout(200);
    const narrowBox = await receiptsPage.getByText("Subject", { exact: true }).boundingBox();
    if (narrowBox === null) throw new Error("the complaint page has no subject");
    const complaintNarrow = await receiptsPage.screenshot({
      clip: { x: 0, y: narrowBox.y - 10, width: 520, height: 300 },
    });
    return {
      shop,
      popupIgnored: ignored.popup,
      popupListened: listened.popup,
      verdictIgnored: ignored.verdict,
      verdictListened: listened.verdict,
      receipts,
      complaint,
      complaintNarrow,
    };
  } finally {
    await context.close();
    await new Promise((resolve) => server.close(resolve));
  }
}
