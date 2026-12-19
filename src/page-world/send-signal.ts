/**
 * Sets `navigator.globalPrivacyControl` to true in the page's own world, the script half of the
 * signal (the network rule adds the `Sec-GPC: 1` header). Where Chrome already says true, it is
 * left as Chrome made it, so the check can tell that Chrome sends the signal itself.
 */

/** Make `navigator.globalPrivacyControl` true on this page. */
export function sendSignal(pageWindow: Window): void {
  const prototype = (pageWindow as Window & { Navigator: typeof Navigator }).Navigator.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(prototype, "globalPrivacyControl");
  if (descriptor?.get?.call(pageWindow.navigator) === true) return;
  try {
    Object.defineProperty(prototype, "globalPrivacyControl", {
      get: () => true,
      configurable: true,
      enumerable: true,
    });
  } catch {
    // A page that froze Navigator keeps its own value; the header still goes.
  }
}
