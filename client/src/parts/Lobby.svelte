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
  const people = $derived(room.members.filter((m) => !m.computer));
  const spectators = $derived(room.members.filter((m) => !m.seat));
  const taken = $derived(room.members.filter((m) => m.seat).length);
  const hostName = $derived(room.members.find((m) => m.id === room.host)?.nickname ?? "the host");
  const options = $derived(Object.entries(manifest?.options ?? {}));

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
      <h3 class="eyebrow">In the room <span class="count">{people.length}</span></h3>
      <ul class="people">
        {#each people as m (m.id)}
          <li class:away={!m.here}>
            <Avatar name={m.nickname} size={24} away={!m.here} />
            {m.nickname}{#if m.id === room.host}<span class="badge">Host</span>{/if}{#if m.id === room.you}<span class="badge">You</span>{/if}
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
          <li class="slot" style:--seat={seat.color}>
            <span class="swatch big"></span>
            <span class="side">{seat.name}</span>
            <div class="taker">
              {#if who}
                <span class="who" class:away={!who.here}>
                  <Avatar name={who.nickname} color={seat.color} size={30} away={!who.here} computer={who.computer} />
                  <b>{who.nickname}</b>
                  {#if who.id === room.host}<span class="badge">Host</span>{/if}
                  {#if who.id === room.you}<span class="badge">You</span>{/if}
                  {#if !who.here}<span class="badge">Away</span>{/if}
                </span>
                {#if who.computer && room.isHost}
                  <button class="btn small" aria-label="Remove {who.nickname} from {seat.name}" onclick={() => room.setComputer(seat.id, false)}>
                    Remove
                  </button>
                {/if}
              {:else}
                <span class="empty">{seat.needed ? "Needed" : "Open"}</span>
                {#if room.computers && room.isHost && room.rules}
                  <button class="btn small" aria-label="Add computer as {seat.name}" onclick={() => room.setComputer(seat.id, true)}>
                    Add computer
                  </button>
                {/if}
                <button class="btn small brass" aria-label="Play as {seat.name}" onclick={() => room.sit(seat.id)}>
                  Play<span class="as">as {seat.name}</span>
                </button>
              {/if}
            </div>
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
                {m.nickname}{#if m.id === room.host}<span class="badge">Host</span>{/if}{#if m.id === room.you}<span class="badge">You</span>{/if}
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

    <section>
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
          {room.lacks ?? "Everyone's ready when you are."}
        </p>
        <button class="btn primary big" disabled={room.lacks !== null} onclick={start}>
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
    padding: 1.15rem 1.3rem 1.05rem;
    display: grid;
    gap: 1.5rem;
    /* The lines round it are on its border, which what scrolls inside doesn't reach. */
    border: 9px solid var(--paper);
    outline: 1px solid var(--fine);
    outline-offset: -6px;
    box-shadow: inset 0 0 0 0.5px var(--rule), var(--lift);
    animation: pop 0.3s both;
  }
  .lobby.wide {
    width: min(46rem, calc(100vw - 2rem));
    max-height: calc(100dvh - 5.4rem);
  }
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: start;
    justify-content: space-between;
    gap: 0.6rem 1rem;
    padding-bottom: 1.35rem;
    background: var(--waves) left bottom / 24px 9px round no-repeat;
  }
  .head-buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }
  h2 {
    font-size: 2rem;
    font-variation-settings: "SOFT" 0, "WONK" 0, "opsz" 72;
    font-weight: 620;
    letter-spacing: -0.015em;
    margin-top: 0.15rem;
  }
  .credit {
    font-size: 0.85rem;
    color: var(--muted);
  }
  .code {
    font-family: var(--mono);
    font-weight: 600;
    letter-spacing: 0.04em;
    color: var(--ink-2);
    margin-left: 0.25rem;
  }
  .close {
    width: 40px;
    padding: 0;
  }
  section {
    display: grid;
    gap: 0.35rem;
  }
  h3.eyebrow {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .count {
    font-weight: 500;
    letter-spacing: 0.02em;
    color: var(--muted);
  }

  .slots {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    /* The same columns for every side, as wide as the longest name needs. */
    grid-template-columns: auto auto 1fr;
    gap: 0 0.7rem;
    border-bottom: 1px solid var(--rule);
  }
  .slot {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
    align-items: center;
    min-height: 56px;
    padding: 0.5rem 0;
    border-top: 1px solid var(--rule);
  }
  .swatch.big {
    width: 1.15rem;
    height: 1.15rem;
  }
  .side {
    font-weight: 650;
    min-width: 5rem;
  }
  /* Who has the side, or how to take it. */
  .taker {
    display: flex;
    align-items: center;
    justify-content: end;
    gap: 0.7rem;
    min-width: 0;
  }
  .who {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 0.55rem;
    min-width: 0;
  }
  .who b {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .taker .btn {
    gap: 0.25em;
  }
  .empty {
    flex: 1;
    color: var(--muted);
    font-weight: 500;
  }
  .away {
    color: var(--muted);
  }
  .badge {
    flex: none;
    color: var(--muted);
    font-size: 0.82rem;
    font-weight: 550;
    text-transform: lowercase;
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
    gap: 0.3rem 1.1rem;
  }
  .people li {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.2rem 0;
    font-weight: 600;
    font-size: 0.9rem;
  }
  .people .badge {
    margin-left: 0.15rem;
  }
  .badge + .badge {
    margin-left: -0.3em;
  }
  .badge + .badge::before {
    content: "· ";
  }

  .setting {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.6rem 0;
    border-top: 1px solid var(--rule);
    font-weight: 600;
  }
  .setting > span {
    display: grid;
    gap: 0.1rem;
  }
  .setting small {
    font-weight: 500;
    font-size: 0.86rem;
  }
  .setting select {
    flex: none;
    width: auto;
    max-width: 60%;
    min-width: 7rem;
  }

  /* A switch, from a checkbox. */
  .switch input {
    appearance: none;
    flex: none;
    position: relative;
    width: 42px;
    height: 24px;
    margin: 0;
    border-radius: var(--corner);
    background: #c9bfae;
    cursor: pointer;
    transition: background 0.15s;
  }
  .switch input::after {
    content: "";
    position: absolute;
    top: 3px;
    left: 3px;
    width: 18px;
    height: 18px;
    border-radius: 2px;
    background: #fff;
    box-shadow: 0 1px 1px rgba(0, 0, 0, 0.25);
    transition: transform 0.15s;
  }
  .switch input:checked {
    background: var(--good);
  }
  .switch input:checked::after {
    transform: translateX(18px);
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
    border-top: 1px solid var(--rule);
  }
  footer p {
    font-weight: 500;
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
      padding: 0.6rem 0.65rem 0.5rem;
      gap: 1.1rem;
    }
    header {
      padding-bottom: 1.1rem;
    }
    .slot {
      min-height: 50px;
      padding: 0.35rem 0;
    }
    .setting {
      padding: 0.45rem 0;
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
    .slots {
      column-gap: 0.5rem;
    }
    .taker {
      gap: 0.5rem;
      flex-wrap: wrap;
    }
    .who {
      min-width: 6rem;
    }
    /* The row says as whom. */
    .as {
      display: none;
    }
    .side {
      padding-right: 0.3rem;
    }
    .slot .empty {
      display: none;
    }
    .slot .btn {
      white-space: nowrap;
    }
    .setting select {
      min-width: 5.5rem;
    }
    /* In view however long the list above it is, which goes by under it. */
    footer {
      position: sticky;
      bottom: -0.5rem;
      z-index: 1;
      margin-bottom: -0.5rem;
      padding-bottom: 0.5rem;
      background: var(--paper);
      flex-direction: column;
      align-items: stretch;
      text-align: center;
    }
  }
  /* On its side there's width to spare, not height. */
  @media (max-height: 520px) and (min-width: 641px) {
    footer {
      flex-direction: row;
      align-items: center;
      padding-top: 0.5rem;
      text-align: left;
    }
  }
</style>
