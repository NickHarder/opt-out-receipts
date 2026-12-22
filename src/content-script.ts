/**
 * The content script, in the extension's isolated world: it takes what the page's consent tools
 * answered (`src/page-world/check.ts`), adds the consent cookies, reads them all
 * (`src/core/consent-records.ts`) and keeps the check for the popup to ask for. It tells the service
 * worker only when there is something to show or write down, so most pages never wake it. It never
 * changes the page.
 */
import { type ConsentToolAnswers, readFindings, verdictFrom } from "./core/consent-records.ts";
import type { PageCheck } from "./core/types.ts";
import type { PageCheckMessage } from "./messages.ts";
import { isCheckRequest } from "./messages.ts";
import { ANSWERS_EVENT, type AnswersMessage } from "./page-world/check.ts";

/** How long the `gpc.json` request may take, in milliseconds. */
const GPC_JSON_TIMEOUT_MILLISECONDS = 3_000;

/** Whether the site declares, in `/.well-known/gpc.json`, that it honors the signal. */
async function siteDeclaresSupport(): Promise<boolean> {
  try {
    const response = await fetch("/.well-known/gpc.json", {
      credentials: "omit",
      signal: AbortSignal.timeout(GPC_JSON_TIMEOUT_MILLISECONDS),
    });
    if (!response.ok) return false;
    const body = (await response.json()) as unknown;
    return typeof body === "object" && body !== null && (body as { gpc?: unknown }).gpc === true;
  } catch {
    return false;
  }
}

/** The message from the page, if it has the expected shape. */
function messageFrom(detail: unknown): AnswersMessage | undefined {
  if (typeof detail !== "string") return undefined;
  try {
    const message = JSON.parse(detail) as Partial<AnswersMessage> | null;
    if (typeof message?.answers !== "object" || message.answers === null) return undefined;
    return {
      answers: message.answers as ConsentToolAnswers,
      signalOn: message.signalOn === true,
      browserSendsSignal: message.browserSendsSignal === true,
      final: message.final === true,
    };
  } catch {
    return undefined;
  }
}

/** The page's cookies; a sandboxed page has none to read. */
function pageCookies(): string {
  try {
    return document.cookie;
  } catch {
    return "";
  }
}

/** Send a check to the service worker. */
function send(check: PageCheck): void {
  const message: PageCheckMessage = { type: "page-check", check };
  try {
    chrome.runtime.sendMessage(message).catch(() => undefined);
  } catch {
    // The extension was updated or removed while this page was open.
  }
}

/** The last check of this page, for the popup. */
let latest: PageCheck | undefined;

/** Take one message from the page. */
async function takeAnswers({ answers, ...message }: AnswersMessage): Promise<void> {
  const findings = message.signalOn ? readFindings(answers, pageCookies()) : [];
  const verdict = verdictFrom(findings);
  // Only a site that didn't listen is asked what it promises.
  const declaresSupport =
    message.final && verdict === "didnt-listen" ? await siteDeclaresSupport() : false;
  latest = { ...message, findings, declaresSupport };
  // An early "didn't listen" waits for the final check: many consent tools are still starting.
  if (message.final ? verdict !== "no-record" : verdict === "listened") send(latest);
}

/** The kinds of check already taken: a page gets one early and one final, however many it sends. */
const taken = new Set<boolean>();

// Heard first and stopped here, so a page that listens for it can't tell who uses the extension.
window.addEventListener(
  ANSWERS_EVENT,
  (event) => {
    event.stopImmediatePropagation();
    const message = messageFrom((event as CustomEvent<unknown>).detail);
    if (message === undefined || taken.has(message.final) || taken.has(true)) return;
    taken.add(message.final);
    void takeAnswers(message);
  },
  true,
);

// Coming back to a page with the Back button: Chrome cleared its badge, so show it again.
window.addEventListener("pageshow", (event) => {
  if (event.persisted && latest && latest.findings.length > 0) send({ ...latest, final: false });
});

chrome.runtime.onMessage.addListener((message: unknown, _sender, respond) => {
  if (isCheckRequest(message)) respond(latest ?? "checking");
});
