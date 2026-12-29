<script module lang="ts">
  import { ADJUSTS, FILTERS, type Adjust, type Filter } from "./adjust";
  import type { Ed } from "./ed.svelte";

  /** How many of the picture's color settings aren't as they were. */
  export const changedColors = (ed: Ed) => ADJUSTS.filter((a) => ed.st.doc.adjust[a.key]).length;
</script>

<script lang="ts">
  // The picture's color adjustments, and how sharp it is.
  import SlideBar from "./panel/SlideBar.svelte";

  let { ed }: { ed: Ed } = $props();
  const s = $derived(ed.s);
  /** Filters are taken off too while it's held. */
  const adjusted = $derived(changedColors(ed) > 0 || FILTERS.some((f) => ed.st.doc.adjust[f.key]));

  const ICONS: Record<Exclude<keyof Adjust, Filter>, { line: string; fill?: string }> = {
    // A sun, a circle half filled, three colors overlapping, a color wheel, a curve.
    brightness: { line: "M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" },
    contrast: { line: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18", fill: "M12 3a9 9 0 0 1 0 18z" },
    saturation: { line: "M12 3a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11M8 10a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11M16 10a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11" },
    hue: { line: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6M12 3v6M12 15v6M4.2 7.5l5.2 3M14.6 13.5l5.2 3M19.8 7.5l-5.2 3M9.4 13.5l-5.2 3" },
    gamma: { line: "M4 3v17h17M4 20C5 11 11 6 20 5" },
    sharpen: { line: "M12 4L3.5 19.5h17z", fill: "M12 4l8.5 15.5H12z" },
  };
</script>

{#each ADJUSTS as a (a.key)}
  <SlideBar middle={!a.up} label={a.label} icon={ICONS[a.key]} value={ed.st.doc.adjust[a.key]} min={a.up ? 0 : -a.max} max={a.max} usual={0} onstart={s.beginLive} oninput={(v) => s.setAdjust({ [a.key]: v }, true)} onend={s.endLive} onback={s.forgetLive} />
{/each}
<button
  class="btn"
  disabled={!adjusted}
  onpointerdown={() => s.peek(true)}
  onpointerup={() => s.peek(false)}
  onpointerleave={() => s.peek(false)}
  onpointercancel={() => s.peek(false)}
  onkeydown={(e) => (e.key === " " || e.key === "Enter") && s.peek(true)}
  onkeyup={() => s.peek(false)}
  onblur={() => s.peek(false)}>Hold to see the original</button
>
