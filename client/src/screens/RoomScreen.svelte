<script lang="ts">
  import { tick } from "svelte";
  import type { Room } from "../lib/room.svelte";
  import Lobby from "../parts/Lobby.svelte";
  import Logo from "../parts/Logo.svelte";
  import PanelView from "../parts/PanelView.svelte";
  import Players from "../parts/Players.svelte";
  import TableView from "../parts/TableView.svelte";

  let { room, onHome }: { room: Room; onHome: () => void } = $props();

  const view = $derived(room.view);
  // A game's panels are for playing it: between games the room's card has the say.
  const panels = $derived(room.stage === "lobby" ? [] : (view?.panels ?? []));
  const place = (where: string) => panels.filter((p) => p.place === where);
  const press = (button: string) => void room.act({ kind: "button", button });
  const seatName = (id: string) => room.manifest?.seats.find((s) => s.id === id)?.name ?? id;
  const seatColor = (id: string) => room.manifest?.seats.find((s) => s.id === id)?.color ?? "#999";

  const result = $derived(view?.result ?? null);
  const winners = $derived(result?.winners.map((s) => view?.players[s] ?? seatName(s)).join(" and ") ?? "");
  const iWon = $derived(!!result && !!view?.seat && result.winners.includes(view.seat));
  const myTurn = $derived(room.stage === "playing" && !!view?.seat && (view?.active ?? []).includes(view.seat));

  /**
   * Between games, and while the host chooses one, the room's card covers the
   * table; after a game, it waits until asked for.
   */
  let lobbyOpen = $state(false);
  const showLobby = $derived(
    !!room.stage && (!room.manifest || room.stage === "lobby" || (room.stage === "finished" && lobbyOpen)),
  );
  $effect(() => {
    if (room.stage !== "finished") lobbyOpen = false;
  });

  /** Ending a game for everyone takes two clicks. */
  let ending = $state(false);
  let endTimer: ReturnType<typeof setTimeout> | undefined;
  function endGame() {
    if (!ending) {
      ending = true;
      endTimer = setTimeout(() => (ending = false), 3000);
      return;
    }
    clearTimeout(endTimer);
    ending = false;
    void room.endGame();
  }

  // A notice shows for a few seconds.
  let shown = $state<string | null>(null);
  $effect(() => {
    const notice = room.notice;
    if (!notice) return;
    shown = notice.text;
    const timer = setTimeout(() => (shown = null), 4000);
    return () => clearTimeout(timer);
  });

  let logOpen = $state(true);
  let log: HTMLOListElement | undefined = $state();
  $effect(() => {
    void room.log.length;
    void tick().then(() => log?.scrollTo({ top: log.scrollHeight }));
  });

  let copied = $state(false);
  async function copyLink() {
    await navigator.clipboard.writeText(location.href);
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }

  function leave() {
    room.leave();
    onHome();
  }

  function keys(e: KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && e.key === "z" && view?.canUndo) {
      e.preventDefault();
      void room.undo();
    }
  }

  const ENDINGS = {
    left: ["You left the room", "See you at the next game."],
    replaced: ["Open somewhere else", "This room is open in another tab or window."],
    no_entry: ["This room is gone", "It closed, or this invitation no longer works."],
    closed: ["The room closed", "Nobody was using it, so it was put away."],
  } as const;
</script>

<svelte:window onkeydown={keys} />

