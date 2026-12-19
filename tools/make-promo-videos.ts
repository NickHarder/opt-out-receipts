/**
 * Make Opt-Out Receipts' promo videos into `store/`, to the family's promo plan: one idea, *Opt
 * out. Get the receipt.*, opened on the viewer's own problem rather than the logo, with the
 * family's brand codes (the icon in the corner from the first frame, the subtract blade that cuts
 * the old thing in two, the shared end card with "An extension by Nick Harder"):
 *
 * - `promo-trailer.mp4`: 40 seconds, 1920x1080, with music (`tools/promo-music.ts`), for the
 *   listing's YouTube video: a shop and the question nobody answers ("Did it listen?"); the popup
 *   with the site's own record; the subtract, which cuts the privacy form you'd fill in on every
 *   site in two and brings in a receipt ("Opt out. Get the receipt."); the complaint; the states;
 *   the end card.
 * - `promo-video.mp4`: 15 seconds, 1280x720, with music, for X and LinkedIn: the question, the
 *   subtract, the end card.
 * - `promo-short.mp4`: the same 15 seconds upright, 1080x1920, for Shorts, Reels and TikTok.
 *
 * The shop, the popup, the receipt's record and the complaint are pictures and words of the real,
 * built extension (`tools/promo-shots.ts`). Run after `npm run build`:
 *
 *     node tools/make-promo-videos.ts [--stills <directory>]
 *
 * --stills saves two stills of every scene of every cut and encodes nothing, to check the framing.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { REGULATORS } from "../src/core/complaint.ts";
import { CLOSING_LINE } from "./make-store-images.ts";
import { beatSeconds, type MusicPlan, promoMusicWav } from "./promo-music.ts";
import { IGNORING_SHOP, takeShots } from "./promo-shots.ts";
import {
  cornerIconHtml,
  cornerIconShown,
  endCardAnimations,
  endCardHtml,
  type FamilyBrand,
  type Filming,
  familyStageCss,
  film,
  flownIn,
  poppedIn,
  type StageAnimation,
  sceneShown,
  shownOnCut,
  slammedIn,
  stageSize,
  stills,
  subtractAnimations,
  subtractStrokeHtml,
  uprightStageSize,
} from "./promo-stage.ts";
import { familyFontFaceCss } from "./store-frames.ts";

/** The repository's root, one folder above this tool, and where the videos go. */
const REPOSITORY_ROOT = join(import.meta.dirname, "..");
const STORE_FOLDER = join(REPOSITORY_ROOT, "store");

/** Where `--stills` asks the stills to go, if it does. */
const STILLS_ARGUMENT_INDEX = process.argv.indexOf("--stills");
const STILLS_FOLDER =
  STILLS_ARGUMENT_INDEX >= 0 ? process.argv[STILLS_ARGUMENT_INDEX + 1] : undefined;

/** Opt-Out Receipts' indigo and light indigo (`src/icons/icon.svg`), and the family's muted text. */
const MUTED_COLOR = "#666a76";
const ACCENT_COLOR = "#3b3d98";
const BRIGHT_ACCENT_COLOR = "#b7baf4";
const IGNORED_COLOR = "#a8322d";

/** A PNG or SVG as a data address, for an `<img>`. */
function dataAddressOf(bytes: Buffer, mimeType: string): string {
  return `data:${mimeType};base64,${bytes.toString("base64")}`;
}

/** A PNG's width in CSS pixels: half its width in device pixels, from its header. */
function cssWidthOf(png: Buffer): number {
  return png.readUInt32BE(16) / 2;
}

const BRAND: FamilyBrand = {
  name: "Opt-Out Receipts",
  iconAddress: dataAddressOf(
    readFileSync(join(REPOSITORY_ROOT, "src/icons/icon.svg")),
    "image/svg+xml",
  ),
  deepAccent: ACCENT_COLOR,
  brightAccent: BRIGHT_ACCENT_COLOR,
  tagline: "Opt out. Get the receipt.",
  detail: "Every site, checked.",
  closingLine: CLOSING_LINE,
};

/** The states whose regulators the complaint page knows, as the states scene's pills. */
const STATES = REGULATORS.map((regulator) => regulator.stateName);

/** The scenes, in order; a cut plays some of them. */
const SCENE_NAMES = ["question", "hold", "swap", "control", "states", "close"] as const;
type SceneName = (typeof SCENE_NAMES)[number];

