// A pill scroll bar for a scrolling strip or pane, drawn in place of the web view's own, which
// can't round its ends or fade. It shows while the element scrolls or the pointer is along the
// edge it runs down, lingers, then fades; it can be dragged. The element's parent must be
// positioned: the pill is placed in it.
//
// Horizontal (the editor's recent bar): {@attach pillScrollX}, styled by `.pill-x` in app.html,
// placed just under the strip's bottom edge.
// Vertical (the library's grid): {@attach pillScroll({ axis: "y", ... })}; its class is styled
// by the page, which also sets how far in from the right it sits.

export type PillOptions = {
  axis?: "x" | "y";
  /** The pill's class, for its look. */
  className?: string;
  /** Room left at each end of the track. */
  inset?: number;
  /** The pill is never shorter than this. */
  min?: number;
  /** How close to the edge the pill runs along the pointer shows it. */
  edge?: number;
  /** Leaving the element by that edge: linger and fade (true), or fade at once. */
  lingerOnLeave?: boolean;
};

const LINGER = 1200;

export function pillScroll({ axis = "x", className = axis === "x" ? "pill-x" : "pill-y", inset = 12, min = 48, edge = 16, lingerOnLeave = true }: PillOptions = {}) {
  const y = axis === "y";
  return (node: HTMLElement) => {
    const pill = document.createElement("div");
    pill.className = className;
    node.parentElement?.appendChild(pill);

    let scrolling = false;
    let near = false;
    let held = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let drag: { at: number; from: number } | null = null;

    // Along the axis: how far it's scrolled, how much there is, and how much shows.
    const pos = () => (y ? node.scrollTop : node.scrollLeft);
    const size = () => (y ? node.scrollHeight : node.scrollWidth);
    const view = () => (y ? node.clientHeight : node.clientWidth);
    const pointer = (e: PointerEvent) => (y ? e.clientY : e.clientX);

    function place(): boolean {
      const [at, all, shown] = [pos(), size(), view()];
      if (all <= shown + 1) {
        pill.style.display = "none";
        return false;
      }
      pill.style.display = "";
      const track = shown - inset * 2;
      const len = Math.max(min, (track * shown) / all);
      const start = ((track - len) * at) / (all - shown);
      if (y) {
        pill.style.height = `${len}px`;
        pill.style.top = `${node.offsetTop + inset + start}px`;
      } else {
        pill.style.width = `${len}px`;
        pill.style.left = `${node.offsetLeft + inset + start}px`;
        pill.style.top = `${node.offsetTop + node.offsetHeight - 9}px`;
      }
      return true;
    }
    function update() {
      pill.classList.toggle("show", scrolling || near || held);
    }
    function linger() {
      scrolling = true;
      update();
      clearTimeout(timer);
      timer = setTimeout(() => {
        scrolling = false;
        update();
      }, LINGER);
    }

    const onScroll = () => {
      place();
      linger();
    };
    const onMove = (e: PointerEvent) => {
      const was = near;
      const r = node.getBoundingClientRect();
      near = (y ? r.right - e.clientX : r.bottom - e.clientY) <= edge && place();
      if (near) update();
      else if (was) linger();
    };
    const onLeave = () => {
      if (!near) return;
      near = false;
      if (lingerOnLeave) linger();
      else update();
    };
    const onPillEnter = () => {
      held = true;
      update();
    };
    const onPillLeave = () => {
      if (drag) return;
      held = false;
      linger();
    };
    const onDown = (e: PointerEvent) => {
      e.preventDefault();
      pill.setPointerCapture(e.pointerId);
      drag = { at: pointer(e), from: pos() };
      held = true;
      update();
    };
    const onDrag = (e: PointerEvent) => {
      if (!drag) return;
      const track = view() - inset * 2 - (y ? pill.offsetHeight : pill.offsetWidth);
      if (track <= 0) return;
      const to = drag.from + ((pointer(e) - drag.at) * (size() - view())) / track;
      if (y) node.scrollTop = to;
      else node.scrollLeft = to;
    };
    const onUp = (e: PointerEvent) => {
      if (!drag) return;
      drag = null;
      if (document.elementFromPoint(e.clientX, e.clientY) !== pill) {
        held = false;
        linger();
      }
    };

    node.addEventListener("scroll", onScroll, { passive: true });
    node.addEventListener("pointermove", onMove);
    node.addEventListener("pointerleave", onLeave);
    pill.addEventListener("pointerenter", onPillEnter);
    pill.addEventListener("pointerleave", onPillLeave);
    pill.addEventListener("pointerdown", onDown);
    pill.addEventListener("pointermove", onDrag);
    pill.addEventListener("pointerup", onUp);
    pill.addEventListener("pointercancel", onUp);
    place();

    return () => {
      clearTimeout(timer);
      node.removeEventListener("scroll", onScroll);
      node.removeEventListener("pointermove", onMove);
      node.removeEventListener("pointerleave", onLeave);
      pill.remove();
    };
  };
}

/** The horizontal pill, as the editor's recent bar uses it: {@attach pillScrollX}. */
export const pillScrollX = pillScroll();
