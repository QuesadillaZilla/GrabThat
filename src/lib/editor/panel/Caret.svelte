<script lang="ts">
  // The small arrow of what opens.
  let { to = "down", size = 8 }: { to?: "down" | "up" | "right"; size?: number } = $props();
</script>

<svg class={to} width={size} height={size} viewBox="0 0 8 8" aria-hidden="true"><path d="M1 2.5L4 5.5L7 2.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" /></svg>

<style>
  svg {
    flex: none;
    color: var(--text-5);
    transition: transform 0.15s;
  }
  .up {
    transform: rotate(180deg);
  }
  .right {
    transform: rotate(-90deg);
  }
</style>
