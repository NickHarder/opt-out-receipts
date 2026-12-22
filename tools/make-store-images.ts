/**
 * Draw the Chrome Web Store images into `store/images/` from the real, built extension, in the
 * family's shared frames (`tools/store-frames.ts`) and in the brand guide's order: (1) the effect,
 * the popup over a made-up shop that didn't record the opt-out; (2) the two verdicts side by side;
 * (3) the receipts page; (4) control, the complaint the extension drafts; (5) privacy, the closing
 * line over a few facts. Then the 440x280 small promo tile and the 1400x560 marquee tile.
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
  familyClosingLineWithRequests,
  familyFontFaceCss,
  marqueeTilePage,
  marqueeTileSizeInPixels,
  pictureAreaHeightInPixels,
  privacyFactsPicture,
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

/** The family's closing line for an extension that sends requests of its own. */
export const CLOSING_LINE = familyClosingLineWithRequests;

/** A PNG as a data address. */
function dataAddressOf(png: Buffer): string {
  return `data:image/png;base64,${png.toString("base64")}`;
}

/** A popup picture at a width, with a shadow of its own. */
function popupPicture(png: Buffer, width: number, extraStyle = ""): string {
  return `<img alt="" src="${dataAddressOf(png)}" style="display:block;width:${width}px;
    border-radius:12px;box-shadow:0 18px 50px rgba(31,36,48,.35);${extraStyle}">`;
}

/** The shop with the popup's verdict over its top right, large enough to read at half size. */
function shopWithPopup(shots: Shots): string {
  return `<div class="card" style="position:relative;overflow:hidden;width:1060px;height:512px">
    <img alt="" src="${dataAddressOf(shots.shop)}" style="display:block;width:1060px">
    ${popupPicture(shots.popupIgnored, 540, "position:absolute;right:22px;top:20px")}
  </div>`;
}

/** The two popups side by side, each under its verdict. */
function twoVerdicts(shots: Shots): string {
  const label = (text: string, background: string): string =>
    `<span style="display:inline-block;margin:0 0 12px;padding:6px 14px;border-radius:8px;
      background:${background};color:#fff;font-size:20px;font-weight:700">${text}</span>`;
  return `<div style="display:flex;gap:44px;align-items:flex-start">
    <div>${label("Listened", "#1f6f43")}${popupPicture(shots.popupListened, 530)}</div>
    <div>${label("Didn’t listen", "#a8322d")}${popupPicture(shots.popupIgnored, 530)}</div>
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
        shopWithPopup(shots),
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
        cardPicture(dataAddressOf(shots.receipts), 1040, area),
      ),
    );
    writeStoreImage(
      "screenshot-4-control.png",
      await screenshot(
        "Send them to your state’s regulator.",
        "It drafts the complaint. You read it and send it yourself.",
        cardPicture(dataAddressOf(shots.complaint), 1040, area),
      ),
    );
    writeStoreImage(
      "screenshot-5-privacy.png",
      await screenshot(
        CLOSING_LINE,
        null,
        privacyFactsPicture(member, [
          "No account.",
          "No analytics.",
          "Receipts stay in your browser.",
          "You send every complaint yourself.",
        ]),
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
        marqueeTilePage(fontFaceCss, member, popupPicture(shots.verdictIgnored, 620)),
      ),
    );
  } finally {
    await browser.close();
  }
}

if (import.meta.main) await main();
