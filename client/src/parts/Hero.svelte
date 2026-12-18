<script lang="ts">
  // The home screen's turning table.
  import type { PackInfo } from "../lib/protocol";
  import { HeroTable } from "../three/hero";

  let { packs }: { packs: PackInfo[] } = $props();
  let container: HTMLDivElement;

  $effect(() => {
    const table = new HeroTable(container, packs);
    return () => table.dispose();
  });
</script>

<div class="hero" bind:this={container}></div>

<style>
  .hero {
    position: absolute;
    inset: 0;
    animation: pop 0.8s 0.1s both;
  }
</style>
