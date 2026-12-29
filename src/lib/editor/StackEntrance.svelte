<script lang="ts">
  // The Stack tool (stack.ts) being found: the arrow look that was given its name lifts off the side
  // panel, is redrawn on the way in its own color, gets a second arrow, and becomes the button in the
  // toolbar. Without a look to lift (it was found in 0.4.4), the card opens under the button instead.
  // A click or a key goes straight to the end.
  import { faint, quickSvg } from "./preview";
  import type { Entrance } from "./stackMode.svelte";
  import { COLORS, partner } from "./stack";
  import { TOOLS } from "./tools";

  let { look, tile, skips, onland, onend }: Entrance & { onland: () => void; onend: () => void } = $props();

  const SIZE = 150;
  /** How big the icon is drawn on the card, whose own box is 24 by 24. */
  const ICON = 108;
  /** The icon's lines, in the order they're drawn: the first arrow's three, then the second's. */
  const LINES = TOOLS.find((t) => t.id === "stack")!.icon.split(/(?=M)/);
  /** When each starts, and for how long (ms). */
  const DRAWN = [[330, 90], [400, 380], [740, 150], [950, 90], [1020, 360], [1340, 150]];
  const LEAVES = 1780;
  const color = $derived(look.color);
  /** The look itself, without its label. */
  const plain = $derived(quickSvg("arrow", { ...look, label: "none", text: "" }));

  let card = $state<HTMLElement>();
  let burst = $state<HTMLElement>();
  let timers: ReturnType<typeof setTimeout>[] = [];
  let landed = false;
  const box = (r: { left: number; top: number; width: number; height: number }, radius: number) => ({
    ...Object.fromEntries((["left", "top", "width", "height"] as const).map((k) => [k, `${r[k]}px`])),
    borderRadius: `${radius}px`,
  });
  /** The new button, or More if it's waiting there. Measured each time, as the bar can shift. */
  const button = () => (document.querySelector('.tools [data-tool="stack"]') ?? document.querySelector(".tools .morebtn"))?.getBoundingClientRect();

  function land() {
    if (landed) return;
    landed = true;
    timers.forEach(clearTimeout);
    const r = button();
    if (r && burst) {
      burst.style.left = `${r.left + r.width / 2}px`;
      burst.style.top = `${r.top + r.height / 2}px`;
      [...burst.children].forEach((e, i) => {
        const turn = `rotate(${(i + 0.5) / COLORS.length}turn)`;
        e.animate(
          [
            { opacity: 0, transform: `${turn} translateX(18px) scaleX(0.4)` },
            { opacity: 1, transform: `${turn} translateX(32px)`, offset: 0.4 },
            { opacity: 0, transform: `${turn} translateX(46px) scaleX(0.2)` },
          ],
          { duration: 600, delay: 100, easing: "ease-out", fill: "backwards" },
        );
      });
    }
    onland();
    timers = [setTimeout(onend, 720)];
  }
  function skip() {
    if (landed || !skips) return;
    if (card) card.style.display = "none";
    land();
  }

  /** From the panel, or from nothing, to under the button. */
  function fly(card: HTMLElement) {
    const to = button();
    if (!to) return land();
    const left = Math.max(8, Math.min(innerWidth - SIZE - 8, to.left + (to.width - SIZE) / 2));
    const end = { left, top: to.bottom + 14, width: SIZE, height: SIZE };
    const from = tile?.isConnected ? tile.getBoundingClientRect() : null;
    const old = card.querySelector<SVGElement>(".old svg")!;
    const seen = from && tile!.querySelector("svg")?.getBoundingClientRect();
    if (from && seen) {
      const up = { left: from.left - 8, top: from.top - 10, width: from.width + 12, height: from.height + 8 };
      card.animate([box(from, 9), { ...box(up, 12), offset: 0.18 }, box(end, 26)], { duration: 1000, delay: 150, easing: "cubic-bezier(.45, .05, .25, 1)", fill: "both" });
      tile!.animate([{ opacity: 0.25 }, { opacity: 0.25, offset: 0.7 }, { opacity: 1 }], { duration: 2000 });
      // From where it is in the tile to where the icon's first arrow is, and as long. Its line is 44 of the 50 its picture is wide.
      old.style.width = `${seen.width}px`;
      const rise = seen.top + seen.height / 2 - from.top - from.height / 2;
      old.animate(
        [{ transform: `translate(-50%, -50%) translate(0, ${rise}px)` }, { transform: `translate(-50%, -50%) translate(${ICON * -0.021}px, ${ICON / -6}px) scale(${(ICON * 15) / 24 / (seen.width * 0.88)})` }],
        { duration: 300, delay: 150, easing: "ease-in-out", fill: "both" },
      );
      old.animate([{ opacity: 1 }, { opacity: 0.3, offset: 0.3 }, { opacity: 0 }], { duration: 560, delay: 330, fill: "both" });
    } else {
      old.style.display = "none";
      Object.assign(card.style, box(end, 26));
      card.animate([{ opacity: 0, transform: "translateY(-20px) scale(0.7)" }, { opacity: 1, transform: "none" }], { duration: 300, easing: "ease-out" });
    }
    card.style.visibility = "visible";
    card.querySelectorAll(".new path").forEach((p, i) => {
      const [delay, duration] = DRAWN[i];
      p.animate([{ strokeDashoffset: 1, opacity: 0 }, { strokeDashoffset: 0.95, opacity: 1, offset: 0.02 }, { strokeDashoffset: 0, opacity: 1 }], { duration, delay, easing: "ease-out", fill: "both" });
    });
    timers.push(
      setTimeout(() => {
        const [a, b] = [card.getBoundingClientRect(), button() ?? to];
        const go = (k: number) => `translate(${(b.left + b.width / 2 - a.left - a.width / 2) * k}px, ${(b.top + b.height / 2 - a.top - a.height / 2) * k}px)`;
        card.animate([{ transform: "none", opacity: 1 }, { transform: `${go(0.92)} scale(0.34)`, opacity: 1, offset: 0.85 }, { transform: `${go(1)} scale(0.3)`, opacity: 0 }], { duration: 480, easing: "ease-in", fill: "forwards" });
        timers.push(setTimeout(land, 360));
      }, LEAVES),
    );
  }

  $effect(() => {
    // Once the bar has made room.
    const frame = requestAnimationFrame(() => card && fly(card));
    return () => {
      cancelAnimationFrame(frame);
      timers.forEach(clearTimeout);
    };
  });
