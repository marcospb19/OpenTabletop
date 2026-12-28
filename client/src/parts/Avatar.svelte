<script lang="ts">
  // Someone's initial on a chip: their seat's colour, or a colour of their own.
  // A computer player has a little screen instead.
  import { isDark } from "../three/paint";

  let {
    name,
    color = null,
    size = 32,
    away = false,
    computer = false,
  }: { name: string; color?: string | null; size?: number; away?: boolean; computer?: boolean } = $props();

  const OWN = ["#8a5a44", "#4f6d8f", "#7a6a9a", "#5c8a6c", "#a0763a", "#8f4f6a", "#3f7d7d"];
  const own = $derived(OWN[[...name].reduce((sum, c) => sum + c.charCodeAt(0), 0) % OWN.length]!);
  const fill = $derived(color ?? own);
  const ink = $derived(isDark(fill) ? "#fff" : "#1f1b16");
  const initial = $derived([...name.trim()][0]?.toUpperCase() ?? "?");
</script>

<span
  class="avatar"
  class:away
  style:--fill={fill}
  style:--ink={ink}
  style:--size="{size}px"
  title={away ? `${name} (away)` : name}
>
  {#if computer}
    <svg width="58%" height="58%" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M9 20h6M12 16v4" /></svg>
  {:else}
    {initial}
  {/if}
</span>

<style>
  .avatar {
    flex: none;
    display: inline-grid;
    place-items: center;
    width: var(--size);
    height: var(--size);
    border-radius: 50%;
    background: var(--fill);
    color: var(--ink);
    font: 750 calc(var(--size) * 0.45) / 1 var(--body);
    box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.16);
  }
  .away {
    opacity: 0.45;
    filter: grayscale(0.6);
  }
</style>