/** A cut of the video: when each scene starts and ends, its stage, its size and its file. */
interface Cut {
  readonly fileName: string;
  readonly totalSeconds: number;
  readonly upright: boolean;
  readonly scale: number;
  /** Each scene's start and end, in seconds; a scene a cut leaves out is absent. */
  readonly sceneSeconds: Partial<Record<SceneName, readonly [number, number]>>;
}

/** The trailer: the plan's beat sheet. */
const TRAILER_CUT: Cut = {
  fileName: "promo-trailer.mp4",
  totalSeconds: 40,
  upright: false,
  scale: 1.5,
  sceneSeconds: {
    question: [0, 8],
    hold: [8, 14],
    swap: [14, 21],
    control: [21, 27],
    states: [27, 33],
    close: [33, 40],
  },
};

/** The 15-second cuts: the question, the swap, the end card. */
const SHORT_SCENES = { question: [0, 5.5], swap: [5.5, 10], close: [10, 15] } as const;
const SHORT_CUT: Cut = {
  fileName: "promo-video.mp4",
  totalSeconds: 15,
  upright: false,
  scale: 1,
  sceneSeconds: SHORT_SCENES,
};
const UPRIGHT_CUT: Cut = {
  fileName: "promo-short.mp4",
  totalSeconds: 15,
  upright: true,
  scale: 1.5,
  sceneSeconds: SHORT_SCENES,
};

/** The swap scene's moments, in seconds from its start in the trailer. */
const SWAP_MOMENTS = { subtract: 0.6, after: 1.2, sub: 3.2 } as const;

/** How long `flownIn` and `slammedIn` take to land, in seconds (`tools/promo-stage.ts`). */
const FLY_IN_SECONDS = 0.5;
const SLAM_SECONDS = 0.15;

/** The music: D major, its parts on the trailer's cuts; B minor under the question. */
function musicPlanOf(cut: Cut): MusicPlan {
  const swap = cut.sceneSeconds.swap ?? [0, 0];
  const close = cut.sceneSeconds.close ?? [cut.totalSeconds, cut.totalSeconds];
  const trailerSwap = TRAILER_CUT.sceneSeconds.swap ?? [0, 7];
  const pace = (swap[1] - swap[0]) / (trailerSwap[1] - trailerSwap[0]);
  const subtractAt = swap[0] + SWAP_MOMENTS.subtract * pace;
  return {
    totalSeconds: cut.totalSeconds,
    problemSeconds: 0,
    fixSeconds: Math.ceil((subtractAt + 0.6) / beatSeconds) * beatSeconds,
    closeSeconds: close[0],
    subtractSeconds: subtractAt,
    problemChords: [
      [59, 62, 66],
      [55, 59, 62],
      [59, 62, 66],
      [54, 58, 61],
    ],
    grooveChords: [
      [62, 66, 69],
      [57, 61, 64],
      [59, 62, 66],
      [55, 59, 62],
    ],
    closingChord: [62, 66, 69],
  };
}

const shots = await takeShots();

/** The record the receipt quotes: the first line of evidence the complaint wrote. */
const RECEIPT_RECORD = /\((usprivacy=[^)]+)\)/.exec(shots.draft)?.[1] ?? "usprivacy=1YNN";

/** Where things sit on a stage, wide or upright. */
interface Layout {
  readonly width: number;
  readonly height: number;
  readonly captionTop: number;
  readonly captionSize: number;
  /** The card in the middle: its top, its side margin and its type size. */
  readonly card: { top: number; margin: number; fontSize: number };
  /** Where the line under the card goes. */
  readonly subTop: number;
}

const WIDE_LAYOUT: Layout = {
  width: stageSize.width,
  height: stageSize.height,
  captionTop: 60,
  captionSize: 58,
  card: { top: 170, margin: 290, fontSize: 25 },
  subTop: 640,
};
const UPRIGHT_LAYOUT: Layout = {
  width: uprightStageSize.width,
  height: uprightStageSize.height,
  captionTop: 190,
  captionSize: 52,
  card: { top: 420, margin: 50, fontSize: 27 },
  subTop: 1000,
};

