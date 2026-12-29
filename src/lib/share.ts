// The Mac's share menu (AirDrop, Messages, Mail…) and print window, for finished pictures
// already in files.
import { invoke } from "@tauri-apps/api/core";

/** Opens it beside `at`. The files come from `dragFile`. */
export function shareFiles(files: string[], at: Element | undefined) {
  const r = at?.getBoundingClientRect() ?? new DOMRect(innerWidth / 2, innerHeight / 2, 1, 1);
  return invoke("share_files", { files, at: [r.x, r.y, r.width, r.height] });
}

/** Opens the print window. The files come from `dragFile`, made to print. */
export const printFiles = (files: string[]) => invoke("print_files", { files });
