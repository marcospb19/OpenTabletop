<script lang="ts">
  // The room between games: which game (the host chooses), who plays which
  // side, who spectates, the game's settings, and the host's Start.
  import type { Room } from "../lib/room.svelte";
  import type { OptionValue, PackInfo } from "../lib/protocol";
  import Avatar from "./Avatar.svelte";
  import GamePicker from "./GamePicker.svelte";

  let { room, onClose = null }: { room: Room; onClose?: (() => void) | null } = $props();

  const manifest = $derived(room.manifest);
  const code = $derived(room.joined?.code ?? "");
  const playerIn = (seat: string) => room.members.find((m) => m.seat === seat);
  const spectators = $derived(room.members.filter((m) => !m.seat));
  const taken = $derived(room.members.filter((m) => m.seat).length);
  const minPlayers = $derived(manifest ? (manifest.minPlayers ?? manifest.seats.length) : 0);
  const hostName = $derived(room.members.find((m) => m.id === room.host)?.nickname ?? "the host");
  const options = $derived(Object.entries(manifest?.options ?? {}));
  const missing = $derived(Math.max(0, minPlayers - taken));

  /** The host looking for another game, with one chosen already. */
  let picking = $state(false);
  const choosing = $derived(!manifest || (picking && room.isHost));

  let copied = $state(false);
  async function invite() {
    const link = location.href;
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      try {
        await navigator.share({ title: "OpenTabletop", text: "Come and play with me", url: link });
      } catch {
        // They closed the menu.
      }
      return;
    }
    await navigator.clipboard.writeText(link);
    copied = true;
    setTimeout(() => (copied = false), 1800);
  }

  async function pick(pack: PackInfo) {
    if (pack.id !== manifest?.id) await room.chooseGame(pack.id);
    picking = false;
  }

  function choose(name: string, index: number) {
    const choice = manifest?.options?.[name]?.choices[index];
    if (choice === undefined) return;
    const next: Record<string, OptionValue> = { ...room.options, [name]: choice };
    void room.setOptions(next);
  }

  async function start() {
    if (await room.start()) onClose?.();
  }
</script>

