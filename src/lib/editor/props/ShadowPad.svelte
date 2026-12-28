<script lang="ts" module>
  import type { Shadow } from "../shadow";
  /** The last one switched off, for the settings of the next. */
  let last: Shadow = true;
</script>

<script lang="ts">
  // Which way the shadow falls: nine dots, the middle one a soft glow all round. The one in use
  // again turns the shadow off.
  import { reshade } from "../shadow";
  import { shadowNow } from "./shadows";
  import type { Ed } from "../ed.svelte";

  let { ed, big = false }: { ed: Ed; big?: boolean } = $props();
  const NAMES = ["up and left", "up", "up and right", "left", "all round", "right", "down and left", "down", "down and right"];
  const shadow = $derived(shadowNow(ed));
  const dir = $derived(!shadow.now || shadow.mixed("dir") ? 0 : shadow.now.dir);

  function pick(to: number) {
    if (to === dir) {
      last = shadow.raw!;
      ed.s.setProp("shadow", false);
    } else if (shadow.now) ed.s.setShadow({ dir: to });
    else ed.s.setProp("shadow", reshade(last, { dir: to }));
  }
</script>

<div class={["pad", { big }]} role="group" aria-label={shadow.now ? (dir ? "Shadow direction" : "Shadow direction: mixed") : "Shadow: off"}>
  {#each NAMES as name, i (i)}
    <button class={{ on: dir === i + 1 }} aria-label="Shadow {name}" aria-pressed={dir === i + 1} title={dir === i + 1 ? "Turn the shadow off" : `Shadow ${name}`} onclick={() => pick(i + 1)}><i></i></button>
  {/each}
</div>

<style>
  .pad {
    box-sizing: border-box;
    width: 58px;
    height: 58px;
    padding: 4px;
    border-radius: 12px;
    display: grid;
    grid-template: repeat(3, 1fr) / repeat(3, 1fr);
    background: var(--tile);
  }
  .big {
    width: 96px;
    height: 96px;
  }
  button {
    padding: 0;
    border: 0;
    border-radius: 5px;
    background: none;
    display: grid;
    place-items: center;
    cursor: default;
  }
  button:focus-visible {
    outline: 2px solid var(--azure);
  }
  i {
    width: 3px;
    height: 3px;
    border-radius: 50%;
    background: var(--text-5);
    opacity: 0.6;
  }
  button:hover i {
    width: 5px;
    height: 5px;
    opacity: 1;
  }
  .on {
    background: var(--chosen);
  }
  .on i {
    width: 4px;
    height: 4px;
    opacity: 1;
    background: var(--text);
  }
</style>
