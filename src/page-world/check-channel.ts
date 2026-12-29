/**
 * A private DOM event channel negotiated at `document_start`, before any script on the page has
 * run. The page-world check script generates a random 128-bit channel name and hands it to the
 * isolated content script over `document` while `document.scripts.length === 0`. Once paired,
 * messages travel only on that secret event name and stop propagation immediately, so page scripts
 * can neither forge a check nor observe the extension.
 */

/** The handshake event the sender dispatches to offer its random channel name. */
const OFFER_EVENT = "opt-out-receipts:offer";

/** The handshake event the receiver dispatches to ask an already-loaded sender to re-offer. */
const ASK_EVENT = "opt-out-receipts:ask";

/** The shortest acceptable negotiated channel name length, in characters. */
const MINIMUM_CHANNEL_NAME_LENGTH = 16;

/** Native DOM and crypto primitives cached at module load before page scripts can overwrite them. */
const addListener = EventTarget.prototype.addEventListener;
const removeListener = EventTarget.prototype.removeEventListener;
const dispatchEvent = EventTarget.prototype.dispatchEvent;
const preventDefault = Event.prototype.preventDefault;
const stopImmediatePropagation = Event.prototype.stopImmediatePropagation;
const NativeCustomEvent = CustomEvent;
const getRandomValues = globalThis.crypto.getRandomValues.bind(globalThis.crypto);
const customEventDetailGetter = Object.getOwnPropertyDescriptor(
  CustomEvent.prototype,
  "detail",
)?.get;

/** Generate an unguessable 128-bit event name for one page's check channel. */
function randomChannelName(): string {
  const words = getRandomValues(new Uint32Array(4));
  return Array.from(words, (word) => word.toString(36).padStart(7, "0")).join("-");
}

/** Read a custom event's `detail` value without invoking page-installed getters when possible. */
function eventDetail(event: Event): unknown {
  if (customEventDetailGetter !== undefined) {
    try {
      return customEventDetailGetter.call(event);
    } catch {
      return undefined;
    }
  }
  return (event as CustomEvent<unknown>).detail;
}

/**
 * Open the sender side of the check channel on `pageDocument` at `document_start`. Returns a
 * function that delivers serialized JSON strings to the paired receiver, buffering any messages
 * sent before the receiver finishes pairing.
 */
export function openCheckSender(pageDocument: Document): (detail: string) => void {
  const channelName = randomChannelName();
  const pendingDetails: string[] = [];
  let paired = false;

  const deliver = (detail: string): void => {
    dispatchEvent.call(pageDocument, new NativeCustomEvent(channelName, { detail }));
  };

  const flushPending = (): void => {
    while (pendingDetails.length > 0) {
      const nextDetail = pendingDetails.shift();
      if (nextDetail !== undefined) deliver(nextDetail);
    }
  };

  const tryOffer = (): boolean => {
    if (pageDocument.scripts.length > 0) return false;
    const offerEvent = new NativeCustomEvent(OFFER_EVENT, {
      detail: channelName,
      cancelable: true,
    });
    const accepted = !dispatchEvent.call(pageDocument, offerEvent);
    if (accepted) paired = true;
    return accepted;
  };

  if (!tryOffer()) {
    const onAsk = (event: Event): void => {
      if (paired || pageDocument.scripts.length > 0) return;
      stopImmediatePropagation.call(event);
      if (tryOffer()) {
        removeListener.call(pageDocument, ASK_EVENT, onAsk, true);
        flushPending();
      }
    };
    addListener.call(pageDocument, ASK_EVENT, onAsk, true);
  }

  return (detail: string): void => {
    if (paired) {
      deliver(detail);
    } else {
      pendingDetails.push(detail);
    }
  };
}

/**
 * Open the receiver side of the check channel on `pageDocument` at `document_start`. Accepts one
 * offered channel name while no `<script>` exists on the page, then passes every serialized answer
 * delivered on that private channel to `onAnswers`.
 */
export function openCheckReceiver(
  pageDocument: Document,
  onAnswers: (detail: string) => void,
): void {
  let channelName: string | null = null;

  const onOffer = (event: Event): void => {
    const detail = eventDetail(event);
    if (
      channelName !== null ||
      pageDocument.scripts.length > 0 ||
      typeof detail !== "string" ||
      detail.length < MINIMUM_CHANNEL_NAME_LENGTH
    ) {
      return;
    }
    channelName = detail;
    preventDefault.call(event);
    stopImmediatePropagation.call(event);
    removeListener.call(pageDocument, OFFER_EVENT, onOffer, true);
    addListener.call(
      pageDocument,
      detail,
      (answerEvent: Event) => {
        stopImmediatePropagation.call(answerEvent);
        onAnswers(String(eventDetail(answerEvent)));
      },
      true,
    );
  };

  addListener.call(pageDocument, OFFER_EVENT, onOffer, true);
  if (pageDocument.scripts.length === 0) {
    dispatchEvent.call(pageDocument, new NativeCustomEvent(ASK_EVENT));
  }
}
