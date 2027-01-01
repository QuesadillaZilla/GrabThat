// Icons whose words slide out to the left (the title strip's, and the menu panel's top row) stay
// open over the whole pill. The left one steps aside for the right one's words, so moving left
// from those reaches it away from its place.

/** How far from its place the pill at `left` should rest, so that it covers the pointer at `x`.
    `words` is how far its words reach past the icon, and `most` how far it can have stepped aside. */
export function stay(left: number, words: number, x: number, most: number) {
  return Math.min(most, Math.max(0, left - words - x + 8)); // 8 in from its end, not on the edge
}

/** The same, for a button that's just been pointed at. `right`: its words slide
    out to the right. */
export function stayUnder(e: PointerEvent, most: number, right = false) {
  const button = e.currentTarget as HTMLElement;
  const words = button.querySelector<HTMLElement>(".words")!;
  const past = words.firstElementChild!.scrollWidth + parseFloat(getComputedStyle(words)[right ? "paddingLeft" : "paddingRight"]) - button.offsetWidth;
  // offsetLeft is its place in the row, however far it has moved from there.
  const left = (button.offsetParent?.getBoundingClientRect().left ?? 0) + button.offsetLeft;
  return right ? stay(-left - button.offsetWidth, past, -e.clientX, most) : stay(left, past, e.clientX, most);
}