</script>

<svelte:window onkeydowncapture={(e) => !e.repeat && skip()} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class={["over", { skips }]} aria-hidden="true" onpointerdown={skip}>
  <div class={["card", faint("arrow", { ...look, label: "none" })]} bind:this={card}>
    <div class="old">{@html plain}</div>
    <svg class="new" width={ICON} height={ICON} viewBox="0 0 24 24">
      {#each LINES as d, i (i)}<path {d} pathLength="1" stroke={i < 3 ? color : partner(color)} />{/each}
    </svg>
  </div>
  <div class="burst" bind:this={burst}>{#each COLORS as c (c)}<i style:background={c}></i>{/each}</div>
</div>

<style>
  .over {
    position: fixed;
    inset: 0;
    z-index: 70;
    overflow: hidden;
    pointer-events: none;
  }
  .over.skips {
    pointer-events: auto;
  }
  .card {
    position: absolute;
    visibility: hidden; /* until it's in place */
    overflow: hidden;
    background: light-dark(#f6f6f8, #28282b);
    box-shadow: 0 10px 32px rgba(0, 0, 0, 0.28);
  }
  .old :global(svg),
  .new {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
  }
  .new {
    fill: none;
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
    stroke-dasharray: 1 1;
  }
  /* A white or black look keeps its edge, as on its tile (SidePanel.svelte). */
  .pale {
    --edge: light-dark(#8e8e93, transparent);
  }
  .dark {
    --edge: light-dark(transparent, #c7c7cc);
  }
  .card:is(.pale, .dark) :is(.old, .new) {
    filter: drop-shadow(1px 0 0 var(--edge)) drop-shadow(-1px 0 0 var(--edge)) drop-shadow(0 1px 0 var(--edge)) drop-shadow(0 -1px 0 var(--edge));
  }
  .burst {
    position: absolute;
  }
  .burst i {
    position: absolute;
    left: -6px;
    top: -1.5px;
    width: 12px;
    height: 3px;
    border-radius: 2px;
    opacity: 0;
  }
</style>
