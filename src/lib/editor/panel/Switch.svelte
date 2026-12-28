<script lang="ts">
  let { label, on, onflip }: { label: string; on: boolean; onflip: () => void } = $props();
</script>

<button role="switch" aria-checked={on} aria-label={label} class={["switch", { on }]} onclick={onflip}><span></span></button>

<style>
  /* Two classes: the side panel's button reset would clear the track otherwise. */
  button.switch {
    width: 30px;
    height: 18px;
    border-radius: 9px;
    background: light-dark(rgba(0, 0, 0, 0.16), rgba(255, 255, 255, 0.2));
    position: relative;
    flex-shrink: 0;
  }
  span {
    position: absolute;
    left: 2px;
    top: 2px;
    width: 14px;
    height: 14px;
    border-radius: 7px;
    background: #fff;
    transition: left 0.15s;
  }
  button.switch.on {
    background: var(--azure);
  }
  .on span {
    left: 14px;
  }
</style>
