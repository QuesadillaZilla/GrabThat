// What GrabThat can do on this system, as the app says (`Can` in `src-tauri/src/platform/mod.rs`).
// Ask this, not which system it is, before offering something.

import { os } from "./platform";

const all = {
  /** The system's share menu and print window. */
  share: true,
  print: true,
  openAtLogin: true,
  /** Keep the address of a browser's page. */
  readWebsites: true,
  autoScroll: true,
  /** Seeing the screen needs the user's permission, and so does reading or scrolling other apps. */
  asksToSee: true,
  asksToControl: true,
  /** The side tab, in place of a menu bar. */
  sideTab: os === "windows",
};

/** Set before the page loads. A page outside the app, in a test or a picture, has everything. */
export const can: Readonly<typeof all> = (globalThis as { __GRABTHAT_CAN__?: typeof all }).__GRABTHAT_CAN__ ?? all;
