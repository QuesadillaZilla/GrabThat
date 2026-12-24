// Whether a newer GrabThat is out (src-tauri/src/update.rs), kept current in every window.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export type UpdateStatus = {
  /** The version that's running. */
  current: string;
  /** The newer one, if there is one. Its notes are Markdown. */
  release: { version: string; notes: string } | null;
  /** The user chose to skip it: only Settings still mentions it. */
  skipped: boolean;
  /** GrabThat looks for new versions by itself. */
  on: boolean;
};

export const updates = $state<UpdateStatus>({ current: "", release: null, skipped: false, on: true });

let started = false;
/** Loads the status and follows changes. Safe to call from every component that needs it. */
export function watchUpdates() {
  if (started) return;
  started = true;
  let heard = false;
  listen<UpdateStatus>("update:changed", (e) => {
    heard = true;
    Object.assign(updates, e.payload);
  });
  invoke<UpdateStatus>("update_status").then(
    (s) => !heard && s && Object.assign(updates, s),
    (e) => console.error("update_status failed", e),
  );
}
