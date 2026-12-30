<script lang="ts">
  // The Dev menu being found (dev.ts), like the Stack tool's entrance: the icon lifts off About,
  // spins, turns into the menu's own icon, and drops into the sidebar. A click or a key goes
  // straight to the end.
  import appIcon from "$lib/assets/about-icon.png";
  import { CONFETTI, DEV_ICON } from "./devIcon";

  let { from, to, onland, onend }: { /** Where the icon was, if it was in this window. */ from: DOMRect | null; to: HTMLElement; onland: () => void; onend: () => void } = $props();

  const SIZE = 150;
  const LEAVES = 1700;
  let card = $state<HTMLElement>();
  let burst = $state<HTMLElement>();
  let timers: ReturnType<typeof setTimeout>[] = [];
  let landed = false;
  /** The icon in its row. */
  const spot = () => to.querySelector("svg")!.getBoundingClientRect();

  function land() {
    if (landed) return;
    landed = true;
    timers.forEach(clearTimeout);
    const r = spot();
    burst!.style.left = `${r.left + r.width / 2}px`;
    burst!.style.top = `${r.top + r.height / 2}px`;
    [...burst!.children].forEach((e, i) => {
      const turn = `rotate(${(i + 0.5) / CONFETTI.length}turn)`;
      e.animate(
        [
          { opacity: 0, transform: `${turn} translateX(12px) scaleX(0.4)` },
          { opacity: 1, transform: `${turn} translateX(24px)`, offset: 0.4 },
          { opacity: 0, transform: `${turn} translateX(36px) scaleX(0.2)` },
        ],
        { duration: 600, delay: 60, easing: "ease-out", fill: "backwards" },
      );
    });
    onland();
    timers = [setTimeout(onend, 680)];
  }
  function skip() {
    if (landed) return;
    card!.style.display = "none";
    land();
  }

  function fly(card: HTMLElement) {
    const mid = { x: (innerWidth - SIZE) / 2, y: (innerHeight - SIZE) / 2 };
    const at = (r: DOMRect) => `translate(${r.left - mid.x}px, ${r.top - mid.y}px) scale(${r.width / SIZE})`;
    Object.assign(card.style, { left: `${mid.x}px`, top: `${mid.y}px`, visibility: "visible" });
    const opts = { duration: 950, easing: "cubic-bezier(.4, 0, .2, 1)", fill: "both" } as const;
    if (from) card.animate([{ transform: at(from) }, { transform: "none" }], opts);
    else card.animate([{ transform: "scale(0.6)", opacity: 0 }, { opacity: 1, offset: 0.25 }, { transform: "none", opacity: 1 }], opts);
    const [face, code] = [card.querySelector(".face")!, card.querySelector(".code")!];
    face.animate([{ transform: "none" }, { transform: "rotate(1turn)" }], opts);
    face.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 60, delay: 1060, fill: "forwards" }); // or its edge shows round the other
    code.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: 820, fill: "both" });
    code.querySelectorAll("path").forEach((p, i) =>
      p.animate([{ strokeDashoffset: 1, opacity: 0 }, { strokeDashoffset: 0.95, opacity: 1, offset: 0.02 }, { strokeDashoffset: 0, opacity: 1 }], { duration: 260, delay: 960 + i * 170, easing: "ease-out", fill: "both" }),
    );
    timers.push(
      setTimeout(() => {
        const r = spot();
        const go = (k: number) => `translate(${(r.left + r.width / 2 - innerWidth / 2) * k}px, ${(r.top + r.height / 2 - innerHeight / 2) * k}px)`;
        card.animate([{ transform: "none", opacity: 1 }, { transform: `${go(0.92)} scale(0.24)`, opacity: 1, offset: 0.85 }, { transform: `${go(1)} scale(0.16)`, opacity: 0 }], { duration: 480, easing: "ease-in", fill: "forwards" });
        timers.push(setTimeout(land, 360));
      }, LEAVES),
    );
  }

  $effect(() => {
    fly(card!);
    return () => timers.forEach(clearTimeout);
  });
</script>

<svelte:window onkeydowncapture={(e) => !e.repeat && skip()} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="over" aria-hidden="true" onpointerdown={skip}>
  <div class="card" bind:this={card}>
    <img class="face" src={appIcon} alt="" draggable="false" />
    <div class="code">
      <svg width="96" height="96" viewBox="0 0 24 24">
        {#each DEV_ICON as d, i (i)}<path {d} pathLength="1" />{/each}
      </svg>
    </div>
  </div>
  <div class="burst" bind:this={burst}>{#each CONFETTI as c (c)}<i style:background={c}></i>{/each}</div>
</div>

<style>
  .over {
    position: fixed;
    inset: 0;
    z-index: 70;
    overflow: hidden;
  }
  .card {
    position: absolute;
    width: 150px;
    height: 150px;
    visibility: hidden; /* until it's in place */
  }
  .face {
    position: absolute;
    width: 100%;
    height: 100%;
  }
  .code {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    border-radius: 24%;
    background: #26262a;
    box-shadow:
      inset 0 0 0 1px rgba(255, 255, 255, 0.14),
      0 10px 32px rgba(0, 0, 0, 0.3);
  }
  svg {
    fill: none;
    stroke: #fff;
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
    stroke-dasharray: 1 1;
  }
  path:nth-child(2) {
    stroke: #1e8cff;
  }
  .burst {
    position: absolute;
  }
  .burst i {
    position: absolute;
    left: -5px;
    top: -1.5px;
    width: 10px;
    height: 3px;
    border-radius: 2px;
    opacity: 0;
  }
</style>
