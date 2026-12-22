/**
 * The receipts page: every kept site, newest first, with filters and a search box. A site that
 * didn't listen can be picked for a complaint; each opens to its evidence. The page also downloads,
 * prints and deletes the receipts.
 */
import { receiptsFile, receiptsFileName } from "./core/export.ts";
import {
  countByVerdict,
  type SiteRecord,
  type SitesStore,
  sitesNewestFirst,
} from "./core/receipts.ts";
import type { Verdict } from "./core/types.ts";
import { makeElement, requiredElement } from "./page/dom.ts";
import { downloadText } from "./page/download.ts";
import { evidenceList, shortDate, verdictPill } from "./page/verdict-view.ts";
import { forgetSites, loadSites, SITE_KEY_PREFIX, saveSite } from "./storage.ts";

const summary = requiredElement("summary");
const list = requiredElement<HTMLUListElement>("sites");
const hasSites = requiredElement("has-sites");
const empty = requiredElement("empty");
const noMatch = requiredElement("no-match");
const search = requiredElement<HTMLInputElement>("search");
const draftButton = requiredElement<HTMLButtonElement>("draft");
const exportButton = requiredElement<HTMLButtonElement>("export");
const printButton = requiredElement<HTMLButtonElement>("print");
const deleteAllButton = requiredElement<HTMLButtonElement>("delete-all");
const barStatus = requiredElement("bar-status");
const showMore = requiredElement<HTMLButtonElement>("show-more");
const undoButton = requiredElement<HTMLButtonElement>("undo");

/** How many sites are drawn at first, so a long list opens and filters at once. */
const SITES_AT_A_TIME = 100;

let sites: SitesStore = new Map();
let filter: Verdict | "all" = "all";
const picked = new Set<string>();
let deleteArmed = false;
/** How many of the matching sites are drawn; "Show more" adds as many again. */
let drawnSites = SITES_AT_A_TIME;
/** The sites whose evidence is open, so drawing the list again keeps them open. */
const opened = new Set<string>();
/** The sites last deleted, for Undo. */
let lastDeleted: readonly SiteRecord[] = [];

/** The summary line, such as "42 sites checked: 30 listened, 5 didn't." */
function summaryText(store: SitesStore): string {
  const counts = countByVerdict(store);
  const total = store.size;
  if (total === 0) return "Nothing yet.";
  const parts = [`${counts.listened} listened`, `${counts["didnt-listen"]} didn’t`];
  if (counts["you-chose"] > 0) {
    parts.push(
      counts["you-chose"] === 1
        ? "1 has your own choice"
        : `${counts["you-chose"]} have your own choice`,
    );
  }
  return `${total} ${total === 1 ? "site" : "sites"} with a consent record: ${parts.join(", ")}.`;
}

/** The muted line under a site's name. */
function metaText(record: SiteRecord): string {
  const parts = [`Last checked ${shortDate(record.lastChecked)}`];
  if (record.receipts.length > 0) {
    const first = record.receipts[0];
    parts.push(
      `${record.receipts.length} ${record.receipts.length === 1 ? "receipt" : "receipts"}${first ? ` since ${shortDate(first.checkedAt)}` : ""}`,
    );
  }
  if (record.fixedAt !== undefined) parts.push(`listening since ${shortDate(record.fixedAt)}`);
  if (record.declaresSupport) parts.push("says it honors the signal");
  return parts.join(" · ");
}

/** One site's card. */
function siteItem(record: SiteRecord): HTMLLIElement {
  const top = makeElement("div", { className: "site-top" });
  if (record.verdict === "didnt-listen") {
    const box = makeElement("input", {
      attributes: { type: "checkbox", "aria-label": `Pick ${record.site} for a complaint` },
    });
    box.checked = picked.has(record.site);
    box.addEventListener("change", () => {
      if (box.checked) picked.add(record.site);
      else picked.delete(record.site);
      updateBar();
    });
    top.append(box);
  }
  top.append(
    makeElement("h2", { className: "site-name", text: record.site }),
    verdictPill(record.verdict),
  );
  const latest = record.receipts.at(-1);
  const details = makeElement("details", {}, [
    makeElement("summary", { text: "Evidence" }),
    evidenceList(record.findings),
  ]);
  if (latest && record.verdict !== "didnt-listen") {
    details.append(
      makeElement("p", {
        className: "muted",
        text: `It last didn’t record your opt-out on ${shortDate(latest.checkedAt)}.`,
      }),
    );
  }
  details.open = opened.has(record.site);
  details.addEventListener("toggle", () => {
    if (details.open) opened.add(record.site);
    else opened.delete(record.site);
  });
  const remove = makeElement("button", {
    className: "link-button",
    text: "Delete",
    attributes: { type: "button", "aria-label": `Delete ${record.site}` },
    onClick: () => void deleteSites([record], `Deleted ${record.site}.`),
  });
  return makeElement("li", { className: "site", attributes: { id: `site-${record.site}` } }, [
    top,
    makeElement("p", { className: "site-meta", text: metaText(record) }),
    details,
    remove,
  ]);
}

