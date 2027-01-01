// Each window loads only its own view's code: most of the app's is the editor's, and the small
// windows waiting hidden would each hold a copy of it.
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Component } from "svelte";

const VIEWS: Record<string, () => Promise<{ default: Component }>> = {
  overlay: () => import("$lib/Overlay.svelte"),
  card: () => import("$lib/Card.svelte"),
  countdown: () => import("$lib/Countdown.svelte"),
  frame: () => import("$lib/Frame.svelte"),
  scroll: () => import("$lib/Scroll.svelte"),
  menu: () => import("$lib/MenuPanel.svelte"),
  tab: () => import("$lib/SideTab.svelte"),
  editor: () => import("$lib/Workspace.svelte"),
  about: () => import("$lib/About.svelte"),
  update: () => import("$lib/Update.svelte"),
  pin: () => import("$lib/Pin.svelte"),
  settings: () => import("$lib/Settings.svelte"),
};

export async function load() {
  const label = getCurrentWindow().label;
  const view = label.startsWith("pin-") ? "pin" : label.startsWith("tab-") ? "tab" : label in VIEWS ? label : "settings";
  return { label, view, View: (await VIEWS[view]()).default };
}
