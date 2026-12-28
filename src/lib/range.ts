// Keeps a slider's azure fill in step with its value. The look itself is the shared
// `input[type="range"]` style in app.html, which paints the track up to `--f` (0 to 1).
// Use as `<input type="range" {@attach rangeFill(value)} …>`: passing the value re-runs it
// when the value changes without a drag (undo, picking another element). `from` is where the
// fill starts, for a slider with its zero in the middle.
export const rangeFill = (_value?: unknown, from?: number) => (node: HTMLInputElement) => {
  const set = () => {
    const min = node.min === "" ? 0 : +node.min;
    const max = node.max === "" ? 100 : +node.max;
    const at = (v: number) => (max > min ? Math.min(1, Math.max(0, (v - min) / (max - min))) : 0);
    const f = at(+node.value);
    const zero = from === undefined ? 0 : at(from);
    node.style.setProperty("--f", String(Math.max(f, zero)));
    if (from === undefined) return;
    node.style.setProperty("--f0", String(Math.min(f, zero)));
    node.style.setProperty("--mid", "1");
  };
  set();
  queueMicrotask(set); // again once Svelte has written a changed value to the input
  node.addEventListener("input", set);
  return () => node.removeEventListener("input", set);
};
