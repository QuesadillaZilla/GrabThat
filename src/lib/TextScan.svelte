<script lang="ts">
  // Grab Text on the corner card (PRD IC-29): what was grabbed lands, a light passes down it and
  // marks the lines that were read, and it drops away while the slip with the copied text peels
  // off (CardNote.svelte).
  import { fitShape } from "./pile";
  import PilePicture from "./PilePicture.svelte";
  import type { Done } from "./Card.svelte";

  let { info, src }: { info: Done; src: string } = $props();

  const W = 168;
  const H = 104;
  /** When the light starts down the picture, and how long it takes (ms). */
  const START = 420;
  const PASS = 900;
  /** The lines that show: a long picture is cut off. */
  const marks = $derived.by(() => {
    const f = fitShape(info.width, info.height, W, H, info.scale);
    return info.marks.map(([x, y, w, h]) => ({ x: f.x + x * f.w - 1.5, y: f.y + y * f.h - 0.5, w: w * f.w + 3, h: h * f.h + 1 })).filter((m) => m.y < H && m.x < W);
  });
</script>

<div class="photo" style="--start:{START}ms;--pass:{PASS}ms" aria-hidden="true">
  <PilePicture {src} w={info.width} h={info.height} perPoint={info.scale} cardW={W} cardH={H} seed={1} alt="" />
  {#each marks as m, i (i)}
    <!-- As the light gets to it. -->
    <span class="mark" style="left:{m.x}px;top:{m.y}px;width:{m.w}px;height:{m.h}px;animation-delay:{START + (PASS * Math.max(0, m.y)) / H}ms"></span>
  {/each}
  <span class="glow"></span>
</div>
<div class="light" style="--start:{START}ms;--pass:{PASS}ms" aria-hidden="true"><span></span></div>

<style>
  .photo {
    position: absolute;
    inset: 0;
    overflow: hidden;
    border-radius: 12px;
    background: light-dark(#e3e4e9, #3b3b40);
    box-shadow:
      0 0 0 1px var(--rim),
      0 8px 18px light-dark(rgba(0, 0, 0, 0.22), rgba(0, 0, 0, 0.34));
    animation:
      land 0.32s cubic-bezier(0.3, 1.5, 0.5, 1) backwards,
      leave 0.4s 1.5s cubic-bezier(0.4, 0, 0.2, 1) forwards;
    transform: translate(-8px, 27px);
  }
  @keyframes land {
    from {
      opacity: 0;
      transform: translate(-8px, 27px) scale(0.55);
    }
  }
  @keyframes leave {
    to {
      opacity: 0;
      transform: translate(-14px, 64px) scale(0.94);
    }
  }
  .mark {
    position: absolute;
    border-radius: 2px;
    background: rgba(236, 94, 23, 0.42);
    animation: mark 0.16s backwards;
  }
  @keyframes mark {
    from {
      clip-path: inset(0 100% 0 0);
    }
  }
  /* It reaches a little past the photo's sides. */
  .light {
    position: absolute;
    inset: 0 -7px;
    transform: translate(-8px, 27px);
  }
  .light span {
    position: absolute;
    inset: 0 0 auto;
    height: 3px;
    border-radius: 2px;
    background: var(--tangerine);
    box-shadow: 0 0 10px 2px rgba(236, 94, 23, 0.6);
    opacity: 0;
    animation: down var(--pass) var(--start) linear;
  }
  /* Behind the light. In the photo, which cuts it off at its edges. */
  .glow {
    position: absolute;
    inset: -28px 0 auto;
    height: 28px;
    background: linear-gradient(rgba(236, 94, 23, 0), rgba(236, 94, 23, 0.4));
    opacity: 0;
    animation: down var(--pass) var(--start) linear;
  }
  @keyframes down {
    8% {
      opacity: 1;
      transform: translateY(8px);
    }
    90% {
      opacity: 1;
      transform: translateY(91px);
    }
    to {
      opacity: 0;
      transform: translateY(101px);
    }
  }
</style>
