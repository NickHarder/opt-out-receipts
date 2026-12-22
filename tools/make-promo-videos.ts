/**
 * Make Opt-Out Receipts' promo videos into `store/`, to the family's promo plan: one story, told
 * slowly in everyday words around one shop. You tell a shop not to sell your data; you can't tell
 * whether it listened; Opt-Out Receipts checks (the family's blade cuts the question in two); it
 * didn't, and you get a receipt; the end card. One thing moves at a time, and every line stays up
 * long enough for a first-time viewer (`readingSeconds`).
 *
 * - `promo-trailer.mp4`: 30 seconds, 1920x1080, with music (`tools/promo-music.ts`), for the
 *   listing's YouTube video.
 * - `promo-video.mp4`: 15 seconds, 1280x720, with music, for X and LinkedIn: the ask, the check and
 *   its verdict, the end card.
 * - `promo-short.mp4`: the same 15 seconds upright, 1080x1920, for Shorts, Reels and TikTok.
 *
 * The shop, the popup's line and the receipt's line are pictures of the real, built extension
 * (`tools/promo-shots.ts`). Run after `npm run build`:
 *
 *     node tools/make-promo-videos.ts [--stills <directory>]
 *
 * --stills saves stills of every step of every cut and encodes nothing, to check the framing.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { CLOSING_LINE } from "./make-store-images.ts";
import { beatSeconds, type MusicPlan, promoMusicWav } from "./promo-music.ts";
import { takeShots } from "./promo-shots.ts";
import {
  cornerIconHtml,
  cornerIconShown,
  endCardAnimations,
  endCardHtml,
  type FamilyBrand,
  type Filming,
  familyStageCss,
  film,
  poppedIn,
  readingSeconds,
  type StageAnimation,
  shownPlainly,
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
  detail: "Checks if sites recorded your choice.",
  closingLine: CLOSING_LINE,
};

/** One caption and how long it stays, in seconds. */
interface Line {
  readonly id: string;
  readonly words: string;
  readonly from: number;
  readonly to: number;
  /** How many words the viewer reads in this time, the picture's new ones included. */
  readonly wordCount: number;
}

/** A cut of the video: its lines, the moments between them, its stage, its size and its file. */
interface Cut {
  readonly fileName: string;
  readonly totalSeconds: number;
  readonly upright: boolean;
  readonly scale: number;
  readonly lines: readonly Line[];
  /** When the end card comes. */
  readonly closeAt: number;
  /** When the question mark lands on the shop. */
  readonly questionAt: number;
  /** When the blade cuts it. */
  readonly bladeAt: number;
  /** When the popup's "Checking" line appears, in the cut that has time for it. */
  readonly checkingAt: number | undefined;
  /** When the shop's verdict appears. */
  readonly verdictAt: number;
  /** When the line under the verdict appears, in the cut that has time for it. */
  readonly noteAt: number | undefined;
}

/** The trailer: four lines. */
const TRAILER_CUT: Cut = {
  fileName: "promo-trailer.mp4",
  totalSeconds: 30,
  upright: false,
  scale: 1.5,
  lines: [
    { id: "ask", words: "You tell a shop:", from: 0, to: 5.2, wordCount: 10 },
    { id: "doubt", words: "Did it listen? You can’t tell.", from: 5.2, to: 10, wordCount: 6 },
    { id: "check", words: "Opt-Out Receipts checks for you.", from: 10, to: 17, wordCount: 7 },
    {
      id: "result",
      words: "This one didn’t. You get a receipt.",
      from: 17,
      to: 25,
      wordCount: 17,
    },
  ],
  closeAt: 25,
  questionAt: 5.8,
  bladeAt: 11.6,
  checkingAt: 12.8,
  verdictAt: 17.6,
  noteAt: 20.6,
};

/** The 15-second cuts: the ask, then the check, whose line stays up for the verdict. */
const SHORT_CUT: Cut = {
  fileName: "promo-video.mp4",
  totalSeconds: 15,
  upright: false,
  scale: 1,
  lines: [
    { id: "ask", words: "You tell a shop:", from: 0, to: 4.2, wordCount: 8 },
    {
      id: "check",
      words: "Opt-Out Receipts checks if it listened.",
      from: 4.2,
      to: 10,
      wordCount: 9,
    },
  ],
  closeAt: 10,
  questionAt: 4.2,
  bladeAt: 6,
  checkingAt: undefined,
  verdictAt: 7.2,
  noteAt: undefined,
};
const UPRIGHT_CUT: Cut = {
  ...SHORT_CUT,
  fileName: "promo-short.mp4",
  upright: true,
  scale: 1.5,
};

