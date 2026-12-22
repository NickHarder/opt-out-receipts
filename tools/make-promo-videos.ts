/**
 * Make Opt-Out Receipts' promo videos into `store/`, to the family's promo plan: one idea, *Opt
 * out. Get the receipt.*, opened on the viewer's own problem rather than the logo, with the
 * family's brand codes (the icon in the corner from the first frame, the subtract blade that cuts
 * the old thing in two, the shared end card with "An extension by Nick Harder"):
 *
 * - `promo-trailer.mp4`: 30 seconds, 1920x1080, with music (`tools/promo-music.ts`), for the
 *   listing's YouTube video: a shop, what you told it, and the question nobody answers ("Did it
 *   listen?"); the subtract, which cuts the privacy form you'd fill in on every site in two and
 *   brings in one site's verdict, then another's ("Opt out. Get the receipt."); the complaint;
 *   the states; the end card.
 * - `promo-video.mp4`: 15 seconds, 1280x720, with music, for X and LinkedIn: the question, the
 *   subtract, the end card.
 * - `promo-short.mp4`: the same 15 seconds upright, 1080x1920, for Shorts, Reels and TikTok.
 *
 * The shop, the popup and the complaint are pictures of the real, built extension (`tools/promo-shots.ts`). Run after `npm run build`:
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
  cameraMovedIn,
  cornerIconHtml,
  cornerIconShown,
  easings,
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

/** Opt-Out Receipts' indigo and light indigo (`src/icons/icon.svg`), and the verdict's brick. */
const ACCENT_COLOR = "#3b3d98";
const BRIGHT_ACCENT_COLOR = "#b7baf4";
const IGNORED_COLOR = "#a8322d";

/** A PNG or SVG as a data address, for an `<img>`. */
function dataAddressOf(bytes: Buffer, mimeType: string): string {
  return `data:${mimeType};base64,${bytes.toString("base64")}`;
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
  detail: "It reads each site’s own record.",
  closingLine: CLOSING_LINE,
};

/** The states whose regulators the complaint page knows, as the states scene's pills. */
const STATES = REGULATORS.map((regulator) => regulator.stateName);

/** The scenes, in order; a cut plays some of them. */
const SCENE_NAMES = ["question", "swap", "control", "states", "close"] as const;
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
  totalSeconds: 30,
  upright: false,
  scale: 1.5,
  sceneSeconds: {
    question: [0, 5],
    swap: [5, 13],
    control: [13, 19],
    states: [19, 25],
    close: [25, 30],
  },
};

/** The 15-second cuts: the question, the swap, the end card. */
const SHORT_SCENES = { question: [0, 4], swap: [4, 10], close: [10, 15] } as const;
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
const SWAP_MOMENTS = { subtract: 0.6, after: 1.2, sub: 2.2, listened: 4.4 } as const;

/** How long `flownIn` and `slammedIn` take to land, in seconds (`tools/promo-stage.ts`). */
const FLY_IN_SECONDS = 0.5;
const SLAM_SECONDS = 0.15;