/** The picked sites that didn't listen. */
function pickedSites(): string[] {
  return [...picked].filter((site) => sites.get(site)?.verdict === "didnt-listen");
}

/** Enable the complaint button when a site is picked, and say how many. */
function updateBar(): void {
  const count = pickedSites().length;
  draftButton.disabled = count === 0;
  draftButton.textContent = count === 0 ? "Draft a complaint" : `Draft a complaint (${count})`;
}

/** Draw the list for the filter and the search. */
function render(): void {
  summary.textContent = summaryText(sites);
  const all = sitesNewestFirst(sites);
  hasSites.hidden = all.length === 0;
  empty.hidden = all.length > 0;
  exportButton.disabled = all.length === 0;
  printButton.disabled = all.length === 0;
  deleteAllButton.disabled = all.length === 0;
  const query = search.value.trim().toLowerCase();
  const shown = all.filter(
    (record) =>
      (filter === "all" || record.verdict === filter) &&
      (query === "" || record.site.includes(query)),
  );
  list.replaceChildren(...shown.slice(0, drawnSites).map(siteItem));
  showMore.hidden = shown.length <= drawnSites;
  showMore.textContent = `Show more (${shown.length - drawnSites} left)`;
  noMatch.hidden = shown.length > 0 || all.length === 0;
  updateBar();
}

/** Delete sites and their receipts, and offer to undo it. */
async function deleteSites(records: readonly SiteRecord[], message: string): Promise<void> {
  lastDeleted = records;
  await forgetSites(records.map((record) => record.site));
  barStatus.textContent = message;
  undoButton.hidden = false;
  // The button that was pressed is gone with its site.
  undoButton.focus();
}

undoButton.addEventListener("click", () => {
  void saveSite(...lastDeleted).then(() => {
    barStatus.textContent = lastDeleted.length === 1 ? `Kept ${lastDeleted[0]?.site}.` : "Undone.";
    lastDeleted = [];
    undoButton.hidden = true;
    search.focus();
  });
});

for (const button of document.querySelectorAll<HTMLButtonElement>(".filters button")) {
  button.addEventListener("click", () => {
    drawnSites = SITES_AT_A_TIME;
    filter = (button.dataset.filter ?? "all") as Verdict | "all";
    for (const other of document.querySelectorAll<HTMLButtonElement>(".filters button")) {
      other.setAttribute("aria-pressed", String(other === button));
    }
    render();
  });
}
search.addEventListener("input", () => {
  drawnSites = SITES_AT_A_TIME;
  render();
});
showMore.addEventListener("click", () => {
  const firstNew = drawnSites;
  drawnSites += SITES_AT_A_TIME;
  render();
  list.children[firstNew]?.querySelector<HTMLElement>("input, summary")?.focus();
});

draftButton.addEventListener("click", () => {
  location.href = `complaint.html?sites=${encodeURIComponent(pickedSites().join(","))}`;
});

exportButton.addEventListener("click", () => {
  const now = Date.now();
  downloadText(receiptsFileName(now), receiptsFile(sitesNewestFirst(sites), now));
});

printButton.addEventListener("click", () => {
  drawnSites = Number.POSITIVE_INFINITY;
  render();
  for (const details of list.querySelectorAll("details")) details.open = true;
  window.print();
});

deleteAllButton.addEventListener("click", () => {
  if (!deleteArmed) {
    deleteArmed = true;
    deleteAllButton.textContent = "Delete everything? Click again";
    barStatus.textContent = "";
    return;
  }
  deleteArmed = false;
  deleteAllButton.textContent = "Delete all";
  void deleteSites([...sites.values()], "All receipts deleted.");
});
deleteAllButton.addEventListener("blur", () => {
  deleteArmed = false;
  deleteAllButton.textContent = "Delete all";
});

/** Read the kept sites and draw them. */
async function load(): Promise<void> {
  sites = await loadSites();
  // Drawing the list replaces its controls, so the one in use is found again afterwards.
  const controls = "input, summary, button";
  const focused = document.activeElement;
  const item = focused?.closest("#sites > li");
  const position = item && focused ? [...item.querySelectorAll(controls)].indexOf(focused) : -1;
  render();
  if (item && position >= 0) {
    document.getElementById(item.id)?.querySelectorAll<HTMLElement>(controls)[position]?.focus();
  }
}

// Other tabs write receipts while this page is open; a burst of them is drawn once.
let reload: ReturnType<typeof setTimeout> | undefined;
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (!Object.keys(changes).some((key) => key.startsWith(SITE_KEY_PREFIX))) return;
  clearTimeout(reload);
  reload = setTimeout(() => void load(), 50);
});

const openSite = decodeURIComponent(location.hash.slice(1));
if (openSite) {
  opened.add(openSite);
  picked.add(openSite);
}
void load().then(() => {
  if (openSite) document.getElementById(`site-${openSite}`)?.scrollIntoView({ block: "center" });
});
