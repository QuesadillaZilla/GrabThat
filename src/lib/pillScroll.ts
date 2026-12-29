// A pill scroll bar for a scrolling strip or pane, drawn in place of the web view's own, which
// takes room when a mouse is plugged in, and can't round its ends or fade. It works like the Mac's
// on a trackpad: hidden, there while the element scrolls, gone soon after. While it shows it can be
// dragged, and the pointer moving over it keeps it. The element's parent must be positioned: the
// pill is placed in it.
//
// Horizontal (the editor's recent bar): {@attach pillScrollX}, styled by `.pill-x` in app.html,
// placed just under the strip's bottom edge.
// Vertical (the library's grid): {@attach pillScroll({ axis: "y", ... })}, styled by `.pill-y` in
// app.html; the page sets how far in from the right it sits.
//
// Everything else that scrolls up and down gets the same pill by itself: `startPills`, once per
// window, gives one to whatever is scrolled. The web view's own scroll bars are off everywhere
// (app.html), so none takes any room. An element with one has `data-bar`.

export type PillOptions = {
  axis?: "x" | "y";
  /** Room left at each end of the track. */
  inset?: number;
  /** The pill is never shorter than this. */
  min?: number;
  /** Along the inside of the element's right edge, wherever its parent is. In the page only while
   *  it shows. */
  float?: boolean;
};

/** How long it stays after the last scroll. */
const LINGER = 700;
/** As long as `.pill-y` takes to fade out (app.html), and a bit. */
const FADE = 300;
/** A floating pill's width, as in app.html, and its gap from the right edge. */
const [THIN, GAP] = [6, 3];

export function pillScroll({ axis = "x", inset = 12, min = 48, float = false }: PillOptions = {}) {
  const y = axis === "y";
  return (node: HTMLElement) => {
    const pill = document.createElement("div");
    pill.className = y ? "pill-y" : "pill-x";
    pill.setAttribute("aria-hidden", "true");
    node.dataset.bar = "own";
    if (float) pill.classList.add("float");
    else node.parentElement?.appendChild(pill);

    let shows = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let drag: { at: number; from: number } | null = null;

    // Along the axis: how far it's scrolled, how much there is, and how much shows.
    const pos = () => (y ? node.scrollTop : node.scrollLeft);
    const size = () => (y ? node.scrollHeight : node.scrollWidth);
    const view = () => (y ? node.clientHeight : node.clientWidth);
    const pointer = (e: PointerEvent) => (y ? e.clientY : e.clientX);

    function place() {
      const [at, all, shown] = [pos(), size(), view()];
      if (all <= shown + 1) {
        pill.style.display = "none";
        return;
      }
      pill.style.display = "";
      const track = shown - inset * 2;
      // Short boxes, such as a long address in Info, get a short pill.
      const len = Math.max(Math.min(min, track / 2), (track * shown) / all);
      const start = ((track - len) * at) / (all - shown);
      if (float) floatAt(inset + start, len);
      else if (y) {
        pill.style.height = `${len}px`;
        pill.style.top = `${node.offsetTop + inset + start}px`;
      } else {
        pill.style.width = `${len}px`;
        pill.style.left = `${node.offsetLeft + inset + start}px`;
        pill.style.top = `${node.offsetTop + node.offsetHeight - 9}px`;
      }
    }
    /** Beside the element, `from` its top. What it's in may be drawn smaller, or be the frame for
     *  fixed places (the side panel is both), so it goes by where the pill really ends up. */
    function floatAt(from: number, len: number) {
      Object.assign(pill.style, { left: "0", top: "0", height: `${len}px` });
      const [r, p] = [node.getBoundingClientRect(), pill.getBoundingClientRect()];
      const k = p.height / len || 1;
      pill.style.left = `${(r.right - p.left) / k - GAP - THIN}px`;
      pill.style.top = `${(r.top - p.top) / k + node.clientTop + from}px`;
    }

    // A pill that shows keeps to an element that's resized. A floating one goes at once with one that goes.
    const sizes = new ResizeObserver(() => (node.isConnected || !float ? place() : away()));
    function away() {
      clearTimeout(timer);
      sizes.disconnect();
      shows = false;
      pill.classList.remove("show");
      if (float || !node.isConnected) pill.remove();
    }
    /** Shows it, until nothing has happened for a while. */
    function show() {
      clearTimeout(timer);
      if (!shows) {
        shows = true;
        if (float && !pill.isConnected) node.parentElement?.appendChild(pill);
        sizes.observe(node);
      }
      place();
      pill.classList.add("show");
      if (!drag) timer = setTimeout(hide, LINGER);
    }
    function hide() {
      pill.classList.remove("show");
      timer = setTimeout(away, FADE);
    }

    const onDown = (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      pill.setPointerCapture(e.pointerId);
      drag = { at: pointer(e), from: pos() };
      show();
    };
    const onMove = (e: PointerEvent) => {
      if (!drag) {
        // Scrolling under a pointer that's still isn't moving over it.
        if (e.movementX || e.movementY) show();
        return;
      }
      const track = view() - inset * 2 - (y ? pill.offsetHeight : pill.offsetWidth);
      if (track <= 0) return;
      const to = drag.from + ((pointer(e) - drag.at) * (size() - view())) / track;
      if (y) node.scrollTop = to;
      else node.scrollLeft = to;
    };
    const onUp = () => {
      if (!drag) return;
      drag = null;
      show();
    };

    node.addEventListener("scroll", show, { passive: true });
    pill.addEventListener("pointerdown", onDown);
    pill.addEventListener("pointermove", onMove);
    pill.addEventListener("pointerup", onUp);
    pill.addEventListener("pointercancel", onUp);
    pill.addEventListener("click", (e) => e.stopPropagation());

    return () => {
      node.removeEventListener("scroll", show);
      away();
      pill.remove();
    };
  };
}

/** The horizontal pill, as the editor's recent bar uses it: {@attach pillScrollX}. */
export const pillScrollX = pillScroll();

const floating = pillScroll({ axis: "y", inset: 6, min: 36, float: true });

/** Gives a pill to everything in the window that scrolls up and down. Call once per window. */
export function startPills() {
  const seen = new WeakSet<Element>();
  document.addEventListener(
    "scroll",
    ({ target: el }) => {
      if (!(el instanceof HTMLElement) || seen.has(el)) return;
      seen.add(el);
      if (el.dataset.bar || el.tagName === "TEXTAREA" || el === document.body || !/auto|scroll/.test(getComputedStyle(el).overflowY)) return;
      // Its own listener is in time for this scroll: the document hears of it first.
      floating(el);
    },
    true,
  );
}
