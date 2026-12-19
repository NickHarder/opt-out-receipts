/**
 * The page-world script when the extension sends the signal: set it, then check. Registered for
 * every site but the paused ones, at document start, in the page's main world.
 */
import { startCheck } from "./page-world/check.ts";
import { sendSignal } from "./page-world/send-signal.ts";

sendSignal(window);
startCheck(window);
