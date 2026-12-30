<script lang="ts">
  // Flatten, for what's selected, and what was flattened, to take out again (flat.svelte.ts).
  import Section from "./panel/Section.svelte";
  import { called } from "./flat.svelte";
  import type { Ed } from "./ed.svelte";

  let { ed }: { ed: Ed } = $props();
  const st = $derived(ed.st);
  const { flat } = $derived(ed);
  /** The most rows shown; the rest are a right-click away. */
  const MOST = 6;
</script>

{#if st.selected}
  <Section id="flatten" icon="flatten" title="Flatten">
    <button class="btn" onclick={flat.flattenPicked}>{st.many ? `Flatten ${called(st.picked)}` : `Flatten This ${called(st.picked)}`}</button>
    <p class="note">Makes {st.many ? "them" : "it"} part of the picture, so Fill and Select can reach {st.many ? "them" : "it"}. You can undo it later, even after a restart.</p>
  </Section>
{/if}
{#if flat.list.length}
  <Section id="flattened" icon="flatten" title="In the picture">
    {#each flat.list.slice(0, MOST) as f (f.at)}
      <div class="line">
        {f.name}<button class="link" disabled={f.over} title={f.over ? "Something was put over it since" : undefined} onclick={() => flat.unflatten(f.at)}>Unflatten</button>
      </div>
    {/each}
    {#if flat.list.length > MOST}<p class="note">And {flat.list.length - MOST} more. Right-click one on the picture to unflatten it.</p>{/if}
  </Section>
{/if}