/** The privacy form a person fills in on every site, then the receipt that replaces it. */
function formAndReceiptHtml(prefix: string, layout: Layout): string {
  const style = `left:${layout.card.margin}px;top:${layout.card.top}px;width:${layout.width - layout.card.margin * 2}px;font-size:${layout.card.fontSize}px`;
  const toggle = (label: string): string =>
    `<div class="row"><span>${label}</span><span class="toggle"><span></span></span></div>`;
  return `<div class="at card" id="${prefix}-form" style="${style}">
      <div class="card-head">${IGNORING_SHOP.name} \u00b7 Your privacy choices</div>
      ${toggle("Sale of my personal data")}
      ${toggle("Sharing for cross-site ads")}
      ${toggle("Targeted advertising")}
      <div class="fine">Repeat on every site you visit. Check back if you can.</div>
    </div>
    <div class="at card receipt" id="${prefix}-receipt" style="${style};opacity:0">
      <div class="card-head">Receipt \u00b7 ${IGNORING_SHOP.host}</div>
      <div class="receipt-verdict">\u2715 Didn\u2019t record your opt-out</div>
      <div class="receipt-line">Signal sent: Global Privacy Control</div>
      <div class="receipt-line">Its record: <code>${RECEIPT_RECORD}</code></div>
      <div class="receipt-line">Checked: December 19, 2026</div>
    </div>`;
}

/** The popup on the right of the wide stage, larger than life. */
const POPUP_SCALE = 1.55;
const POPUP_WIDTH_PIXELS = cssWidthOf(shots.popupIgnored) * POPUP_SCALE;
const POPUP_PLACE = { left: 1280 - 80 - POPUP_WIDTH_PIXELS, top: 120 };

/** What the popup says, one line each, beside it in the hold scene. */
const HOLD_LINES = [
  "\u2713 Listened: the site recorded your opt-out.",
  "\u2715 Didn\u2019t listen: you get a receipt.",
  "From the site\u2019s own consent record.",
];

/** The complaint on the right of the wide stage. */
const COMPLAINT_WIDTH_PIXELS = 560;

