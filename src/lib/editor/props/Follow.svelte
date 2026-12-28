<script lang="ts">
  // "Follow the text": a drag marks only the words it goes over, a strip for each line.
  import SwitchLine from "./SwitchLine.svelte";
  import type { Ed } from "../ed.svelte";

  let { ed }: { ed: Ed } = $props();
  const { s, st, words } = $derived(ed);
</script>

{#if !st.many}
  <SwitchLine label="Follow the text" title="Marks only the words, a strip for each line. Away from words you get a normal box." on={s.followOn} onflip={() => s.flipFollow()} />
  {#if st.follows && words.busy}
    <p class="note" role="status">Finding the words…</p>
  {:else if st.follows && words.error}
    <p class="note">The words couldn't be read, so you get a normal box.</p>
  {/if}
{/if}
