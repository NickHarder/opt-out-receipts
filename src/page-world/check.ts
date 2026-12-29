/**
 * The check, run in the page's own world (where the site's consent tools live): at `document_start`
 * it negotiates a private random DOM event channel with the isolated content script, then waits for
 * the page to load and gathers what the consent tools say three and ten seconds later. It reads; it
 * changes nothing on the page.
 *
 * Because the channel name is negotiated before any page script runs and answers stop propagation
 * immediately, page scripts can neither observe the extension nor forge a check on this channel.
 */
import type { ConsentToolAnswers } from "../core/consent-records.ts";
import { openCheckSender } from "./check-channel.ts";

/** Cached JSON serializer so page scripts cannot hijack serialization after `document_start`. */
const stringifyJson = JSON.stringify;

/** When the checks run, in milliseconds after the page loaded. The last one is final. */
export const CHECK_DELAYS_MILLISECONDS = [3_000, 10_000] as const;

/** How long to wait for a page that never finishes loading before checking it anyway. */
export const LONGEST_LOAD_MILLISECONDS = 15_000;

/** How long a consent tool's API gets to answer, in milliseconds. */
const API_TIMEOUT_MILLISECONDS = 1_000;

/** What the event carries, as JSON. */
export interface AnswersMessage {
  readonly answers: ConsentToolAnswers;
  /** Whether this page was told about the opt-out, by the extension or by the browser. */
  readonly signalOn: boolean;
  /** Whether the browser sends the signal itself. */
  readonly browserSendsSignal: boolean;
  readonly final: boolean;
}

/** The page's window, with the consent tools' globals it may have. */
type PageWindow = Window & {
  __gpp?: unknown;
  __uspapi?: unknown;
  OnetrustActiveGroups?: unknown;
  Cookiebot?: unknown;
  Shopify?: unknown;
};

/**
 * Call a consent tool's callback API, with a time limit; undefined if there is none, it fails or it
 * never answers. The callback goes after `argumentsBefore`, where each API expects it.
 */
function callConsentApi(api: unknown, ...argumentsBefore: unknown[]): Promise<unknown> {
  if (typeof api !== "function") return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(undefined), API_TIMEOUT_MILLISECONDS);
    const answer = (data: unknown, success?: unknown): void => {
      clearTimeout(timer);
      resolve(success === false ? undefined : data);
    };
    try {
      const returned = (api as (...parameters: unknown[]) => unknown)(...argumentsBefore, answer);
      // GPP 1.0 answers "ping" by returning the value.
      if (typeof returned === "object" && returned !== null) answer(returned);
    } catch {
      answer(undefined);
    }
  });
}

/** Whether a value is an object, so its fields can be read. */
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** What a Shopify store's Customer Privacy API answers about the sale of the visitor's data. */
function askShopify(shopify: unknown): ConsentToolAnswers["shopify"] {
  const api = isObject(shopify) ? shopify.customerPrivacy : undefined;
  if (!isObject(api)) return undefined;
  const ask = (name: string): unknown => {
    const method = api[name];
    try {
      return typeof method === "function" ? method.call(api) : undefined;
    } catch {
      return undefined;
    }
  };
  const visitorConsent = ask("currentVisitorConsent");
  return {
    saleOfDataAllowed: ask("saleOfDataAllowed"),
    saleOfDataRegion: ask("saleOfDataRegion"),
    visitorSaleOfData: isObject(visitorConsent) ? visitorConsent.sale_of_data : undefined,
  };
}

