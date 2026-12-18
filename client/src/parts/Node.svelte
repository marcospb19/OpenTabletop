<script lang="ts">
  // One node of a pack's panel: text, a button, a row, a table.
  import type { UiNode } from "../lib/protocol";
  import Node from "./Node.svelte";

  let { node, press }: { node: UiNode; press: (button: string) => void } = $props();
</script>

{#if node.kind === "text"}
  <p class="text {node.tone ?? 'normal'}">{node.text}</p>
{:else if node.kind === "button"}
  <button class:primary={node.primary} disabled={node.disabled} onclick={() => press(node.id)}>{node.label}</button>
{:else if node.kind === "row"}
  <div class="row">
    {#each node.children as child, i (i)}
      <Node node={child} {press} />
    {/each}
  </div>
{:else if node.kind === "table"}
  <table>
    {#if node.head}
      <thead>
        <tr>
          {#each node.head as head, i (i)}<th>{head}</th>{/each}
        </tr>
      </thead>
    {/if}
    <tbody>
      {#each node.rows as row, r (r)}
        <tr>
          {#each row as cell, c (c)}
            <td class:number={typeof cell === "number"}>
              {#if typeof cell === "object"}
                <Node node={cell} {press} />
              {:else}
                {cell}
              {/if}
            </td>
          {/each}
        </tr>
      {/each}
    </tbody>
  </table>
{/if}

<style>
  .text {
    margin: 0.2rem 0;
  }
  .muted {
    color: var(--muted);
  }
  .strong {
    font-weight: 700;
  }
  .good {
    color: var(--good);
  }
  .bad {
    color: var(--bad);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    align-items: center;
  }
  table {
    border-collapse: collapse;
    font-size: 0.9rem;
    width: 100%;
  }
  th,
  td {
    padding: 0.2rem 0.5rem;
    border-bottom: 1px solid var(--line);
    text-align: left;
  }
  th {
    color: var(--muted);
    font-weight: 600;
  }
  .number {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  td :global(button) {
    padding: 0.15em 0.6em;
  }
</style>
