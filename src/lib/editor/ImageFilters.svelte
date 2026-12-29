<script module lang="ts">
  import { FILTERS, noFilters, type Filter } from "./adjust";
  import type { Ed } from "./ed.svelte";

  /** How many filters the picture has. */
  export const filtersOn = (ed: Ed) => FILTERS.filter((f) => ed.st.doc.adjust[f.key]).length;
</script>

<script lang="ts">
  // Filters on the whole picture: one at a time. A click puts it on, in place of another, or takes it off.
  import SlideBar from "./panel/SlideBar.svelte";

  let { ed }: { ed: Ed } = $props();
  const s = $derived(ed.s);
  const a = $derived(ed.st.doc.adjust);
  const id = $props.id();
  const pick = (f: Filter) => s.setAdjust({ ...noFilters(), ...(a[f] ? {} : { [f]: 100 }) });
  const LOOKS = { gray: "grayscale(1)", sepia: "sepia(1)", invert: "invert(1)" };
</script>

<div class="quick scenes" style:--n={3}>
  {#each FILTERS as f (f.key)}
    <button class={["q", { on: a[f.key] > 0 }]} title={f.label} aria-label="{f.label} filter" aria-pressed={a[f.key] > 0} onclick={() => pick(f.key)}>
      <svg viewBox="0 0 82 56" aria-hidden="true" style:filter={LOOKS[f.key]}>
        <clipPath id="{id}-{f.key}"><rect width="82" height="56" rx="6" /></clipPath>
        <g clip-path="url(#{id}-{f.key})">
          <rect width="82" height="56" fill="#8fc7ee" />
          <circle cx="60" cy="16" r="7" fill="#ffd34d" />
          <path d="M-4 56L24 20L46 46L56 34L86 60z" fill="#3f8f5f" />
          <path d="M24 20l8 9.5-5 3-4-3-4 3-3-3z" fill="#fff" />
        </g>
      </svg>
      <span>{f.key === "gray" ? "Gray" : f.label}</span>
    </button>
  {/each}
</div>
{#each FILTERS.filter((f) => a[f.key]) as f (f.key)}
  <SlideBar label={f.label} value={a[f.key]} min={1} max={100} step={1} unit="%" usual={100} onstart={s.beginLive} oninput={(v) => s.setAdjust({ [f.key]: v }, true)} onend={s.endLive} onback={s.forgetLive} />
{/each}
