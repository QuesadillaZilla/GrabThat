<script module lang="ts">
  /** The headings that aren't a tool's own. */
  const ICONS = {
    styles: "M12 3a9 9 0 1 0 0 18c1.4 0 2-.9 2-2 0-1.6 1-2.5 2.5-2.5H18a3 3 0 0 0 3-3C21 7.5 17 3 12 3zM7.5 12v.01M9.5 8v.01M14.5 8v.01",
    effects: "M4 18.5L14.5 8l1.8 1.8L5.8 20.3zM19 3v4M17 5h4M7 4v4M5 6h4M19 14v4M17 16h4",
    turn: "M20 12a8 8 0 1 1-2.5-5.8M20 3v5h-5",
    shared: "M4 4h11v11H4zM9 9h11v11H9z",
    lineup: "M4 3v18M8 6h12v4H8zM8 14h7v4H8z",
    image: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9v.01",
    filters: "M12 3.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11M8.5 9.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11M15.5 9.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11",
    colors: "M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4",
    size: "M4 14v6h6M20 10V4h-6M4 20l7-7M20 4l-7 7",
    snap: "M5 4h5v8a2 2 0 0 0 4 0V4h5v8a7 7 0 0 1-14 0zM5 8h5M14 8h5",
    copy: "M9 9h11v11H9zM5 15H4V4h11v1",
    copyall: "M8 8h12v12H8zM4 16V4h12M11 12h6M11 16h6",
    done: "M5 12.5l4.5 4.5L19 7.5",
    cancel: "M6 6l12 12M18 6L6 18",
    stack: "M4 5v6M4 8h15M16 5l3 3-3 3M20 13v6M20 16H9M12 13l-3 3 3 3",
    flatten: "M12 3v8M8.5 7.5L12 11l3.5-3.5M5 14.5l7 3 7-3M5 18.5l7 3 7-3",
    words: "M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3M8 9h8M12 9v7",
  };
  export type HeadIconName = keyof typeof ICONS;
</script>

<script lang="ts">
  // The small icon before a side panel heading: one of the above, or a tool's own.
  import type { Tool } from "../doc";
  import { TOOLS } from "../tools";

  let { name, tool, size = 14 }: { name?: HeadIconName; tool?: Tool; size?: number } = $props();
  const d = $derived(name ? ICONS[name] : TOOLS.find((t) => t.id === tool)?.icon);
</script>

{#if d}
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path {d} /></svg>
{/if}

<style>
  svg {
    flex: none;
    margin-right: 6px;
    vertical-align: -2.5px;
  }
</style>
