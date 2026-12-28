<script module lang="ts">
  import { QUICK, type StyledTool } from "./styles";
  /** Rows as even as they come. */
  const cols = (t: StyledTool) => {
    const n = QUICK[t].length;
    return t === "spotlight" ? 2 : n > 8 ? 5 : n <= 4 ? n : n <= 6 ? 3 : 4;
  };
</script>

<script lang="ts">
  // A tool's Quick Styles: a named picture for each, and the ones you've saved yourself.
  import { faint, quickSvg, SCENES } from "./preview";
  import { hasStyle, sameLook, type Look, type Quick, type Styles } from "./styles";
  import YourStyles from "./YourStyles.svelte";
  import type { Ed } from "./ed.svelte";

  let { ed, t }: { ed: Ed; t: StyledTool } = $props();
  const st = $derived(ed.st);
  const now = $derived(st.lookOf(t));
  /** The style of your own in use, if it's one of those. */
  const mine = $derived(ed.own.of(t).find((o) => !Object.keys(o.look).some((k) => st.mixed(k)) && sameLook(o.look, now)) ?? null);
  /** Each with its look: the style over the tool's current one. */
  const tiles = $derived(
    (QUICK[t] as Quick<Look>[]).map((q) => ({
      q,
      on: !mine && !Object.keys(q.style).some((k) => st.mixed(k)) && hasStyle(now, q.style),
      look: { ...st.styles[t], ...q.style } as Styles[StyledTool],
    })),
  );
</script>

<div class={["quick", t, { scenes: SCENES.includes(t) }]} style:--n={cols(t)}>
  {#each tiles as { q, on, look } (q.name)}
    <button class={["q", faint(t, look), { on }]} title={q.name} aria-label="{q.name} style" aria-pressed={on} onclick={() => ed.s.applyQuick(t, q.style)}>
      {@html quickSvg(t, look)}
      <span>{q.short ?? q.name}</span>
    </button>
  {/each}
</div>
{#if ed.own.of(t).length}{#key t}<YourStyles {ed} {t} {mine} />{/key}{/if}
