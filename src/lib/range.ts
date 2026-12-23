// Keeps a slider's azure fill in step with its value. The look itself is the shared
// `input[type="range"]` style in app.html, which paints the track up to `--f` (0 to 1).
// Use as `<input type="range" {@attach rangeFill(value)} …>`: passing the value re-runs it
// when the value changes without a drag (undo, picking another element).
export const rangeFill = (_value?: unknown) => (node: HTMLInputElement) => {
  const set = () => {
    const min = node.min === "" ? 0 : +node.min;
    const max = node.max === "" ? 100 : +node.max;
    const f = max > min ? (+node.value - min) / (max - min) : 0;
    node.style.setProperty("--f", String(Math.min(1, Math.max(0, f))));
  };
  set();
  queueMicrotask(set); // again once Svelte has written a changed value to the input
  node.addEventListener("input", set);
  return () => node.removeEventListener("input", set);
};