<div class="lobby paper" class:wide={choosing}>
  <header>
    <div>
      <p class="eyebrow">Room <span class="code">{code}</span></p>
      {#if !choosing && manifest}
        <h2>{manifest.name}</h2>
        {#if manifest.about}<p class="credit">{manifest.about}</p>{/if}
      {:else if room.isHost}
        <h2>{manifest ? "Choose another game" : "Choose a game"}</h2>
      {:else}
        <h2>Choosing a game</h2>
      {/if}
    </div>
    <div class="head-buttons">
      {#if manifest && room.isHost && !choosing && room.stage !== "playing"}
        <button class="btn" onclick={() => (picking = true)}>Change game</button>
      {/if}
      <button class="btn" onclick={invite}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1" /><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" /></svg>
        {copied ? "Link copied" : "Invite friends"}
      </button>
      {#if onClose}
        <button class="btn ghost close" aria-label="Back to the table" onclick={onClose}>✕</button>
      {/if}
    </div>
  </header>

  {#if choosing}
    {#if room.isHost}
      <section>
        {#if manifest}
          <p class="muted">Everyone in the room comes along, and chooses their side again.</p>
        {:else}
          <p class="muted">Everyone in the room plays it with you. You can change it between games.</p>
        {/if}
        <GamePicker current={manifest?.id ?? null} onPick={pick} />
      </section>
    {:else}
      <p class="waiting"><span class="dots"><i></i><i></i><i></i></span> {hostName} is choosing a game</p>
    {/if}

    <section>
      <h3 class="eyebrow">In the room <span class="count">{room.members.length}</span></h3>
      <ul class="people">
        {#each room.members as m (m.id)}
          <li class:away={!m.here}>
            <Avatar name={m.nickname} size={24} away={!m.here} />
            {m.nickname}{#if m.id === room.host}<span class="badge host">Host</span>{/if}{#if m.id === room.you}<span class="badge you">You</span>{/if}
          </li>
        {/each}
      </ul>
    </section>

    {#if manifest && room.isHost}
      <footer>
        <span></span>
        <button class="btn" onclick={() => (picking = false)}>Keep {manifest.name}</button>
      </footer>
    {/if}
  {:else if manifest}
    <section>
      <h3 class="eyebrow">Players <span class="count">{taken} of {manifest.seats.length}</span></h3>
      <ul class="slots">
        {#each manifest.seats as seat (seat.id)}
          {@const who = playerIn(seat.id)}
          <li class="slot" class:open={!who} class:mine={who?.id === room.you} style:--seat={seat.color}>
            <span class="swatch big"></span>
            <span class="side">{seat.name}</span>
            {#if who}
              <span class="who" class:away={!who.here}>
                <Avatar name={who.nickname} color={seat.color} size={30} away={!who.here} />
                <b>{who.nickname}</b>
                {#if who.id === room.host}<span class="badge host">Host</span>{/if}
                {#if who.id === room.you}<span class="badge you">You</span>{/if}
                {#if !who.here}<span class="badge">Away</span>{/if}
              </span>
            {:else}
              <span class="empty">Open</span>
              <button class="btn small brass" onclick={() => room.sit(seat.id)}>Play as {seat.name}</button>
            {/if}
          </li>
        {/each}
      </ul>
    </section>

    <section>
      <h3 class="eyebrow">Spectators {#if spectators.length}<span class="count">{spectators.length}</span>{/if}</h3>
      <div class="spectators">
        {#if spectators.length}
          <ul class="people">
            {#each spectators as m (m.id)}
              <li class:away={!m.here}>
                <Avatar name={m.nickname} size={24} away={!m.here} />
                {m.nickname}{#if m.id === room.host}<span class="badge host">Host</span>{/if}{#if m.id === room.you}<span class="badge you">You</span>{/if}
              </li>
            {/each}
          </ul>
        {:else}
          <p class="muted">No one's spectating.</p>
        {/if}
        {#if room.me?.seat}
          <button class="btn small" onclick={() => room.sit(null)}>Spectate instead</button>
        {/if}
      </div>
    </section>

    <section class="settings">
      <h3 class="eyebrow">Settings {#if !room.isHost}<span class="count">set by {hostName}</span>{/if}</h3>
      {#each options as [name, def] (name)}
        <label class="setting">
          <span>{def.label}</span>
          <select
            class="input"
            disabled={!room.isHost}
            value={def.choices.indexOf(room.options[name] ?? def.default)}
            onchange={(e) => choose(name, Number(e.currentTarget.value))}
          >
            {#each def.choices as choice, i (i)}<option value={i}>{String(choice)}</option>{/each}
          </select>
        </label>
      {/each}
      <label class="setting switch">
        <span>
          Enforce the rules
          <small class="muted">
            {room.rules ? "Only legal moves are allowed." : "Sandbox: anything can be moved anywhere, and taken back."}
          </small>
        </span>
        <input
          type="checkbox"
          role="switch"
          disabled={!room.isHost}
          checked={room.rules}
          onchange={(e) => room.setRules(e.currentTarget.checked)}
        />
      </label>
    </section>

    <footer>
      {#if room.isHost}
        <p class="muted">
          {#if missing}Waiting for {missing} more {missing === 1 ? "player" : "players"}.{:else}Everyone's ready when you are.{/if}
        </p>
        <button class="btn primary big" disabled={missing > 0} onclick={start}>
          {room.stage === "finished" ? "Play again" : "Start the game"}
        </button>
      {:else}
        <p class="waiting"><span class="dots"><i></i><i></i><i></i></span> Waiting for {hostName} to start the game</p>
      {/if}
    </footer>
  {/if}
</div>

<style>
  .lobby {
    width: min(34rem, calc(100vw - 2rem));
    transition: width 0.25s ease;
    max-height: calc(100dvh - 2rem);
    overflow-y: auto;
    padding: 1.6rem 1.7rem 1.4rem;
    display: grid;
    gap: 1.4rem;
    animation: pop 0.3s both;
  }
  .lobby.wide {
    width: min(46rem, calc(100vw - 2rem));
  }
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: start;
    justify-content: space-between;
    gap: 0.6rem 1rem;
  }
  .head-buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }
  h2 {
    font-size: 2rem;
    margin-top: 0.15rem;
  }
  .credit {
    font-size: 0.85rem;
    font-style: italic;
    color: var(--ink-2);
  }
  .code {
    font-family: var(--mono);
    letter-spacing: 0.08em;
    color: var(--ink-2);
    margin-left: 0.25rem;
  }
  .close {
    width: 40px;
    padding: 0;
  }
  section {
    display: grid;
    gap: 0.6rem;
  }
  h3.eyebrow {
    font-family: var(--body);
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .count {
    font-weight: 650;
    letter-spacing: 0.02em;
    text-transform: none;
    color: #a79c8c;
  }

  .slots {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.5rem;
  }
  .slot {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    min-height: 54px;
    padding: 0.5rem 0.6rem 0.5rem 0.85rem;
    border-radius: 12px;
    background: #fff;
    border: 1px solid var(--line);
    box-shadow:
      inset 4px 0 0 var(--seat),
      0 1px 0 rgba(31, 27, 22, 0.05);
  }
  .slot.open {
    background: transparent;
    border-style: dashed;
    border-color: var(--line-strong);
    box-shadow: inset 4px 0 0 color-mix(in srgb, var(--seat) 45%, transparent);
  }
  .slot.mine {
    border-color: color-mix(in srgb, var(--brass) 70%, transparent);
    box-shadow:
      inset 4px 0 0 var(--seat),
      0 0 0 3px rgba(227, 173, 63, 0.2);
  }
  .swatch.big {
    width: 1.15rem;
    height: 1.15rem;
  }
  .side {
    font-weight: 700;
    min-width: 5.5rem;
  }
  .who {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
  }
  .who b {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .empty {
    flex: 1;
    color: #a79c8c;
    font-weight: 600;
  }
  .away {
    color: var(--muted);
  }
  .badge {
    flex: none;
    padding: 0.12rem 0.45rem;
    border-radius: 6px;
    background: var(--paper-2);
    color: var(--ink-2);
    font-size: 0.7rem;
    font-weight: 750;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .badge.host {
    background: #fbefcf;
    color: #7a5512;
  }
  .badge.you {
    background: #e3efe7;
    color: #24613d;
  }

  .spectators {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.8rem;
    flex-wrap: wrap;
  }
  .people {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .people li {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.2rem 0.55rem 0.2rem 0.2rem;
    border-radius: 999px;
    background: var(--paper-2);
    font-weight: 650;
    font-size: 0.9rem;
  }
  .people .badge {
    margin-left: 0.15rem;
  }

  .settings {
    padding: 1rem 1.1rem;
    border-radius: 14px;
    background: var(--paper-2);
  }
  .setting {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    font-weight: 650;
  }
  .setting > span {
    display: grid;
    gap: 0.1rem;
  }
  .setting small {
    font-weight: 500;
    font-size: 0.82rem;
  }
  .setting select {
    width: auto;
    min-width: 7rem;
  }

  /* A switch, from a checkbox. */
  .switch input {
    appearance: none;
    flex: none;
    position: relative;
    width: 46px;
    height: 26px;
    margin: 0;
    border-radius: 999px;
    background: #c9bfae;
    cursor: pointer;
    transition: background 0.15s;
  }
  .switch input::after {
    content: "";
    position: absolute;
    top: 3px;
    left: 3px;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
    transition: transform 0.15s;
  }
  .switch input:checked {
    background: var(--good);
  }
  .switch input:checked::after {
    transform: translateX(20px);
  }
  .switch input:disabled {
    cursor: default;
    opacity: 0.6;
  }

  footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding-top: 1.1rem;
    border-top: 1px solid var(--line);
  }
  footer p {
    font-weight: 600;
  }
  .waiting {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    color: var(--ink-2);
    min-height: 52px;
  }
  .dots {
    display: inline-flex;
    gap: 4px;
  }
  .dots i {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--brass-deep);
    animation: blink 1.2s infinite both;
  }
  .dots i:nth-child(2) {
    animation-delay: 0.2s;
  }
  .dots i:nth-child(3) {
    animation-delay: 0.4s;
  }
  @keyframes blink {
    0%,
    80%,
    100% {
      opacity: 0.25;
    }
    40% {
      opacity: 1;
    }
  }

  /* A phone: the top bar stays above the card, and nothing is wider than the screen. */
  @media (max-width: 640px), (max-height: 520px) {
    .lobby {
      width: min(34rem, 100%);
    }
    .lobby.wide {
      width: min(46rem, 100%);
    }
    .lobby,
    .lobby.wide {
      max-height: calc(100dvh - 4.75rem);
      padding: 1.1rem 1rem 1rem;
      gap: 1.1rem;
    }
    h2 {
      font-size: 1.6rem;
    }
    header > div:first-child {
      flex: 1 1 auto;
      min-width: 0;
    }
    .head-buttons {
      order: 1;
    }
    .head-buttons .btn {
      padding: 0.45rem 0.8rem;
      font-size: 0.88rem;
    }
    .slot {
      gap: 0.5rem;
      padding-left: 0.7rem;
    }
    .side {
      min-width: 0;
      flex: 1;
    }
    .slot .empty {
      display: none;
    }
    .slot .btn {
      white-space: nowrap;
    }
    .who {
      flex: 2;
    }
    .settings {
      padding: 0.85rem 0.9rem;
    }
    .setting select {
      min-width: 5.5rem;
    }
    footer {
      flex-direction: column;
      align-items: stretch;
      text-align: center;
    }
  }
</style>
