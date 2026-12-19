/**
 * The content script, in the extension's isolated world: it takes the raw consent records the
 * page-world script gathered, reads them (`src/core/consent-records.ts`), looks once for the
 * site's `/.well-known/gpc.json`, and sends the check to the service worker. It never changes
 * the page.
 */
import { readFindings } from "./core/consent-records.ts";
import { siteFromHostname } from "./core/receipts.ts";
import type { PageCheck } from "./core/types.ts";
import { OBSERVATIONS_EVENT, type ObservationsMessage } from "./page-world/check.ts";

/** How long the `gpc.json` request may take, in milliseconds. */
const GPC_JSON_TIMEOUT_MILLISECONDS = 3_000;

/** The message the service worker takes. */
export interface PageCheckMessage {
  readonly type: "page-check";
  readonly check: PageCheck;
}

/** Whether the site declares, in `/.well-known/gpc.json`, that it honors the signal. */
async function siteDeclaresSupport(): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GPC_JSON_TIMEOUT_MILLISECONDS);
  try {
    const response = await fetch("/.well-known/gpc.json", {
      credentials: "omit",
      signal: controller.signal,
    });
    if (!response.ok) return false;
    const body = (await response.json()) as unknown;
    return typeof body === "object" && body !== null && (body as { gpc?: unknown }).gpc === true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** The message from the page, if it has the expected shape. */
function messageFrom(detail: unknown): ObservationsMessage | undefined {
  if (typeof detail !== "string") return undefined;
  try {
    const message = JSON.parse(detail) as Partial<ObservationsMessage>;
    if (
      typeof message.observations !== "object" ||
      message.observations === null ||
      typeof message.observations.cookies !== "string"
    ) {
      return undefined;
    }
    return {
      observations: message.observations,
      chromeSendsSignal: message.chromeSendsSignal === true,
      final: message.final === true,
    };
  } catch {
    return undefined;
  }
}

let declaresSupport: Promise<boolean> | undefined;

document.addEventListener(OBSERVATIONS_EVENT, (event) => {
  const message = messageFrom((event as CustomEvent<unknown>).detail);
  if (message === undefined) return;
  const findings = readFindings(message.observations);
  const send = (declares: boolean): void => {
    const check: PageCheck = {
      site: siteFromHostname(location.hostname),
      findings,
      chromeSendsSignal: message.chromeSendsSignal,
      declaresSupport: declares,
      final: message.final,
    };
    const outgoing: PageCheckMessage = { type: "page-check", check };
    chrome.runtime.sendMessage(outgoing).catch(() => undefined);
  };
  if (!message.final) {
    send(false);
    return;
  }
  declaresSupport ??= siteDeclaresSupport();
  void declaresSupport.then(send);
});
