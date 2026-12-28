<script lang="ts">
  // During a game: who plays which side, whose turn it is, and who spectates.
  import type { Room } from "../lib/room.svelte";
  import Avatar from "./Avatar.svelte";
  import Fold from "./Fold.svelte";

  let { room }: { room: Room } = $props();

  const manifest = $derived(room.manifest!);
  const inGame = $derived(new Set(Object.keys(room.view?.players ?? {})));
  const active = $derived(new Set(room.view?.active ?? []));
  const playerIn = (seat: string) => room.members.find((m) => m.seat === seat);
  const spectators = $derived(room.members.filter((m) => !m.seat));
  const playing = $derived(room.stage === "playing");
  /** A side left empty mid-game can be taken over, by someone not playing. */
  const canTake = (seat: string) => playing && !playerIn(seat) && inGame.has(seat) && !room.me?.seat;
</script>

<Fold name="players" title="Players" quiet>
  <ul>
    {#each manifest.seats.filter((s) => inGame.has(s.id) || !playing) as seat (seat.id)}
      {@const who = playerIn(seat.id)}
      {@const turn = playing && active.has(seat.id)}
      <li class:turn style:--seat={seat.color}>
        {#if who}
          <Avatar name={who.nickname} color={seat.color} size={30} away={!who.here} computer={who.computer} />
        {:else}
          <span class="nobody"></span>
        {/if}
        <span class="names">
          <b class:away={who && !who.here}>
            {who?.nickname ?? room.view?.players[seat.id] ?? "Open"}{#if who?.id === room.you}<span class="you">(you)</span>{/if}
          </b>
          <small>{seat.name}{#if who && !who.here} · away{/if}</small>
        </span>
        {#if turn}
          <span class="to-move">{who?.id === room.you ? "Your turn" : "To move"}</span>
        {:else if canTake(seat.id)}
          <button class="btn small brass" onclick={() => room.sit(seat.id)}>Take over</button>
        {/if}
      </li>
    {/each}
  </ul>
  {#if spectators.length}
    <p class="spectating" title={spectators.map((m) => m.nickname).join(", ")}>
      <span class="faces">
        {#each spectators.slice(0, 4) as m (m.id)}<Avatar name={m.nickname} size={20} away={!m.here} />{/each}
      </span>
      {spectators.length} spectating{#if !room.me?.seat}, including you{/if}
    </p>
  {/if}
</Fold>

<style>
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
  }
  /* Right up to the lines round the sheet, past the padding of the fold it's in. */
  li {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    margin: 0 calc(4px - 0.9rem);
    padding: 0.5rem calc(0.9rem - 4px);
    transition: background 0.2s;
  }
  li.turn {
    background: color-mix(in srgb, var(--brass) 24%, var(--paper));
  }
  ul:last-child li:last-child {
    margin-bottom: -0.45rem;
    padding-bottom: 0.6rem;
  }
  .nobody {
    width: 30px;
    height: 30px;
    border-radius: 50%;
    border: 2px dashed var(--seat);
    opacity: 0.6;
  }
  .names {
    flex: 1;
    display: grid;
    min-width: 0;
    line-height: 1.2;
  }
  .names b {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .names small {
    color: var(--muted);
    font-weight: 500;
    font-size: 0.78rem;
  }
  .away {
    color: var(--muted);
  }
  .you {
    margin-left: 0.25em;
    color: var(--muted);
    font-weight: 600;
  }
  .to-move {
    flex: none;
    color: #6b4708;
    font-size: 0.84rem;
    font-weight: 700;
  }
  .spectating {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin: 0.55rem 0 0;
    padding: 0.45rem 0.5rem 0;
    border-top: 1px solid var(--line);
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--muted);
  }
  @media (max-width: 640px), (max-height: 520px) {
    ul:last-child li:last-child {
      margin-bottom: 0;
    }
  }
  .faces {
    display: inline-flex;
  }
  .faces :global(.avatar + .avatar) {
    margin-left: -6px;
  }
</style>
