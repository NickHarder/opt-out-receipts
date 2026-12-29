// @vitest-environment happy-dom
/**
 * Unit tests for the private `document_start` check channel between the page-world check script
 * and the isolated content script.
 */
import { describe, expect, it } from "vitest";

import { openCheckReceiver, openCheckSender } from "../src/page-world/check-channel.ts";

/** Create a clean document with no `<script>` elements, matching `document_start`. */
function freshDocument(): Document {
  return document.implementation.createHTMLDocument("");
}

/** Append an empty `<script>` element to simulate page scripts starting to execute. */
function appendPageScript(pageDocument: Document): void {
  const scriptElement = pageDocument.createElement("script");
  pageDocument.head.appendChild(scriptElement);
}

describe("check-channel", () => {
  it("pairs sender-first with a random 128-bit channel name, buffers early sends, and hides events from later page listeners", () => {
    const firstDocument = freshDocument();
    const secondDocument = freshDocument();
    expect(firstDocument.scripts.length).toBe(0);

    const originalDispatch = EventTarget.prototype.dispatchEvent;
    const captureOffer = (targetDocument: Document): (() => string | undefined) => {
      let captured: string | undefined;
      targetDocument.addEventListener(
        "opt-out-receipts:offer",
        (event) => {
          const detail = (event as CustomEvent<unknown>).detail;
          if (typeof detail === "string") captured = detail;
        },
        true,
      );
      return () => captured;
    };

    const firstReceived: string[] = [];
    const sendFirst = openCheckSender(firstDocument);
    const earlyPayload = JSON.stringify({
      answers: { uspString: "1YYN" },
      signalOn: true,
      browserSendsSignal: false,
      final: false,
    });
    // Sent before the receiver attaches; must flush once paired.
    sendFirst(earlyPayload);

    openCheckReceiver(firstDocument, (detail) => firstReceived.push(detail));
    expect(firstReceived).toEqual([earlyPayload]);

    // Capture the negotiated channel name on two documents to verify randomness and format.
    const readSecondChannel = captureOffer(secondDocument);
    const secondReceived: string[] = [];
    const sendSecond = openCheckSender(secondDocument);
    openCheckReceiver(secondDocument, (detail) => secondReceived.push(detail));

    const thirdDocument = freshDocument();
    const readThirdChannel = captureOffer(thirdDocument);
    openCheckSender(thirdDocument);
    openCheckReceiver(thirdDocument, () => undefined);

    const secondChannel = readSecondChannel();
    const thirdChannel = readThirdChannel();
    expect(secondChannel).toMatch(/^[0-9a-z]+-[0-9a-z]+-[0-9a-z]+-[0-9a-z]+$/);
    expect(secondChannel?.length).toBeGreaterThanOrEqual(16);
    expect(secondChannel).not.toBe(thirdChannel);

    // Even if a later page listener somehow knew the channel name, stopImmediatePropagation hides it.
    let pageListenerSawEvent = false;
    secondDocument.addEventListener(
      secondChannel as string,
      () => {
        pageListenerSawEvent = true;
      },
      true,
    );
    secondDocument.addEventListener("opt-out-receipts:answers", () => {
      pageListenerSawEvent = true;
    });

    const finalPayload = JSON.stringify({
      answers: { uspString: "1YNN" },
      signalOn: true,
      browserSendsSignal: false,
      final: true,
    });
    sendSecond(finalPayload);

    expect(secondReceived).toEqual([finalPayload]);
    expect(pageListenerSawEvent).toBe(false);
    expect(EventTarget.prototype.dispatchEvent).toBe(originalDispatch);
  });

  it("pairs receiver-first at document_start and stops immediate propagation on delivered answers", () => {
    const pageDocument = freshDocument();
    expect(pageDocument.scripts.length).toBe(0);

    const received: string[] = [];
    openCheckReceiver(pageDocument, (detail) => received.push(detail));

    let negotiatedChannel = "";
    pageDocument.addEventListener(
      "opt-out-receipts:offer",
      (event) => {
        const detail = (event as CustomEvent<unknown>).detail;
        if (typeof detail === "string") negotiatedChannel = detail;
      },
      true,
    );

    const send = openCheckSender(pageDocument);
    // Receiver's capture listener stopped the offer before our later listener could see it.
    expect(negotiatedChannel).toBe("");

    let pageDetected = false;
    pageDocument.addEventListener("opt-out-receipts:answers", () => {
      pageDetected = true;
    });

    const payload = JSON.stringify({
      answers: { uspString: "1YYN" },
      signalOn: true,
      browserSendsSignal: true,
      final: true,
    });
    send(payload);

    expect(received).toEqual([payload]);
    expect(pageDetected).toBe(false);
  });

  it("rejects forged answers, offer, and ask events once any <script> element exists", () => {
    // 1. Forged opt-out-receipts:answers cannot fake a listened verdict or lock out genuine sends.
    const pairedDocument = freshDocument();
    const pairedReceived: string[] = [];
    openCheckReceiver(pairedDocument, (detail) => pairedReceived.push(detail));
    const sendGenuine = openCheckSender(pairedDocument);

    appendPageScript(pairedDocument);
    expect(pairedDocument.scripts.length).toBe(1);

    const forgedListened = JSON.stringify({
      answers: { uspString: "1YYN" },
      signalOn: true,
      browserSendsSignal: false,
      final: true,
    });
    pairedDocument.dispatchEvent(
      new CustomEvent("opt-out-receipts:answers", { detail: forgedListened }),
    );
    expect(pairedReceived).toEqual([]);

    const genuineDidntListen = JSON.stringify({
      answers: { uspString: "1YNN" },
      signalOn: true,
      browserSendsSignal: false,
      final: true,
    });
    sendGenuine(genuineDidntListen);
    expect(pairedReceived).toEqual([genuineDidntListen]);

    // 2. Forged opt-out-receipts:offer after a <script> exists is ignored by an unpaired receiver.
    const receiverOnlyDocument = freshDocument();
    const receiverOnlyReceived: string[] = [];
    openCheckReceiver(receiverOnlyDocument, (detail) => receiverOnlyReceived.push(detail));

    appendPageScript(receiverOnlyDocument);
    const forgedChannel = "forged-channel-name-0123456789";
    const forgedOffer = new CustomEvent("opt-out-receipts:offer", {
      detail: forgedChannel,
      cancelable: true,
    });
    const offerUncancelled = receiverOnlyDocument.dispatchEvent(forgedOffer);
    expect(offerUncancelled).toBe(true);

    receiverOnlyDocument.dispatchEvent(new CustomEvent(forgedChannel, { detail: forgedListened }));
    expect(receiverOnlyReceived).toEqual([]);

    // 3. Forged opt-out-receipts:ask after a <script> exists does not make an unpaired sender re-offer.
    const senderOnlyDocument = freshDocument();
    openCheckSender(senderOnlyDocument);

    appendPageScript(senderOnlyDocument);
    let leakedChannel: unknown;
    senderOnlyDocument.addEventListener(
      "opt-out-receipts:offer",
      (event) => {
        leakedChannel = (event as CustomEvent<unknown>).detail;
      },
      true,
    );
    senderOnlyDocument.dispatchEvent(new CustomEvent("opt-out-receipts:ask"));
    expect(leakedChannel).toBeUndefined();
  });

  it("continues working when page scripts overwrite Document.prototype event methods after module load", () => {
    const originalAdd = Document.prototype.addEventListener;
    const originalDispatch = Document.prototype.dispatchEvent;

    Document.prototype.addEventListener = () => {
      throw new Error("tampered Document.prototype.addEventListener");
    };
    Document.prototype.dispatchEvent = () => {
      throw new Error("tampered Document.prototype.dispatchEvent");
    };

    try {
      const senderFirstDocument = freshDocument();
      const senderFirstReceived: string[] = [];
      const sendFirst = openCheckSender(senderFirstDocument);
      openCheckReceiver(senderFirstDocument, (detail) => senderFirstReceived.push(detail));
      const payload = JSON.stringify({
        answers: { uspString: "1YNN" },
        signalOn: true,
        browserSendsSignal: false,
        final: true,
      });
      sendFirst(payload);
      expect(senderFirstReceived).toEqual([payload]);

      const receiverFirstDocument = freshDocument();
      const receiverFirstReceived: string[] = [];
      openCheckReceiver(receiverFirstDocument, (detail) => receiverFirstReceived.push(detail));
      const sendSecond = openCheckSender(receiverFirstDocument);
      sendSecond(payload);
      expect(receiverFirstReceived).toEqual([payload]);
    } finally {
      Document.prototype.addEventListener = originalAdd;
      Document.prototype.dispatchEvent = originalDispatch;
    }
  });
});
