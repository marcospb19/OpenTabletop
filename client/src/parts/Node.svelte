<script lang="ts">
  // One node of a pack's panel: text, a button, a field, a row, a table, a die, a player.
  import type { ClientAction, UiNode } from "../lib/protocol";
  import { askSeated } from "../lib/seated";
  import ActButton from "./ActButton.svelte";
  import Avatar from "./Avatar.svelte";
  import Die from "./Die.svelte";
  import Field from "./Field.svelte";
  import Node from "./Node.svelte";

  let {
    node,
    act,
    tight = false,
  }: {
    node: UiNode;
    /** Does something in the game. Whether it was done. */
    act: (action: ClientAction) => Promise<boolean>;
    /** Where there's hardly room: text says what it's shortened to. */
    tight?: boolean;
  } = $props();

  const seated = askSeated();
  const press = (button: string) => void act({ kind: "button", button });

  /** A click anywhere in a row with a single quiet button is one on that button: a small thing to hit. */
  function pressRow(e: MouseEvent) {
    const row = e.currentTarget as HTMLElement;
    const buttons = row.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
    if (!(e.target as Element).closest("button") && buttons.length === 1 && buttons[0]!.matches(".quiet")) buttons[0]!.click();
  }

  /** The column that's this page's player's, in a table whose head has one for each. */
  const mine = $derived(
    node.kind === "table" && seated?.me ? (node.head ?? []).findIndex((c) => typeof c === "object" && c.kind === "player" && c.seat === seated.me) : -1,
  );
</script>

{#snippet cell(content: string | number | UiNode)}
  {#if typeof content === "object"}<Node node={content} {act} {tight} />{:else}{content}{/if}
{/snippet}

{#if node.kind === "text"}
  {@const says = tight ? (node.short ?? node.text) : node.text}
  {#if says}<p class="text {node.tone ?? 'normal'}">{says}</p>{/if}
{:else if node.kind === "die"}
  <Die value={node.value} />
{:else if node.kind === "player"}
  {@const who = seated?.who(node.seat)}
  <span class="player" class:turn={who?.turn} title={who?.name}>
    <Avatar name={who?.name ?? "?"} color={who?.color ?? null} size={tight ? 20 : 24} away={who?.away ?? false} computer={who?.computer ?? false} />
    {#if node.note !== undefined}<b>{node.note}</b>{/if}
  </span>
{:else if node.kind === "button" && node.quiet}
  <button class="quiet" class:primary={node.primary} class:chosen={node.chosen} disabled={node.disabled} aria-pressed={!!node.chosen} onclick={() => press(node.id)}>
    {node.label}
  </button>
{:else if node.kind === "button"}
  <ActButton label={node.label} confirm={node.confirm} icon={node.icon} primary={node.primary} disabled={node.disabled} act={() => press(node.id)} />
{:else if node.kind === "field"}
  <Field id={node.id} label={node.label} send={node.send} max={node.max} example={node.example} choice={node.choice} disabled={node.disabled} act={(draft) => act({ kind: "write", field: node.id, ...draft })} />
{:else if node.kind === "row"}
  <div class="row">
    {#each node.children as child, i (i)}
      <Node node={child} {act} {tight} />
    {/each}
  </div>
{:else if node.kind === "table"}
  <table>
    {#if node.head}
      <thead>
        <tr>
          {#each node.head as head, i (i)}<th class:mine={i === mine}>{@render cell(head)}</th>{/each}
        </tr>
      </thead>
    {/if}
    <tbody>
      {#each node.rows as row, r (r)}
        <!-- The keyboard goes to the button itself. -->
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
        <tr onclick={pressRow}>
          {#each row as content, c (c)}
            <td class:number={typeof content === "number"} class:mine={c === mine}>{@render cell(content)}</td>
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
    font-size: 0.9rem;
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
    padding: 0.3rem 0.5rem;
    border-bottom: 1px solid var(--line);
    text-align: left;
  }
  tbody tr:last-child td {
    border-bottom: 0;
  }
  th {
    color: var(--muted);
    font-size: 0.72rem;
    font-weight: 750;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  /* Whose column it is, over their note; a ring round whoever's turn it is. */
  .player {
    display: inline-grid;
    justify-items: center;
    gap: 0.15rem;
    color: var(--ink);
    font-size: 0.95rem;
    letter-spacing: 0;
    line-height: 1.1;
    text-transform: none;
    font-variant-numeric: tabular-nums;
  }
  .player.turn :global(.avatar) {
    box-shadow:
      0 0 0 2px var(--paper),
      0 0 0 4px var(--brass);
  }
  tr:has(:global(.quiet:not(:disabled))) {
    cursor: pointer;
  }
  /* One of many to choose from: written faintly, as if in pencil. */
  .quiet {
    width: 100%;
    min-height: 1.6em;
    padding: 0;
    border: 0;
    border-radius: var(--corner);
    background: none;
    color: #85796a;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    transition: background 0.12s;
  }
  .quiet.primary {
    background: color-mix(in srgb, var(--brass) 32%, transparent);
    color: #6b4708;
    font-weight: 800;
  }
  .quiet:hover:not(:disabled) {
    background: color-mix(in srgb, var(--brass) 55%, transparent);
    color: var(--ink);
  }
  .quiet.chosen,
  .quiet.chosen:hover:not(:disabled) {
    background: var(--red);
    color: #fff;
    font-weight: 800;
  }
  .number {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  td :global(.btn) {
    min-height: 28px;
    padding: 0.2em 0.7em;
    font-size: 0.82rem;
  }
</style>
