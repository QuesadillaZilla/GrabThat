<script lang="ts">
  // Keeps the look showing in the panel as a Quick Style of your own. Only there for a new look.
  import { isStackLook } from "./stack";
  import { styleName } from "./styleNames";
  import { isNewLook, type StyledTool, type Styles } from "./styles";
  import type { Ed } from "./ed.svelte";

  let { ed, t }: { ed: Ed; t: StyledTool } = $props();
  const st = $derived(ed.st);
  /** Not saved yet, nor a look that's there already. */
  const fresh = $derived(isNewLook(t, st.lookOf(t), ed.own.of(t), st.applied[t]));

  async function keep() {
    try {
      const own = await ed.own.add(t, st.lookOf(t));
      // A look is named after its label, and that name can be the one that finds Stack.
      if (own && t === "arrow" && isStackLook({ name: styleName(t, own.look) })) return await ed.stack.take({ ...st.styles.arrow, ...st.lookOf(t) } as Styles["arrow"], null);
      st.flash(own ? `Added as "${own.name}". Double-click it to rename` : "That look is already in your looks", 4000);
    } catch (e) {
      st.flash(`Couldn't save your looks: ${e}`, 5000);
    }
  }
</script>

{#if fresh}<button class="link" title="Keep the current look as one of your own" onclick={keep}>Save Look</button>{/if}
