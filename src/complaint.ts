/**
 * The complaint page: the person's state, the sites with receipts (those picked on the receipts
 * page are ticked), and a draft they can edit. "Copy and open the form" copies the subject and
 * draft and opens the regulator's complaint page. Nothing is sent by the extension.
 */
import {
  complaintSubject,
  draftComplaint,
  FIND_YOUR_ATTORNEY_GENERAL,
  REGULATORS,
  regulatorFor,
} from "./core/complaint.ts";
import { receiptsFileName, receiptsText } from "./core/export.ts";
import { type SiteRecord, type SitesStore, sitesNewestFirst } from "./core/receipts.ts";
import { makeElement, requiredElement } from "./page/dom.ts";
import { downloadText } from "./page/download.ts";
import { shortDate } from "./page/verdict-view.ts";
import { changeSettings, loadSettings, loadSites } from "./storage.ts";

/** The value of the "another state" choice. */
const OTHER_STATE = "other";

const stateSelect = requiredElement<HTMLSelectElement>("state");
const stateNote = requiredElement("state-note");
const siteChoices = requiredElement("site-choices");
const noSites = requiredElement("no-sites");
const subject = requiredElement<HTMLInputElement>("subject");
const body = requiredElement<HTMLTextAreaElement>("body");
const copyOpen = requiredElement<HTMLButtonElement>("copy-open");
const download = requiredElement<HTMLButtonElement>("download");
const restart = requiredElement<HTMLButtonElement>("restart");
const status = requiredElement("status");

let sites: SitesStore = new Map();
const picked = new Set<string>();
let edited = false;

/** The picked sites, newest first. */
function pickedSites(): SiteRecord[] {
  return sitesNewestFirst(sites).filter((record) => picked.has(record.site));
}

/** Say what the chosen state means: who takes the complaint, or where to look. */
function showStateNote(): void {
  stateNote.replaceChildren();
  const regulator = regulatorFor(stateSelect.value);
  if (regulator) {
    stateNote.append(
      `The complaint goes to ${regulator.name}.${regulator.tip ? ` ${regulator.tip}` : ""}`,
    );
  } else if (stateSelect.value === OTHER_STATE) {
    stateNote.append(
      "Your state may not require sites to honor the signal yet. You can still ",
      makeElement("a", {
        text: "find your attorney general",
        attributes: { href: FIND_YOUR_ATTORNEY_GENERAL, target: "_blank", rel: "noopener" },
      }),
      " and send the draft there.",
    );
  } else {
    stateNote.append("Pick your state to see who takes the complaint.");
  }
}

/** Write the draft again, unless the person has edited it. */
function redraft(force = false): void {
  const chosen = pickedSites();
  copyOpen.disabled = chosen.length === 0 || stateSelect.value === "";
  download.disabled = chosen.length === 0;
  if (edited && !force) {
    status.textContent = "Your edits are kept. To bring in this change, start the draft over.";
    return;
  }
  subject.value = chosen.length > 0 ? complaintSubject(chosen) : "";
  body.value = chosen.length > 0 ? draftComplaint(regulatorFor(stateSelect.value), chosen) : "";
  edited = false;
}

/** The ticks, one per site with a receipt. */
function renderSiteChoices(): void {
  const withReceipts = sitesNewestFirst(sites).filter(
    (record) => record.verdict === "didnt-listen",
  );
  noSites.hidden = withReceipts.length > 0;
  siteChoices.replaceChildren(
    ...withReceipts.map((record) => {
      const box = makeElement("input", { attributes: { type: "checkbox", value: record.site } });
      box.checked = picked.has(record.site);
      box.addEventListener("change", () => {
        if (box.checked) picked.add(record.site);
        else picked.delete(record.site);
        redraft();
      });
      const latest = record.receipts.at(-1);
      return makeElement("label", { className: "choice" }, [
        box,
        makeElement("span", {}, [
          makeElement("strong", { text: record.site }),
          makeElement("span", {
            className: "muted",
            text: latest
              ? ` · last ${shortDate(latest.checkedAt)}, ${record.receipts.length} ${record.receipts.length === 1 ? "receipt" : "receipts"}`
              : "",
          }),
        ]),
      ]);
    }),
  );
}

stateSelect.append(
  ...REGULATORS.map((regulator) =>
    makeElement("option", { text: regulator.stateName, attributes: { value: regulator.state } }),
  ),
  makeElement("option", { text: "Another state", attributes: { value: OTHER_STATE } }),
);

stateSelect.addEventListener("change", () => {
  showStateNote();
  redraft();
  if (stateSelect.value !== OTHER_STATE) {
    void changeSettings(() => ({ state: stateSelect.value }));
  }
});
body.addEventListener("input", () => {
  edited = true;
});
subject.addEventListener("input", () => {
  edited = true;
});
restart.addEventListener("click", () => {
  redraft(true);
  status.textContent = "Draft written again.";
});
download.addEventListener("click", () => {
  const now = Date.now();
  downloadText(receiptsFileName(now, "txt"), receiptsText(pickedSites(), now), "text/plain");
});
copyOpen.addEventListener("click", () => {
  const regulator = regulatorFor(stateSelect.value);
  void navigator.clipboard
    .writeText(`${subject.value}\n\n${body.value}`)
    .then(
      () => "Copied. Paste it into the complaint form.",
      () => "Couldn’t copy. Select the draft and copy it yourself.",
    )
    .then((message) => {
      status.textContent = message;
      window.open(regulator?.address ?? FIND_YOUR_ATTORNEY_GENERAL, "_blank", "noopener");
    });
});

void Promise.all([loadSites(), loadSettings()]).then(([stored, settings]) => {
  sites = stored;
  const fromReceipts = new URLSearchParams(location.search).get("sites") ?? "";
  for (const site of fromReceipts.split(",")) {
    if (sites.get(site)?.verdict === "didnt-listen") picked.add(site);
  }
  if (picked.size === 0) {
    for (const record of sites.values()) {
      if (record.verdict === "didnt-listen") picked.add(record.site);
    }
  }
  stateSelect.value = settings.state;
  showStateNote();
  renderSiteChoices();
  redraft(true);
});
