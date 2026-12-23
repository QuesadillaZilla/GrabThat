<script lang="ts">
  // The brand's opening, drawn over the first-run welcome: the icon builds itself in the middle
  // of the window and settles exactly onto the welcome's own icon, while the words fade in
  // through --name, --tag, --icon and --rest on `host`. A click or a key ends it.
  import { onMount } from "svelte";
  import { OPENING_SECONDS, openingAt } from "./opening";

  let { host, icon, done }: { host: HTMLElement; icon: HTMLElement; done: () => void } = $props();

  /** Tile size at the start, in px, and its share of the icon picture, which has a margin. */
  const BIG = 340;
  const TILE_SHARE = 206 / 256;

  let s = $state(openingAt(0));
  let place = $state({ x: 0, y: 0, size: BIG });

  const mix = (a: number, b: number, k: number) => a + (b - a) * k;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));

  function show(t: number) {
    s = openingAt(t);
    const r = icon.getBoundingClientRect();
    const k = s.travel;
    place = {
      x: mix(innerWidth / 2, r.left + r.width / 2, k),
      y: mix(innerHeight * 0.48, r.top + r.height / 2, k),
      size: mix(BIG, r.width * TILE_SHARE, k),
    };
    for (const v of ["name", "tag", "icon", "rest"] as const) host.style.setProperty(`--${v}`, s[v].toFixed(3));
  }

  onMount(() => {
    // Counted from the first frame drawn, so none of it is missed while the window opens.
    let start: number | null = null;
    let frame = requestAnimationFrame(function step(now) {
      start ??= now;
      const t = (now - start) / 1000;
      show(t);
      if (t < OPENING_SECONDS) frame = requestAnimationFrame(step);
      else done();
    });
    const skip = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return; // ⌘Q, ⌘W and the like still work
      e.preventDefault();
      e.stopPropagation();
      done();
    };
    window.addEventListener("keydown", skip, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", skip, true);
    };
  });

  const w = $derived(Math.max(0.01, 62 * s.drag));
  const h = $derived(Math.max(0.01, 41 * s.drag));
  const press = $derived(`translate(48 63.5) scale(${1 - 0.05 * s.press}) translate(-48 -63.5)`);
  const lifted = $derived(clamp(s.lift));
  const cardAt = $derived(
    `${press} translate(${mix(-3, 0, s.lift)} ${mix(23, 0, s.lift)}) rotate(${mix(0, -8, s.lift)} 50 40) ` +
      `translate(51 40.5) scale(${mix(0.9, 1, s.lift) * (0.86 + 0.14 * s.card)}) translate(-51 -40.5)`,
  );
</script>

<!-- Covers the welcome, so a click meant to skip can't press a button that isn't showing yet. -->
<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events (any key skips too) -->
<div class="opening" aria-hidden="true" onclick={done}>
  <svg
    viewBox="0 0 100 100"
    width={place.size}
    height={place.size}
    style:left="{place.x - place.size / 2}px"
    style:top="{place.y - place.size / 2}px"
    style:opacity={s.drawn}
  >
    <defs>
      <linearGradient id="op-sheen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".18" /><stop offset=".5" stop-color="#fff" stop-opacity="0" /></linearGradient>
      <radialGradient id="op-tile" cx=".5" cy=".42" r=".62"><stop offset="0" stop-color="#FF9447" /><stop offset="1" stop-color="#EC5E17" /></radialGradient>
      <radialGradient id="op-glow"><stop offset="0" stop-color="#FFC48F" stop-opacity=".95" /><stop offset=".55" stop-color="#FF9447" stop-opacity=".55" /><stop offset="1" stop-color="#FF9447" stop-opacity="0" /></radialGradient>
      <filter id="op-shadow" x="-40%" y="-40%" width="180%" height="200%">
        <feDropShadow dx="0" dy={mix(0.6, 5.5, lifted)} stdDeviation={mix(0.8, 4.2, lifted)} flood-color="#6A2604" flood-opacity={mix(0.12, 0.48, lifted)} />
      </filter>
    </defs>
    <circle class="disc" cx="50" cy="50" r={Math.max(0, 74 * s.disc)} />
    <g opacity={clamp(s.tile * 3)} transform="translate(50 44) scale({s.tile}) translate(-50 -44)">
      <rect width="100" height="100" rx="22.5" fill="url(#op-tile)" />
      <rect width="100" height="100" rx="22.5" fill="url(#op-sheen)" />
      <rect x=".5" y=".5" width="99" height="99" rx="22" fill="none" stroke="#fff" stroke-opacity=".22" />
    </g>
    <circle cx="50" cy="42" r={8 + 44 * s.glow} fill="url(#op-glow)" opacity={s.glow * (1 - clamp(s.tile))} />
    {#if s.drag > 0.02}
      <!-- Tangerine while it's a selection, white once it's on the tile. -->
      {#each [{ c: "#EC5E17", o: 1 - s.white, line: 1, fill: 0.1 }, { c: "#FFFFFF", o: s.white, line: 0.8, fill: 0.12 }] as l (l.c)}
        <rect
          x="17" y="43" width={w} height={h} rx={Math.min(7.5, w / 2, h / 2)} transform={press} opacity={l.o}
          fill={l.c} fill-opacity={l.fill} stroke={l.c} stroke-opacity={l.line} stroke-width={mix(2.4, 2.8, s.white)} stroke-dasharray="6.5 4.8"
        />
      {/each}
    {/if}
    {#if s.card > 0}
      <g opacity={clamp(s.card * 1.6)} transform={cardAt} filter="url(#op-shadow)">
        <rect x="21" y="20.8" width="60" height="43" rx="7.5" fill="#F5D3B8" opacity={clamp(s.lift * 3)} />
        <rect x="21" y="19" width="60" height="43" rx="7.5" fill="#fff" />
        <path d="M28.5 19h45a7.5 7.5 0 0 1 7.5 7.5V28H21v-1.5a7.5 7.5 0 0 1 7.5-7.5z" fill="#EEF2F6" />
        <rect x="28" y="36" width={24 * s.lines} height="5" rx="2.5" fill="#F0651C" fill-opacity=".32" />
        <rect x="28" y="46" width={16 * clamp(s.lines * 1.4 - 0.4)} height="4" rx="2" fill="#F0651C" fill-opacity=".2" />
        {#if s.ring > 0}
          <circle cx="67" cy="44" r="8.3" fill="none" stroke="#1E8CFF" stroke-width="3.3" stroke-linecap="round" transform="rotate(-90 67 44)" stroke-dasharray="{52.15 * s.ring} 60" />
        {/if}
      </g>
    {/if}
    {#if s.drag > 0.02 && s.lift <= 0}
      <g transform="translate({17 + w} {43 + h})" stroke-linecap="round">
        <path d="M-3.4 0H3.4M0 -3.4V3.4" stroke="#fff" stroke-width="1.6" />
        <path d="M-3 0H3M0 -3V3" stroke="#1E1612" stroke-width=".7" />
      </g>
    {/if}
  </svg>
</div>

<style>
  .opening {
    position: fixed;
    inset: 0;
    z-index: 5;
    overflow: hidden;
    cursor: default;
  }
  svg {
    position: absolute;
    overflow: visible;
  }
  .disc {
    fill: light-dark(#ffe6d9, #3b271f);
  }
</style>
