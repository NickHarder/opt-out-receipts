/**
 * Build the extension into `dist/`, the folder Chrome loads unpacked and the end-to-end test runs:
 *
 * - `manifest.json`, copied from `src/`;
 * - the service worker, the two page-world scripts, the content script and each page's script,
 *   each bundled into one classic script (a registered content script cannot import);
 * - the pages and their `page-style.css`, copied;
 * - `icons/`, the PNGs the manifest names (`tools/make-icons.ts` draws them).
 *
 * Run: `node tools/build-extension.ts` (or `npm run build`).
 */
import { copyFileSync, cpSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

import { rolldown } from "rolldown";

/** The repository's root, one folder above this tool. */
const REPOSITORY_ROOT = join(import.meta.dirname, "..");

/** Where the extension's source is. */
const SOURCE_FOLDER = join(REPOSITORY_ROOT, "src");

/** Where the built extension goes; it is rebuilt whole each time. */
export const BUILT_EXTENSION_FOLDER = join(REPOSITORY_ROOT, "dist");

/** The scripts to bundle, by entry. */
const SCRIPT_ENTRIES = [
  "background",
  "page-send-and-check",
  "page-check",
  "content-script",
  "popup",
  "receipts",
  "complaint",
  "options",
] as const;

/** The files copied as they are. */
const COPIED_FILES = [
  "manifest.json",
  "popup.html",
  "options.html",
  "receipts.html",
  "complaint.html",
  "welcome.html",
  "privacy.html",
  "page-style.css",
] as const;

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

/** Write `dist/` from `src/`. */
async function main(): Promise<void> {
  rmSync(BUILT_EXTENSION_FOLDER, { recursive: true, force: true });
  mkdirSync(BUILT_EXTENSION_FOLDER, { recursive: true });
  for (const fileName of COPIED_FILES) {
    copyFileSync(join(SOURCE_FOLDER, fileName), join(BUILT_EXTENSION_FOLDER, fileName));
  }
  for (const entryName of SCRIPT_ENTRIES) {
    await bundleScript(entryName);
  }
  cpSync(join(SOURCE_FOLDER, "icons"), join(BUILT_EXTENSION_FOLDER, "icons"), {
    recursive: true,
    filter: (sourcePath) => !sourcePath.endsWith(".svg"),
  });
  console.log(`built the extension in ${BUILT_EXTENSION_FOLDER}`);
}

await main();
