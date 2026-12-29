<script lang="ts">
  // What an image effect does, on a small picture.
  import { emptyDoc, type CanvasStyle } from "./doc";
  import { tornOutline } from "./effects";

  let { canvas }: { canvas: Partial<CanvasStyle> } = $props();
  const id = $props.id();
  const c = $derived({ ...emptyDoc().canvas, ...canvas });
  const [W, H] = [82, 56];
  /** Without room around it the picture is larger. */
  const f = $derived(c.padding > 0 || c.shadow ? { x: 13, y: 9, w: W - 26, h: H - 20 } : { x: 7, y: 7, w: W - 14, h: H - 14 });
  const torn = $derived(tornOutline(f, c.tornSides, 4.2, 5, c.edge));
  const line = $derived({ stroke: c.border ? c.borderColor : "none", "stroke-width": c.border ? 3 : 0 });
</script>

{#snippet shape(look: Record<string, unknown>)}
  {#if torn}<polygon points={torn.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")} {...look} />
  {:else}<rect x={f.x} y={f.y} width={f.w} height={f.h} rx={c.radius ? 7 : 0} {...look} />{/if}
{/snippet}

<svg viewBox="0 0 {W} {H}" aria-hidden="true">
  <defs>
    <filter id="{id}-s" x="-30%" y="-30%" width="160%" height="180%"><feDropShadow dx="0" dy="2.5" stdDeviation="2.6" flood-color="#000" flood-opacity=".5" /></filter>
    <clipPath id="{id}-c"><rect width={W} height={H} rx="6" /></clipPath>
    <!-- Whichever sides fade, it's shown at the bottom. -->
    <linearGradient id="{id}-f" x1="0" y1="0" x2="0" y2="1"><stop offset=".3" stop-color="#fff" /><stop offset="1" stop-color="#000" /></linearGradient>
    <mask id="{id}-m"><rect width={W} height={H} fill="url(#{id}-f)" /></mask>
  </defs>
  <g clip-path="url(#{id}-c)">
    <rect width={W} height={H} fill={c.padding > 0 && c.background ? c.background : "#c3c8d3"} />
    <g mask={c.edge === "fade" && c.tornSides ? `url(#${id}-m)` : undefined}>
      {@render shape({ fill: "#fff", ...line, filter: c.shadow ? `url(#${id}-s)` : undefined })}
      <rect x={f.x + 8} y={f.y + 9} width="20" height="4.5" rx="2" fill="#5f6880" />
      <rect x={f.x + 8} y={f.y + 17} width={f.w - 18} height="3" rx="1.5" fill="#a9b0bf" />
      <rect x={f.x + 8} y={f.y + 23} width={f.w - 28} height="3" rx="1.5" fill="#a9b0bf" />
    </g>
  </g>
</svg>
