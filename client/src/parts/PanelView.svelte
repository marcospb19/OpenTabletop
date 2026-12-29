<script lang="ts">
  import type { ClientAction, Panel } from "../lib/protocol";
  import { canFold } from "../lib/panels";
  import Fold from "./Fold.svelte";
  import Node from "./Node.svelte";

  let {
    panel,
    act,
    wide = false,
    fold = null,
    sheet = null,
  }: {
    panel: Panel;
    /** Does something in the game. Whether it was done. */
    act: (action: ClientAction) => Promise<boolean>;
    wide?: boolean;
    /** For one at the side, which folds if it can: what that's remembered by, and whether it starts folded. */
    fold?: { name: string; startShut: boolean } | null;
    /** For a pinned one: down the table's side, or, where there's hardly room, its tables side by side. */
    sheet?: "tall" | "tight" | null;
  } = $props();
</script>

{#snippet body()}
  <div class="body">
    {#each panel.body as node, i (i)}
      <Node {node} {act} tight={sheet === "tight"} />
    {/each}
  </div>
{/snippet}

{#if fold && panel.title && canFold(panel)}
  <Fold name={fold.name} title={panel.title} startShut={fold.startShut}>{@render body()}</Fold>
{:else}
  <section class={wide ? "paper wide" : "chit"} class:sheet class:tight={sheet === "tight"}>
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

  /* A score sheet: names wide, scores in even columns under each other, ruled like paper. */
  .sheet {
    padding: 0.6rem 0.8rem 0.5rem;
  }
  .sheet .body {
    gap: 0;
  }
  .sheet :global(table) {
    table-layout: fixed;
    font-size: 0.92rem;
  }
  .sheet :global(:is(th, td)) {
    height: 1.84rem;
    padding: 0.1rem 0.2rem;
    text-align: center;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .sheet :global(:is(th, td):first-child) {
    width: 50%;
    text-align: left;
    font-weight: 600;
  }
  .sheet :global(th) {
    padding-bottom: 0.4rem;
    vertical-align: bottom;
    letter-spacing: 0;
    text-transform: none;
  }
  .sheet :global(td .row) {
    flex-wrap: nowrap;
  }
  .sheet :global(td .text) {
    margin: 0;
    font-size: inherit;
    white-space: nowrap;
  }
  .sheet :global(.mine) {
    background: color-mix(in srgb, var(--brass) 9%, transparent);
  }
  /* One on top of the other, they share the first one's head, and a line between them. */
  .sheet:not(.tight) :global(table + table thead) {
    display: none;
  }
  .sheet:not(.tight) :global(table + table) {
    border-top: 2px solid var(--line-strong);
  }

  .tight {
    padding: 0.35rem 0.5rem;
  }
  .tight .body {
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
    gap: 0.7rem;
  }
  .tight :global(table) {
    font-size: 0.8rem;
  }
  .tight :global(:is(th, td)) {
    height: 1.62rem;
    padding: 0 0.1rem;
  }
  .tight :global(th) {
    padding-bottom: 0;
    vertical-align: middle;
  }
  .tight :global(.player) {
    gap: 0.2rem;
    padding: 0.2rem 0;
    font-size: 0.78rem;
    line-height: 1;
  }
  /* Three or four players' columns leave the names less. */
  .sheet :global(tr:has(> :nth-child(4)) > :first-child) {
    width: 38%;
    letter-spacing: -0.01em;
  }
  .tight :global(tr:has(> :nth-child(5))) {
    font-size: 0.74rem;
  }
</style>
