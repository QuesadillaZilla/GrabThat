// What each system calls things. Text that names one takes it from here, so that the same page reads
// right on all three. The words Rust says are in `src-tauri/src/platform/*/words.rs`.
import { os } from "./platform.ts";

const mac = {
  /** This computer, after "this", "your" or "a", and another one. */
  computer: "Mac",
  another: "another Mac",
  other: "the other Mac",
  reveal: "Show in Finder",
  trash: "Trash",
  look: "Quick Look",
  /** Where GrabThat's icon waits. */
  waits: "in the menu bar",
  /** Why things already keep still. */
  still: "Reduce Motion is on in your Mac's settings",
  /** What text shows in when its font isn't here. */
  font: "SF Pro",
  pan: "Scroll with two fingers to move around",
  /** What Share offers. */
  shares: "AirDrop, Messages, Mail and more",
  /** Held keys, while a shortcut is being typed. */
  held: { control: "⌃", alt: "⌥", shift: "⇧", meta: "⌘" },
};

const windows: typeof mac = {
  computer: "PC",
  another: "another computer",
  other: "the other computer",
  reveal: "Show in File Explorer",
  trash: "Recycle Bin",
  look: "Preview",
  waits: "in the taskbar",
  still: "animation effects are off in Windows' settings",
  font: "the standard font",
  pan: "Scroll to move around",
  shares: "Mail, nearby PCs and more",
  held: { control: "Ctrl", alt: "Alt", shift: "Shift", meta: "Win" },
};

/** Desktops on Linux differ, so these name no app of theirs. */
const linux: typeof mac = {
  computer: "computer",
  another: "another computer",
  other: "the other computer",
  reveal: "Show in Folder",
  trash: "Trash",
  look: "Preview",
  waits: "in the taskbar",
  still: "animations are off in your system's settings",
  font: "the standard font",
  pan: "Scroll to move around",
  shares: "Mail, messages and more",
  held: { control: "Ctrl", alt: "Alt", shift: "Shift", meta: "Super" },
};

export const NAMES = { mac, windows, linux };
/** This system's. */
export const names = NAMES[os];

/** "Another Mac", for the start of a line. */
export const first = (text: string) => text[0].toUpperCase() + text.slice(1);
