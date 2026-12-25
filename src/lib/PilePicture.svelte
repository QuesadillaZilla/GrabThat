<script lang="ts">
  // A capture on a pile's card (the menu and the corner card), whatever its shape: it fills the
  // card, or sits on a blurred copy of itself, or shows its start with a torn edge. Only for
  // looking at: what's copied, saved, dragged or pinned is always the whole capture.
  import { fitShape, tornEdge } from "./pile";

  let {
    src,
    w,
    h,
    perPoint,
    cardW,
    cardH,
    seed,
    alt,
  }: {
    /** The whole capture made smaller, or only its start if that's all that shows. */
    src: string;
    /** The capture's own size in pixels; null if only the picture knows (its edits changed it). */
    w: number | null;
    h: number | null;
    perPoint: number;
    cardW: number;
    cardH: number;
    /** The same tear every time. */
    seed: number;
    alt: string;
  } = $props();

  let natural = $state<{ w: number; h: number } | null>(null);
  let broken = $state(false);
  function loaded(e: Event) {
    const { naturalWidth: w, naturalHeight: h } = e.currentTarget as HTMLImageElement;
    broken = false;
    natural = { w, h };
  }
  const size = $derived(w && h ? { w, h } : natural);
  const fit = $derived(size && fitShape(size.w, size.h, cardW, cardH, perPoint));
  const clip = $derived(fit?.tear ? tornEdge(fit.tear, cardW, cardH, seed) : "none");
</script>

{#if fit?.blur && !broken}<span class="behind"><img class="haze" {src} alt="" aria-hidden="true" draggable="false" /></span>{/if}
<span class={["sharp", { torn: fit?.tear, lifted: fit?.blur && !fit.tear }]}>
  <span style:clip-path={clip}>
    <img
      {src}
      {alt}
      draggable="false"
      style={fit ? `left:${fit.x}px;top:${fit.y}px;width:${fit.tear === "right" ? "auto" : `${fit.w}px`};height:${fit.tear === "bottom" ? "auto" : `${fit.h}px`}` : "opacity:0"}
      style:visibility={broken ? "hidden" : null}
      onload={loaded}
      onerror={() => (broken = true)}
    />
  </span>
</span>

<style>
  /* Clipped here too: Safari's engine lets a blurred picture out past the card's round corners
     while the card is turned. */
  .behind {
    position: absolute;
    inset: 0;
    clip-path: inset(0 round 12px);
  }
  .haze {
    position: absolute;
    left: -18px;
    top: -18px;
    width: calc(100% + 36px);
    height: calc(100% + 36px);
    object-fit: cover;
    filter: blur(11px) saturate(1.35) brightness(0.82);
  }
  .sharp,
  .sharp > span {
    position: absolute;
    inset: 0;
  }
  .sharp img {
    position: absolute;
    max-width: none;
  }
  .lifted {
    filter: drop-shadow(0 1px 5px rgba(0, 0, 0, 0.45));
  }
  .torn {
    filter: drop-shadow(0 1.5px 1.5px rgba(0, 0, 0, 0.4));
  }
</style>
