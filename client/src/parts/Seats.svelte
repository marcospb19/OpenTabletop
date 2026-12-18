<script lang="ts">
  // Who sits where, and the way to sit down; between games, the options and Start.
  import type { Room } from "../lib/room.svelte";
  import type { OptionValue } from "../lib/protocol";

  let { room }: { room: Room } = $props();

  const manifest = $derived(room.manifest!);
  const playing = $derived(room.stage === "playing");
  const inGame = $derived(new Set(Object.keys(room.view?.players ?? {})));
  const sitter = (seat: string) => room.members.find((m) => m.seat === seat);
  const watchers = $derived(room.members.filter((m) => !m.seat));
  const seated = $derived(room.members.filter((m) => m.seat).length);
  const minPlayers = $derived(manifest.minPlayers ?? manifest.seats.length);
  const active = $derived(new Set(room.view?.active ?? []));

  /** Whether this member may sit in this seat now. */
  function canSit(seat: string): boolean {
    if (sitter(seat)) return false;
    if (!playing) return true;
    return inGame.has(seat) && !room.me?.seat;
  }

  function choose(name: string, index: number) {
    const choice = manifest.options?.[name]?.choices[index];
    if (choice === undefined) return;
    const options: Record<string, OptionValue> = { ...room.options, [name]: choice };
    void room.setOptions(options);
  }
</script>

<section class="panel seats">
  <ul>
    {#each manifest.seats as seat (seat.id)}
      {@const who = sitter(seat.id)}
      {#if !playing || inGame.has(seat.id)}
        <li class:active={active.has(seat.id)} style:--seat={seat.color}>
          <span class="chip"></span>
          <span class="name">{seat.name}</span>
          {#if who}
            <span class="who" class:away={!who.here}>
              {who.nickname}{#if who.id === room.host}<span title="Host"> ★</span>{/if}
              {#if who.id === room.you}<span class="muted"> (you)</span>{/if}
            </span>
          {:else if canSit(seat.id)}
            <button onclick={() => room.sit(seat.id)}>Sit here</button>
          {:else}
            <span class="muted">empty</span>
          {/if}
        </li>
      {/if}
    {/each}
  </ul>
  {#if watchers.length}
    <p class="watchers muted">
      Watching:
      {#each watchers as m, i (m.id)}{i ? ", " : ""}<span class:away={!m.here}>{m.nickname}{m.id === room.host ? " ★" : ""}{m.id === room.you ? " (you)" : ""}</span>{/each}
    </p>
  {/if}
  {#if !playing && room.me?.seat}
    <button class="small" onclick={() => room.sit(null)}>Stand up and watch</button>
  {/if}

  {#if !playing}
    {#if manifest.options && Object.keys(manifest.options).length}
      <div class="options">
        {#each Object.entries(manifest.options) as [name, def] (name)}
          <label>
            {def.label}
            <select
              disabled={!room.isHost}
              value={def.choices.indexOf(room.options[name] ?? def.default)}
              onchange={(e) => choose(name, Number(e.currentTarget.value))}
            >
              {#each def.choices as choice, i (i)}
                <option value={i}>{String(choice)}</option>
              {/each}
            </select>
          </label>
        {/each}
      </div>
    {/if}
    <label class="rules" title="Without the rules, anything can be moved anywhere and taken back.">
      <input type="checkbox" disabled={!room.isHost} checked={room.rules} onchange={(e) => room.setRules(e.currentTarget.checked)} />
      Play by the rules
    </label>
    {#if room.isHost}
      <button class="primary start" disabled={seated < minPlayers} onclick={() => room.start()}>
        {room.stage === "finished" ? "Play again" : "Start"}
      </button>
      {#if seated < minPlayers}
        <p class="muted small">{minPlayers - seated} more to sit down.</p>
      {/if}
    {:else}
      <p class="muted small">The host starts the game.</p>
    {/if}
  {/if}
</section>

<style>
  .rules {
    display: flex;
    gap: 0.4rem;
    align-items: center;
  }
  .seats {
    display: grid;
    gap: 0.6rem;
    min-width: 240px;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.3rem;
  }
  li {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.25rem 0.4rem;
    border-radius: 8px;
  }
  li.active {
    background: rgba(124, 242, 156, 0.12);
    box-shadow: inset 0 0 0 1px rgba(124, 242, 156, 0.4);
  }
  .chip {
    width: 0.8rem;
    height: 0.8rem;
    border-radius: 50%;
    background: var(--seat);
    border: 1px solid rgba(255, 255, 255, 0.4);
  }
  .name {
    color: var(--muted);
    min-width: 4.5rem;
  }
  .who {
    font-weight: 600;
  }
  .away {
    opacity: 0.5;
  }
  li button {
    padding: 0.15em 0.7em;
    font-size: 0.85rem;
  }
  .watchers,
  .small {
    margin: 0;
    font-size: 0.85rem;
  }
  .options {
    display: grid;
    gap: 0.5rem;
  }
  label {
    display: grid;
    gap: 0.2rem;
    font-size: 0.85rem;
    color: var(--muted);
  }
  .start {
    justify-self: start;
  }
</style>
