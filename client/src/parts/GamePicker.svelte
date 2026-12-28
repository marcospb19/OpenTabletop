<script lang="ts">
  // The games on this server, for the host to set the room up for one.
  import { listPacks } from "../lib/api";
  import type { PackInfo } from "../lib/protocol";
  import GameCover from "./GameCover.svelte";

  let {
    current = null,
    onPick,
  }: { current?: string | null; onPick: (pack: PackInfo) => void } = $props();

  let packs = $state<PackInfo[] | null>(null);
  let offline = $state(false);
  listPacks().then(
    (list) => (packs = list),
    () => (offline = true),
  );

  const players = (pack: PackInfo) =>
    pack.seats.length === pack.minPlayers ? `${pack.seats.length} players` : `${pack.minPlayers}–${pack.seats.length} players`;
</script>

{#if offline}
  <p class="error">The games can't be loaded.</p>
{:else if !packs}
  <p class="muted">Loading the games…</p>
{:else}
  <ul class="picker">
    {#each packs as pack (pack.id)}
      <li>
        <button class="game" class:current={pack.id === current} onclick={() => onPick(pack)}>
          <GameCover {pack} />
          <span class="name">{pack.name}</span>
          <span class="players">{pack.id === current ? "Chosen" : players(pack)}</span>
        </button>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .picker {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(130px, 40%), 1fr));
    gap: 0.6rem;
  }
  .game {
    width: 100%;
    display: grid;
    gap: 0.15rem;
    padding: 0 0 0.6rem;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: var(--corner);
    background: none;
    text-align: left;
    transition:
      transform 0.15s,
      box-shadow 0.15s,
      border-color 0.15s;
  }
  .game:hover {
    transform: translateY(-2px);
    border-color: var(--line-strong);
    box-shadow: var(--lift-small);
  }
  .game.current {
    border-color: var(--brass-deep);
    box-shadow: 0 0 0 3px rgba(227, 173, 63, 0.35);
  }
  .game :global(.cover) {
    height: 92px;
    margin-bottom: 0.3rem;
  }
  /* The art is made for a larger tile. */
  .game :global(.cover > :not(.picture)) {
    scale: 0.62;
  }
  .name {
    padding: 0 0.6rem;
    font: 700 1rem/1.2 var(--display);
    font-variation-settings: "SOFT" 0, "opsz" 72;
  }
  .players {
    padding: 0 0.6rem;
    font-size: 0.78rem;
    font-weight: 500;
    color: var(--muted);
  }
  .current .players {
    color: var(--brass-deep);
  }
</style>
