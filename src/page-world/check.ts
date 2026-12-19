/**
 * The check, run in the page's own world (where the site's consent tools live): it waits for the
 * page to load, then three and ten seconds later gathers the raw consent records and hands them to
 * the extension's content script with a DOM event. It reads; it changes nothing on the page.
 *
 * The page can see and fake this event. That only changes what the extension says about the page
 * itself, and the content script names the site from its own address, never from the event.
 */
import type { PageObservations } from "../core/consent-records.ts";

/** The event the content script listens for. */
export const OBSERVATIONS_EVENT = "opt-out-receipts:observations";

/** When the checks run, in milliseconds after the page loaded. The last one is final. */
export const CHECK_DELAYS_MILLISECONDS = [3_000, 10_000] as const;

/** How long a consent tool's API gets to answer, in milliseconds. */
const API_TIMEOUT_MILLISECONDS = 1_000;

/** What the event carries, as JSON. */
export interface ObservationsMessage {
  readonly observations: PageObservations;
  readonly chromeSendsSignal: boolean;
  readonly final: boolean;
}

/** The page's window, with the consent tools' globals it may have. */
type PageWindow = Window & {
  __gpp?: unknown;
  __uspapi?: unknown;
  OnetrustActiveGroups?: unknown;
  Cookiebot?: unknown;
};

/** A copy of a value with only what JSON keeps, or undefined if it can't be copied. */
function plainCopy(value: unknown): unknown {
  try {
    return JSON.parse(JSON.stringify(value)) as unknown;
  } catch {
    return undefined;
  }
}

/** Call a consent tool's callback API, with a time limit; undefined if it has none or fails. */
function callConsentApi(
  api: unknown,
  command: string,
  extraArguments: unknown[],
): Promise<unknown> {
  if (typeof api !== "function") return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(undefined), API_TIMEOUT_MILLISECONDS);
    const done = (value: unknown): void => {
      clearTimeout(timer);
      resolve(value);
    };
    try {
      const returned = (api as (...parameters: unknown[]) => unknown)(
        command,
        (data: unknown, success?: unknown) => done(success === false ? undefined : data),
        ...extraArguments,
      );
      // GPP 1.0 answers "ping" by returning the value as well.
      if (returned !== undefined && command === "ping") done(returned);
    } catch {
      done(undefined);
    }
  });
}

/** Call the US Privacy API, whose version comes before its callback. */
function callUspApi(api: unknown): Promise<unknown> {
  if (typeof api !== "function") return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(undefined), API_TIMEOUT_MILLISECONDS);
    try {
      (api as (...parameters: unknown[]) => unknown)("getUSPData", 1, (data: unknown) => {
        clearTimeout(timer);
        resolve(data);
      });
    } catch {
      clearTimeout(timer);
      resolve(undefined);
    }
  });
}

/** Gather the raw consent records from the page. */
export async function gatherObservations(pageWindow: PageWindow): Promise<PageObservations> {
  const [gppPing, uspData] = await Promise.all([
    callConsentApi(pageWindow.__gpp, "ping", []),
    callUspApi(pageWindow.__uspapi),
  ]);
  const uspString =
    typeof uspData === "object" && uspData !== null
      ? (uspData as { uspString?: unknown }).uspString
      : undefined;
  const cookiebot = pageWindow.Cookiebot as
    | { hasResponse?: unknown; consent?: { marketing?: unknown; method?: unknown } }
    | undefined;
  let cookies = "";
  try {
    cookies = pageWindow.document.cookie;
  } catch {
    // A sandboxed page has no cookies to read.
  }
  return {
    cookies,
    ...(gppPing === undefined ? {} : { gppPing: plainCopy(gppPing) }),
    ...(typeof uspString === "string" ? { uspString } : {}),
    ...(typeof pageWindow.OnetrustActiveGroups === "string"
      ? { oneTrustActiveGroups: pageWindow.OnetrustActiveGroups }
      : {}),
    ...(typeof cookiebot === "object" && cookiebot !== null
      ? {
          cookiebot: {
            hasResponse: cookiebot.hasResponse === true,
            consent: {
              marketing: cookiebot.consent?.marketing,
              method: cookiebot.consent?.method ?? null,
            },
          },
        }
      : {}),
  };
}

/** Whether Chrome itself sends the signal: its own `navigator.globalPrivacyControl` says true. */
export function chromeSendsSignal(pageWindow: Window): boolean {
  const descriptor = Object.getOwnPropertyDescriptor(
    (pageWindow as Window & { Navigator: typeof Navigator }).Navigator.prototype,
    "globalPrivacyControl",
  );
  const getter = descriptor?.get;
  if (getter === undefined || !Function.prototype.toString.call(getter).includes("[native code]")) {
    return false;
  }
  return getter.call(pageWindow.navigator) === true;
}

/** Run the checks on this page, once it has loaded. */
export function startCheck(pageWindow: PageWindow): void {
  if (pageWindow.top !== pageWindow) return;
  const chromeSends = chromeSendsSignal(pageWindow);
  const run = (): void => {
    CHECK_DELAYS_MILLISECONDS.forEach((delay, index) => {
      setTimeout(() => {
        void gatherObservations(pageWindow).then((observations) => {
          const message: ObservationsMessage = {
            observations,
            chromeSendsSignal: chromeSends,
            final: index === CHECK_DELAYS_MILLISECONDS.length - 1,
          };
          pageWindow.document.dispatchEvent(
            new CustomEvent(OBSERVATIONS_EVENT, { detail: JSON.stringify(message) }),
          );
        });
      }, delay);
    });
  };
  if (pageWindow.document.readyState === "complete") run();
  else pageWindow.addEventListener("load", run, { once: true });
}
