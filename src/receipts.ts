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
import { evidenceList, shortDate, verdictPill, verdictReason } from "./page/verdict-view.ts";
import { loadSites, SITES_KEY, saveSites } from "./storage.ts";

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

let sites: SitesStore = {};
let filter: Verdict | "all" = "all";
const picked = new Set<string>();
let deleteArmed = false;

/** The summary line, such as "42 sites checked: 30 listened, 5 didn't." */
function summaryText(store: SitesStore): string {
  const counts = countByVerdict(store);
  const total = Object.keys(store).length;
  if (total === 0) return "Nothing yet.";
  const parts = [`${counts.listened} listened`, `${counts["didnt-listen"]} didn’t`];
  if (counts["you-chose"] > 0) parts.push(`${counts["you-chose"]} have your own choice`);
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
function siteItem(record: SiteRecord, open: boolean): HTMLLIElement {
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
    makeElement("p", { text: verdictReason(record.verdict, record.findings) }),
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
  details.open = open;
  const remove = makeElement("button", {
    className: "link-button",
    text: "Delete",
    attributes: { type: "button", "aria-label": `Delete ${record.site}` },
    onClick: () => void deleteSite(record.site),
  });
  return makeElement("li", { className: "site", attributes: { id: `site-${record.site}` } }, [
    top,
    makeElement("p", { className: "site-meta", text: metaText(record) }),
    details,
    remove,
  ]);
}

/** Enable the complaint button when a site is picked, and say how many. */
function updateBar(): void {
  const count = [...picked].filter((site) => sites[site]?.verdict === "didnt-listen").length;
  draftButton.disabled = count === 0;
  draftButton.textContent = count === 0 ? "Draft a complaint" : `Draft a complaint (${count})`;
}

/** Draw the list for the filter and the search. */
function render(openSite?: string): void {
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
  list.replaceChildren(...shown.map((record) => siteItem(record, record.site === openSite)));
  noMatch.hidden = shown.length > 0 || all.length === 0;
  updateBar();
}

/** Delete one site and its receipts. */
async function deleteSite(site: string): Promise<void> {
  const { [site]: _removed, ...rest } = sites;
  sites = rest;
  picked.delete(site);
  await saveSites(sites);
  barStatus.textContent = `Deleted ${site}.`;
  render();
}

for (const button of document.querySelectorAll<HTMLButtonElement>(".filters button")) {
  button.addEventListener("click", () => {
    filter = (button.dataset.filter ?? "all") as Verdict | "all";
    for (const other of document.querySelectorAll<HTMLButtonElement>(".filters button")) {
      other.setAttribute("aria-pressed", String(other === button));
    }
    render();
  });
}
search.addEventListener("input", () => render());

draftButton.addEventListener("click", () => {
  const chosen = [...picked].filter((site) => sites[site]?.verdict === "didnt-listen");
  location.href = `complaint.html?sites=${encodeURIComponent(chosen.join(","))}`;
});

exportButton.addEventListener("click", () => {
  const now = Date.now();
  downloadText(receiptsFileName(now), receiptsFile(sitesNewestFirst(sites), now));
});

printButton.addEventListener("click", () => {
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
  sites = {};
  picked.clear();
  void saveSites(sites).then(() => {
    barStatus.textContent = "All receipts deleted.";
    render();
  });
});
deleteAllButton.addEventListener("blur", () => {
  deleteArmed = false;
  deleteAllButton.textContent = "Delete all";
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && SITES_KEY in changes) {
    void loadSites().then((stored) => {
      sites = stored;
      render();
    });
  }
});

void loadSites().then((stored) => {
  sites = stored;
  const openSite = decodeURIComponent(location.hash.slice(1));
  if (sites[openSite]?.verdict === "didnt-listen") picked.add(openSite);
  render(openSite || undefined);
  if (openSite) document.getElementById(`site-${openSite}`)?.scrollIntoView({ block: "center" });
});