/** The music: D major, its parts on the cut's moments; B minor until the blade. */
function musicPlanOf(cut: Cut): MusicPlan {
  return {
    totalSeconds: cut.totalSeconds,
    problemSeconds: 0,
    fixSeconds: Math.ceil((cut.bladeAt + 0.6) / beatSeconds) * beatSeconds,
    closeSeconds: cut.closeAt,
    subtractSeconds: cut.bladeAt,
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

/** A box on the stage, in stage pixels. */
interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Where things sit on a stage, wide or upright. */
interface Layout {
  readonly captionTop: number;
  /** The shop's window, and how wide its page is drawn in it. */
  readonly shop: Box;
  readonly shopPageWidth: number;
  /** Where what you told the shop goes, and its type size. */
  readonly askTop: number;
  readonly askFontSize: number;
  /** The question mark's card, which gives way to the check and then the verdict. */
  readonly question: Box;
  readonly answer: { readonly left: number; readonly width: number; readonly middle: number };
  readonly noteTop: number;
}

const WIDE_LAYOUT: Layout = {
  captionTop: 52,
  shop: { left: 190, top: 146, width: 900, height: 470 },
  shopPageWidth: 900,
  askTop: 252,
  askFontSize: 50,
  question: { left: 555, top: 390, width: 170, height: 170 },
  answer: { left: 210, width: 860, middle: 475 },
  noteTop: 640,
};
const UPRIGHT_LAYOUT: Layout = {
  captionTop: 170,
  shop: { left: 30, top: 340, width: 660, height: 600 },
  shopPageWidth: 1000,
  askTop: 490,
  askFontSize: 48,
  question: { left: 265, top: 660, width: 190, height: 190 },
  answer: { left: 45, width: 630, middle: 755 },
  noteTop: 990,
};

/** A line of the extension's own page, on a card centred on the same height as the question. */
function answerHtml(layout: Layout, id: string, picture: Buffer): string {
  const { left, width, middle } = layout.answer;
  return `<div class="at window pop" id="${id}" style="left:${left}px;top:${middle - 100}px;width:${width}px;height:200px;background:none;box-shadow:none;overflow:visible;display:flex;align-items:center">
    <img src="${dataAddressOf(picture, "image/png")}" alt="" class="answer"></div>`;
}

/** The stage of a cut: the shop all the way through, and what is said and found over it. */
function stageHtmlOf(cut: Cut, layout: Layout): string {
  const stage = cut.upright ? uprightStageSize : stageSize;
  const box = ({ left, top, width, height }: Box): string =>
    `left:${left}px;top:${top}px;width:${width}px;height:${height}px`;
  const captions = cut.lines
    .map(
      ({ id, words }) =>
        `<div class="at centered caption" id="line-${id}" style="top:${layout.captionTop}px;opacity:0">${words}</div>`,
    )
    .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
  ${familyFontFaceCss(REPOSITORY_ROOT)}
  ${familyStageCss(stage.width, stage.height)}
  .quiet { position: absolute; left: 0; right: 0; bottom: 0; top: ${(74 * layout.shopPageWidth) / 1060}px; background: rgba(245, 241, 232, .62); }
  .tell { display: inline-block; padding: 18px 36px; border-radius: 999px; background: ${ACCENT_COLOR}; color: #fff; font-size: ${layout.askFontSize}px; font-weight: 800; box-shadow: 0 16px 40px rgba(40, 36, 28, .3); white-space: nowrap; }
  .ask { display: grid; place-items: center; border-radius: 28px; background: #fff; border: 5px solid ${IGNORED_COLOR}; color: ${IGNORED_COLOR}; font-size: 120px; font-weight: 800; }
  .answer { display: block; width: 100%; border-radius: 18px; box-shadow: 0 0 0 2px rgba(31, 36, 48, .12), 0 24px 60px rgba(40, 36, 28, .34); }
</style></head><body>
  ${cornerIconHtml(BRAND)}

  <div class="scene" id="story">
    ${captions}
    <div class="at window" style="${box(layout.shop)}">
      <img src="${dataAddressOf(shots.shop, "image/png")}" alt="" style="display:block;width:${layout.shopPageWidth}px;max-width:none">
      <div class="quiet"></div>
    </div>
    <div class="at centered pop" id="tell" style="top:${layout.askTop}px"><span class="tell">Don’t sell my data.</span></div>
    <div class="at pop" id="question" style="${box(layout.question)}"><div class="at ask" id="question-card" style="left:0;top:0;width:100%;height:100%">?</div></div>
    ${subtractStrokeHtml("question-stroke", BRAND, layout.question)}
    ${cut.checkingAt === undefined ? "" : `<div class="at" id="checking-time" style="inset:0;opacity:0">${answerHtml(layout, "checking", shots.checking)}</div>`}
    ${answerHtml(layout, "verdict", shots.receiptLine)}
    ${cut.noteAt === undefined ? "" : `<div class="at centered sub pop" id="note" style="top:${layout.noteTop}px;color:#1f2430">It saves the site and the date.</div>`}
  </div>

  ${endCardHtml(BRAND, cut.upright)}

  <div class="at" style="left:0;right:0;bottom:0;height:10px;background:${ACCENT_COLOR};z-index:20"></div>
</body></html>`;
}

/** Fails a line that goes before a first-time viewer has read it. */
function requireReadingTime(cut: Cut): void {
  for (const { words, from, to, wordCount } of cut.lines) {
    if (to - from < readingSeconds(wordCount) - 1e-6) {
      throw new Error(`${cut.fileName}: "${words}" needs ${readingSeconds(wordCount)} s to read`);
    }
  }
}

/** Every animation of a cut: one thing arrives at a time, then it rests. */
function animationsOf(cut: Cut): StageAnimation[] {
  const { totalSeconds } = cut;
  const animations: StageAnimation[] = [
    cornerIconShown(cut.closeAt),
    shownPlainly("#story", 0, cut.closeAt, totalSeconds),
    ...cut.lines.map(({ id, from, to }) => shownPlainly(`#line-${id}`, from, to, totalSeconds)),
    poppedIn("#tell", 0.6, "translateY(40px) scale(.94)"),
    cut.questionAt === cut.lines[1]?.from
      ? shownPlainly("#question", cut.questionAt, totalSeconds, totalSeconds)
      : slammedIn("#question", cut.questionAt),
    ...subtractAnimations("question-stroke", cut.bladeAt, ["#question-card"]),
    poppedIn("#verdict", cut.verdictAt),
    shownPlainly("#close", cut.closeAt, totalSeconds, totalSeconds),
    ...endCardAnimations(cut.closeAt, true),
  ];
  if (cut.checkingAt !== undefined) {
    animations.push(shownPlainly("#checking-time", cut.checkingAt, cut.verdictAt, totalSeconds));
    animations.push(poppedIn("#checking", cut.checkingAt));
  }
  if (cut.noteAt !== undefined) animations.push(poppedIn("#note", cut.noteAt));
  return animations;
}

/** Save a still of every step of a cut. */
async function saveStills(cut: Cut, filming: Filming, stillsFolder: string): Promise<void> {
  mkdirSync(stillsFolder, { recursive: true });
  const moments = [
    0.2,
    ...cut.lines.map(({ to }) => to - 0.2),
    cut.bladeAt + 0.2,
    cut.bladeAt + 0.5,
    cut.verdictAt - 0.2,
    cut.verdictAt + 0.6,
    lastMomentOf(cut),
  ].sort((first, second) => first - second);
  const pictures = await stills(filming, moments);
  pictures.forEach((picture, index) => {
    const second = (moments[index] ?? 0).toFixed(1).padStart(4, "0");
    writeFileSync(join(stillsFolder, `${cut.fileName}-${second}.png`), picture);
  });
}

/** A moment near a cut's end, when its end card has landed. */
function lastMomentOf(cut: Cut): number {
  return cut.totalSeconds - 0.5;
}

for (const cut of [TRAILER_CUT, SHORT_CUT, UPRIGHT_CUT]) {
  requireReadingTime(cut);
  const filming: Filming = {
    stageHtml: stageHtmlOf(cut, cut.upright ? UPRIGHT_LAYOUT : WIDE_LAYOUT),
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
