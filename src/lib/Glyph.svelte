<script lang="ts">
  // GrabThat's mark: a card lifting out of its dashed spot (the menu bar glyph), in the
  // surrounding text colour.
  let { size = 16 }: { size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 18 18" aria-hidden="true">
  <path
    d="M1.75 14.7v.55a1 1 0 0 0 1 1h.55M12.2 16.25h.55a1 1 0 0 0 1-1v-.55M1.75 9.55V9a1 1 0 0 1 1-1h.55M12.2 8h.55a1 1 0 0 1 1 1v.55M5.2 16.25h1.6M8.7 16.25h1.6M5.2 8h1.6M8.7 8h1.6M1.75 11.45v1.35M13.75 11.45v1.35"
    fill="none"
    stroke="currentColor"
    stroke-width="1.1"
    stroke-linecap="round"
    stroke-linejoin="round"
  />
  <rect x="5" y="2.25" width="11.25" height="8.5" rx="2" fill="currentColor" transform="rotate(-9 10.6 6.5)" />
</svg>

<style>
  svg {
    flex: none;
    pointer-events: none;
  }
</style>
