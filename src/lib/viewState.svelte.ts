// The editor window holds two views, like Snagit: the editor and the library.
// Both stay mounted once opened; this says which one is in front (and gets the keyboard).
export const ws = $state({
  // Set by the window before the page loads (editor.rs show_view).
  view: ((window as { __GRABTHAT_VIEW__?: string }).__GRABTHAT_VIEW__ === "library" ? "library" : "editor") as
    | "editor"
    | "library",
  /** For the menu bar: the editor has a capture open, something on it is selected, and
      captures are selected in the library. */
  hasCapture: false,
  hasElement: false,
  hasChosen: false,
  /** The New Picture sheet is open (NewPicture.svelte). */
  newPicture: !!(window as { __GRABTHAT_NEW__?: boolean }).__GRABTHAT_NEW__,
  /** The window is too narrow for the top bar to name its buttons (measured by the editor). */
  iconsOnly: false,
  /** The library capture whose Info panel is open (CaptureInfo.svelte). */
  info: null as number | null,
  /** Asks for a project or image to open. `say` shows what went wrong, if not the editor. */
  openFile: null as ((say?: (msg: string) => void) => Promise<void>) | null,
  /** Asks for images to add to the library. */
  importImages: null as (() => Promise<void>) | null,
  /** Shows the open capture, or the one selected in the library, in Finder. */
  revealOpen: null as (() => void) | null,
  revealPicked: null as (() => void) | null,
  /** Opens the Mac's share menu for the open capture, or the ones selected in the library. */
  shareOpen: null as (() => void) | null,
  sharePicked: null as (() => void) | null,
  /** Opens the Mac's print window for them. */
  printOpen: null as (() => void) | null,
  printPicked: null as (() => void) | null,
  /** Set by the editor, which draws annotations: copies a library capture with its edits. */
  copyCapture: null as ((id: number) => Promise<void>) | null,
  /** Makes the preview of a library capture with edits again, larger. */
  remakeThumb: null as ((id: number) => Promise<void>) | null,
  /** The finished image of a library capture, or null if it has no edits. */
  finished: null as ((id: number) => Promise<ImageData | null>) | null,
  /** Writes a capture, with its edits, to a file to drag out, or to print. Returns its path. */
  dragFile: null as ((id: number, print?: boolean) => Promise<string>) | null,
});
