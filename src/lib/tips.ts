// The tips that can be switched in Settings: a line under the picture in the editor, on until it's
// closed there, and the buttons' names on the capture screen (CaptureBar.svelte). Kept in
// localStorage, and sent to the other windows when they change.
import { emit } from "@tauri-apps/api/event";
import { onEvent } from "./events";

const tips = (key: string, event: string) => ({
  saved: () => localStorage.getItem(key) !== "off",
  set(on: boolean) {
    localStorage.setItem(key, on ? "on" : "off");
    emit(event, on).catch(() => {});
  },
  watch: (changed: (on: boolean) => void) => onEvent<boolean>(event, changed),
});

export const editorTips = tips("grabthat.hints", "tips");
export const captureTips = tips("grabthat.captureTips", "capture-tips");