<div class="room" class:dim={showLobby}>
  {#if room.manifest}
    <TableView {room} />
  {:else}
    <div class="backdrop felt"></div>
  {/if}

  <header class="top">
    <div class="chit title">
      <button class="home" title="Leave the room" onclick={leave}><Logo size={28} /></button>
      <strong>{room.manifest?.name ?? (room.stage ? "Choosing a game" : "…")}</strong>
      <button class="code" title="Copy a link to this room" onclick={copyLink}>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1" /><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" /></svg>
        {copied ? "Copied" : room.joined?.code}
      </button>
    </div>

    {#if view && room.stage === "playing"}
      <div class="status" class:mine={myTurn}>{view.status}</div>
    {/if}
    {#if !room.online && !room.ending}<div class="status offline">Reconnecting…</div>{/if}

    <div class="actions">
      {#if view?.canUndo}
        <button class="btn glass" onclick={() => room.undo()} title="Undo (Ctrl+Z)">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5" /><path d="M4 9h11a5 5 0 0 1 0 10h-3" /></svg>
          Undo
        </button>
      {/if}
      {#if room.isHost && room.stage === "playing"}
        <button class="btn glass" class:confirm={ending} onclick={endGame}>
          {ending ? "End it for everyone?" : "End game"}
        </button>
      {:else if room.isHost && room.stage === "finished"}
        <button class="btn glass" onclick={() => room.endGame()}>Back to the room</button>
      {:else if room.stage === "finished" && !lobbyOpen}
        <button class="btn glass" onclick={() => (lobbyOpen = true)}>Change sides</button>
      {/if}
      <button class="btn glass" onclick={leave}>Leave room</button>
    </div>
  </header>

  {#if room.manifest}
    <aside class="left">
      {#each place("left") as panel (panel.id)}<PanelView {panel} {press} />{/each}
    </aside>

    <aside class="right">
      {#if room.stage !== "lobby"}<Players {room} />{/if}
      {#each place("right") as panel (panel.id)}<PanelView {panel} {press} />{/each}
      {#if room.log.length}
        <section class="chit log">
          <button class="log-head" onclick={() => (logOpen = !logOpen)} aria-expanded={logOpen}>
            <h3 class="eyebrow">Game log</h3>
            <span class="caret" class:shut={!logOpen}>▾</span>
          </button>
          {#if logOpen}
            <ol bind:this={log}>
              {#each room.log as line, i (i)}<li>{line}</li>{/each}
            </ol>
          {/if}
        </section>
      {/if}
    </aside>

    <div class="bottom">
      {#each place("bottom") as panel (panel.id)}<PanelView {panel} {press} />{/each}
    </div>

    {#if result && room.stage === "finished" && !showLobby}
      <div class="result paper">
        <div class="medal" style:--seat={result.winners[0] ? seatColor(result.winners[0]) : "#999"}>
          {result.winners.length ? "★" : "="}
        </div>
        <div>
          <h2>{result.winners.length ? (iWon ? "You won!" : `${winners} won`) : "A draw"}</h2>
          <p class="muted">{result.reason}</p>
        </div>
        {#if room.isHost}
          <button class="btn primary" onclick={() => room.start()}>Play again</button>
        {/if}
      </div>
    {/if}

    {#each place("modal") as panel (panel.id)}
      <div class="modal"><PanelView {panel} {press} wide /></div>
    {/each}
  {/if}

  {#if showLobby}
    <div class="overlay">
      <Lobby {room} onClose={room.stage === "finished" && room.manifest ? () => (lobbyOpen = false) : null} />
    </div>
  {/if}

  {#if shown}<div class="notice" role="status">{shown}</div>{/if}

  {#if room.ending}
    <div class="overlay ending">
      <div class="paper card">
        <Logo size={48} />
        <h2>{ENDINGS[room.ending][0]}</h2>
        <p class="muted">{ENDINGS[room.ending][1]}</p>
        <div class="buttons">
          {#if room.ending === "replaced"}<button class="btn primary" onclick={() => room.reclaim()}>Play here instead</button>{/if}
          <button class="btn" onclick={onHome}>Back to the games</button>
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .room {
    position: fixed;
    inset: 0;
    overflow: hidden;
    background: var(--felt-deep);
  }
  .backdrop {
    position: absolute;
    inset: 0;
  }
  .room :global(.table) {
    transition: filter 0.4s ease;
  }
  .room.dim :global(.table) {
    filter: blur(3px) brightness(0.7) saturate(0.9);
  }

  .top {
    position: absolute;
    top: 0.75rem;
    left: 0.75rem;
    right: 0.75rem;
    display: flex;
    align-items: center;
    gap: 0.75rem;
    pointer-events: none;
    z-index: 2;
  }
  .top > :global(*) {
    pointer-events: auto;
  }
  .title {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.3rem 0.4rem 0.3rem 0.35rem;
    border-radius: 999px;
  }
  .title strong {
    font: 700 1.1rem/1 var(--display);
    letter-spacing: -0.01em;
  }
  .home {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--paper-2);
  }
  .home:hover {
    background: var(--paper-3);
  }
  .code {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.3rem 0.65rem;
    border: 1px solid var(--line);
    border-radius: 999px;
    background: #fff;
    font: 650 0.82rem/1.2 var(--mono);
    letter-spacing: 0.06em;
    color: var(--ink-2);
  }
  .code:hover {
    border-color: var(--line-strong);
  }

  .status {
    position: absolute;
    left: 50%;
    transform: translateX(-50%);
    padding: 0.55rem 1.1rem;
    border-radius: 999px;
    background: rgba(17, 26, 20, 0.78);
    color: #fff;
    font-weight: 700;
    backdrop-filter: blur(8px);
    box-shadow: var(--lift-small);
    white-space: nowrap;
  }
  .status {
    transition:
      background 0.25s,
      color 0.25s;
  }
  .status.mine {
    background: var(--brass);
    color: #2b1d05;
  }
  .status.offline {
    background: var(--red);
  }
  .btn.glass.confirm {
    --c: var(--red);
    --edge: var(--red-deep);
  }
  .actions {
    margin-left: auto;
    display: flex;
    gap: 0.5rem;
  }

  aside {
    position: absolute;
    top: 4.6rem;
    bottom: 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    width: 290px;
    pointer-events: none;
    /* A long panel scrolls rather than running off the screen. */
    overflow-y: auto;
    scrollbar-width: none;
    padding-bottom: 0.2rem;
  }
  aside > :global(*) {
    pointer-events: auto;
    flex: none;
  }
  .left {
    left: 0.75rem;
  }
  .right {
    right: 0.75rem;
  }

  .log {
    display: flex;
    flex-direction: column;
    padding: 0.7rem 0.9rem;
  }
  .log-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0;
    border: 0;
    background: none;
  }
  .caret {
    color: var(--muted);
    transition: transform 0.15s;
  }
  .caret.shut {
    transform: rotate(-90deg);
  }
  .log ol {
    margin: 0.5rem 0 0;
    padding: 0 0 0 1.5rem;
    overflow-y: auto;
    font-size: 0.86rem;
    max-height: 28vh;
    color: var(--ink-2);
  }
  .log li {
    padding: 0.15rem 0;
  }
  .log li::marker {
    color: #a79c8c;
    font-size: 0.78rem;
  }

  .bottom {
    position: absolute;
    bottom: 0.75rem;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    gap: 0.6rem;
  }

  .result {
    position: absolute;
    top: 4.6rem;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 0.9rem 1.2rem 0.9rem 0.9rem;
    animation: pop 0.4s both;
  }
  .result h2 {
    font-size: 1.4rem;
  }
  .medal {
    display: grid;
    place-items: center;
    width: 48px;
    height: 48px;
    border-radius: 50%;
    background: var(--brass);
    color: #2b1d05;
    font-size: 1.5rem;
    box-shadow:
      inset 0 0 0 3px var(--brass),
      inset 0 0 0 5px rgba(255, 255, 255, 0.7),
      0 0 0 3px var(--seat);
  }

  .modal,
  .overlay {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    padding: 1rem;
  }
  .modal {
    background: rgba(8, 20, 13, 0.4);
  }
  .overlay {
    z-index: 1;
    background: rgba(8, 20, 13, 0.25);
  }

  .notice {
    position: absolute;
    bottom: 5.5rem;
    left: 50%;
    transform: translateX(-50%);
    padding: 0.65rem 1.1rem;
    border-radius: 12px;
    background: var(--ink);
    color: #fff;
    font-weight: 600;
    box-shadow: var(--lift-small);
    animation: rise 0.25s both;
  }

  .ending {
    z-index: 3;
    background: rgba(8, 20, 13, 0.6);
    backdrop-filter: blur(4px);
  }
  .card {
    width: min(24rem, 100%);
    padding: 2rem;
    display: grid;
    gap: 0.7rem;
    justify-items: center;
    text-align: center;
    animation: pop 0.3s both;
  }
  .card h2 {
    font-size: 1.6rem;
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    justify-content: center;
    margin-top: 0.6rem;
  }

  @media (max-width: 900px) {
    aside {
      width: 240px;
    }
    .status {
      top: 3.6rem;
    }
  }
</style>
