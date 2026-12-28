<script lang="ts">
  // Settings › Appearance › Side menus: how big the editor's side menus are, with a small picture
  // of them that grows and shrinks along. An open editor follows while you drag.
  import { MENU_MAX, MENU_MIN, MENU_STEP, MENU_USUAL, savedMenuSize, setMenuSize } from "./menuSize";
  import { rangeFill } from "./range";

  let size = $state(savedMenuSize());
  const stops = [-2, -1, 0, 1, 2].map((i) => MENU_USUAL + i * MENU_STEP);
  const words = $derived.by(() => {
    const by = Math.round((size / MENU_USUAL - 1) * 100);
    return by ? `${Math.abs(by)}% ${by < 0 ? "smaller" : "bigger"}` : "Default";
  });

  function put(v: number) {
    if (v === size) return;
    size = v;
    setMenuSize(v);
  }
</script>

<div class="scene" aria-hidden="true">
  <div class="shot"><i></i><i></i><i></i></div>
  <div class="menus" style:transform="scale({size / 100})">
    <div class="slim">
      <b></b>
      {#each ["#ff3b30", "#0a84ff", "#30d158"] as c (c)}<span style:--c={c}></span>{/each}
    </div>
    <div class="full">
      <b></b>
      <div class="tiles">{#each ["#ff3b30", "#ff9f0a", "#30d158", "#0a84ff"] as c (c)}<span style:--c={c}></span>{/each}</div>
      <hr />
      <b></b>
      <div class="tiles">{#each ["#ff3b30", "#ffffff", "#1c1c1e"] as c (c)}<span class="big" style:--c={c}></span>{/each}</div>
      <u style:--w="70%"></u>
      <u style:--w="45%"></u>
      <u style:--w="100%"></u>
    </div>
  </div>
</div>
<div class="row">
  <label for="menu-size">Menu size</label>
  <span class="end" aria-hidden="true">Compact</span>
  <div class="track">
    <input
      id="menu-size"
      type="range"
      min={MENU_MIN}
      max={MENU_MAX}
      step={MENU_STEP}
      value={size}
      aria-valuetext={words}
      title="Double-click for the default size"
      oninput={(e) => put(+e.currentTarget.value)}
      ondblclick={() => put(MENU_USUAL)}
      {@attach rangeFill(size)}
    />
    <div class="stops" aria-hidden="true">{#each stops as s (s)}<i class={{ on: s === size, usual: s === MENU_USUAL }}></i>{/each}</div>
  </div>
  <span class="end" aria-hidden="true">Large</span>
</div>

<style>
  .scene {
    position: relative;
    height: 178px;
    margin: 7px 7px 0;
    border-radius: 8px;
    overflow: hidden;
    background: light-dark(#e4e4e9, #161618);
  }
  .shot {
    position: absolute;
    left: 24px;
    top: 24px;
    width: 46%;
    height: 130px;
    box-sizing: border-box;
    padding: 16px;
    border-radius: 6px;
    display: grid;
    align-content: start;
    gap: 9px;
    background: light-dark(#ffffff, #2c2c2f);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.12);
  }
  .shot i {
    height: 7px;
    width: 80%;
    border-radius: 4px;
    background: light-dark(rgba(0, 0, 0, 0.09), rgba(255, 255, 255, 0.12));
  }
  .shot i:first-child {
    width: 45%;
    background: light-dark(rgba(0, 0, 0, 0.18), rgba(255, 255, 255, 0.24));
  }
  .shot i:last-child {
    width: 62%;
  }
  .menus {
    position: absolute;
    right: 12px;
    top: 12px;
    display: flex;
    align-items: flex-start;
    gap: 12px;
    transform-origin: top right;
    transition: transform 0.18s cubic-bezier(0.3, 0, 0.2, 1);
  }
  .slim,
  .full {
    box-sizing: border-box;
    padding: 10px;
    border-radius: 10px;
    display: grid;
    gap: 7px;
    background: light-dark(#fbfbfd, #29292c);
    box-shadow:
      0 3px 10px rgba(0, 0, 0, 0.16),
      inset 0 0 0 0.5px light-dark(rgba(0, 0, 0, 0.08), rgba(255, 255, 255, 0.14));
  }
  .slim {
    width: 38px;
    padding: 10px 7px;
    justify-items: center;
  }
  .full {
    width: 156px;
  }
  b {
    width: 34%;
    height: 5px;
    border-radius: 3px;
    background: light-dark(rgba(0, 0, 0, 0.3), rgba(255, 255, 255, 0.36));
  }
  .slim b {
    width: 14px;
  }
  hr {
    width: 100%;
    height: 1px;
    margin: 0;
    border: 0;
    background: light-dark(rgba(0, 0, 0, 0.1), rgba(255, 255, 255, 0.12));
  }
  .tiles {
    display: flex;
    gap: 5px;
  }
  .menus span {
    flex: 1;
    height: 20px;
    display: grid;
    place-items: center;
    border-radius: 5px;
    background: light-dark(rgba(0, 0, 0, 0.06), rgba(255, 255, 255, 0.08));
  }
  .slim span {
    width: 24px;
  }
  .menus span::after {
    content: "";
    width: 12px;
    height: 8px;
    border-radius: 2.5px;
    background: var(--c);
    box-shadow: inset 0 0 0 0.5px light-dark(rgba(0, 0, 0, 0.18), rgba(255, 255, 255, 0.25));
  }
  .menus .big {
    height: 28px;
  }
  .menus .big::after {
    width: 15px;
    height: 15px;
    border-radius: 4px;
  }
  u {
    height: 11px;
    border-radius: 4px;
    background: linear-gradient(light-dark(rgba(0, 0, 0, 0.12), rgba(255, 255, 255, 0.16)) 0 0) no-repeat 0 0 / var(--w) 100% light-dark(rgba(0, 0, 0, 0.05), rgba(255, 255, 255, 0.07));
  }

  .row {
    padding: 12px 14px 13px;
    display: flex;
    align-items: center;
    gap: 10px;
  }
  label {
    flex: 1;
    white-space: nowrap;
  }
  .end {
    font-size: 12px;
    color: var(--text-5);
  }
  .track {
    position: relative;
    width: 190px;
  }
  input {
    display: block;
    width: 100%;
    margin: 0;
  }
  /* A dot under each size it stops at, in line with the middle of the knob there. */
  .stops {
    position: absolute;
    left: 7px;
    right: 7px;
    top: calc(100% + 1px);
    display: flex;
    justify-content: space-between;
    pointer-events: none;
  }
  .stops i {
    width: 3px;
    height: 3px;
    border-radius: 50%;
    background: var(--text-5);
    opacity: 0.55;
  }
  /* The default, in the middle. */
  .stops .usual {
    width: 5px;
    height: 5px;
    margin: -1px;
  }
  .stops .on {
    background: var(--azure);
    opacity: 1;
  }
</style>
