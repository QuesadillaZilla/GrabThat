// Light or dark mode for the app's windows: follows the Mac, or the Appearance setting.
// Colours are light-dark() pairs in app.html, picked by the page's color-scheme. The choice is
// kept in localStorage and sent to every open window when it changes. Capture tools (countdown,
// frame, scrolling bar, pins) float over other apps and always stay dark; the after-capture card
// and the capture overlay's mode bar and hints follow the choice.
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

export type Appearance = "system" | "light" | "dark";
const KEY = "grabthat.appearance";
const EVENT = "appearance";
// See-through, blurred panels (the default), or solid ones: html[data-solid] in the styles.
const GLASS_KEY = "grabthat.glass";
const GLASS_EVENT = "glass";

export function savedGlass(): boolean {
  return localStorage.getItem(GLASS_KEY) !== "off";
}

function applyGlass(on: boolean) {
  if (on) delete document.documentElement.dataset.solid;
  else document.documentElement.dataset.solid = "";
  invoke("panels_solid", { on: !on }).catch(() => {}); // the corner card, if it isn't a page
}

/** Saves the transparency choice and applies it in every window. */
export function setGlass(on: boolean) {
  localStorage.setItem(GLASS_KEY, on ? "on" : "off");
  applyGlass(on);
  emit(GLASS_EVENT, on).catch(() => {});
}
const ALWAYS_DARK = ["frame", "scroll", "pin"];

export function savedAppearance(): Appearance {
  const v = localStorage.getItem(KEY);
  return v === "light" || v === "dark" ? v : "system";
}

function apply(choice: Appearance) {
  const dark = ALWAYS_DARK.includes(document.documentElement.dataset.view ?? "");
  const scheme = dark ? "dark" : choice === "system" ? "light dark" : choice;
  document.documentElement.style.colorScheme = scheme;
  // Native parts (context menus, dialogs, scroll bars) follow the theme. On a Mac that theme is
  // the whole app's, not one window's, so the always-dark capture tools must leave it alone:
  // setting dark there turned every window dark until Settings set it back.
  if (dark) return;
  getCurrentWindow().setTheme(choice === "system" ? null : choice).catch(() => {});
}

/** Call once per window, after its view is known. */
export function startAppearance() {
  apply(savedAppearance());
  applyGlass(savedGlass());
  listen<Appearance>(EVENT, (e) => apply(e.payload)).catch(() => {});
  listen<boolean>(GLASS_EVENT, (e) => applyGlass(e.payload)).catch(() => {});
}

/** Saves a new choice and applies it in every window. */
export function setAppearance(choice: Appearance) {
  localStorage.setItem(KEY, choice);
  apply(choice);
  emit(EVENT, choice).catch(() => {});
}