/** The stage for a layout: every scene, the corner icon. */
function stageHtmlOf(layout: Layout, upright: boolean): string {
  const caption = (id: string, text: string, extraStyle = ""): string =>
    `<div class="at centered caption pop" id="${id}" style="top:${layout.captionTop}px;${extraStyle}">${text}</div>`;
  const strokeBox = {
    left: layout.card.margin,
    top: layout.card.top + 40,
    width: layout.width - layout.card.margin * 2,
    height: upright ? 360 : 280,
  };
  const shopWidth = upright ? layout.width - 60 : 760;
  const shopLeft = (layout.width - shopWidth) / 2;
  const shopTop = upright ? 420 : 160;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
  ${familyFontFaceCss(REPOSITORY_ROOT)}
  ${familyStageCss(layout.width, layout.height)}
  .caption { font-size: ${layout.captionSize}px; font-weight: 800; letter-spacing: -0.025em; line-height: 1.08; padding: 0 40px; }
  .sub { font-size: 27px; font-weight: 500; color: ${MUTED_COLOR}; line-height: 1.35; padding: 0 40px; }
  .window { border-radius: 14px; overflow: hidden; box-shadow: 0 24px 60px rgba(40, 36, 28, .22); }
  .card { background: #fff; border-radius: 20px; padding: 24px 32px 28px; line-height: 1.45; color: #1c1f23; box-shadow: 0 24px 60px rgba(40, 36, 28, .22); isolation: isolate; }
  .card-head { font-size: 0.72em; font-weight: 700; color: #5a6b7d; margin-bottom: 14px; }
  .row { display: flex; justify-content: space-between; align-items: center; padding: 10px 0; border-top: 1px solid #ece6da; font-weight: 600; }
  .toggle { width: 64px; height: 34px; border-radius: 999px; background: #3e4a3d; position: relative; flex: none; }
  .toggle span { position: absolute; right: 4px; top: 4px; width: 26px; height: 26px; border-radius: 50%; background: #fff; }
  .fine { margin-top: 12px; font-size: 0.66em; color: #8a8478; }
  .receipt { border-top: 10px solid ${ACCENT_COLOR}; font-family: "Family Inter", sans-serif; }
  .receipt-verdict { font-size: 1.15em; font-weight: 800; color: ${IGNORED_COLOR}; margin-bottom: 12px; }
  .receipt-line { padding: 8px 0; border-top: 1px dashed #d8d2c6; font-weight: 500; }
  .receipt code { font-family: ui-monospace, Menlo, monospace; background: ${BRIGHT_ACCENT_COLOR}55; padding: 2px 8px; border-radius: 6px; }
  .place { display: inline-block; margin: 10px 12px; padding: 16px 28px; border-radius: 999px; background: #fff; font-size: 34px; font-weight: 700; box-shadow: 0 10px 30px rgba(40, 36, 28, .14); }
  .ask { position: absolute; display: inline-block; padding: 8px 18px; border-radius: 12px; background: #fff; border: 3px solid ${IGNORED_COLOR}; color: ${IGNORED_COLOR}; font-size: 30px; font-weight: 800; box-shadow: 0 10px 30px rgba(40,36,28,.2); }
</style></head><body>
  ${cornerIconHtml(BRAND)}

  <div class="scene" id="question">
    ${caption("question-ask", "Told a site not to sell your data?")}
    ${caption("question-answer", "Did it listen?")}
    <img class="at window" id="question-shop" src="${dataAddressOf(shots.shop, "image/png")}" style="left:${shopLeft}px;top:${shopTop}px;width:${shopWidth}px" alt="">
    <span class="ask pop" id="question-mark" style="left:${shopLeft + shopWidth - 40}px;top:${shopTop - 30}px">?</span>
    <div class="at centered sub pop" id="question-sub" style="top:${layout.subTop}px">Its own consent record knows. You can\u2019t see it.</div>
  </div>

  ${
    upright
      ? ""
      : `<div class="scene" id="hold">
    <div class="at" style="left:80px;top:150px;width:${POPUP_PLACE.left - 120}px">
      <div class="caption pop" id="hold-caption" style="padding:0">Opt-Out Receipts<br>checks.</div>
      ${HOLD_LINES.map((line, lineIndex) => `<div class="sub pop" id="hold-line-${lineIndex}" style="padding:0;margin-top:${lineIndex === 0 ? 40 : 14}px">${line}</div>`).join("")}
    </div>
    <img class="at window pop" id="hold-popup" src="${dataAddressOf(shots.popupIgnored, "image/png")}" style="left:${POPUP_PLACE.left}px;top:${POPUP_PLACE.top}px;width:${POPUP_WIDTH_PIXELS}px" alt="">
  </div>`
  }

  <div class="scene" id="swap">
    ${formAndReceiptHtml("swap", layout)}
    ${subtractStrokeHtml("swap-stroke", BRAND, strokeBox)}
    ${caption("swap-caption", "Opt out. Get the receipt.")}
    <div class="at centered sub pop" id="swap-sub" style="top:${layout.subTop}px">One signal to every site, and proof of what each one did.</div>
  </div>

  ${
    upright
      ? ""
      : `<div class="scene" id="control">
    <div class="at" style="left:80px;top:150px;width:${1280 - COMPLAINT_WIDTH_PIXELS - 200}px">
      <div class="caption pop" id="control-caption" style="padding:0">Send them to a regulator.</div>
      <div class="sub pop" id="control-sub" style="padding:0;margin-top:28px">It drafts the complaint from your receipts. You read it and send it yourself.</div>
    </div>
    <img class="at window pop" id="control-complaint" src="${dataAddressOf(shots.complaint, "image/png")}" style="left:${1280 - 80 - COMPLAINT_WIDTH_PIXELS}px;top:60px;width:${COMPLAINT_WIDTH_PIXELS}px" alt="">
  </div>

  <div class="scene" id="states">
    ${caption("states-caption", "These states say sites must honor it.")}
    <div class="at centered" style="top:210px;padding:0 120px">
      ${STATES.map((name, stateIndex) => `<span class="place pop" id="state-${stateIndex}">${name}</span>`).join("")}
    </div>
    <div class="at centered sub pop" id="states-sub" style="top:560px">And more states each year. ${CLOSING_LINE}</div>
  </div>`
  }

  ${endCardHtml(BRAND, upright)}

  <div class="at" style="left:0;right:0;bottom:0;height:10px;background:${ACCENT_COLOR};z-index:20"></div>
</body></html>`;
}

/** Shows an element at once from one time and hides it at once at another. */
function shownUntil(selector: string, startSeconds: number, endSeconds: number): StageAnimation {
  return {
    selector,
    keyframes: [
      ...(startSeconds > 0 ? [{ at: startSeconds - 0.001, opacity: 0 }] : []),
      { at: startSeconds, opacity: 1 },
      { at: endSeconds - 0.001, opacity: 1 },
      { at: endSeconds, opacity: 0 },
    ],
  };
}

/** Every animation of a cut. A scene's moments are seconds from its start in the trailer. */
function animationsOf(cut: Cut): StageAnimation[] {
  const animations: StageAnimation[] = [];
  const closeStart = cut.sceneSeconds.close?.[0] ?? cut.totalSeconds;
  animations.push(cornerIconShown(closeStart));
  for (const sceneName of SCENE_NAMES) {
    const sceneTimes = cut.sceneSeconds[sceneName];
    if (sceneTimes === undefined) continue;
    const [startSeconds, endSeconds] = sceneTimes;
    const trailerTimes = TRAILER_CUT.sceneSeconds[sceneName] ?? sceneTimes;
    // A shorter cut plays a scene's moments closer together, in the same proportions.
    const pace = (endSeconds - startSeconds) / (trailerTimes[1] - trailerTimes[0]);
    const at = (trailerOffsetSeconds: number): number => startSeconds + trailerOffsetSeconds * pace;
    animations.push(sceneShown(`#${sceneName}`, startSeconds, endSeconds, cut.totalSeconds));
    if (sceneName === "question") {
      const answerAt = at(3);
      // The question is on screen with the shop from the first frame, and gives way to the
      // answer in the frame the answer lands.
      animations.push(shownUntil("#question-ask", startSeconds, answerAt));
      animations.push(poppedIn("#question-mark", at(1.6), "scale(1.6)"));
      animations.push(slammedIn("#question-answer", answerAt));
      animations.push(poppedIn("#question-sub", at(4.2)));
    }
    if (sceneName === "hold") {
      animations.push(shownOnCut("#hold-caption", startSeconds));
      animations.push(poppedIn("#hold-popup", at(0.4), "translateY(60px) scale(.94)"));
      HOLD_LINES.forEach((_line, lineIndex) => {
        animations.push(poppedIn(`#hold-line-${lineIndex}`, at(1.6 + lineIndex * 0.9)));
      });
    }
    if (sceneName === "swap") {
      const subtractAt = at(SWAP_MOMENTS.subtract);
      animations.push(...subtractAnimations("swap-stroke", subtractAt, ["#swap-form"]));
      // The form you'd fill in on every site is cut in two and falls; the receipt flies in.
      animations.push(flownIn("#swap-receipt", at(SWAP_MOMENTS.after)));
      // The caption slams down in the frame the receipt lands.
      const landsAt = at(SWAP_MOMENTS.after) + FLY_IN_SECONDS;
      animations.push(slammedIn("#swap-caption", landsAt - SLAM_SECONDS));
      animations.push(poppedIn("#swap-sub", at(SWAP_MOMENTS.sub)));
    }
    if (sceneName === "control") {
      animations.push(shownOnCut("#control-caption", startSeconds));
      animations.push(poppedIn("#control-complaint", at(0.4), "translateY(60px) scale(.94)"));
      animations.push(poppedIn("#control-sub", at(1.8)));
    }
    if (sceneName === "states") {
      animations.push(shownOnCut("#states-caption", startSeconds));
      STATES.forEach((_name, stateIndex) => {
        animations.push(poppedIn(`#state-${stateIndex}`, at(0.6 + stateIndex * 0.25)));
      });
      animations.push(poppedIn("#states-sub", at(3.2)));
    }
    if (sceneName === "close") {
      animations.push(...endCardAnimations(startSeconds, BRAND.detail !== null));
    }
  }
  return animations;
}

/** Save two stills of every scene of a cut. */
async function saveStills(cut: Cut, filming: Filming, stillsFolder: string): Promise<void> {
  mkdirSync(stillsFolder, { recursive: true });
  const moments = SCENE_NAMES.flatMap((sceneName) => {
    const sceneTimes = cut.sceneSeconds[sceneName];
    if (sceneTimes === undefined) return [];
    const [startSeconds, endSeconds] = sceneTimes;
    return [
      { name: `${sceneName}-a`, seconds: startSeconds + (endSeconds - startSeconds) * 0.3 },
      { name: `${sceneName}-b`, seconds: endSeconds - 0.3 },
    ];
  });
  const pictures = await stills(
    filming,
    moments.map((moment) => moment.seconds),
  );
  pictures.forEach((picture, pictureIndex) => {
    const moment = moments[pictureIndex];
    if (moment !== undefined) {
      writeFileSync(join(stillsFolder, `${cut.fileName}-${moment.name}.png`), picture);
    }
  });
}

for (const cut of [TRAILER_CUT, SHORT_CUT, UPRIGHT_CUT]) {
  const layout = cut.upright ? UPRIGHT_LAYOUT : WIDE_LAYOUT;
  const filming: Filming = {
    stageHtml: stageHtmlOf(layout, cut.upright),
    animations: animationsOf(cut),
    totalSeconds: cut.totalSeconds,
    framesPerSecond: 30,
    scale: cut.scale,
    outputPath: join(STORE_FOLDER, cut.fileName),
    ...(cut.upright ? { stage: uprightStageSize } : {}),
    ...(STILLS_FOLDER === undefined ? { musicWav: promoMusicWav(musicPlanOf(cut)) } : {}),
  };
  if (STILLS_FOLDER !== undefined) {
    await saveStills(cut, filming, STILLS_FOLDER);
    continue;
  }
  await film(filming);
  console.log(`store/${cut.fileName}`);
}
