// Going through a pile of captures by scrolling, by touch or with the arrow keys
// (docs/MENU-AND-CARD-SPEC.md, "Scrolling and keys"). The pile has one continuous position, so
// the cards follow the fingers, and it always comes to rest on a whole card.
import { still } from "./motion";
import { os } from "./platform";

/** Points of scrolling, and of dragging a finger, to one card. */
const PER_CARD = 92;
const PER_CARD_TOUCH = 56;
/** How far past either end it can be pulled, in cards. */
const GIVE = 0.14;

export class Browse {
  /** The card in front, counted from the newest. */
  at = $state(0);
  /** Where the pile is right now; the same as `at` when it's still. */
  pos = $state(0);
  /** It's being moved, so the cards follow `pos` with no easing of their own. */
  gliding = $state(false);
  /** Since it was last scrolled the pointer hasn't moved: the buttons stay away. */
  quiet = $state(false);

  #last: () => number;
  #goal = 0;
  #from = 0;
  #way = 0;
  #count = 0;
  #held = false;
  #frame = 0;
  #clock = 0;
  #idle: ReturnType<typeof setTimeout> | undefined;
  #scrolled = 0;
  #quietAt = 0;
  #was: { x: number; y: number } | null = null;
  #touch: number | null = null;

  /** `last` gives the furthest card back. */
  constructor(last: () => number) {
    this.#last = last;
  }

  #clamp = (v: number) => Math.max(0, Math.min(this.#last(), v));

  /** Brings a card to the front; the cards ease to their places. */
  go(at: number) {
    this.#stop();
    this.at = this.pos = this.#clamp(at);
  }

  /** Stops where it was heading. */
  rest() {
    if (this.gliding) this.go(Math.round(this.#goal));
  }

  reset() {
    this.go(0);
    this.quiet = false;
    this.#was = null;
  }

  #stop() {
    cancelAnimationFrame(this.#frame);
    clearTimeout(this.#idle);
    this.#frame = 0;
    this.#held = false;
    this.gliding = false;
  }

  #begin() {
    this.quiet = true;
    this.#quietAt = performance.now();
    if (this.gliding) return;
    this.gliding = true;
    this.#goal = this.#from = this.pos = this.at;
    this.#way = this.#count = 0;
  }

  #run() {
    if (this.#frame) return;
    this.#clock = performance.now();
    const step = (now: number) => {
      const dt = Math.max(0, Math.min(40, now - this.#clock));
      this.#clock = now;
      this.pos += (this.#goal - this.pos) * (still() ? 1 : 1 - Math.exp(-dt / (this.#held ? 32 : 75)));
      if (!this.#held && Math.abs(this.#goal - this.pos) < 0.004) return this.go(this.#goal);
      this.#frame = requestAnimationFrame(step);
    };
    this.#frame = requestAnimationFrame(step);
  }

  /** Follows the fingers by part of a card. */
  #pull(by: number) {
    this.#begin();
    this.#held = true;
    this.#count++;
    if (Math.abs(by) > 0.001) this.#way = Math.sign(by);
    this.#goal = Math.max(-GIVE, Math.min(this.#last() + GIVE, this.#goal + by));
    if (still()) return;
    this.#run();
  }

  /** The fingers stopped: on to a whole card, the way they were going. */
  #settle = () => {
    this.#held = false;
    const moved = this.#goal - this.#from;
    const near = Math.round(this.#goal);
    this.#goal = this.#clamp(
      this.#count <= 2 && Math.abs(moved) < 1 && this.#way
        ? this.#from + this.#way
        : Math.abs(this.#goal - near) < 0.12
          ? near
          : this.#way > 0
            ? Math.ceil(this.#goal - 0.12)
            : Math.floor(this.#goal + 0.12),
    );
    this.#run();
  };

  /** One card older (1) or newer (-1); Infinity goes to an end. */
  nudge(by: number) {
    if (this.#last() < 1) return;
    this.#begin();
    clearTimeout(this.#idle);
    this.#held = false;
    this.#goal = this.#clamp(Math.round(this.#goal) + by);
    this.#run();
  }

  /** The pointer moved: the buttons may come back. */
  stir(x: number, y: number) {
    const was = this.#was;
    if (was && Math.hypot(x - was.x, y - was.y) < 4) return;
    this.#was = { x, y };
    if (was && !this.gliding && performance.now() - this.#quietAt > 220) this.quiet = false;
  }

  key(e: KeyboardEvent): boolean {
    // The older cards lie up and to the right, behind the front one.
    const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, End: Infinity, Home: -Infinity }[e.key];
    if (!by || e.metaKey || e.ctrlKey || e.altKey) return false;
    e.preventDefault();
    this.nudge(by);
    return true;
  }

  wheel = (e: WheelEvent) => {
    e.preventDefault();
    // Fingers down is older, whichever way the Mac is set to scroll. Safari's engine says which.
    // Elsewhere it's a mouse wheel turned toward you.
    const natural = (e as WheelEvent & { webkitDirectionInvertedFromDevice?: boolean }).webkitDirectionInvertedFromDevice ?? os === "mac";
    const by = (e.deltaMode === 1 ? e.deltaY * 20 : e.deltaY) * (natural ? -1 : 1);
    if (!by || this.#last() < 1) return;
    const now = performance.now();
    const gap = now - this.#scrolled;
    this.#scrolled = now;
    // A notch of a mouse wheel: one big step on its own.
    if (Math.abs(by) >= 80 && gap > 45) return this.nudge(Math.sign(by));
    this.#pull(by / PER_CARD);
    clearTimeout(this.#idle);
    this.#idle = setTimeout(this.#settle, 85);
  };

  /** For {@attach}: scrolling and touch on an element. */
  attach = (el: HTMLElement) => {
    const start = (e: TouchEvent) => (this.#touch = e.touches[0].clientY);
    const move = (e: TouchEvent) => {
      if (this.#touch === null || this.#last() < 1) return;
      e.preventDefault();
      const by = e.touches[0].clientY - this.#touch;
      if (!this.gliding && Math.abs(by) < 5) return;
      this.#pull(by / PER_CARD_TOUCH);
      this.#count = 9;
      this.#touch = e.touches[0].clientY;
    };
    const end = () => {
      if (this.gliding && this.#held) this.#settle();
      this.#touch = null;
    };
    const o = { passive: false };
    el.addEventListener("wheel", this.wheel, o);
    el.addEventListener("touchstart", start, o);
    el.addEventListener("touchmove", move, o);
    el.addEventListener("touchend", end);
    return () => {
      this.#stop();
      el.removeEventListener("wheel", this.wheel);
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
    };
  };
}
