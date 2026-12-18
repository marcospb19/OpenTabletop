<script lang="ts">
  // Someone's initial on a chip: their seat's colour, or a colour of their own.
  import { isDark } from "../three/paint";

  let {
    name,
    color = null,
    size = 32,
    away = false,
  }: { name: string; color?: string | null; size?: number; away?: boolean } = $props();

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
  {initial}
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
    box-shadow:
      inset 0 0 0 2px rgba(255, 255, 255, 0.35),
      0 0 0 1px rgba(31, 27, 22, 0.3),
      0 2px 4px -1px rgba(31, 27, 22, 0.35);
  }
  .away {
    opacity: 0.45;
    filter: grayscale(0.6);
  }
</style>
