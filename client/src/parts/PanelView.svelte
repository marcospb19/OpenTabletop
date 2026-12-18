<script lang="ts">
  import type { Panel } from "../lib/protocol";
  import Node from "./Node.svelte";

  let { panel, press, wide = false }: { panel: Panel; press: (button: string) => void; wide?: boolean } = $props();
</script>

<section class={wide ? "paper wide" : "chit"}>
  {#if panel.title}<h3>{panel.title}</h3>{/if}
  <div class="body">
    {#each panel.body as node, i (i)}
      <Node {node} {press} />
    {/each}
  </div>
</section>

<style>
  section {
    padding: 0.85rem 0.95rem;
  }
  .wide {
    min-width: min(22rem, calc(100vw - 2rem));
    padding: 1.4rem 1.5rem;
    animation: pop 0.25s both;
  }
  h3 {
    margin: 0 0 0.5rem;
    font-size: 1.05rem;
  }
  .wide h3 {
    font-size: 1.4rem;
    margin-bottom: 0.8rem;
  }
  .body {
    display: grid;
    gap: 0.45rem;
  }
</style>
