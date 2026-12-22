<script lang="ts">
  import type { Panel } from "../lib/protocol";
  import { canFold } from "../lib/panels";
  import Fold from "./Fold.svelte";
  import Node from "./Node.svelte";

  let {
    panel,
    press,
    wide = false,
    fold = null,
  }: {
    panel: Panel;
    press: (button: string) => void;
    wide?: boolean;
    /** For one at the side, which folds if it can: what that's remembered by, and whether it starts folded. */
    fold?: { name: string; startShut: boolean } | null;
  } = $props();
</script>

{#snippet body()}
  <div class="body">
    {#each panel.body as node, i (i)}
      <Node {node} {press} />
    {/each}
  </div>
{/snippet}

{#if fold && panel.title && canFold(panel)}
  <Fold name={fold.name} title={panel.title} startShut={fold.startShut}>{@render body()}</Fold>
{:else}
  <section class={wide ? "paper wide" : "chit"}>
    {#if panel.title}<h3>{panel.title}</h3>{/if}
    {@render body()}
  </section>
{/if}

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
