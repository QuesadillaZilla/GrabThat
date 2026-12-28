<script lang="ts">
  import type { Seam } from "./cutout";
  import Segments from "./panel/Segments.svelte";
  import { AXES, CUTS } from "./props/choices";
  import type { Ed } from "./ed.svelte";

  let { ed, part }: { ed: Ed; part?: string } = $props();
  const st = $derived(ed.st);
  const n = $derived(st.doc.cuts.length);
</script>

{#if !part || part === "cut"}
  <Segments named label="What to remove" value={st.cutOpts.axis} options={AXES} onpick={(id) => (st.cutOpts.axis = id as "x" | "y")} />
  <Segments named label="Edge" value={st.cutOpts.seam} options={CUTS} onpick={(id) => (st.cutOpts.seam = id as Seam)} />
{/if}
{#if (!part && n) || part === "cuts"}
  <div class="line">Cuts<b>{n ? `${n}, now ${st.imgW} × ${st.imgH} px` : "None yet"}</b></div>
  <button class="btn" disabled={!n} onclick={ed.ptr.clearCuts}>Remove all cuts</button>
{/if}
{#if !part}<p class="note">Drag across the part to remove. The two sides join up.</p>{/if}
