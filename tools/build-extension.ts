/**
 * Build the extension into `dist/`, the folder Chrome loads unpacked and the end-to-end test runs:
 *
 * - `manifest.json`, copied from `src/`;
 * - the service worker, the page-world scripts and the content script, each bundled into one classic
 *   script (a registered content script cannot import);
 * - the pages' scripts, bundled as modules that share their common code, so it is packed once;
 * - the pages and their `page-style.css`, copied without comments and indentation;
 * - `icons/`, the PNGs the manifest names (`tools/make-icons.ts` draws them).
 *
 * Run: `node tools/build-extension.ts` (or `npm run build`).
 */
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { rolldown } from "rolldown";

/** The repository's root, one folder above this tool. */
const REPOSITORY_ROOT = join(import.meta.dirname, "..");

/** Where the extension's source is. */
const SOURCE_FOLDER = join(REPOSITORY_ROOT, "src");

/** Where the built extension goes; it is rebuilt whole each time. */
export const BUILT_EXTENSION_FOLDER = join(REPOSITORY_ROOT, "dist");

/** The scripts bundled each into one classic script, by entry. */
const CLASSIC_ENTRIES = [
  "background",
  "page-send-and-check",
  "page-check",
  "page-signal-in-frames",
  "content-script",
] as const;

/** The pages' scripts, bundled together as modules. */
const PAGE_ENTRIES = ["popup", "receipts", "complaint", "options"] as const;

/** The pages and their style sheet, copied without comments and indentation. */
const PAGE_FILES = [
  "popup.html",
  "options.html",
  "receipts.html",
  "complaint.html",
  "welcome.html",
  "privacy.html",
  "page-style.css",
] as const;

/** A page or style sheet without its comments and indentation. Nothing here has a `<pre>`. */
function withoutLayout(text: string): string {
  return text.replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\//g, "").replace(/\n\s+/g, "\n");
}

/** Bundle one entry of `src/` into one classic script in `dist/`. */
async function bundleScript(entryName: string): Promise<void> {
  const bundle = await rolldown({ input: join(SOURCE_FOLDER, `${entryName}.ts`) });
  try {
    await bundle.write({
      file: join(BUILT_EXTENSION_FOLDER, `${entryName}.js`),
      format: "iife",
      minify: true,
    });
  } finally {
    await bundle.close();
  }
}

/** Bundle the pages' scripts into modules in `dist/`, with what they share in modules of its own. */
async function bundlePages(): Promise<void> {
  const bundle = await rolldown({
    input: Object.fromEntries(
      PAGE_ENTRIES.map((entryName) => [entryName, join(SOURCE_FOLDER, `${entryName}.ts`)]),
    ),
  });
  try {
    await bundle.write({
      dir: BUILT_EXTENSION_FOLDER,
      format: "es",
      entryFileNames: "[name].js",
      chunkFileNames: "shared-[name].js",
      minify: true,
    });
  } finally {
    await bundle.close();
  }
}

/** Write `dist/` from `src/`. */
async function main(): Promise<void> {
  rmSync(BUILT_EXTENSION_FOLDER, { recursive: true, force: true });
  mkdirSync(BUILT_EXTENSION_FOLDER, { recursive: true });
  // As it is: its match patterns, such as `http://*/*`, would read as comments.
  copyFileSync(join(SOURCE_FOLDER, "manifest.json"), join(BUILT_EXTENSION_FOLDER, "manifest.json"));
  for (const fileName of PAGE_FILES) {
    const text = readFileSync(join(SOURCE_FOLDER, fileName), "utf8");
    writeFileSync(join(BUILT_EXTENSION_FOLDER, fileName), withoutLayout(text));
  }
  for (const entryName of CLASSIC_ENTRIES) {
    await bundleScript(entryName);
  }
  await bundlePages();
  cpSync(join(SOURCE_FOLDER, "icons"), join(BUILT_EXTENSION_FOLDER, "icons"), {
    recursive: true,
    filter: (sourcePath) => !sourcePath.endsWith(".svg"),
  });
  console.log(`built the extension in ${BUILT_EXTENSION_FOLDER}`);
}

await main();
