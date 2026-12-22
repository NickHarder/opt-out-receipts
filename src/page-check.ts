/**
 * The page-world script when the person turned sending off (for example because Chrome sends the
 * signal itself): check only. Where nothing sends the signal, the check says so and asks nothing.
 */
import { startCheck } from "./page-world/check.ts";

startCheck(window);
