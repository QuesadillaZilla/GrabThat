// The tool tips under the picture in the editor: on until they're closed there, and switched in
// Settings. Kept in localStorage, and sent to the other windows when it changes.
import { emit } from "@tauri-apps/api/event";
import { onEvent } from "./events";

const KEY = "grabthat.hints";
const EVENT = "tips";

export const savedTips = () => localStorage.getItem(KEY) !== "off";

export function setTips(on: boolean) {
  localStorage.setItem(KEY, on ? "on" : "off");
  emit(EVENT, on).catch(() => {});
}

export const watchTips = (changed: (on: boolean) => void) => onEvent<boolean>(EVENT, changed);
