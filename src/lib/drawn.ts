// The countdown and its frame are shown once they have both drawn themselves (timed.rs).
import { invoke } from "@tauri-apps/api/core";
import { tick } from "svelte";

/** Says this window has drawn what it was just told to. */
export async function sayDrawn(): Promise<void> {
  await tick();
  // The second frame starts once the first is on the screen.
  requestAnimationFrame(() => requestAnimationFrame(() => invoke("countdown_drawn").catch((e) => console.error("countdown drawn failed", e))));
}
