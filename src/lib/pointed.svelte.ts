// What the pointer is on, on the corner card. Another app is usually active while the card is up,
// and a page whose app isn't gets no mouse moves: nothing lights up and no tooltip comes. So the
// app says where the pointer is (`watch_card` in capture/card.rs), and the page does the rest.
// What's pointed at has `data-over`; a tooltip's words are in `data-tip`.

/** How long the pointer rests before a tooltip comes (ms). */
const REST = 900;
/** How far below the pointer it comes, and how close to the window's edge it may be. */
const BELOW = 18;
const EDGE = 4;

/** Where a tooltip of this size goes in a window of that size: below the pointer, or above it if
 *  there's no room, and never over an edge. */
export function tipAt([x, y]: [number, number], [w, h]: [number, number], [W, H]: [number, number]) {
  const below = y + BELOW;
  return {
    x: Math.max(EDGE, Math.min(x - 8, W - w - EDGE)),
    y: below + h <= H - EDGE ? below : Math.max(EDGE, y - h - 8),
  };
}

export class Pointed {
  tip = $state<{ text: string; x: number; y: number } | null>(null);
  #over: Element | null = null;
  #on: Element | null = null;
  #spot: [number, number] = [0, 0];
  #wait: ReturnType<typeof setTimeout> | undefined;

  /** The pointer is here, in the window's points, or with null not on the card. */
  at(at: [number, number] | null, root?: HTMLElement) {
    const hit = at && document.elementFromPoint(...at);
    const inside = hit && root?.contains(hit) ? hit : null;
    const button = inside?.closest("button") ?? null;
    if (button !== this.#over) {
      this.#over?.removeAttribute("data-over");
      button?.setAttribute("data-over", "");
      this.#over = button;
    }
    const on = inside?.closest("[data-tip]") ?? null;
    if (at) this.#spot = at;
    // One that's up stays while the pointer moves about on the same thing.
    if (on === this.#on && this.tip) return;
    clearTimeout(this.#wait);
    this.tip = null;
    this.#on = on;
    if (on) this.#wait = setTimeout(() => this.#show(), REST);
  }

  #show() {
    const text = this.#on?.isConnected ? this.#on.getAttribute("data-tip") : null;
    if (text) this.tip = { text, x: this.#spot[0], y: this.#spot[1] };
  }

  /** Puts the tooltip where it fits, once its size is known. */
  fit = (el: HTMLElement) => {
    const { x, y } = tipAt(this.#spot, [el.offsetWidth, el.offsetHeight], [innerWidth, innerHeight]);
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
  };
}
