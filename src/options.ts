/**
 * The settings page: whether to send the signal, the paused sites, the badge, how long sites are
 * kept, and a button that deletes every receipt. Each change saves at once.
 */
import { siteFromHostname } from "./core/receipts.ts";
import { isSiteName, KEEP_DAYS_CHOICES, type KeepDays, type Settings } from "./core/settings.ts";
import { makeElement, requiredElement } from "./page/dom.ts";
import { loadSettings, saveSettings, saveSites } from "./storage.ts";

const sendSignal = requiredElement<HTMLInputElement>("send-signal");
const showBadge = requiredElement<HTMLInputElement>("show-badge");
const keepDays = requiredElement<HTMLSelectElement>("keep-days");
const pausedList = requiredElement<HTMLUListElement>("paused");
const noPaused = requiredElement("no-paused");
const addPaused = requiredElement<HTMLInputElement>("add-paused");
const addPausedButton = requiredElement<HTMLButtonElement>("add-paused-button");
const deleteAll = requiredElement<HTMLButtonElement>("delete-all");
const saved = requiredElement("saved");

let settings: Settings;
let deleteArmed = false;

/** Save a change and say so. */
async function save(change: Partial<Settings>, message = "Saved."): Promise<void> {
  settings = { ...settings, ...change };
  await saveSettings(settings);
  saved.textContent = message;
  renderPaused();
}

/** The list of paused sites, each with a Resume button. */
function renderPaused(): void {
  noPaused.hidden = settings.pausedSites.length > 0;
  pausedList.replaceChildren(
    ...settings.pausedSites.map((site) =>
      makeElement("li", { className: "site site-top" }, [
        makeElement("strong", { className: "site-name", text: site }),
        makeElement("button", {
          className: "button",
          text: "Resume",
          attributes: { type: "button", "aria-label": `Resume on ${site}` },
          onClick: () =>
            void save(
              { pausedSites: settings.pausedSites.filter((item) => item !== site) },
              `Resumed on ${site}.`,
            ),
        }),
      ]),
    ),
  );
}

/** The site typed in the box, as a site name, if it is one. */
function typedSite(): string | undefined {
  let value = addPaused.value.trim().toLowerCase();
  try {
    if (value.includes("/"))
      value = new URL(value.includes("://") ? value : `https://${value}`).hostname;
  } catch {
    return undefined;
  }
  const site = siteFromHostname(value);
  return isSiteName(site) ? site : undefined;
}

sendSignal.addEventListener("change", () => void save({ sendSignal: sendSignal.checked }));
showBadge.addEventListener("change", () => void save({ showBadge: showBadge.checked }));
keepDays.addEventListener("change", () => {
  const days = KEEP_DAYS_CHOICES.find((choice) => String(choice) === keepDays.value) as KeepDays;
  void save({ keepDays: days });
});
const addSite = (): void => {
  const site = typedSite();
  if (site === undefined) {
    saved.textContent = "That doesn’t look like a site. Try something like example.com.";
    return;
  }
  addPaused.value = "";
  if (!settings.pausedSites.includes(site)) {
    void save({ pausedSites: [...settings.pausedSites, site] }, `Paused on ${site}.`);
  }
};
addPausedButton.addEventListener("click", addSite);
addPaused.addEventListener("keydown", (event) => {
  if (event.key === "Enter") addSite();
});
deleteAll.addEventListener("click", () => {
  if (!deleteArmed) {
    deleteArmed = true;
    deleteAll.textContent = "Delete everything? Click again";
    return;
  }
  deleteArmed = false;
  deleteAll.textContent = "Delete all receipts";
  void saveSites({}).then(() => {
    saved.textContent = "All receipts deleted.";
  });
});
deleteAll.addEventListener("blur", () => {
  deleteArmed = false;
  deleteAll.textContent = "Delete all receipts";
});

void loadSettings().then((stored) => {
  settings = stored;
  sendSignal.checked = settings.sendSignal;
  showBadge.checked = settings.showBadge;
  keepDays.value = String(settings.keepDays);
  renderPaused();
});