/** The music: D major, its parts on the trailer's cuts; B minor under the question. */
function musicPlanOf(cut: Cut): MusicPlan {
  const swap = cut.sceneSeconds.swap ?? [0, 0];
  const close = cut.sceneSeconds.close ?? [cut.totalSeconds, cut.totalSeconds];
  const trailerSwap = TRAILER_CUT.sceneSeconds.swap ?? [0, 8];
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

/** Where things sit on a stage, wide or upright. */
interface Layout {
  readonly width: number;
  readonly height: number;
  readonly captionTop: number;
  /** The card in the middle, the form and then the popup: its top, its width and its type size. */
  readonly card: { top: number; width: number; fontSize: number };
  /** Where the line under the card goes. */
  readonly subTop: number;
}

const WIDE_LAYOUT: Layout = {
  width: stageSize.width,
  height: stageSize.height,
  captionTop: 60,
  card: { top: 170, width: 700, fontSize: 28 },
  subTop: 640,
};
const UPRIGHT_LAYOUT: Layout = {
  width: uprightStageSize.width,
  height: uprightStageSize.height,
  captionTop: 190,
  card: { top: 400, width: 640, fontSize: 27 },
  subTop: 960,
};

/** The privacy form a person fills in on every site. */
function formHtml(layout: Layout): string {
  const toggle = (label: string): string =>
    `<div class="row"><span>${label}</span><span class="toggle"><span></span></span></div>`;
  return `<div class="at card" id="swap-form" style="left:${(layout.width - layout.card.width) / 2}px;top:${layout.card.top + 40}px;width:${layout.card.width}px;font-size:${layout.card.fontSize}px">
      <div class="card-head">${IGNORING_SHOP.name} \u00b7 Your privacy choices</div>
      ${toggle("Sale of my personal data")}
      ${toggle("Sharing for cross-site ads")}
      ${toggle("Targeted advertising")}
      <div class="fine">Repeat on every site you visit.</div>
    </div>`;
}

/** One site's verdict from the popup, in the middle of the stage. */
function verdictHtml(layout: Layout, id: string, verdict: Buffer): string {
  return `<div class="at window" id="${id}" style="left:${(layout.width - layout.card.width) / 2}px;top:${layout.card.top}px;width:${layout.card.width}px;opacity:0">
      <img src="${dataAddressOf(verdict, "image/png")}" alt="" style="display:block;width:100%"></div>`;
}

/** The complaint in the middle of the wide stage, wide enough to read on a phone. */
const COMPLAINT_WIDTH_PIXELS = 1000;
const COMPLAINT_HEIGHT_PIXELS = 460;

/** How far the draft scrolls, once its subject is read, to show its whole first sentence. */
const COMPLAINT_SCROLL_PIXELS = 110;

/** The stage for a layout: every scene, the corner icon. */
function stageHtmlOf(layout: Layout, upright: boolean): string {
  const caption = (id: string, text: string, extraStyle = ""): string =>
    `<div class="at centered caption pop" id="${id}" style="top:${layout.captionTop}px;${extraStyle}">${text}</div>`;
  const strokeBox = {
    left: (layout.width - layout.card.width) / 2,
    top: layout.card.top + 50,
    width: layout.card.width,
    height: upright ? 340 : 350,
  };
  const shopWidth = upright ? layout.width - 60 : 760;
  const shopLeft = (layout.width - shopWidth) / 2;
  const shopTop = upright ? 420 : 160;
  const tellTop = shopTop + (upright ? 150 : 170);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
  ${familyFontFaceCss(REPOSITORY_ROOT)}
  ${familyStageCss(layout.width, layout.height)}
  .card { background: #fff; border-radius: 20px; padding: 24px 32px 28px; line-height: 1.45; color: #1c1f23; box-shadow: 0 24px 60px rgba(40, 36, 28, .22); isolation: isolate; }
  .card-head { font-size: 0.72em; font-weight: 700; color: #5a6b7d; margin-bottom: 14px; }
  .row { display: flex; justify-content: space-between; align-items: center; padding: 10px 0; border-top: 1px solid #ece6da; font-weight: 600; }
  .toggle { width: 64px; height: 34px; border-radius: 999px; background: #3e4a3d; position: relative; flex: none; }
  .toggle span { position: absolute; right: 4px; top: 4px; width: 26px; height: 26px; border-radius: 50%; background: #fff; }
  .fine { margin-top: 12px; font-size: 0.66em; color: #8a8478; }
  .tell { padding: 18px 34px; border-radius: 999px; background: ${ACCENT_COLOR}; color: #fff; font-size: 38px; font-weight: 800; box-shadow: 0 16px 40px rgba(40,36,28,.35); white-space: nowrap; }
  .ask { position: absolute; display: inline-block; padding: 8px 18px; border-radius: 12px; background: #fff; border: 3px solid ${IGNORED_COLOR}; color: ${IGNORED_COLOR}; font-size: 44px; font-weight: 800; box-shadow: 0 10px 30px rgba(40,36,28,.2); }
</style></head><body>
  ${cornerIconHtml(BRAND)}

  <div class="scene" id="question">
    ${caption("question-ask", "Told a site not to sell your data?")}
    ${caption("question-answer", "Did it listen?")}
    <img class="at window" id="question-shop" src="${dataAddressOf(shots.shop, "image/png")}" style="left:${shopLeft}px;top:${shopTop}px;width:${shopWidth}px" alt="">
    <div class="at centered" style="top:${tellTop}px"><span class="tell pop" id="question-tell" style="display:inline-block">Do not sell my data</span></div>
    <span class="ask pop" id="question-mark" style="left:${shopLeft + shopWidth - 40}px;top:${shopTop - 30}px">?</span>
    <div class="at centered sub pop" id="question-sub" style="top:${layout.subTop}px">Its own record knows. You can\u2019t see it.</div>
  </div>

  <div class="scene" id="swap">
    ${formHtml(layout)}
    <div class="at" id="swap-listened-camera" style="inset:0">${verdictHtml(layout, "swap-listened", shots.verdictListened)}</div>
    ${subtractStrokeHtml("swap-stroke", BRAND, strokeBox)}
    ${caption("swap-caption", "Opt out. Get the receipt.")}
    <div class="at" id="swap-first" style="inset:0">
      ${verdictHtml(layout, "swap-ignored", shots.verdictIgnored)}
      <div class="at centered sub pop" id="swap-sub" style="top:${layout.subTop}px">This site didn\u2019t listen. You get a receipt.</div>
    </div>
    <div class="at centered sub pop" id="swap-listened-sub" style="top:${layout.subTop}px">This one did. You see that too.</div>
  </div>

  ${
    upright
      ? ""
      : `<div class="scene" id="control">
    ${caption("control-caption", "Send it to your state.")}
    <div class="at window pop" id="control-complaint" style="left:${(layout.width - COMPLAINT_WIDTH_PIXELS) / 2}px;top:150px;width:${COMPLAINT_WIDTH_PIXELS}px;height:${COMPLAINT_HEIGHT_PIXELS}px"><img id="control-draft" src="${dataAddressOf(shots.complaintNarrow, "image/png")}" style="display:block;width:100%" alt=""></div>
    <div class="at centered sub pop" id="control-sub" style="top:${layout.subTop}px">It drafts the complaint. You read it and send it yourself.</div>
  </div>

  <div class="scene" id="states">
    ${caption("states-caption", "These states count it as an opt-out.")}
    <div class="at centered" style="top:210px;padding:0 120px">
      ${STATES.map((name, stateIndex) => `<span class="place pop" id="state-${stateIndex}">${name}</span>`).join("")}
    </div>
    <div class="at centered sub pop" id="states-sub" style="top:560px">State privacy laws, as of December 2026.</div>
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
      const answerAt = at(2.4);
      // What you told the site lands on it within the first second; the question gives way to the
      // answer nobody gives in the frame it lands.
      animations.push(shownUntil("#question-ask", startSeconds, answerAt));
      animations.push(poppedIn("#question-tell", at(0.5), "translate(-420px, 60px) rotate(-8deg)"));
      animations.push(slammedIn("#question-answer", answerAt));
      animations.push(poppedIn("#question-mark", answerAt, "scale(2.2) rotate(14deg)"));
      animations.push(poppedIn("#question-sub", at(3.3)));
    }
    if (sceneName === "swap") {
      const subtractAt = at(SWAP_MOMENTS.subtract);
      animations.push(...subtractAnimations("swap-stroke", subtractAt, ["#swap-form"]));
      // The form you'd fill in on every site is cut in two and falls; the popup flies in.
      const listenedAt = at(SWAP_MOMENTS.listened);
      animations.push(flownIn("#swap-ignored", at(SWAP_MOMENTS.after)));
      // The caption slams down in the frame the popup lands.
      const landsAt = at(SWAP_MOMENTS.after) + FLY_IN_SECONDS;
      animations.push(slammedIn("#swap-caption", landsAt - SLAM_SECONDS));
      animations.push(poppedIn("#swap-sub", at(SWAP_MOMENTS.sub)));
      // Then another site, which listened: its verdict takes the first one's place.
      animations.push(shownUntil("#swap-first", startSeconds, listenedAt));
      animations.push(flownIn("#swap-listened", listenedAt));
      animations.push(poppedIn("#swap-listened-sub", listenedAt + FLY_IN_SECONDS));
      // The camera goes in on it.
      const cameraStarts = listenedAt + 1.4 * pace;
      animations.push(
        cameraMovedIn(
          "#swap-listened-camera",
          cameraStarts,
          cameraStarts + 1.4 * pace,
          { x: 50, y: 40 },
          1.06,
        ),
      );
    }
    if (sceneName === "control") {
      animations.push(shownOnCut("#control-caption", startSeconds));
      animations.push(poppedIn("#control-complaint", at(0.4), "translateY(60px) scale(.94)"));
      animations.push(poppedIn("#control-sub", at(1.8)));
      animations.push({
        selector: "#control-draft",
        keyframes: [
          { at: startSeconds, transform: "none" },
          { at: at(2.6), transform: "none", easing: easings.glide },
          { at: at(3.8), transform: `translateY(-${COMPLAINT_SCROLL_PIXELS}px)` },
        ],
      });
    }
    if (sceneName === "states") {
      animations.push(shownOnCut("#states-caption", startSeconds));
      STATES.forEach((_name, stateIndex) => {
        animations.push(poppedIn(`#state-${stateIndex}`, at(0.6 + stateIndex * 0.25)));
      });
      animations.push(poppedIn("#states-sub", at(3.6)));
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
