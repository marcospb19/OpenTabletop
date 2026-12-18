<script lang="ts">
  import type { Panel } from "../lib/protocol";
  import Node from "./Node.svelte";

  let { panel, press }: { panel: Panel; press: (button: string) => void } = $props();
</script>

<section class="panel">
  {#if panel.title}<h3>{panel.title}</h3>{/if}
  <div class="body">
    {#each panel.body as node, i (i)}
      <Node {node} {press} />
    {/each}
  </div>
</section>

<style>
  h3 {
    margin: 0 0 0.4rem;
    font-size: 0.95rem;
  }
  .body {
    display: grid;
    gap: 0.4rem;
  }
</style>