/** Ask the page's consent tools what they have on record: only the fields the readers use. */
export async function gatherAnswers(pageWindow: PageWindow): Promise<ConsentToolAnswers> {
  const [ping, usp] = await Promise.all([
    callConsentApi(pageWindow.__gpp, "ping"),
    callConsentApi(pageWindow.__uspapi, "getUSPData", 1),
  ]);
  const { Cookiebot: cookiebot, OnetrustActiveGroups: activeGroups } = pageWindow;
  const cookiebotConsent = isObject(cookiebot) ? cookiebot.consent : undefined;
  const regulations = isObject(cookiebot) ? cookiebot.regulations : undefined;
  const shopify = askShopify(pageWindow.Shopify);
  return {
    ...(isObject(ping)
      ? {
          gppPing: {
            signalStatus: ping.signalStatus,
            gppString: ping.gppString,
            applicableSections: ping.applicableSections,
            parsedSections: ping.parsedSections,
          },
        }
      : {}),
    ...(isObject(usp) && typeof usp.uspString === "string" ? { uspString: usp.uspString } : {}),
    ...(typeof activeGroups === "string" ? { oneTrustActiveGroups: activeGroups } : {}),
    ...(isObject(cookiebot) && isObject(cookiebotConsent)
      ? {
          cookiebot: {
            hasResponse: cookiebot.hasResponse,
            consent: { marketing: cookiebotConsent.marketing, method: cookiebotConsent.method },
            ...(isObject(regulations)
              ? { regulations: { ccpaApplies: regulations.ccpaApplies } }
              : {}),
          },
        }
      : {}),
    ...(shopify ? { shopify } : {}),
  };
}

/** Whether the browser itself sends the signal: its own `navigator.globalPrivacyControl` is true. */
export function browserSendsSignal(pageWindow: Window): boolean {
  const getter = Object.getOwnPropertyDescriptor(
    (pageWindow as Window & { Navigator: typeof Navigator }).Navigator.prototype,
    "globalPrivacyControl",
  )?.get;
  if (getter === undefined || !Function.prototype.toString.call(getter).includes("[native code]")) {
    return false;
  }
  return getter.call(pageWindow.navigator) === true;
}

/** Hand one message to the content script over the private check channel. */
function dispatch(send: (detail: string) => void, message: AnswersMessage): void {
  let detail: string;
  try {
    detail = stringifyJson(message);
  } catch {
    // An answer that can't be copied, such as one that contains itself, is no answer.
    detail = stringifyJson({ ...message, answers: {} });
  }
  send(detail);
}

/** Run the checks on this page, once it has loaded. Called at document start. */
export function startCheck(pageWindow: PageWindow): void {
  const send = openCheckSender(pageWindow.document);
  // Read now, before any script of the page can change the answer.
  const signalOn =
    (pageWindow.navigator as { globalPrivacyControl?: unknown }).globalPrivacyControl === true;
  const browserSends = browserSendsSignal(pageWindow);
  const message = (answers: ConsentToolAnswers, final: boolean): AnswersMessage => ({
    answers,
    signalOn,
    browserSendsSignal: browserSends,
    final,
  });
  let started = false;
  const run = (): void => {
    if (started) return;
    started = true;
    for (const delay of CHECK_DELAYS_MILLISECONDS) {
      const final = delay === CHECK_DELAYS_MILLISECONDS.at(-1);
      setTimeout(() => {
        void gatherAnswers(pageWindow).then((answers) => dispatch(send, message(answers, final)));
      }, delay);
    }
  };
  const waitForLoad = (): void => {
    if (!signalOn) {
      // With no signal there is nothing the site could have recorded, so nothing is asked.
      setTimeout(() => dispatch(send, message({}, true)), 0);
      return;
    }
    if (pageWindow.document.readyState === "complete") {
      run();
      return;
    }
    pageWindow.addEventListener("load", run, { once: true });
    setTimeout(run, LONGEST_LOAD_MILLISECONDS);
  };
  // A page Chrome loads ahead of time is checked only once the person opens it.
  const pageDocument = pageWindow.document as Document & { prerendering?: boolean };
  if (pageDocument.prerendering) {
    pageDocument.addEventListener("prerenderingchange", waitForLoad, { once: true });
  } else waitForLoad();
}
