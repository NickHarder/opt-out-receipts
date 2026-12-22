/**
 * The page-world script for the frames inside a page, such as ads and videos: it sets
 * `navigator.globalPrivacyControl` there too, and checks nothing. A frame can't know whether the
 * page around it is on a paused site, so it's registered only while no site is paused; the
 * `Sec-GPC: 1` header reaches frames either way.
 */
import { sendSignal } from "./page-world/send-signal.ts";

if (window !== window.top) sendSignal(window);
