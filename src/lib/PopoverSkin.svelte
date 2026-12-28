<script lang="ts">
  // A macOS popover's outline, shadow, edge and the light just inside it, drawn behind what's in
  // it. The one it's in needs `isolation: isolate`. `d` is from popoverPath.
  let { d, w, h }: { d: string; w: number; h: number } = $props();
  const id = $props.id();
</script>

<svg class="skin" width={w} height={h} aria-hidden="true">
  <defs>
    <clipPath id="{id}-inside"><path {d} /></clipPath>
    <linearGradient id="{id}-light" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2={h}>
      <stop class="top" offset="0" /><stop class="side" offset="0.14" /><stop class="side" offset="0.9" /><stop class="low" offset="1" />
    </linearGradient>
  </defs>
  <path class="edge" {d} />
  <path class="body" {d} />
  <g clip-path="url(#{id}-inside)" stroke="url(#{id}-light)" fill="none">
    <path stroke-width="2" {d} />
    <path stroke-width="1" {d} />
  </g>
</svg>

<style>
  .skin {
    position: absolute;
    left: 0;
    top: 0;
    z-index: -1;
    overflow: visible;
    filter: drop-shadow(0 4px 8px light-dark(rgba(0, 0, 0, 0.25), rgba(0, 0, 0, 0.3)));
  }
  .body {
    fill: light-dark(#fbfbfd, #2a2a2d);
  }
  .edge {
    stroke: light-dark(rgba(0, 0, 0, 0.22), rgba(0, 0, 0, 0.8));
    stroke-width: 1;
    fill: none;
  }
  /* The light is strongest along the top. */
  .top {
    stop-color: light-dark(rgba(255, 255, 255, 0.7), rgba(255, 255, 255, 0.18));
  }
  .side {
    stop-color: light-dark(rgba(255, 255, 255, 0.45), rgba(255, 255, 255, 0.114));
  }
  .low {
    stop-color: light-dark(rgba(255, 255, 255, 0.45), rgba(255, 255, 255, 0.1));
  }
</style>
