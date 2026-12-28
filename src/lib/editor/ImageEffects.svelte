<script module lang="ts">
  import { emptyDoc } from "./doc";
  import { EFFECT_PRESETS, KEPT, POINT_FIELDS } from "./effects";
  import type { Ed } from "./ed.svelte";

  /** Which Quick Effect the picture has, if any. "none" is one too. */
  export function effectOf(ed: Ed) {
    const have = ed.st.doc.canvas as Record<string, unknown>;
    return EFFECT_PRESETS.find((p) => {
      const want = { ...emptyDoc().canvas, ...p.canvas } as Record<string, unknown>;
      for (const k of POINT_FIELDS) want[k] = (want[k] as number) * ed.st.px;
      return Object.keys(want).every((k) => (KEPT as readonly string[]).includes(k) || have[k] === want[k]);
    });
  }
  export const NO_EFFECT = EFFECT_PRESETS[0];
</script>

<script lang="ts">
  // Quick Effects: one-click looks for the whole picture.
  import EffectPicture from "./EffectPicture.svelte";

  let { ed }: { ed: Ed } = $props();
  const now = $derived(effectOf(ed)?.id);
</script>

<div class="quick scenes" style:--n={3}>
  {#each EFFECT_PRESETS.slice(1) as p (p.id)}
    <button class={["q", { on: now === p.id }]} title={p.name} aria-label="{p.name} effect" aria-pressed={now === p.id} onclick={() => ed.s.applyEffect(p)}>
      <EffectPicture canvas={p.canvas} />
      <span>{p.name}</span>
    </button>
  {/each}
</div>
