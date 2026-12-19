/**
 * Draw the Chrome Web Store images into `store/images/` from the real, built extension, in the
 * family's shared frames (`tools/store-frames.ts`) and in the brand guide's order: (1) the effect,
 * the popup over a made-up shop that didn't record the opt-out; (2) the two verdicts side by side;
 * (3) the receipts page; (4) control, the complaint the extension drafts; (5) privacy, the closing
 * line over the welcome page. Then the 440x280 small promo tile and the 1400x560 marquee tile.
 *
 * Opt-Out Receipts sends a signal to every site, so its closing line says "Nothing about you
 * leaves your browser" rather than the family's "Nothing leaves your browser".
 *
 * Run after `npm run build`: `node tools/make-store-images.ts` (needs Playwright's Chromium).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { chromium, type Page } from "playwright";

import { type Shots, takeShots } from "./promo-shots.ts";
import {
  cardPicture,
  type FamilyMember,
  familyColors,
  familyFontFaceCss,
  marqueeTilePage,
  marqueeTileSizeInPixels,
  pictureAreaHeightInPixels,
  screenshotPage,
  screenshotSizeInPixels,
  smallTilePage,
  smallTileSizeInPixels,
} from "./store-frames.ts";

/** The repository's root, one folder above this tool. */
const REPOSITORY_ROOT = join(import.meta.dirname, "..");

/** Where the images go. */
const STORE_IMAGES_FOLDER = join(REPOSITORY_ROOT, "store", "images");

/** Opt-Out Receipts' deep accent, as in `src/icons/icon.svg`. */
export const ACCENT_COLOR = "#3b3d98";

/** The closing line, adjusted for an extension that sends a signal. */
export const CLOSING_LINE = "Nothing about you leaves your browser.";

/** A PNG as a data address. */
function dataAddressOf(png: Buffer): string {
  return `data:image/png;base64,${png.toString("base64")}`;
}

/** A PNG's width in CSS pixels: half its width in device pixels, from its header. */
function cssWidthOf(png: Buffer): number {
  return png.readUInt32BE(16) / 2;
}

/** The shop with the popup over its top right, as it opens from the toolbar. */
export function shopWithPopup(shots: Shots, width: number): string {
  const scale = width / cssWidthOf(shots.shop);
  const popupWidth = 320 * scale * 1.25;
  return `<div style="position:relative;width:${width}px">
    ${cardPicture(dataAddressOf(shots.shop), width, 2000)}
    <img alt="" src="${dataAddressOf(shots.popupIgnored)}" style="position:absolute;right:${18 * scale}px;top:${14 * scale}px;width:${popupWidth}px;border-radius:10px;box-shadow:0 18px 50px rgba(31,36,48,.35)">
  </div>`;
}

/** The two popups side by side, each under its verdict. */
function twoVerdicts(shots: Shots): string {
  const label = (text: string, background: string): string =>
    `<span style="display:inline-block;margin:0 0 12px;padding:6px 14px;border-radius:8px;
      background:${background};color:#fff;font-size:18px;font-weight:700">${text}</span>`;
  return `<div style="display:flex;gap:48px;align-items:flex-start">
    <div>${label("Listened", "#1f6f43")}${cardPicture(dataAddressOf(shots.popupListened), 440, 440)}</div>
    <div>${label("Didn’t listen", "#a8322d")}${cardPicture(dataAddressOf(shots.popupIgnored), 440, 440)}</div>
  </div>`;
}

/** Draw one page of HTML at a size and return it as a PNG, once its pinned font has loaded. */
async function drawImage(
  page: Page,
  size: { width: number; height: number },
  pageHtml: string,
): Promise<Buffer> {
  await page.setViewportSize(size);
  await page.setContent(pageHtml);
  await page.evaluate(() => document.fonts.ready);
  return page.screenshot();
}

/** Write one image into `store/images/`. */
function writeStoreImage(fileName: string, image: Buffer): void {
  writeFileSync(join(STORE_IMAGES_FOLDER, fileName), image);
  console.log(`store/images/${fileName}`);
}

/** Draw every store image. */
async function main(): Promise<void> {
  mkdirSync(STORE_IMAGES_FOLDER, { recursive: true });
  const shots = await takeShots();
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const iconSvg = readFileSync(join(REPOSITORY_ROOT, "src/icons/icon.svg"), "utf8");
  const member: FamilyMember = {
    name: "Opt-Out Receipts",
    deepAccent: ACCENT_COLOR,
    iconDataUrl: `data:image/svg+xml;base64,${Buffer.from(iconSvg).toString("base64")}`,
  };
  const fontFaceCss = familyFontFaceCss(REPOSITORY_ROOT);
  const screenshot = (headline: string, subline: string | null, pictureHtml: string) =>
    drawImage(
      page,
      screenshotSizeInPixels,
      screenshotPage(fontFaceCss, headline, subline, pictureHtml),
    );
  const area = pictureAreaHeightInPixels.withSubline;
  try {
    writeStoreImage(
      "screenshot-1-effect.png",
      await screenshot(
        "See which sites ignore your opt-out.",
        "Every site is told not to sell or share your data. Then it’s checked.",
        shopWithPopup(shots, 860),
      ),
    );
    writeStoreImage(
      "screenshot-2-before-after.png",
      await screenshot(
        "One signal to every site, checked.",
        "It reads each site’s own consent record and tells you what it says.",
        twoVerdicts(shots),
      ),
    );
    writeStoreImage(
      "screenshot-3-receipts.png",
      await screenshot(
        "A receipt for every site that didn’t listen.",
        "The date, the site and its record, exactly as read.",
        cardPicture(dataAddressOf(shots.receipts), 1000, area),
      ),
    );
    writeStoreImage(
      "screenshot-4-control.png",
      await screenshot(
        "Send them to your state’s regulator.",
        "It drafts the complaint. You read it and send it yourself.",
        cardPicture(dataAddressOf(shots.complaint), 1000, area),
      ),
    );
    writeStoreImage(
      "screenshot-5-privacy.png",
      await screenshot(
        CLOSING_LINE,
        "No account, no server. The checks run in your browser.",
        cardPicture(dataAddressOf(shots.welcome), 1000, area),
      ),
    );
    writeStoreImage(
      "promo-tile-440x280.png",
      await drawImage(page, smallTileSizeInPixels, smallTilePage(fontFaceCss, member)),
    );
    writeStoreImage(
      "marquee-tile-1400x560.png",
      await drawImage(
        page,
        marqueeTileSizeInPixels,
        marqueeTilePage(
          fontFaceCss,
          member,
          `<div style="background:${familyColors.cream};padding:18px;border-radius:16px">${cardPicture(dataAddressOf(shots.popupIgnored), 420, 400)}</div>`,
        ),
      ),
    );
  } finally {
    await browser.close();
  }
}

if (import.meta.main) await main();
