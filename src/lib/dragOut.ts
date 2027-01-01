// Dragging images out into another app (dragout.rs): from the corner card, the editor and its tray,
// and the library.
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { rightish } from "./platform";

/** Fired on the window when a drag is over: the web view never sees the button come up after one. */
export const DRAG_OVER = "grabthat:drag-over";

/** How far the mouse moves, in points, before a press counts as a drag. */
const SLACK = 4;

type Options = {
  /** Writes the files and returns their paths; null to give up. `held` is false once let go. */
  prepare: (held: () => boolean) => Promise<string[] | null>;
  /** Only make the files once the mouse has moved, for things that are mostly clicked. */
  lazy?: boolean;
  /** The drag is over. `taken` is whether another app or folder took the files. */
  ended?: (taken: boolean) => void;
  failed: (problem: string) => void;
};

/** Call on pointerdown. The files are made straight away (unless `lazy`) and the drag begins once
 *  they're ready and the mouse has moved; letting go first calls it all off. */
export async function dragOut(e: PointerEvent, o: Options): Promise<void> {
  if (e.button !== 0 || rightish(e)) return;
  let down = true;
  let moved: () => void;
  const far = new Promise<void>((r) => (moved = r));
  const onMove = (m: PointerEvent) => {
    if (Math.hypot(m.screenX - e.screenX, m.screenY - e.screenY) >= SLACK) moved();
  };
  const onUp = () => {
    down = false;
    moved();
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  const over = (taken: boolean) => {
    window.dispatchEvent(new Event(DRAG_OVER));
    o.ended?.(taken);
  };
  let stop: (() => void) | undefined;
  let began = false;
  try {
    if (o.lazy) {
      await far;
      if (!down) return;
    }
    const [files] = await Promise.all([o.prepare(() => down), far]);
    if (!files?.length || !down) return;
    stop = await getCurrentWebviewWindow().listen<boolean>("drag:ended", (ev) => {
      stop?.();
      over(ev.payload);
    });
    began = down && (await invoke<boolean>("drag_begin", { files }));
  } catch (err) {
    o.failed(String(err));
  } finally {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
    if (!began) {
      stop?.();
      over(false);
    }
  }
}
