<script lang="ts">
  import type { Ed } from "../ed.svelte";

  let { ed, label, key }: { ed: Ed; label: string; key: string } = $props();
</script>

<label class="chk"><input type="checkbox" checked={!!ed.st.vals[key]} onchange={(e) => ed.s.setProp(key, e.currentTarget.checked)} />{label}</label>

<style>
  .chk {
    display: flex;
    align-items: center;
    gap: 7px;
    color: light-dark(#3a3a3c, #d1d1d6);
  }
  .chk input {
    width: 15px;
    height: 15px;
    margin: 0;
    accent-color: var(--azure);
  }
</style>
