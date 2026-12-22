/**
 * The settings page: whether to send the signal, the paused sites, the badge, how long sites are
 * kept, and a button that deletes every receipt. Each change saves at once.
 */
import { isPaused, KEEP_DAYS_CHOICES, type Settings, siteFromTyped } from "./core/settings.ts";
import { makeElement, requiredElement } from "./page/dom.ts";
import { changeSettings, forgetSites, loadSettings, loadSites, SETTINGS_KEY } from "./storage.ts";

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

/** Save a change, on top of what other pages saved since, and say so. */
async function save(
  change: (stored: Settings) => Partial<Settings>,
  message = "Saved.",
): Promise<void> {
  settings = await changeSettings(change);
  saved.textContent = message;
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
          text: "Turn on",
          attributes: { type: "button", "aria-label": `Turn on for ${site}` },
          onClick: () =>
            void save(
              (stored) => ({ pausedSites: stored.pausedSites.filter((item) => item !== site) }),
              `On for ${site}.`,
            ),
        }),
      ]),
    ),
  );
}

sendSignal.addEventListener("change", () => void save(() => ({ sendSignal: sendSignal.checked })));
showBadge.addEventListener("change", () => void save(() => ({ showBadge: showBadge.checked })));
keepDays.addEventListener("change", () => {
  const days = KEEP_DAYS_CHOICES.find((choice) => String(choice) === keepDays.value);
  if (days !== undefined) void save(() => ({ keepDays: days }));
});
const addSite = (): void => {
  const site = siteFromTyped(addPaused.value);
  if (site === undefined) {
    saved.textContent = "That doesn’t look like a site. Try something like example.com.";
    return;
  }
  addPaused.value = "";
  if (isPaused(settings, site)) {
    saved.textContent = `Already off for ${site}.`;
    return;
  }
  void save((stored) => ({ pausedSites: [...stored.pausedSites, site] }), `Off for ${site}.`);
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
  void loadSites()
    .then((sites) => forgetSites([...sites.keys()]))
    .then(() => {
      saved.textContent = "All receipts deleted.";
    });
});
deleteAll.addEventListener("blur", () => {
  deleteArmed = false;
  deleteAll.textContent = "Delete all receipts";
});

/** Show the settings as they are stored. */
async function show(): Promise<void> {
  settings = await loadSettings();
  sendSignal.checked = settings.sendSignal;
  showBadge.checked = settings.showBadge;
  keepDays.value = String(settings.keepDays);
  renderPaused();
}

// The popup can pause a site while this page is open.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && SETTINGS_KEY in changes) void show();
});
void show();
