/** The messages between a page's content script, the service worker and the popup. */
import type { PageCheck } from "./core/types.ts";

/** What the content script tells the service worker: a check to show, and to keep if it's final. */
export interface PageCheckMessage {
  readonly type: "page-check";
  readonly check: PageCheck;
}

/** What the popup asks a page's content script: its last check. */
export const CHECK_REQUEST = { type: "get-check" } as const;

/** What the content script answers: the last check, or that it is still coming. */
export type CheckAnswer = PageCheck | "checking";

/** How long the popup waits for a page's answer, in milliseconds. */
const ANSWER_TIMEOUT_MILLISECONDS = 1_000;

/** Whether a message has a type. */
function hasType(message: unknown, type: string): boolean {
  return (
    typeof message === "object" && message !== null && (message as { type?: unknown }).type === type
  );
}

/** Whether a message asks for the last check. */
export function isCheckRequest(message: unknown): boolean {
  return hasType(message, CHECK_REQUEST.type);
}

/** Whether a message is a page's check. */
export function isPageCheckMessage(message: unknown): message is PageCheckMessage {
  const check = (message as { check?: unknown } | null)?.check;
  return (
    hasType(message, "page-check") &&
    typeof check === "object" &&
    check !== null &&
    Array.isArray((check as { findings?: unknown }).findings)
  );
}

/**
 * Ask a tab's page for its last check. Undefined when the extension isn't running there: the page
 * was open before the extension was, or Chrome keeps extensions off it.
 */
export async function askForCheck(tabId: number): Promise<CheckAnswer | undefined> {
  const timeout = new Promise<undefined>((resolve) =>
    setTimeout(() => resolve(undefined), ANSWER_TIMEOUT_MILLISECONDS),
  );
  const answer = chrome.tabs
    .sendMessage<typeof CHECK_REQUEST, CheckAnswer | undefined>(tabId, CHECK_REQUEST, {
      frameId: 0,
    })
    .catch(() => undefined);
  return Promise.race([answer, timeout]);
}
